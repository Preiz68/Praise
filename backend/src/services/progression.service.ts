import type { TopicState } from "../types/domain.js";

export const DEFAULT_MASTERY_THRESHOLD = 90;

/**
 * RULE A: Qualification is strictly determined by the LATEST completed attempt.
 * Incomplete attempts never qualify and never override prior completed attempts.
 */
export function isLatestAttemptQualified(
  latestCompletedAttempt: { status: string; score_percentage: number } | null | undefined,
  threshold = DEFAULT_MASTERY_THRESHOLD
): boolean {
  if (!latestCompletedAttempt) return false;
  if (latestCompletedAttempt.status !== "completed") return false;
  return latestCompletedAttempt.score_percentage >= threshold;
}

/**
 * RULE C: Permanent unlock history cannot be revoked by subsequent lower scores.
 * Topic 1 (lowest display order) is available by default; subsequent topics require
 * a row in permanent_topic_unlocks.
 */
export function resolveTopicState(params: {
  isFirstTopicInSubject: boolean;
  hasPermanentUnlock: boolean;
  hasInProgressAttempt: boolean;
  latestCompletedScore: number | null;
  latestQualified: boolean;
}): TopicState {
  const isUnlocked = params.isFirstTopicInSubject || params.hasPermanentUnlock;

  if (!isUnlocked) {
    return "locked";
  }

  if (params.hasInProgressAttempt) {
    return "in_progress";
  }

  if (params.latestCompletedScore === null) {
    return "available";
  }

  return params.latestQualified ? "mastered" : "completed";
}
