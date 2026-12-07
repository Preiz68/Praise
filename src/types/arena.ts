import type { QuestionDifficulty, SanitizedQuestionDTO } from "@/types/domain";

export interface AcademicLevelTier {
  level: number;
  title: string;
  minTopicsMastered: number;
  maxTopicsMastered: number | null; // null = unbounded (e.g. 200+)
}

export interface AcademicStatusSummary {
  level: number;
  title: string;
  distinctTopicsMastered: number;
  currentTierMin: number;
  nextLevel: AcademicLevelTier | null;
  progressPercentage: number;
  remainingTopicsToNextLevel: number;
}

export type RatingScopeType = "global" | "subject" | "topic";
export type LeaderboardPeriod = "all_time" | "weekly" | "monthly";

export type BattleMode = "direct" | "open_lobby" | "matchmaking";
export type BattleStatus =
  | "pending_invite"
  | "lobby"
  | "countdown"
  | "active"
  | "completed"
  | "declined"
  | "expired_void"
  | "cancelled_by_admin";

export interface ArenaPlatformConfig {
  battlesEnabled: boolean;
  matchmakingEnabled: boolean;
  openLobbiesEnabled: boolean;
  inviteOnly: boolean;
  maxParticipantsLimit: number; // default 8 (supports 2..N battles)
  defaultQuestionCount: number;
  allowedQuestionCounts: number[];
  defaultDurationSeconds: number;
  allowedDurationsSeconds: number[];
  difficultyFilter: "all" | QuestionDifficulty;
  allowAnswerModification: boolean;
  initialRating: number;
  provisionalBattlesCount: number;
  kFactorProvisional: number;
  kFactorStandard: number;
  kFactorVeteran: number;
  maxRatedRematchesPer24h: number;
}

export interface LiveParticipantTelemetry {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
  academicLevel: number;
  academicTitle: string;
  rating: number;
  provisional: boolean;
  isHost: boolean;
  joinedAt: string;
  answeredCount: number;
  finishedAt: string | null;
}

export interface BattleLiveStateDoc {
  battle_id: string;
  mode: BattleMode;
  status: BattleStatus;
  host_id: string;
  subject_id: string;
  subject_title: string;
  topic_id: string;
  topic_title: string;
  question_count: number;
  duration_seconds: number;
  max_participants: number;
  allow_answer_modification: boolean;
  participant_ids: string[];
  invited_ids: string[];
  countdown_starts_at: string | null;
  battle_starts_at: string | null;
  battle_ends_at: string | null;
  participants: Record<string, LiveParticipantTelemetry>;
  updated_at: string;
}

export interface BattleParticipantStanding {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
  academicLevel: number;
  academicTitle: string;
  placement: number; // 1 = Winner (ties share placement 1)
  isWinner: boolean;
  isTiedForFirst: boolean;
  submittedCount: number;
  correctCount: number;
  incorrectCount: number;
  totalQuestions: number;
  accuracyPercentage: number;
  avgResponseTimeMs: number;
  completionTimeMs: number;
  ratingBefore: number;
  ratingAfter: number;
  ratingDelta: number;
  subjectRatingDelta: number;
  topicRatingDelta: number;
  earnedAchievements: string[];
}

export interface BattleResultSummary {
  battleId: string;
  mode: BattleMode;
  status: "completed" | "expired_void" | "cancelled_by_admin";
  subjectId: string;
  subjectTitle: string;
  topicId: string;
  topicTitle: string;
  questionCount: number;
  durationSeconds: number;
  participantCount: number;
  winnerIds: string[];
  isDraw: boolean;
  winReason: "correct_count" | "accuracy" | "speed_tiebreak" | "draw" | "void";
  standings: BattleParticipantStanding[];
  startedAt: string | null;
  finalizedAt: string;
  voidReason?: string | null;
}

export type AchievementTier = "bronze" | "silver" | "gold" | "platinum";
export type AchievementCategory =
  | "battle"
  | "accuracy"
  | "speed"
  | "academic_status"
  | "subject_mastery";

export interface AchievementDefinition {
  code: string;
  title: string;
  description: string;
  category: AchievementCategory;
  tier: AchievementTier;
  iconName: string;
  thresholdValue: number;
  secondaryThreshold?: number;
  subjectSlug?: string | null;
  isActive: boolean;
}

export interface EarnedAchievementDTO {
  code: string;
  title: string;
  description: string;
  category: AchievementCategory;
  tier: AchievementTier;
  iconName: string;
  earnedAt: string;
}

export interface LeaderboardEntryDTO {
  position: number;
  studentId: string;
  displayName: string;
  avatarUrl: string | null;
  academicLevel: number;
  academicTitle: string;
  rating: number;
  provisional: boolean;
  battles: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  ratingDelta?: number;
}

export interface CompetitiveProfileDTO {
  studentId: string;
  displayName: string;
  avatarUrl: string | null;
  academicStatus: AcademicStatusSummary;
  globalRank: number | null;
  globalRating: number;
  globalProvisional: boolean;
  totalBattles: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  currentWinStreak: number;
  bestWinStreak: number;
  avgAccuracy: number;
  avgResponseTimeMs: number;
  subjectRankings: {
    subjectId: string;
    subjectTitle: string;
    rating: number;
    provisional: boolean;
    rank: number | null;
    battles: number;
    winRate: number;
  }[];
  topicRankings: {
    topicId: string;
    topicTitle: string;
    subjectTitle: string;
    rating: number;
    provisional: boolean;
    rank: number | null;
    battles: number;
    avgAccuracy: number;
  }[];
  ratingTrajectory: {
    battleId: string;
    rating: number;
    accuracy: number;
    recordedAt: string;
  }[];
  achievements: EarnedAchievementDTO[];
  nextMilestone: {
    title: string;
    description: string;
    currentValue: number;
    targetValue: number;
  } | null;
  recentBattles: BattleResultSummary[];
}

export interface ActiveBattlePlayPayload {
  serverNow: string;
  liveState: BattleLiveStateDoc;
  questions: SanitizedQuestionDTO[];
  mySubmittedQuestionIds: string[];
  myCorrectCount: number;
  mySubmittedCount: number;
  result: BattleResultSummary | null;
}
