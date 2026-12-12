"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  OfflineAssessmentSnapshotRecord,
  OfflineMediaRecord,
  OfflinePracticeSessionRecord,
  OfflinePreferenceRecord,
  OfflineQuestionRecord,
  OfflineQuestionSetRecord,
  OfflineSubjectRecord,
  OfflineSyncMetaRecord,
  OfflineSyncQueueItem,
  OfflineTopicRecord,
  QuestionSetKind,
} from "@/types/offline";

const DB_NAME = "praevail-offline-db";
const DB_VERSION = 1;

interface PraevailOfflineDB extends DBSchema {
  subjects: {
    key: string;
    value: OfflineSubjectRecord;
    indexes: { by_user: string };
  };
  topics: {
    key: string;
    value: OfflineTopicRecord;
    indexes: { by_user: string; by_user_subject: [string, string] };
  };
  question_sets: {
    key: string;
    value: OfflineQuestionSetRecord;
    indexes: { by_user: string; by_user_subject: [string, string] };
  };
  questions: {
    key: string;
    value: OfflineQuestionRecord;
    indexes: {
      by_user: string;
      by_user_set: [string, QuestionSetKind, string];
      by_user_subject: [string, string];
    };
  };
  media_assets: {
    key: string;
    value: OfflineMediaRecord;
    indexes: { by_user: string; by_user_set: [string, string] };
  };
  practice_sessions: {
    key: string;
    value: OfflinePracticeSessionRecord;
    indexes: { by_user: string; by_user_status: [string, string] };
  };
  sync_queue: {
    key: string;
    value: OfflineSyncQueueItem;
    indexes: { by_user: string; by_user_status: [string, string] };
  };
  offline_assessments: {
    key: string;
    value: OfflineAssessmentSnapshotRecord;
    indexes: { by_user: string; by_user_status: [string, string] };
  };
  sync_meta: {
    key: string;
    value: OfflineSyncMetaRecord;
  };
  preferences: {
    key: string;
    value: OfflinePreferenceRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<PraevailOfflineDB>> | null = null;

export function isIndexedDbAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

export function getOfflineDb(): Promise<IDBPDatabase<PraevailOfflineDB>> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB is not available in this environment."));
  }
  if (!dbPromise) {
    dbPromise = openDB<PraevailOfflineDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("subjects")) {
          const store = db.createObjectStore("subjects", { keyPath: "key" });
          store.createIndex("by_user", "userId");
        }
        if (!db.objectStoreNames.contains("topics")) {
          const store = db.createObjectStore("topics", { keyPath: "key" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_subject", ["userId", "subjectId"]);
        }
        if (!db.objectStoreNames.contains("question_sets")) {
          const store = db.createObjectStore("question_sets", { keyPath: "key" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_subject", ["userId", "subjectId"]);
        }
        if (!db.objectStoreNames.contains("questions")) {
          const store = db.createObjectStore("questions", { keyPath: "key" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_set", ["userId", "kind", "setId"]);
          store.createIndex("by_user_subject", ["userId", "subjectId"]);
        }
        if (!db.objectStoreNames.contains("media_assets")) {
          const store = db.createObjectStore("media_assets", { keyPath: "key" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_set", ["userId", "setId"]);
        }
        if (!db.objectStoreNames.contains("practice_sessions")) {
          const store = db.createObjectStore("practice_sessions", { keyPath: "key" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_status", ["userId", "status"]);
        }
        if (!db.objectStoreNames.contains("sync_queue")) {
          const store = db.createObjectStore("sync_queue", { keyPath: "operationId" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_status", ["userId", "status"]);
        }
        if (!db.objectStoreNames.contains("offline_assessments")) {
          const store = db.createObjectStore("offline_assessments", { keyPath: "key" });
          store.createIndex("by_user", "userId");
          store.createIndex("by_user_status", ["userId", "status"]);
        }
        if (!db.objectStoreNames.contains("sync_meta")) {
          db.createObjectStore("sync_meta", { keyPath: "userId" });
        }
        if (!db.objectStoreNames.contains("preferences")) {
          db.createObjectStore("preferences", { keyPath: "userId" });
        }
      },
      blocked() {
        // Another tab holds an older version open
      },
      terminated() {
        dbPromise = null;
      },
    });
  }
  return dbPromise;
}

export function makeUserKey(userId: string, ...parts: string[]): string {
  return [userId, ...parts].join("::");
}

export async function saveSubjectsAndTopics(
  userId: string,
  subjects: Omit<OfflineSubjectRecord, "key" | "userId">[],
  topics: Omit<OfflineTopicRecord, "key" | "userId">[]
): Promise<void> {
  const db = await getOfflineDb();
  const tx = db.transaction(["subjects", "topics"], "readwrite");
  for (const s of subjects) {
    await tx.objectStore("subjects").put({
      ...s,
      userId,
      key: makeUserKey(userId, s.id),
    });
  }
  for (const t of topics) {
    await tx.objectStore("topics").put({
      ...t,
      userId,
      key: makeUserKey(userId, t.id),
    });
  }
  await tx.done;
}

/**
 * Atomically replaces a question set and its questions in IndexedDB.
 * Old questions in the same set are removed only after the new ones are written
 * inside the same readwrite transaction.
 */
export async function saveQuestionSetBundle(params: {
  userId: string;
  questionSet: Omit<OfflineQuestionSetRecord, "key" | "userId">;
  questions: Omit<OfflineQuestionRecord, "key" | "userId">[];
}): Promise<void> {
  const { userId, questionSet, questions } = params;
  const db = await getOfflineDb();
  const tx = db.transaction(["question_sets", "questions"], "readwrite");
  const qStore = tx.objectStore("questions");
  const existingKeys = await qStore
    .index("by_user_set")
    .getAllKeys([userId, questionSet.kind, questionSet.id]);

  const nextKeys = new Set<string>();
  for (const q of questions) {
    const key = makeUserKey(userId, q.kind, q.id);
    nextKeys.add(key);
    await qStore.put({
      ...q,
      userId,
      key,
    });
  }

  for (const oldKey of existingKeys) {
    if (!nextKeys.has(oldKey)) {
      await qStore.delete(oldKey);
    }
  }

  await tx.objectStore("question_sets").put({
    ...questionSet,
    userId,
    key: makeUserKey(userId, questionSet.kind, questionSet.id),
  });

  await tx.done;
}

export async function markQuestionSetWithdrawn(
  userId: string,
  kind: QuestionSetKind,
  setId: string
): Promise<void> {
  const db = await getOfflineDb();
  const tx = db.transaction(["question_sets", "questions"], "readwrite");
  const setKey = makeUserKey(userId, kind, setId);
  const existing = await tx.objectStore("question_sets").get(setKey);
  if (existing) {
    await tx.objectStore("question_sets").put({
      ...existing,
      isWithdrawn: true,
      syncStatus: "withdrawn",
    });
  }
  const qKeys = await tx
    .objectStore("questions")
    .index("by_user_set")
    .getAllKeys([userId, kind, setId]);
  for (const key of qKeys) {
    const q = await tx.objectStore("questions").get(key);
    if (q) {
      await tx.objectStore("questions").put({ ...q, isWithdrawn: true });
    }
  }
  await tx.done;
}

export async function getUserSubjects(userId: string): Promise<OfflineSubjectRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  const rows = await db.getAllFromIndex("subjects", "by_user", userId);
  return rows.sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getUserTopics(
  userId: string,
  subjectId?: string
): Promise<OfflineTopicRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  const rows = subjectId
    ? await db.getAllFromIndex("topics", "by_user_subject", [userId, subjectId])
    : await db.getAllFromIndex("topics", "by_user", userId);
  return rows.sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getUserQuestionSets(
  userId: string,
  subjectId?: string
): Promise<OfflineQuestionSetRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  return subjectId
    ? db.getAllFromIndex("question_sets", "by_user_subject", [userId, subjectId])
    : db.getAllFromIndex("question_sets", "by_user", userId);
}

export async function getUserQuestionsForSet(
  userId: string,
  kind: QuestionSetKind,
  setId: string
): Promise<OfflineQuestionRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  const rows = await db.getAllFromIndex("questions", "by_user_set", [userId, kind, setId]);
  return rows.filter((q) => !q.isWithdrawn).sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function getUserQuestionsBySubject(
  userId: string,
  subjectId: string
): Promise<OfflineQuestionRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  const rows = await db.getAllFromIndex("questions", "by_user_subject", [userId, subjectId]);
  return rows.filter((q) => !q.isWithdrawn);
}

export async function getUserQuestionsByIds(
  userId: string,
  kind: QuestionSetKind,
  ids: string[]
): Promise<OfflineQuestionRecord[]> {
  if (!isIndexedDbAvailable() || ids.length === 0) return [];
  const db = await getOfflineDb();
  const out: OfflineQuestionRecord[] = [];
  for (const id of ids) {
    const record = await db.get("questions", makeUserKey(userId, kind, id));
    if (record) out.push(record);
  }
  return out;
}

export async function saveMediaAsset(
  userId: string,
  asset: Omit<OfflineMediaRecord, "key" | "userId">
): Promise<void> {
  const db = await getOfflineDb();
  await db.put("media_assets", {
    ...asset,
    userId,
    key: makeUserKey(userId, asset.imageId),
  });
}

export async function getMediaAsset(
  userId: string,
  imageId: string
): Promise<OfflineMediaRecord | undefined> {
  if (!isIndexedDbAvailable()) return undefined;
  const db = await getOfflineDb();
  return db.get("media_assets", makeUserKey(userId, imageId));
}

export async function getUserMediaTotalBytes(userId: string): Promise<number> {
  if (!isIndexedDbAvailable()) return 0;
  const db = await getOfflineDb();
  const all = await db.getAllFromIndex("media_assets", "by_user", userId);
  return all.reduce((sum, item) => sum + item.byteSize, 0);
}

export async function savePracticeSession(
  session: Omit<OfflinePracticeSessionRecord, "key">
): Promise<void> {
  const db = await getOfflineDb();
  await db.put("practice_sessions", {
    ...session,
    key: makeUserKey(session.userId, session.sessionId),
  });
}

export async function getUserPracticeSessions(
  userId: string
): Promise<OfflinePracticeSessionRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  const rows = await db.getAllFromIndex("practice_sessions", "by_user", userId);
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function enqueueSyncOperation(item: OfflineSyncQueueItem): Promise<void> {
  const db = await getOfflineDb();
  await db.put("sync_queue", item);
}

export async function getPendingSyncOperations(userId: string): Promise<OfflineSyncQueueItem[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  const rows = await db.getAllFromIndex("sync_queue", "by_user", userId);
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function deleteSyncOperation(operationId: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete("sync_queue", operationId);
}

export async function saveOfflineAssessmentSnapshot(
  snapshot: Omit<OfflineAssessmentSnapshotRecord, "key">
): Promise<void> {
  const db = await getOfflineDb();
  await db.put("offline_assessments", {
    ...snapshot,
    key: makeUserKey(snapshot.userId, snapshot.attemptId),
  });
}

export async function getOfflineAssessmentSnapshot(
  userId: string,
  attemptId: string
): Promise<OfflineAssessmentSnapshotRecord | undefined> {
  if (!isIndexedDbAvailable()) return undefined;
  const db = await getOfflineDb();
  return db.get("offline_assessments", makeUserKey(userId, attemptId));
}

export async function getUserOfflineAssessments(
  userId: string
): Promise<OfflineAssessmentSnapshotRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getOfflineDb();
  return db.getAllFromIndex("offline_assessments", "by_user", userId);
}

export async function getSyncMeta(userId: string): Promise<OfflineSyncMetaRecord> {
  if (!isIndexedDbAvailable()) {
    return {
      userId,
      lastSyncAt: null,
      lastManifestCheckAt: null,
      lastKnownUpdatesCount: 0,
      dismissedUpdateKey: null,
    };
  }
  const db = await getOfflineDb();
  const existing = await db.get("sync_meta", userId);
  return (
    existing ?? {
      userId,
      lastSyncAt: null,
      lastManifestCheckAt: null,
      lastKnownUpdatesCount: 0,
      dismissedUpdateKey: null,
    }
  );
}

export async function saveSyncMeta(meta: OfflineSyncMetaRecord): Promise<void> {
  const db = await getOfflineDb();
  await db.put("sync_meta", meta);
}

export async function getOfflinePreferences(userId: string): Promise<OfflinePreferenceRecord> {
  if (!isIndexedDbAvailable()) {
    return {
      userId,
      selectedSubjectIds: null,
      autoSyncOnOpen: true,
      downloadImagesOnSync: true,
    };
  }
  const db = await getOfflineDb();
  const existing = await db.get("preferences", userId);
  return (
    existing ?? {
      userId,
      selectedSubjectIds: null,
      autoSyncOnOpen: true,
      downloadImagesOnSync: true,
    }
  );
}

export async function saveOfflinePreferences(prefs: OfflinePreferenceRecord): Promise<void> {
  const db = await getOfflineDb();
  await db.put("preferences", prefs);
}

/**
 * Removes optional cached question sets and media blobs for a user
 * while NEVER deleting pending sync queue items, active practice sessions, or offline assessment snapshots.
 */
export async function clearRemovableQuestionCaches(userId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await getOfflineDb();
  const tx = db.transaction(["question_sets", "questions", "media_assets"], "readwrite");
  const setKeys = await tx.objectStore("question_sets").index("by_user").getAllKeys(userId);
  for (const k of setKeys) await tx.objectStore("question_sets").delete(k);

  const qKeys = await tx.objectStore("questions").index("by_user").getAllKeys(userId);
  for (const k of qKeys) await tx.objectStore("questions").delete(k);

  const mKeys = await tx.objectStore("media_assets").index("by_user").getAllKeys(userId);
  for (const k of mKeys) await tx.objectStore("media_assets").delete(k);

  await tx.done;
}

/**
 * Clears all local records for a specific user (e.g., on explicit logout on shared devices
 * when no pending sync items remain, or full wipe when requested).
 */
export async function clearUserOfflineData(
  userId: string,
  options?: { preservePendingSync?: boolean }
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await getOfflineDb();
  const preservePending = options?.preservePendingSync ?? true;

  const storeNames: Array<
    | "subjects"
    | "topics"
    | "question_sets"
    | "questions"
    | "media_assets"
    | "practice_sessions"
    | "sync_queue"
    | "offline_assessments"
    | "sync_meta"
    | "preferences"
  > = [
    "subjects",
    "topics",
    "question_sets",
    "questions",
    "media_assets",
    "practice_sessions",
    "sync_meta",
    "preferences",
  ];
  if (!preservePending) {
    storeNames.push("sync_queue", "offline_assessments");
  }

  const tx = db.transaction(storeNames, "readwrite");
  for (const name of ["subjects", "topics", "question_sets", "questions", "media_assets"] as const) {
    const keys = await tx.objectStore(name).index("by_user").getAllKeys(userId);
    for (const k of keys) await tx.objectStore(name).delete(k);
  }
  const sessionKeys = await tx.objectStore("practice_sessions").index("by_user").getAllKeys(userId);
  for (const k of sessionKeys) {
    const s = await tx.objectStore("practice_sessions").get(k);
    if (!preservePending || s?.syncStatus === "synced") {
      await tx.objectStore("practice_sessions").delete(k);
    }
  }
  if (!preservePending) {
    const qKeys = await tx.objectStore("sync_queue").index("by_user").getAllKeys(userId);
    for (const k of qKeys) await tx.objectStore("sync_queue").delete(k);
    const aKeys = await tx.objectStore("offline_assessments").index("by_user").getAllKeys(userId);
    for (const k of aKeys) await tx.objectStore("offline_assessments").delete(k);
  }
  await tx.objectStore("sync_meta").delete(userId);
  await tx.objectStore("preferences").delete(userId);
  await tx.done;
}
