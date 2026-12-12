export type RankingContributionCategory =
  | "daily"
  | "structured_assessment"
  | "quiz_batch";

export type GlobalLeaderboardPeriod = "all_time" | "daily" | "weekly" | "monthly";
export type GlobalLeaderboardScope = "global" | "subject" | "topic";
export type QualifyingAttemptPolicy = "latest" | "best" | "first";

export interface RankingConfiguration {
  dailyWeight: number;
  structuredAssessmentWeight: number;
  quizBatchWeight: number;
  qualifyingAttemptPolicy: QualifyingAttemptPolicy;
  updatedBy: string | null;
  updatedAt: string;
}

export const DEFAULT_RANKING_CONFIGURATION: RankingConfiguration = {
  dailyWeight: 30,
  structuredAssessmentWeight: 30,
  quizBatchWeight: 40,
  qualifyingAttemptPolicy: "latest",
  updatedBy: null,
  updatedAt: new Date(0).toISOString(),
};

export interface RankingContributionRecord {
  id: string;
  student_id: string;
  category: RankingContributionCategory;
  source_id: string;
  group_key: string;
  subject_id: string | null;
  topic_id: string | null;
  normalized_percentage: number;
  period_day: string;
  period_week: string;
  period_month: string;
  status: "ACTIVE" | "REVOKED";
  occurred_at: string;
  created_at: string;
}

export interface UnifiedLeaderboardEntry {
  rank: number;
  studentId: string;
  studentName: string;
  compositeScore: number;
  dailyScore: number;
  structuredAssessmentScore: number;
  quizBatchScore: number;
  contributionsCount: number;
}
