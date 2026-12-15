import type { QuestionDifficulty } from "../types/domain.js";

export type DifficultyTimingsMap = Record<QuestionDifficulty, number>;
export type QuestionTimingSource = "default_difficulty" | "admin_difficulty" | "time_override";

export const DIFFICULTY_LEVELS: readonly QuestionDifficulty[] = [
  "easy",
  "medium",
  "hard",
  "very_hard",
] as const;

export const DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  easy: "EASY",
  medium: "MEDIUM",
  hard: "HARD",
  very_hard: "VERY_HARD",
};

export const DEFAULT_DIFFICULTY_TIMINGS: DifficultyTimingsMap = {
  easy: 30,
  medium: 45,
  hard: 60,
  very_hard: 90,
};

export function normalizeDifficultyValue(raw: string | null | undefined): QuestionDifficulty | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (cleaned === "easy") return "easy";
  if (cleaned === "medium") return "medium";
  if (cleaned === "hard") return "hard";
  if (cleaned === "very_hard" || cleaned === "veryhard") return "very_hard";
  return null;
}

export interface ResolvedQuestionTiming {
  difficulty: QuestionDifficulty;
  defaultDifficultyDurationSeconds: number;
  timeOverrideSeconds: number | null;
  effectiveDurationSeconds: number;
  timingSource: QuestionTimingSource;
}

export function resolveQuestionTiming(params: {
  difficulty: QuestionDifficulty;
  timeOverrideSeconds?: number | null;
  timingsConfig?: DifficultyTimingsMap;
}): ResolvedQuestionTiming {
  const cfg = params.timingsConfig ?? DEFAULT_DIFFICULTY_TIMINGS;
  const configuredForDiff =
    cfg[params.difficulty] ?? DEFAULT_DIFFICULTY_TIMINGS[params.difficulty] ?? 60;
  const standardDefault = DEFAULT_DIFFICULTY_TIMINGS[params.difficulty] ?? 60;

  const override =
    typeof params.timeOverrideSeconds === "number" &&
    Number.isFinite(params.timeOverrideSeconds) &&
    params.timeOverrideSeconds > 0
      ? Math.round(params.timeOverrideSeconds)
      : null;

  const timingSource: QuestionTimingSource = override
    ? "time_override"
    : configuredForDiff !== standardDefault
      ? "admin_difficulty"
      : "default_difficulty";

  return {
    difficulty: params.difficulty,
    defaultDifficultyDurationSeconds: configuredForDiff,
    timeOverrideSeconds: override,
    effectiveDurationSeconds: override ?? configuredForDiff,
    timingSource,
  };
}

export function computeTotalAssessmentSeconds(
  items: readonly { effectiveDurationSeconds: number }[]
): number {
  return items.reduce((sum, item) => sum + Math.max(0, Math.round(item.effectiveDurationSeconds)), 0);
}

export function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} second${secs === 1 ? "" : "s"}`;
  if (secs === 0) return `${mins} minute${mins === 1 ? "" : "s"}`;
  return `${mins} minute${mins === 1 ? "" : "s"} ${secs} second${secs === 1 ? "" : "s"}`;
}
