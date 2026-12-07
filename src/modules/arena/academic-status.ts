import type { AcademicLevelTier, AcademicStatusSummary } from "@/types/arena";
import { DEFAULT_ACADEMIC_LEVELS } from "@/modules/arena/config";

/**
 * Pure Academic Status calculator based on distinct topics ever mastered.
 * Completely independent from Competitive Rating and latest-attempt retakes.
 */
export function computeAcademicStatusFromCount(
  distinctTopicsMastered: number,
  levels: readonly AcademicLevelTier[] = DEFAULT_ACADEMIC_LEVELS
): AcademicStatusSummary {
  const safeCount = Math.max(0, Math.floor(distinctTopicsMastered));
  const sorted = [...levels].sort((a, b) => a.minTopicsMastered - b.minTopicsMastered);

  let currentTier = sorted[0] ?? DEFAULT_ACADEMIC_LEVELS[0]!;
  let currentIndex = 0;

  for (let i = 0; i < sorted.length; i++) {
    const tier = sorted[i]!;
    if (safeCount >= tier.minTopicsMastered) {
      currentTier = tier;
      currentIndex = i;
    } else {
      break;
    }
  }

  const nextTier = sorted[currentIndex + 1] ?? null;

  if (!nextTier) {
    return {
      level: currentTier.level,
      title: currentTier.title,
      distinctTopicsMastered: safeCount,
      currentTierMin: currentTier.minTopicsMastered,
      nextLevel: null,
      progressPercentage: 100,
      remainingTopicsToNextLevel: 0,
    };
  }

  const span = Math.max(1, nextTier.minTopicsMastered - currentTier.minTopicsMastered);
  const gainedInTier = Math.max(0, safeCount - currentTier.minTopicsMastered);
  const progressPercentage = Math.min(100, Math.round((gainedInTier / span) * 100));
  const remainingTopicsToNextLevel = Math.max(0, nextTier.minTopicsMastered - safeCount);

  return {
    level: currentTier.level,
    title: currentTier.title,
    distinctTopicsMastered: safeCount,
    currentTierMin: currentTier.minTopicsMastered,
    nextLevel: nextTier,
    progressPercentage,
    remainingTopicsToNextLevel,
  };
}
