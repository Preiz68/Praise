import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import {
  DEFAULT_RANKING_CONFIGURATION,
  type GlobalLeaderboardPeriod,
  type GlobalLeaderboardScope,
  type QualifyingAttemptPolicy,
  type RankingConfiguration,
  type RankingContributionCategory,
  type RankingContributionRecord,
  type UnifiedLeaderboardEntry,
} from "./types";

const CONFIG_DOC_ID = "global_ranking_weights";

export function validateRankingWeights(input: {
  dailyWeight: number;
  structuredAssessmentWeight: number;
  quizBatchWeight: number;
}) {
  const weights = [input.dailyWeight, input.structuredAssessmentWeight, input.quizBatchWeight];
  if (weights.some((w) => !Number.isFinite(w) || w < 0 || w > 100)) {
    throw Errors.validation("Each ranking weight must be between 0 and 100.");
  }
  const sum =
    Math.round(
      (input.dailyWeight + input.structuredAssessmentWeight + input.quizBatchWeight) * 100
    ) / 100;
  if (sum !== 100) {
    throw Errors.validation(`Ranking weights must total 100% (got ${sum}%).`);
  }
}

export async function getRankingConfiguration(): Promise<RankingConfiguration> {
  const db = getAdminDb();
  const snap = await db.collection("ranking_configurations").doc(CONFIG_DOC_ID).get();
  if (!snap.exists) return { ...DEFAULT_RANKING_CONFIGURATION };
  const data = snap.data()!;
  return {
    dailyWeight: Number(data.dailyWeight ?? 30),
    structuredAssessmentWeight: Number(data.structuredAssessmentWeight ?? 30),
    quizBatchWeight: Number(data.quizBatchWeight ?? 40),
    qualifyingAttemptPolicy:
      (data.qualifyingAttemptPolicy as QualifyingAttemptPolicy) ?? "latest",
    updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : null,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
  };
}

export async function updateRankingConfiguration(
  input: {
    dailyWeight: number;
    structuredAssessmentWeight: number;
    quizBatchWeight: number;
    qualifyingAttemptPolicy: QualifyingAttemptPolicy;
  },
  adminId: string
): Promise<RankingConfiguration> {
  validateRankingWeights(input);
  const db = getAdminDb();
  const now = new Date().toISOString();
  const next: RankingConfiguration = {
    dailyWeight: input.dailyWeight,
    structuredAssessmentWeight: input.structuredAssessmentWeight,
    quizBatchWeight: input.quizBatchWeight,
    qualifyingAttemptPolicy: input.qualifyingAttemptPolicy,
    updatedBy: adminId,
    updatedAt: now,
  };

  await db.collection("ranking_configurations").doc(CONFIG_DOC_ID).set(next);
  await db.collection("admin_audit_logs").add({
    admin_id: adminId,
    action: "RANKING_CONFIG_UPDATED",
    config: next,
    created_at: now,
  });

  return next;
}

export function computePeriodBuckets(dateInput: Date | string = new Date()): {
  day: string;
  week: string;
  month: string;
} {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const iso = d.toISOString();
  const day = iso.slice(0, 10);
  const month = iso.slice(0, 7);

  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const week = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

  return { day, week, month };
}

export async function recordRankingContribution(params: {
  studentId: string;
  category: RankingContributionCategory;
  sourceId: string;
  groupKey: string;
  subjectId?: string | null;
  topicId?: string | null;
  normalizedPercentage: number;
  occurredAt?: string;
}): Promise<RankingContributionRecord> {
  const db = getAdminDb();
  const docId = `${params.studentId}__${params.category}__${params.sourceId}`;
  const ref = db.collection("ranking_contributions").doc(docId);

  const occurredAt = params.occurredAt ?? new Date().toISOString();
  const buckets = computePeriodBuckets(occurredAt);
  const clampedPct = Math.min(100, Math.max(0, Math.round(params.normalizedPercentage * 100) / 100));

  const record: RankingContributionRecord = {
    id: docId,
    student_id: params.studentId,
    category: params.category,
    source_id: params.sourceId,
    group_key: params.groupKey,
    subject_id: params.subjectId ?? null,
    topic_id: params.topicId ?? null,
    normalized_percentage: clampedPct,
    period_day: buckets.day,
    period_week: buckets.week,
    period_month: buckets.month,
    status: "ACTIVE",
    occurred_at: occurredAt,
    created_at: new Date().toISOString(),
  };

  // Idempotent upsert by deterministic docId
  await ref.set(record, { merge: true });
  return record;
}

export async function revokeRankingContribution(params: {
  studentId: string;
  category: RankingContributionCategory;
  sourceId: string;
}): Promise<void> {
  const db = getAdminDb();
  const docId = `${params.studentId}__${params.category}__${params.sourceId}`;
  const ref = db.collection("ranking_contributions").doc(docId);
  const snap = await ref.get();
  if (snap.exists) {
    await ref.update({ status: "REVOKED" });
  }
}

function selectQualifyingScore(
  items: readonly RankingContributionRecord[],
  policy: QualifyingAttemptPolicy
): number {
  if (items.length === 0) return 0;
  if (policy === "best") {
    return Math.max(...items.map((i) => i.normalized_percentage));
  }
  const sorted = [...items].sort(
    (a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at)
  );
  if (policy === "first") {
    return sorted[0]!.normalized_percentage;
  }
  return sorted[sorted.length - 1]!.normalized_percentage;
}

function averageByGroup(
  items: readonly RankingContributionRecord[],
  policy: QualifyingAttemptPolicy
): number {
  if (items.length === 0) return 0;
  const byGroup = new Map<string, RankingContributionRecord[]>();
  for (const item of items) {
    const arr = byGroup.get(item.group_key) ?? [];
    arr.push(item);
    byGroup.set(item.group_key, arr);
  }
  const scores = Array.from(byGroup.values()).map((g) => selectQualifyingScore(g, policy));
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100;
}

export async function computeUnifiedLeaderboard(params: {
  period: GlobalLeaderboardPeriod;
  scope: GlobalLeaderboardScope;
  scopeId?: string | null;
  limit?: number;
  now?: Date;
}): Promise<{
  entries: UnifiedLeaderboardEntry[];
  config: RankingConfiguration;
  period: GlobalLeaderboardPeriod;
  scope: GlobalLeaderboardScope;
}> {
  const db = getAdminDb();
  const [config, contribSnap] = await Promise.all([
    getRankingConfiguration(),
    db.collection("ranking_contributions").where("status", "==", "ACTIVE").get(),
  ]);

  const buckets = computePeriodBuckets(params.now ?? new Date());
  const byStudent = new Map<string, RankingContributionRecord[]>();

  for (const doc of contribSnap.docs) {
    const c = doc.data() as RankingContributionRecord;
    if (params.period === "daily" && c.period_day !== buckets.day) continue;
    if (params.period === "weekly" && c.period_week !== buckets.week) continue;
    if (params.period === "monthly" && c.period_month !== buckets.month) continue;
    if (params.scope === "subject" && c.subject_id !== params.scopeId) continue;
    if (params.scope === "topic" && c.topic_id !== params.scopeId) continue;

    const arr = byStudent.get(c.student_id) ?? [];
    arr.push(c);
    byStudent.set(c.student_id, arr);
  }

  const studentIds = Array.from(byStudent.keys());
  const profileMap =
    studentIds.length > 0
      ? await fetchDocsByIds(db.collection("profiles"), studentIds)
      : new Map();

  const rawEntries: Array<Omit<UnifiedLeaderboardEntry, "rank">> = [];

  for (const studentId of studentIds) {
    const profile = profileMap.get(studentId);
    if (profile && profile.is_active === false) continue;

    const list = byStudent.get(studentId) ?? [];
    const dailyScore = averageByGroup(
      list.filter((i) => i.category === "daily"),
      config.qualifyingAttemptPolicy
    );
    const structuredScore = averageByGroup(
      list.filter((i) => i.category === "structured_assessment"),
      config.qualifyingAttemptPolicy
    );
    const quizBatchScore = averageByGroup(
      list.filter((i) => i.category === "quiz_batch"),
      config.qualifyingAttemptPolicy
    );

    const compositeScore =
      Math.round(
        ((dailyScore * config.dailyWeight +
          structuredScore * config.structuredAssessmentWeight +
          quizBatchScore * config.quizBatchWeight) /
          100) *
          100
      ) / 100;

    rawEntries.push({
      studentId,
      studentName: String(profile?.full_name ?? "Student"),
      compositeScore,
      dailyScore,
      structuredAssessmentScore: structuredScore,
      quizBatchScore,
      contributionsCount: list.length,
    });
  }

  // Deterministic tie-breaking: composite -> quizBatch -> structured -> daily -> count -> studentId
  rawEntries.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore;
    if (b.quizBatchScore !== a.quizBatchScore) return b.quizBatchScore - a.quizBatchScore;
    if (b.structuredAssessmentScore !== a.structuredAssessmentScore) {
      return b.structuredAssessmentScore - a.structuredAssessmentScore;
    }
    if (b.dailyScore !== a.dailyScore) return b.dailyScore - a.dailyScore;
    if (b.contributionsCount !== a.contributionsCount) {
      return b.contributionsCount - a.contributionsCount;
    }
    return a.studentId.localeCompare(b.studentId);
  });

  const limit = Math.min(200, Math.max(10, params.limit ?? 50));
  const entries: UnifiedLeaderboardEntry[] = rawEntries.slice(0, limit).map((e, idx) => ({
    ...e,
    rank: idx + 1,
  }));

  return {
    entries,
    config,
    period: params.period,
    scope: params.scope,
  };
}
