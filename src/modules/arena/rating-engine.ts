import type { ArenaPlatformConfig } from "@/types/arena";
import { DEFAULT_ARENA_CONFIG } from "@/modules/arena/config";

export interface RawBattleParticipantMetrics {
  uid: string;
  submittedCount: number;
  correctCount: number;
  totalQuestions: number;
  totalResponseMs: number;
  completionTimeMs: number; // Elapsed ms from battle_starts_at to final answer (or battle duration if unfinished)
}

export interface RankedParticipantOutcome extends RawBattleParticipantMetrics {
  incorrectCount: number;
  accuracyPercentage: number;
  avgResponseTimeMs: number;
  placement: number; // 1-indexed; tied players share placement
  isWinner: boolean;
  isTiedForFirst: boolean;
}

/**
 * Winner & Placement Determination Hierarchy (Section 3, generalized to 2..N players):
 * 1. Higher number of correct answers.
 * 2. Higher accuracy percentage.
 * 3. Faster completion time (smaller completionTimeMs) as tie-breaker.
 * 4. Identical across all 3 -> tied placement (draw when tied at placement 1).
 *
 * Strictly NEVER awards victory to a faster participant who got fewer questions correct.
 */
export function rankBattleParticipants(
  participants: readonly RawBattleParticipantMetrics[]
): {
  ranked: RankedParticipantOutcome[];
  winnerIds: string[];
  isDraw: boolean;
  winReason: "correct_count" | "accuracy" | "speed_tiebreak" | "draw";
} {
  if (participants.length === 0) {
    return { ranked: [], winnerIds: [], isDraw: true, winReason: "draw" };
  }

  const enriched = participants.map((p) => {
    const safeTotal = Math.max(1, p.totalQuestions);
    const safeCorrect = Math.max(0, Math.min(p.correctCount, safeTotal));
    const safeSubmitted = Math.max(safeCorrect, Math.min(p.submittedCount, safeTotal));
    const incorrectCount = safeSubmitted - safeCorrect;
    const accuracyPercentage = Math.round((safeCorrect / safeTotal) * 10000) / 100;
    const avgResponseTimeMs =
      safeSubmitted > 0 ? Math.round(p.totalResponseMs / safeSubmitted) : 0;

    return {
      ...p,
      correctCount: safeCorrect,
      submittedCount: safeSubmitted,
      incorrectCount,
      accuracyPercentage,
      avgResponseTimeMs,
    };
  });

  const sorted = [...enriched].sort((a, b) => {
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    if (b.accuracyPercentage !== a.accuracyPercentage) {
      return b.accuracyPercentage - a.accuracyPercentage;
    }
    if (a.completionTimeMs !== b.completionTimeMs) {
      return a.completionTimeMs - b.completionTimeMs;
    }
    return a.uid.localeCompare(b.uid);
  });

  const placements: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      placements.push(1);
      continue;
    }
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    const isExactTie =
      curr.correctCount === prev.correctCount &&
      curr.accuracyPercentage === prev.accuracyPercentage &&
      curr.completionTimeMs === prev.completionTimeMs;

    placements.push(isExactTie ? placements[i - 1]! : i + 1);
  }

  const firstPlaceCount = placements.filter((p) => p === 1).length;
  const isDraw = firstPlaceCount > 1;

  let winReason: "correct_count" | "accuracy" | "speed_tiebreak" | "draw" = "draw";
  if (!isDraw && sorted.length >= 2) {
    const first = sorted[0]!;
    const second = sorted[1]!;
    if (first.correctCount > second.correctCount) {
      winReason = "correct_count";
    } else if (first.accuracyPercentage > second.accuracyPercentage) {
      winReason = "accuracy";
    } else {
      winReason = "speed_tiebreak";
    }
  }

  const ranked: RankedParticipantOutcome[] = sorted.map((item, idx) => {
    const placement = placements[idx]!;
    return {
      ...item,
      placement,
      isWinner: placement === 1 && !isDraw,
      isTiedForFirst: placement === 1 && isDraw,
    };
  });

  const winnerIds = ranked.filter((r) => r.placement === 1).map((r) => r.uid);

  return { ranked, winnerIds, isDraw, winReason };
}

export function selectKFactor(
  battlesCompleted: number,
  currentRating: number,
  config: ArenaPlatformConfig = DEFAULT_ARENA_CONFIG
): number {
  if (battlesCompleted < config.provisionalBattlesCount) {
    return config.kFactorProvisional;
  }
  if (battlesCompleted >= 30 && currentRating >= 1800) {
    return config.kFactorVeteran;
  }
  return config.kFactorStandard;
}

export interface MultiplayerEloInput {
  uid: string;
  rating: number;
  battlesCompleted: number;
  placement: number; // smaller = better (1st, 2nd, ...)
}

/**
 * Generalized Multi-Player Elo (2..N participants).
 * Reduces identically to standard 1v1 Elo when N = 2.
 */
export function computeMultiplayerEloDeltas(
  players: readonly MultiplayerEloInput[],
  config: ArenaPlatformConfig = DEFAULT_ARENA_CONFIG,
  dampingFactor = 1
): Map<string, { before: number; after: number; delta: number }> {
  const result = new Map<string, { before: number; after: number; delta: number }>();
  const n = players.length;

  if (n < 2) {
    for (const p of players) {
      result.set(p.uid, { before: p.rating, after: p.rating, delta: 0 });
    }
    return result;
  }

  for (let i = 0; i < n; i++) {
    const me = players[i]!;
    let expectedSum = 0;
    let actualSum = 0;

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const opp = players[j]!;
      const expectedVsOpp = 1 / (1 + Math.pow(10, (opp.rating - me.rating) / 400));
      const actualVsOpp =
        me.placement < opp.placement ? 1 : me.placement === opp.placement ? 0.5 : 0;

      expectedSum += expectedVsOpp;
      actualSum += actualVsOpp;
    }

    const expectedNormalized = expectedSum / (n - 1);
    const actualNormalized = actualSum / (n - 1);
    const k = selectKFactor(me.battlesCompleted, me.rating, config) * dampingFactor;
    const delta = Math.round(k * (actualNormalized - expectedNormalized));
    const after = Math.max(100, me.rating + delta);

    result.set(me.uid, {
      before: me.rating,
      after,
      delta: after - me.rating,
    });
  }

  return result;
}
