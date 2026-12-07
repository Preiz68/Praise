import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import {
  getAcademicLevelsConfig,
  getAchievementDefinitions,
  getArenaConfig,
} from "@/modules/arena/config";
import { computeAcademicStatusFromCount } from "@/modules/arena/academic-status";
import {
  evaluateAndAwardAchievements,
  getStudentEarnedAchievements,
} from "@/modules/arena/achievements";
import type {
  AcademicStatusSummary,
  BattleResultSummary,
  CompetitiveProfileDTO,
} from "@/types/arena";

export async function getDistinctMasteredTopicIds(studentId: string): Promise<Set<string>> {
  const db = getAdminDb();
  const [masteriesSnap, progressSnap] = await Promise.all([
    db.collection("permanent_topic_masteries").where("student_id", "==", studentId).get(),
    db.collection("student_topic_progress").where("student_id", "==", studentId).get(),
  ]);

  const set = new Set<string>();
  for (const d of masteriesSnap.docs) {
    if (d.data().topic_id) set.add(String(d.data().topic_id));
  }
  for (const d of progressSnap.docs) {
    const row = d.data();
    if (Number(row.best_score ?? 0) >= 90 && row.topic_id) {
      set.add(String(row.topic_id));
    }
  }
  return set;
}

export async function getStudentAcademicStatus(studentId: string): Promise<AcademicStatusSummary> {
  const [masteredSet, levels] = await Promise.all([
    getDistinctMasteredTopicIds(studentId),
    getAcademicLevelsConfig(),
  ]);
  return computeAcademicStatusFromCount(masteredSet.size, levels);
}

/**
 * Builds or loads a student's public-safe Competitive Profile.
 * Strictly omits private assessment logs, email address, and unverified data.
 */
export async function getCompetitiveProfile(studentId: string): Promise<CompetitiveProfileDTO> {
  const db = getAdminDb();
  const [
    profileSnap,
    compProfileSnap,
    arenaConfig,
    academicStatus,
    ratingsSnap,
    allGlobalRatingsSnap,
    historySnap,
    resultsSnap,
  ] = await Promise.all([
    db.collection("profiles").doc(studentId).get(),
    db.collection("competitive_profiles").doc(studentId).get(),
    getArenaConfig(),
    getStudentAcademicStatus(studentId),
    db.collection("competitive_ratings").where("student_id", "==", studentId).get(),
    db.collection("competitive_ratings").where("scope_key", "==", "global__all").get(),
    db.collection("rating_history").where("student_id", "==", studentId).get(),
    db
      .collection("battle_results")
      .where("participant_ids", "array-contains", studentId)
      .get(),
  ]);

  if (!profileSnap.exists || profileSnap.data()?.role !== "student") {
    throw Errors.notFound("Student competitive profile not found");
  }

  const profileData = profileSnap.data()!;
  const compData = compProfileSnap.data() ?? {};

  // Ensure Academic Status milestones are awarded
  await evaluateAndAwardAchievements({
    studentId,
    totalWins: Number(compData.wins ?? 0),
    currentWinStreak: Number(compData.current_win_streak ?? 0),
  });
  const achievements = await getStudentEarnedAchievements(studentId);

  const globalRatingDoc = ratingsSnap.docs.find((d) => d.data().scope_key === "global__all")?.data();
  const globalRating = Number(globalRatingDoc?.rating ?? arenaConfig.initialRating);
  const totalBattles = Number(globalRatingDoc?.battles_count ?? compData.total_battles ?? 0);
  const globalProvisional = totalBattles < arenaConfig.provisionalBattlesCount;
  const wins = Number(globalRatingDoc?.wins ?? compData.wins ?? 0);
  const losses = Number(globalRatingDoc?.losses ?? compData.losses ?? 0);
  const draws = Number(globalRatingDoc?.draws ?? compData.draws ?? 0);
  const winRate = totalBattles > 0 ? Math.round((wins / totalBattles) * 10000) / 100 : 0;

  // Global Rank computation among active students with >= 1 battle (or ranked pool)
  const rankedGlobal = allGlobalRatingsSnap.docs
    .map((d) => ({
      studentId: String(d.data().student_id),
      rating: Number(d.data().rating ?? arenaConfig.initialRating),
      battles: Number(d.data().battles_count ?? 0),
    }))
    .filter((r) => r.battles > 0)
    .sort((a, b) => b.rating - a.rating || b.battles - a.battles);

  const rankIndex = rankedGlobal.findIndex((r) => r.studentId === studentId);
  const globalRank = rankIndex >= 0 ? rankIndex + 1 : null;

  // Subject & Topic ratings
  const subjectDocs = ratingsSnap.docs
    .map((d) => d.data())
    .filter((d) => d.scope_type === "subject");
  const topicDocs = ratingsSnap.docs
    .map((d) => d.data())
    .filter((d) => d.scope_type === "topic");

  const [subjectMap, topicMap, defs] = await Promise.all([
    fetchDocsByIds<{ title: string }>(
      db.collection("subjects"),
      subjectDocs.map((d) => String(d.scope_id))
    ),
    fetchDocsByIds<{ title: string; subject_id: string }>(
      db.collection("topics"),
      topicDocs.map((d) => String(d.scope_id))
    ),
    getAchievementDefinitions(),
  ]);

  const extraSubjectMap = await fetchDocsByIds<{ title: string }>(
    db.collection("subjects"),
    Array.from(topicMap.values()).map((t) => t.subject_id)
  );

  // Compute rank per subject/topic where student has competed
  const subjectRankings = await Promise.all(
    subjectDocs.map(async (sd) => {
      const sid = String(sd.scope_id);
      const scopeSnap = await db
        .collection("competitive_ratings")
        .where("scope_key", "==", `subject__${sid}`)
        .get();
      const sorted = scopeSnap.docs
        .map((x) => ({
          uid: String(x.data().student_id),
          rating: Number(x.data().rating ?? arenaConfig.initialRating),
          battles: Number(x.data().battles_count ?? 0),
        }))
        .filter((x) => x.battles > 0)
        .sort((a, b) => b.rating - a.rating);
      const idx = sorted.findIndex((x) => x.uid === studentId);
      const bCount = Number(sd.battles_count ?? 0);
      return {
        subjectId: sid,
        subjectTitle: subjectMap.get(sid)?.title ?? "Subject",
        rating: Number(sd.rating ?? arenaConfig.initialRating),
        provisional: bCount < arenaConfig.provisionalBattlesCount,
        rank: idx >= 0 ? idx + 1 : null,
        battles: bCount,
        winRate: bCount > 0 ? Math.round((Number(sd.wins ?? 0) / bCount) * 100) : 0,
      };
    })
  );
  subjectRankings.sort((a, b) => b.rating - a.rating);

  const topicRankings = await Promise.all(
    topicDocs.map(async (td) => {
      const tid = String(td.scope_id);
      const tMeta = topicMap.get(tid);
      const scopeSnap = await db
        .collection("competitive_ratings")
        .where("scope_key", "==", `topic__${tid}`)
        .get();
      const sorted = scopeSnap.docs
        .map((x) => ({
          uid: String(x.data().student_id),
          rating: Number(x.data().rating ?? arenaConfig.initialRating),
          battles: Number(x.data().battles_count ?? 0),
        }))
        .filter((x) => x.battles > 0)
        .sort((a, b) => b.rating - a.rating);
      const idx = sorted.findIndex((x) => x.uid === studentId);
      const bCount = Number(td.battles_count ?? 0);
      const avgAcc =
        bCount > 0 ? Math.round((Number(td.accuracy_sum ?? 0) / bCount) * 100) / 100 : 0;
      return {
        topicId: tid,
        topicTitle: tMeta?.title ?? "Topic",
        subjectTitle: tMeta?.subject_id
          ? (extraSubjectMap.get(tMeta.subject_id)?.title ??
            subjectMap.get(tMeta.subject_id)?.title ??
            "")
          : "",
        rating: Number(td.rating ?? arenaConfig.initialRating),
        provisional: bCount < arenaConfig.provisionalBattlesCount,
        rank: idx >= 0 ? idx + 1 : null,
        battles: bCount,
        avgAccuracy: avgAcc,
      };
    })
  );
  topicRankings.sort((a, b) => b.rating - a.rating);

  const ratingTrajectory = historySnap.docs
    .map((d) => {
      const row = d.data();
      return {
        battleId: String(row.battle_id ?? d.id),
        rating: Number(row.global_rating ?? arenaConfig.initialRating),
        accuracy: Number(row.accuracy ?? 0),
        recordedAt: String(row.recorded_at ?? ""),
      };
    })
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    .slice(-25);

  const recentBattles = resultsSnap.docs
    .map((d) => d.data() as BattleResultSummary)
    .sort((a, b) => String(b.finalizedAt ?? "").localeCompare(String(a.finalizedAt ?? "")))
    .slice(0, 10);

  // Sync denormalized public card if needed
  const avgAccuracy =
    totalBattles > 0
      ? Math.round((Number(globalRatingDoc?.accuracy_sum ?? 0) / totalBattles) * 100) / 100
      : 0;
  const avgResponseTimeMs = Number(compData.avg_response_ms ?? 0);

  await db
    .collection("competitive_profiles")
    .doc(studentId)
    .set(
      {
        student_id: studentId,
        display_name: String(profileData.full_name ?? "Student"),
        avatar_url: (profileData.avatar_url as string | null) ?? null,
        academic_level: academicStatus.level,
        academic_title: academicStatus.title,
        distinct_topics_mastered: academicStatus.distinctTopicsMastered,
        global_rating: globalRating,
        global_provisional: globalProvisional,
        total_battles: totalBattles,
        wins,
        losses,
        draws,
        avg_accuracy: avgAccuracy,
        updated_at: new Date().toISOString(),
      },
      { merge: true }
    );

  // Compute next achievable milestone preview
  const earnedCodes = new Set(achievements.map((a) => a.code));
  let nextMilestone: CompetitiveProfileDTO["nextMilestone"] = null;
  if (academicStatus.nextLevel) {
    nextMilestone = {
      title: `${academicStatus.nextLevel.title} (Level ${academicStatus.nextLevel.level})`,
      description: `Master ${academicStatus.remainingTopicsToNextLevel} more distinct topic(s) across your subjects.`,
      currentValue: academicStatus.distinctTopicsMastered,
      targetValue: academicStatus.nextLevel.minTopicsMastered,
    };
  } else {
    const unearnedWinDef = defs.find(
      (d) => d.isActive && d.category === "battle" && !earnedCodes.has(d.code)
    );
    if (unearnedWinDef) {
      nextMilestone = {
        title: unearnedWinDef.title,
        description: unearnedWinDef.description,
        currentValue: wins,
        targetValue: unearnedWinDef.thresholdValue,
      };
    }
  }

  return {
    studentId,
    displayName: String(profileData.full_name ?? "Student"),
    avatarUrl: (profileData.avatar_url as string | null) ?? null,
    academicStatus,
    globalRank,
    globalRating,
    globalProvisional,
    totalBattles,
    wins,
    losses,
    draws,
    winRate,
    currentWinStreak: Number(compData.current_win_streak ?? 0),
    bestWinStreak: Number(compData.best_win_streak ?? 0),
    avgAccuracy,
    avgResponseTimeMs,
    subjectRankings,
    topicRankings,
    ratingTrajectory,
    achievements,
    nextMilestone,
    recentBattles,
  };
}
