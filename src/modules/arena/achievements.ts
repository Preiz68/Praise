import { getAdminDb } from "@/lib/firebase/admin";
import { getAcademicLevelsConfig, getAchievementDefinitions } from "@/modules/arena/config";
import { computeAcademicStatusFromCount } from "@/modules/arena/academic-status";
import type { AchievementDefinition, EarnedAchievementDTO } from "@/types/arena";

export interface AchievementCheckContext {
  studentId: string;
  totalWins?: number;
  currentWinStreak?: number;
  battleAccuracy?: number;
  battleAvgResponseMs?: number;
  battleId?: string;
}

/**
 * Evaluates and awards verified server-side achievements idempotently.
 * Returns the codes of newly awarded achievements during this call.
 */
export async function evaluateAndAwardAchievements(
  ctx: AchievementCheckContext
): Promise<string[]> {
  const db = getAdminDb();
  const [definitions, existingSnap, masteriesSnap, progressSnap, levels] = await Promise.all([
    getAchievementDefinitions(),
    db.collection("student_achievements").where("student_id", "==", ctx.studentId).get(),
    db.collection("permanent_topic_masteries").where("student_id", "==", ctx.studentId).get(),
    db.collection("student_topic_progress").where("student_id", "==", ctx.studentId).get(),
    getAcademicLevelsConfig(),
  ]);

  const alreadyEarned = new Set(existingSnap.docs.map((d) => String(d.data().code)));

  // Distinct mastered topics (union of permanent_topic_masteries and best_score >= 90 backfill)
  const masteredTopicToSubject = new Map<string, string>();
  for (const d of masteriesSnap.docs) {
    masteredTopicToSubject.set(String(d.data().topic_id), String(d.data().subject_id ?? ""));
  }
  for (const d of progressSnap.docs) {
    const row = d.data();
    if (Number(row.best_score ?? 0) >= 90 && row.topic_id) {
      masteredTopicToSubject.set(String(row.topic_id), String(row.subject_id ?? ""));
    }
  }

  const distinctMasteredCount = masteredTopicToSubject.size;
  const status = computeAcademicStatusFromCount(distinctMasteredCount, levels);
  const highestConfiguredLevel = Math.max(...levels.map((l) => l.level));

  const perSubjectMastered = new Map<string, number>();
  for (const subjectId of masteredTopicToSubject.values()) {
    if (!subjectId) continue;
    perSubjectMastered.set(subjectId, (perSubjectMastered.get(subjectId) ?? 0) + 1);
  }
  const maxSingleSubjectMastered = Math.max(0, ...Array.from(perSubjectMastered.values()));

  const newlyAwarded: AchievementDefinition[] = [];

  for (const def of definitions) {
    if (!def.isActive || alreadyEarned.has(def.code)) continue;

    let qualified = false;
    if (def.code === "first_victory" && (ctx.totalWins ?? 0) >= def.thresholdValue) {
      qualified = true;
    } else if (def.code === "five_time_champion" && (ctx.totalWins ?? 0) >= def.thresholdValue) {
      qualified = true;
    } else if (def.code === "unbeaten_streak" && (ctx.currentWinStreak ?? 0) >= def.thresholdValue) {
      qualified = true;
    } else if (
      def.code === "precision_master" &&
      ctx.battleAccuracy !== undefined &&
      ctx.battleAccuracy >= def.thresholdValue
    ) {
      qualified = true;
    } else if (
      def.code === "speed_scholar" &&
      ctx.battleAccuracy !== undefined &&
      ctx.battleAvgResponseMs !== undefined &&
      ctx.battleAccuracy >= def.thresholdValue &&
      ctx.battleAvgResponseMs <= (def.secondaryThreshold ?? 12_000)
    ) {
      qualified = true;
    } else if (
      def.category === "subject_mastery" &&
      maxSingleSubjectMastered >= def.thresholdValue
    ) {
      qualified = true;
    } else if (def.code === "rising_star" && status.level >= def.thresholdValue) {
      qualified = true;
    } else if (def.code === "grandmaster_scholar" && status.level >= highestConfiguredLevel) {
      qualified = true;
    }

    if (qualified) {
      newlyAwarded.push(def);
    }
  }

  if (newlyAwarded.length > 0) {
    const now = new Date().toISOString();
    const batch = db.batch();
    for (const def of newlyAwarded) {
      const ref = db.collection("student_achievements").doc(`${ctx.studentId}__${def.code}`);
      batch.set(
        ref,
        {
          student_id: ctx.studentId,
          code: def.code,
          title: def.title,
          description: def.description,
          category: def.category,
          tier: def.tier,
          icon_name: def.iconName,
          source_battle_id: ctx.battleId ?? null,
          earned_at: now,
        },
        { merge: true }
      );
    }
    await batch.commit();
  }

  return newlyAwarded.map((d) => d.code);
}

export async function getStudentEarnedAchievements(
  studentId: string
): Promise<EarnedAchievementDTO[]> {
  const db = getAdminDb();
  const [earnedSnap, defs] = await Promise.all([
    db.collection("student_achievements").where("student_id", "==", studentId).get(),
    getAchievementDefinitions(),
  ]);
  const defMap = new Map(defs.map((d) => [d.code, d]));

  return earnedSnap.docs
    .map((doc) => {
      const d = doc.data();
      const code = String(d.code);
      const def = defMap.get(code);
      return {
        code,
        title: String(def?.title ?? d.title ?? code),
        description: String(def?.description ?? d.description ?? ""),
        category: (def?.category ?? d.category ?? "battle") as EarnedAchievementDTO["category"],
        tier: (def?.tier ?? d.tier ?? "bronze") as EarnedAchievementDTO["tier"],
        iconName: String(def?.iconName ?? d.icon_name ?? "Award"),
        earnedAt: String(d.earned_at ?? ""),
      };
    })
    .sort((a, b) => b.earnedAt.localeCompare(a.earnedAt));
}
