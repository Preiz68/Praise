import type { DocumentReference } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { logger } from "@/lib/observability/logger";

const BATCH_LIMIT = 450;
const AUTO_CLEANUP_COOLDOWN_MS = 5_000;

/**
 * Collections whose documents carry a `student_id` field linking them to `profiles/{id}`.
 */
export const STUDENT_KEYED_COLLECTIONS = [
  "assessment_attempts",
  "assessment_responses",
  "student_topic_progress",
  "student_subject_progress",
  "student_topic_locks",
  "permanent_topic_unlocks",
  "permanent_topic_masteries",
  "activity_sessions",
  "practice_attempts",
  "practice_responses",
  "competitive_ratings",
  "competitive_period_stats",
  "rating_history",
  "student_achievements",
  "battle_participants",
  "battle_submissions",
] as const;

/**
 * Collections whose document ID itself is the user's `studentId`.
 */
export const STUDENT_DOC_ID_COLLECTIONS = [
  "competitive_profiles",
  "matchmaking_queue",
] as const;

const COMPETITIVE_COLLECTIONS = new Set<string>([
  "competitive_profiles",
  "competitive_ratings",
  "competitive_period_stats",
  "rating_history",
  "battle_participants",
  "battle_results",
  "battle_challenges",
]);

export interface CleanupResult {
  deletedCount: number;
  orphanedUserIds: string[];
  collectionsCleaned: string[];
  errors: string[];
}

let lastAutoCleanupMs = 0;
let inflightCleanup: Promise<CleanupResult> | null = null;

/**
 * Resets internal throttle state (intended for unit/integration tests).
 */
export function resetCleanupThrottleForTests() {
  lastAutoCleanupMs = 0;
  inflightCleanup = null;
}

async function deleteRefsInBatches(
  db: ReturnType<typeof getAdminDb>,
  refs: DocumentReference[]
): Promise<{ deleted: number; errors: string[] }> {
  if (refs.length === 0) return { deleted: 0, errors: [] };

  // Deduplicate by path when available, falling back to collection+id
  const uniqueMap = new Map<string, DocumentReference>();
  for (const ref of refs) {
    const key =
      typeof ref.path === "string" && ref.path.length > 0
        ? ref.path
        : `${(ref as unknown as { collectionName?: string }).collectionName ?? ""}/${ref.id}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, ref);
    }
  }

  const uniqueRefs = Array.from(uniqueMap.values());
  let deleted = 0;
  const errors: string[] = [];

  for (let i = 0; i < uniqueRefs.length; i += BATCH_LIMIT) {
    const chunk = uniqueRefs.slice(i, i + BATCH_LIMIT);
    const batch = db.batch();
    for (const ref of chunk) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
      deleted += chunk.length;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Batch delete failed";
      errors.push(msg);
      logger.warn("Orphan cleanup batch commit failed", { chunkSize: chunk.length }, err);
    }
  }

  return { deleted, errors };
}

async function clearLeaderboardSnapshots(db: ReturnType<typeof getAdminDb>): Promise<number> {
  try {
    const snap = await db.collection("leaderboard_snapshots").get();
    if (snap.empty) return 0;
    const { deleted } = await deleteRefsInBatches(
      db,
      snap.docs.map((d) => d.ref)
    );
    return deleted;
  } catch (err) {
    logger.warn("Failed to clear leaderboard snapshots during cleanup", {}, err);
    return 0;
  }
}

/**
 * Cascades deletion of all attempts, responses, progress, unlocks, activity, practice,
 * and arena records connected to the specified user IDs.
 */
export async function purgeUserConnectedData(studentIds: string[]): Promise<CleanupResult> {
  const uniqueIds = Array.from(new Set(studentIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { deletedCount: 0, orphanedUserIds: [], collectionsCleaned: [], errors: [] };
  }

  const db = getAdminDb();
  const idSet = new Set(uniqueIds);
  const refsToDelete: DocumentReference[] = [];
  const collectionsTouched = new Set<string>();
  const errors: string[] = [];
  let touchedCompetitive = false;

  const attemptIds: string[] = [];
  const practiceAttemptIds: string[] = [];

  // 1. Direct doc-ID collections
  for (const colName of STUDENT_DOC_ID_COLLECTIONS) {
    for (const uid of uniqueIds) {
      refsToDelete.push(db.collection(colName).doc(uid));
    }
    collectionsTouched.add(colName);
    if (COMPETITIVE_COLLECTIONS.has(colName)) touchedCompetitive = true;
  }

  // 2. Student-keyed collections (queried per chunk of 10 or per student)
  for (const colName of STUDENT_KEYED_COLLECTIONS) {
    for (const uid of uniqueIds) {
      try {
        const snap = await db.collection(colName).where("student_id", "==", uid).get();
        if (!snap.empty) {
          collectionsTouched.add(colName);
          if (COMPETITIVE_COLLECTIONS.has(colName)) touchedCompetitive = true;
          for (const doc of snap.docs) {
            refsToDelete.push(doc.ref);
            if (colName === "assessment_attempts") attemptIds.push(doc.id);
            if (colName === "practice_attempts") practiceAttemptIds.push(doc.id);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed querying ${colName}`;
        errors.push(msg);
      }
    }
  }

  // 3. Responses keyed by attempt_id / practice_attempt_id (belt-and-suspenders)
  for (const attemptId of attemptIds) {
    try {
      const snap = await db
        .collection("assessment_responses")
        .where("attempt_id", "==", attemptId)
        .get();
      if (!snap.empty) {
        collectionsTouched.add("assessment_responses");
        snap.docs.forEach((d) => refsToDelete.push(d.ref));
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Failed querying assessment_responses");
    }
  }

  for (const pAttemptId of practiceAttemptIds) {
    try {
      const snap = await db
        .collection("practice_responses")
        .where("practice_attempt_id", "==", pAttemptId)
        .get();
      if (!snap.empty) {
        collectionsTouched.add("practice_responses");
        snap.docs.forEach((d) => refsToDelete.push(d.ref));
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Failed querying practice_responses");
    }
  }

  // 4. Battle challenges, live states, results, and reports
  const existingProfilesSnap = await db.collection("profiles").get();
  const remainingProfileIds = new Set(
    existingProfilesSnap.docs.map((d) => d.id).filter((id) => !idSet.has(id))
  );

  for (const uid of uniqueIds) {
    try {
      const [challengesSnap, resultsSnap, reportsSnap] = await Promise.all([
        db.collection("battle_challenges").where("participant_ids", "array-contains", uid).get(),
        db.collection("battle_results").where("participant_ids", "array-contains", uid).get(),
        db.collection("battle_reports").where("reporter_id", "==", uid).get(),
      ]);

      for (const doc of challengesSnap.docs) {
        const participantIds = (doc.data().participant_ids as string[] | undefined) ?? [];
        const hasRemaining = participantIds.some((pid) => remainingProfileIds.has(pid));
        if (!hasRemaining) {
          refsToDelete.push(doc.ref);
          refsToDelete.push(db.collection("battle_live_states").doc(doc.id));
          collectionsTouched.add("battle_challenges");
          collectionsTouched.add("battle_live_states");
          touchedCompetitive = true;
        }
      }

      for (const doc of resultsSnap.docs) {
        const participantIds = (doc.data().participant_ids as string[] | undefined) ?? [];
        const hasRemaining = participantIds.some((pid) => remainingProfileIds.has(pid));
        if (!hasRemaining) {
          refsToDelete.push(doc.ref);
          collectionsTouched.add("battle_results");
          touchedCompetitive = true;
        }
      }

      for (const doc of reportsSnap.docs) {
        refsToDelete.push(doc.ref);
        collectionsTouched.add("battle_reports");
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Failed querying battle records");
    }
  }

  const batchRes = await deleteRefsInBatches(db, refsToDelete);
  errors.push(...batchRes.errors);

  let snapshotDeleted = 0;
  if (touchedCompetitive || batchRes.deleted > 0) {
    snapshotDeleted = await clearLeaderboardSnapshots(db);
    if (snapshotDeleted > 0) collectionsTouched.add("leaderboard_snapshots");
  }

  const totalDeleted = batchRes.deleted + snapshotDeleted;
  if (totalDeleted > 0) {
    logger.info("Purged user-connected Firestore records", {
      userCount: uniqueIds.length,
      deletedCount: totalDeleted,
      collections: Array.from(collectionsTouched),
    });
  }

  return {
    deletedCount: totalDeleted,
    orphanedUserIds: uniqueIds,
    collectionsCleaned: Array.from(collectionsTouched),
    errors,
  };
}

/**
 * Scans user-connected collections for orphaned records whose user document no longer
 * exists in `profiles` (for example, after direct deletions in the Firebase Console)
 * and removes them safely in batches.
 */
export async function cleanupOrphanedUserData(options?: {
  force?: boolean;
  existingProfileIds?: Set<string>;
}): Promise<CleanupResult> {
  const now = Date.now();
  if (!options?.force) {
    if (inflightCleanup) {
      return inflightCleanup;
    }
    if (now - lastAutoCleanupMs < AUTO_CLEANUP_COOLDOWN_MS) {
      return { deletedCount: 0, orphanedUserIds: [], collectionsCleaned: [], errors: [] };
    }
  }

  const run = async (): Promise<CleanupResult> => {
    const db = getAdminDb();
    const errors: string[] = [];

    let existingProfileIds = options?.existingProfileIds;
    if (!existingProfileIds) {
      const profilesSnap = await db.collection("profiles").get();
      existingProfileIds = new Set(profilesSnap.docs.map((d) => d.id));
    }

    const refsToDelete: DocumentReference[] = [];
    const orphanedIds = new Set<string>();
    const collectionsTouched = new Set<string>();
    const deletedAttemptIds = new Set<string>();
    const deletedPracticeAttemptIds = new Set<string>();
    let touchedCompetitive = false;

    // 1. Scan student-keyed collections
    const keyedSnaps = await Promise.all(
      STUDENT_KEYED_COLLECTIONS.map(async (colName) => {
        try {
          const snap = await db.collection(colName).get();
          return { colName, snap };
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Failed scanning ${colName}`);
          return { colName, snap: null };
        }
      })
    );

    for (const { colName, snap } of keyedSnaps) {
      if (!snap) continue;
      for (const doc of snap.docs) {
        const data = doc.data();
        const studentId = data.student_id ? String(data.student_id) : "";

        // Also catch responses whose parent attempt was deleted
        const isOrphanedByAttempt =
          (colName === "assessment_responses" &&
            data.attempt_id &&
            deletedAttemptIds.has(String(data.attempt_id))) ||
          (colName === "practice_responses" &&
            data.practice_attempt_id &&
            deletedPracticeAttemptIds.has(String(data.practice_attempt_id)));

        if ((studentId && !existingProfileIds.has(studentId)) || isOrphanedByAttempt) {
          refsToDelete.push(doc.ref);
          collectionsTouched.add(colName);
          if (studentId) orphanedIds.add(studentId);
          if (COMPETITIVE_COLLECTIONS.has(colName)) touchedCompetitive = true;
          if (colName === "assessment_attempts") deletedAttemptIds.add(doc.id);
          if (colName === "practice_attempts") deletedPracticeAttemptIds.add(doc.id);
        }
      }
    }

    // Second pass for responses if attempts were scanned after responses in Promise.all
    if (deletedAttemptIds.size > 0) {
      const respEntry = keyedSnaps.find((k) => k.colName === "assessment_responses")?.snap;
      if (respEntry) {
        for (const doc of respEntry.docs) {
          const attemptId = doc.data().attempt_id ? String(doc.data().attempt_id) : "";
          if (attemptId && deletedAttemptIds.has(attemptId)) {
            refsToDelete.push(doc.ref);
            collectionsTouched.add("assessment_responses");
          }
        }
      }
    }

    if (deletedPracticeAttemptIds.size > 0) {
      const pRespEntry = keyedSnaps.find((k) => k.colName === "practice_responses")?.snap;
      if (pRespEntry) {
        for (const doc of pRespEntry.docs) {
          const pAttemptId = doc.data().practice_attempt_id
            ? String(doc.data().practice_attempt_id)
            : "";
          if (pAttemptId && deletedPracticeAttemptIds.has(pAttemptId)) {
            refsToDelete.push(doc.ref);
            collectionsTouched.add("practice_responses");
          }
        }
      }
    }

    // 2. Scan doc-ID collections
    await Promise.all(
      STUDENT_DOC_ID_COLLECTIONS.map(async (colName) => {
        try {
          const snap = await db.collection(colName).get();
          for (const doc of snap.docs) {
            if (!existingProfileIds.has(doc.id)) {
              refsToDelete.push(doc.ref);
              collectionsTouched.add(colName);
              orphanedIds.add(doc.id);
              if (COMPETITIVE_COLLECTIONS.has(colName)) touchedCompetitive = true;
            }
          }
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Failed scanning ${colName}`);
        }
      })
    );

    // 3. Scan battle challenges, live states, results, and reports
    try {
      const [challengesSnap, liveSnap, resultsSnap, reportsSnap] = await Promise.all([
        db.collection("battle_challenges").get(),
        db.collection("battle_live_states").get(),
        db.collection("battle_results").get(),
        db.collection("battle_reports").get(),
      ]);

      const deletedBattleIds = new Set<string>();

      for (const doc of challengesSnap.docs) {
        const pIds = (doc.data().participant_ids as string[] | undefined) ?? [];
        const hasValidParticipant = pIds.some((pid) => existingProfileIds.has(pid));
        if (pIds.length > 0 && !hasValidParticipant) {
          refsToDelete.push(doc.ref);
          deletedBattleIds.add(doc.id);
          collectionsTouched.add("battle_challenges");
          touchedCompetitive = true;
          pIds.forEach((pid) => orphanedIds.add(pid));
        }
      }

      for (const doc of liveSnap.docs) {
        const pIds = (doc.data().participant_ids as string[] | undefined) ?? [];
        const hasValidParticipant = pIds.some((pid) => existingProfileIds.has(pid));
        if (deletedBattleIds.has(doc.id) || (pIds.length > 0 && !hasValidParticipant)) {
          refsToDelete.push(doc.ref);
          collectionsTouched.add("battle_live_states");
        }
      }

      for (const doc of resultsSnap.docs) {
        const pIds = (doc.data().participant_ids as string[] | undefined) ?? [];
        const hasValidParticipant = pIds.some((pid) => existingProfileIds.has(pid));
        if (deletedBattleIds.has(doc.id) || (pIds.length > 0 && !hasValidParticipant)) {
          refsToDelete.push(doc.ref);
          collectionsTouched.add("battle_results");
          touchedCompetitive = true;
        }
      }

      for (const doc of reportsSnap.docs) {
        const reporterId = doc.data().reporter_id ? String(doc.data().reporter_id) : "";
        const battleId = doc.data().battle_id ? String(doc.data().battle_id) : "";
        if (
          (reporterId && !existingProfileIds.has(reporterId)) ||
          (battleId && deletedBattleIds.has(battleId))
        ) {
          refsToDelete.push(doc.ref);
          collectionsTouched.add("battle_reports");
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Failed scanning battle collections");
    }

    const batchRes = await deleteRefsInBatches(db, refsToDelete);
    errors.push(...batchRes.errors);

    let snapshotDeleted = 0;
    if (touchedCompetitive || batchRes.deleted > 0) {
      snapshotDeleted = await clearLeaderboardSnapshots(db);
      if (snapshotDeleted > 0) collectionsTouched.add("leaderboard_snapshots");
    }

    lastAutoCleanupMs = Date.now();
    const totalDeleted = batchRes.deleted + snapshotDeleted;

    if (totalDeleted > 0) {
      logger.info("Automatically cleared orphaned user data", {
        orphanedUserCount: orphanedIds.size,
        deletedCount: totalDeleted,
        collections: Array.from(collectionsTouched),
      });
    }

    return {
      deletedCount: totalDeleted,
      orphanedUserIds: Array.from(orphanedIds),
      collectionsCleaned: Array.from(collectionsTouched),
      errors,
    };
  };

  inflightCleanup = run().finally(() => {
    inflightCleanup = null;
  });

  return inflightCleanup;
}
