export function calculatePercentage(correctCount: number, totalCount: number): number {
  if (totalCount <= 0) return 0;
  const clampedCorrect = Math.max(0, Math.min(correctCount, totalCount));
  return Math.round((clampedCorrect / totalCount) * 10000) / 100;
}

export interface ScoreSummary {
  answeredCount: number;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  runningPercentage: number;
  finalPercentage: number;
}

export function computeScoreSummary(
  correctCount: number,
  answeredCount: number,
  totalQuestions: number
): ScoreSummary {
  const safeAnswered = Math.max(0, Math.min(answeredCount, totalQuestions));
  const safeCorrect = Math.max(0, Math.min(correctCount, safeAnswered));
  const incorrectCount = safeAnswered - safeCorrect;

  return {
    answeredCount: safeAnswered,
    totalQuestions,
    correctCount: safeCorrect,
    incorrectCount,
    runningPercentage: calculatePercentage(safeCorrect, safeAnswered),
    finalPercentage: calculatePercentage(safeCorrect, totalQuestions),
  };
}
