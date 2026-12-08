import { getAdminDb } from "@/lib/firebase/admin";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  type DifficultyTimingsMap,
} from "@/lib/timing/difficulty";
import type { QuestionDifficulty } from "@/types/domain";

export * from "@/lib/timing/difficulty";

export async function getDifficultyTimingsConfig(): Promise<DifficultyTimingsMap> {
  try {
    const snap = await getAdminDb().collection("platform_settings").doc("difficulty_timings").get();
    const raw = snap.data()?.value as Partial<Record<QuestionDifficulty, number>> | undefined;
    if (!raw) return { ...DEFAULT_DIFFICULTY_TIMINGS };
    return {
      easy:
        typeof raw.easy === "number" && raw.easy >= 5 && raw.easy <= 3600
          ? raw.easy
          : DEFAULT_DIFFICULTY_TIMINGS.easy,
      medium:
        typeof raw.medium === "number" && raw.medium >= 5 && raw.medium <= 3600
          ? raw.medium
          : DEFAULT_DIFFICULTY_TIMINGS.medium,
      hard:
        typeof raw.hard === "number" && raw.hard >= 5 && raw.hard <= 3600
          ? raw.hard
          : DEFAULT_DIFFICULTY_TIMINGS.hard,
      very_hard:
        typeof raw.very_hard === "number" && raw.very_hard >= 5 && raw.very_hard <= 3600
          ? raw.very_hard
          : DEFAULT_DIFFICULTY_TIMINGS.very_hard,
    };
  } catch {
    return { ...DEFAULT_DIFFICULTY_TIMINGS };
  }
}
