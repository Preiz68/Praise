import { getAdminDb } from "@/lib/firebase/admin";
import type {
  AcademicLevelTier,
  AchievementDefinition,
  ArenaPlatformConfig,
} from "@/types/arena";

export const DEFAULT_ACADEMIC_LEVELS: AcademicLevelTier[] = [
  { level: 1, title: "Rookie", minTopicsMastered: 0, maxTopicsMastered: 4 },
  { level: 2, title: "Learner", minTopicsMastered: 5, maxTopicsMastered: 9 },
  { level: 3, title: "Contender", minTopicsMastered: 10, maxTopicsMastered: 19 },
  { level: 4, title: "Achiever", minTopicsMastered: 20, maxTopicsMastered: 34 },
  { level: 5, title: "Specialist", minTopicsMastered: 35, maxTopicsMastered: 49 },
  { level: 6, title: "Expert", minTopicsMastered: 50, maxTopicsMastered: 74 },
  { level: 7, title: "Elite Scholar", minTopicsMastered: 75, maxTopicsMastered: 99 },
  { level: 8, title: "Master Scholar", minTopicsMastered: 100, maxTopicsMastered: 149 },
  { level: 9, title: "Grandmaster", minTopicsMastered: 150, maxTopicsMastered: 199 },
  { level: 10, title: "Legendary Scholar", minTopicsMastered: 200, maxTopicsMastered: null },
];

export const DEFAULT_ARENA_CONFIG: ArenaPlatformConfig = {
  battlesEnabled: true,
  matchmakingEnabled: true,
  openLobbiesEnabled: true,
  inviteOnly: false,
  maxParticipantsLimit: 8,
  defaultQuestionCount: 10,
  allowedQuestionCounts: [5, 10, 15],
  defaultDurationSeconds: 300,
  allowedDurationsSeconds: [120, 300, 600],
  difficultyFilter: "all",
  allowAnswerModification: false,
  initialRating: 1200,
  provisionalBattlesCount: 5,
  kFactorProvisional: 40,
  kFactorStandard: 24,
  kFactorVeteran: 16,
  maxRatedRematchesPer24h: 5,
};

export const DEFAULT_ACHIEVEMENTS: AchievementDefinition[] = [
  {
    code: "first_victory",
    title: "First Victory",
    description: "Claim 1st place in your first Academic Battle.",
    category: "battle",
    tier: "bronze",
    iconName: "Trophy",
    thresholdValue: 1,
    isActive: true,
  },
  {
    code: "five_time_champion",
    title: "Five-Time Champion",
    description: "Win 5 Academic Battles across any subject.",
    category: "battle",
    tier: "silver",
    iconName: "Medal",
    thresholdValue: 5,
    isActive: true,
  },
  {
    code: "unbeaten_streak",
    title: "Unbeaten",
    description: "Achieve a 3-battle winning streak.",
    category: "battle",
    tier: "gold",
    iconName: "Flame",
    thresholdValue: 3,
    isActive: true,
  },
  {
    code: "precision_master",
    title: "Precision Master",
    description: "Finish a completed battle with 100% accuracy.",
    category: "accuracy",
    tier: "gold",
    iconName: "Target",
    thresholdValue: 100,
    isActive: true,
  },
  {
    code: "speed_scholar",
    title: "Speed Scholar",
    description: "Score at least 90% accuracy while averaging under 12s per question.",
    category: "speed",
    tier: "gold",
    iconName: "Zap",
    thresholdValue: 90,
    secondaryThreshold: 12_000,
    isActive: true,
  },
  {
    code: "subject_specialist",
    title: "Subject Specialist",
    description: "Master at least 5 distinct topics within a single subject.",
    category: "subject_mastery",
    tier: "silver",
    iconName: "BookCheck",
    thresholdValue: 5,
    isActive: true,
  },
  {
    code: "rising_star",
    title: "Rising Star",
    description: "Advance to Academic Status Level 2 or higher.",
    category: "academic_status",
    tier: "bronze",
    iconName: "Sparkles",
    thresholdValue: 2,
    isActive: true,
  },
  {
    code: "grandmaster_scholar",
    title: "Grandmaster",
    description: "Reach the highest configured Academic Status tier.",
    category: "academic_status",
    tier: "platinum",
    iconName: "Crown",
    thresholdValue: 10,
    isActive: true,
  },
];

export async function getArenaConfig(): Promise<ArenaPlatformConfig> {
  const snap = await getAdminDb().collection("platform_settings").doc("arena_config").get();
  if (!snap.exists) return DEFAULT_ARENA_CONFIG;
  return {
    ...DEFAULT_ARENA_CONFIG,
    ...(snap.data()?.value as Partial<ArenaPlatformConfig>),
  };
}

export async function getAcademicLevelsConfig(): Promise<AcademicLevelTier[]> {
  const snap = await getAdminDb().collection("platform_settings").doc("academic_levels").get();
  const custom = snap.data()?.value as AcademicLevelTier[] | undefined;
  if (!Array.isArray(custom) || custom.length === 0) {
    return DEFAULT_ACADEMIC_LEVELS;
  }
  return [...custom].sort((a, b) => a.minTopicsMastered - b.minTopicsMastered);
}

export async function getAchievementDefinitions(): Promise<AchievementDefinition[]> {
  const snap = await getAdminDb().collection("achievement_definitions").get();
  if (snap.empty) {
    return DEFAULT_ACHIEVEMENTS;
  }
  const byCode = new Map(DEFAULT_ACHIEVEMENTS.map((a) => [a.code, a]));
  for (const doc of snap.docs) {
    byCode.set(doc.id, {
      ...(byCode.get(doc.id) ?? ({} as AchievementDefinition)),
      ...(doc.data() as AchievementDefinition),
      code: doc.id,
    });
  }
  return Array.from(byCode.values());
}
