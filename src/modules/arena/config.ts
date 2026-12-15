import type { AcademicLevelTier, ArenaPlatformConfig } from "@/types/arena";

export const ACADEMIC_LEVEL_TIERS: readonly AcademicLevelTier[] = [
  { level: 1, title: "Apprentice", minTopicsMastered: 0, maxTopicsMastered: 2 },
  { level: 2, title: "Scholar", minTopicsMastered: 3, maxTopicsMastered: 6 },
  { level: 3, title: "Fellow", minTopicsMastered: 7, maxTopicsMastered: 12 },
  { level: 4, title: "Master", minTopicsMastered: 13, maxTopicsMastered: 24 },
  { level: 5, title: "Grandmaster", minTopicsMastered: 25, maxTopicsMastered: null },
];

export const DEFAULT_ACADEMIC_LEVELS = ACADEMIC_LEVEL_TIERS;

export const DEFAULT_ARENA_CONFIG: ArenaPlatformConfig = {
  battlesEnabled: true,
  matchmakingEnabled: true,
  openLobbiesEnabled: true,
  inviteOnly: false,
  maxParticipantsLimit: 8,
  defaultQuestionCount: 10,
  allowedQuestionCounts: [5, 10, 15, 20],
  defaultDurationSeconds: 300,
  allowedDurationsSeconds: [180, 300, 600, 900],
  difficultyFilter: "all",
  allowAnswerModification: false,
  initialRating: 1200,
  provisionalBattlesCount: 5,
  kFactorProvisional: 40,
  kFactorStandard: 24,
  kFactorVeteran: 16,
  maxRatedRematchesPer24h: 3,
};
