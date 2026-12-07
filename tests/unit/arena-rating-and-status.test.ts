import { describe, expect, it } from "vitest";
import {
  computeMultiplayerEloDeltas,
  rankBattleParticipants,
  selectKFactor,
} from "@/modules/arena/rating-engine";
import { computeAcademicStatusFromCount } from "@/modules/arena/academic-status";
import { intersectUnlockedTopicSets } from "@/modules/arena/eligibility-service";
import { DEFAULT_ACADEMIC_LEVELS, DEFAULT_ARENA_CONFIG } from "@/modules/arena/config";

describe("Arena Winner Determination & Multi-Player Elo Engine", () => {
  it("prioritizes higher correct count over faster completion speed", () => {
    const res = rankBattleParticipants([
      {
        uid: "fast-inaccurate",
        submittedCount: 10,
        correctCount: 7,
        totalQuestions: 10,
        totalResponseMs: 30_000,
        completionTimeMs: 35_000, // very fast
      },
      {
        uid: "careful-accurate",
        submittedCount: 10,
        correctCount: 9,
        totalQuestions: 10,
        totalResponseMs: 180_000,
        completionTimeMs: 210_000, // slower, more accurate
      },
    ]);

    expect(res.isDraw).toBe(false);
    expect(res.winReason).toBe("correct_count");
    expect(res.winnerIds).toEqual(["careful-accurate"]);
    expect(res.ranked[0]?.uid).toBe("careful-accurate");
    expect(res.ranked[0]?.isWinner).toBe(true);
    expect(res.ranked[1]?.uid).toBe("fast-inaccurate");
    expect(res.ranked[1]?.placement).toBe(2);
  });

  it("uses completion time purely as a tie-breaker when correct answers and accuracy match", () => {
    const res = rankBattleParticipants([
      {
        uid: "student-b",
        submittedCount: 10,
        correctCount: 8,
        totalQuestions: 10,
        totalResponseMs: 120_000,
        completionTimeMs: 130_000,
      },
      {
        uid: "student-a",
        submittedCount: 10,
        correctCount: 8,
        totalQuestions: 10,
        totalResponseMs: 95_000,
        completionTimeMs: 105_000,
      },
    ]);

    expect(res.isDraw).toBe(false);
    expect(res.winReason).toBe("speed_tiebreak");
    expect(res.winnerIds).toEqual(["student-a"]);
  });

  it("records a draw when correct answers, accuracy, and completion time are identical", () => {
    const res = rankBattleParticipants([
      {
        uid: "alpha",
        submittedCount: 5,
        correctCount: 5,
        totalQuestions: 5,
        totalResponseMs: 50_000,
        completionTimeMs: 50_000,
      },
      {
        uid: "bravo",
        submittedCount: 5,
        correctCount: 5,
        totalQuestions: 5,
        totalResponseMs: 50_000,
        completionTimeMs: 50_000,
      },
    ]);

    expect(res.isDraw).toBe(true);
    expect(res.winReason).toBe("draw");
    expect(res.ranked.every((p) => p.placement === 1 && p.isTiedForFirst && !p.isWinner)).toBe(
      true
    );
  });

  it("ranks 4-player multi-participant lobbies accurately with shared placements on ties", () => {
    const res = rankBattleParticipants([
      {
        uid: "p3",
        submittedCount: 10,
        correctCount: 8,
        totalQuestions: 10,
        totalResponseMs: 90_000,
        completionTimeMs: 95_000,
      },
      {
        uid: "p1",
        submittedCount: 10,
        correctCount: 10,
        totalQuestions: 10,
        totalResponseMs: 110_000,
        completionTimeMs: 115_000,
      },
      {
        uid: "p2",
        submittedCount: 10,
        correctCount: 8,
        totalQuestions: 10,
        totalResponseMs: 90_000,
        completionTimeMs: 95_000,
      },
      {
        uid: "p4",
        submittedCount: 10,
        correctCount: 5,
        totalQuestions: 10,
        totalResponseMs: 40_000,
        completionTimeMs: 42_000,
      },
    ]);

    expect(res.ranked.map((r) => ({ uid: r.uid, placement: r.placement }))).toEqual([
      { uid: "p1", placement: 1 },
      { uid: "p2", placement: 2 },
      { uid: "p3", placement: 2 },
      { uid: "p4", placement: 4 },
    ]);
  });

  it("computes provisional, standard, veteran, and damped Multi-Player Elo adjustments", () => {
    expect(selectKFactor(0, 1200)).toBe(DEFAULT_ARENA_CONFIG.kFactorProvisional);
    expect(selectKFactor(10, 1450)).toBe(DEFAULT_ARENA_CONFIG.kFactorStandard);
    expect(selectKFactor(35, 1850)).toBe(DEFAULT_ARENA_CONFIG.kFactorVeteran);

    // 1v1 equal provisional players: winner +20, loser -20
    const duel = computeMultiplayerEloDeltas([
      { uid: "w", rating: 1200, battlesCompleted: 0, placement: 1 },
      { uid: "l", rating: 1200, battlesCompleted: 0, placement: 2 },
    ]);
    expect(duel.get("w")?.delta).toBe(20);
    expect(duel.get("l")?.delta).toBe(-20);

    // 4-player free-for-all equal ratings: 1st > 2nd > 3rd > 4th strictly monotonic
    const ffa = computeMultiplayerEloDeltas([
      { uid: "p1", rating: 1200, battlesCompleted: 6, placement: 1 },
      { uid: "p2", rating: 1200, battlesCompleted: 6, placement: 2 },
      { uid: "p3", rating: 1200, battlesCompleted: 6, placement: 3 },
      { uid: "p4", rating: 1200, battlesCompleted: 6, placement: 4 },
    ]);
    expect(ffa.get("p1")!.delta).toBeGreaterThan(ffa.get("p2")!.delta);
    expect(ffa.get("p2")!.delta).toBeGreaterThan(ffa.get("p3")!.delta);
    expect(ffa.get("p3")!.delta).toBeGreaterThan(ffa.get("p4")!.delta);
    expect(ffa.get("p4")!.delta).toBeLessThan(0);

    // Anti-boosting damping factor = 0 yields 0 delta
    const damped = computeMultiplayerEloDeltas(
      [
        { uid: "w", rating: 1200, battlesCompleted: 2, placement: 1 },
        { uid: "l", rating: 1200, battlesCompleted: 2, placement: 2 },
      ],
      DEFAULT_ARENA_CONFIG,
      0
    );
    expect(damped.get("w")?.delta).toBe(0);
    expect(damped.get("l")?.delta).toBe(0);
  });
});

describe("Academic Status Progression & Multi-Student Topic Intersection", () => {
  it("maps distinct mastered topic counts across all 10 Academic Status tiers", () => {
    const rookie = computeAcademicStatusFromCount(0, DEFAULT_ACADEMIC_LEVELS);
    expect(rookie.level).toBe(1);
    expect(rookie.title).toBe("Rookie");
    expect(rookie.remainingTopicsToNextLevel).toBe(5);

    const learner = computeAcademicStatusFromCount(5, DEFAULT_ACADEMIC_LEVELS);
    expect(learner.level).toBe(2);
    expect(learner.title).toBe("Learner");

    const contender = computeAcademicStatusFromCount(14, DEFAULT_ACADEMIC_LEVELS);
    expect(contender.level).toBe(3);
    expect(contender.title).toBe("Contender");

    const legendary = computeAcademicStatusFromCount(225, DEFAULT_ACADEMIC_LEVELS);
    expect(legendary.level).toBe(10);
    expect(legendary.title).toBe("Legendary Scholar");
    expect(legendary.nextLevel).toBeNull();
    expect(legendary.progressPercentage).toBe(100);
  });

  it("intersects unlocked topics across 2..N participants", () => {
    const s1 = new Set(["t1", "t2", "t3", "t4"]);
    const s2 = new Set(["t1", "t2", "t5"]);
    const s3 = new Set(["t1", "t3", "t5"]);

    expect(intersectUnlockedTopicSets([s1, s2])).toEqual(["t1", "t2"]);
    expect(intersectUnlockedTopicSets([s1, s2, s3])).toEqual(["t1"]);
    expect(intersectUnlockedTopicSets([new Set(["t1"]), new Set(["t9"])])).toEqual([]);
  });
});
