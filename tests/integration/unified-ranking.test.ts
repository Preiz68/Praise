import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb = new FakeFirestore();

vi.mock("@/lib/firebase/admin", () => ({
  SESSION_COOKIE_NAME: "__session",
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({}),
}));

import {
  computeUnifiedLeaderboard,
  getRankingConfiguration,
  recordRankingContribution,
  revokeRankingContribution,
  updateRankingConfiguration,
} from "@/modules/ranking/service";

describe("Phase 7: Unified Global Ranking System", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("enforces 100% total on ranking weights and rejects invalid configurations", async () => {
    const def = await getRankingConfiguration();
    expect(def.dailyWeight + def.structuredAssessmentWeight + def.quizBatchWeight).toBe(100);
    expect(def.dailyWeight).toBe(30);
    expect(def.structuredAssessmentWeight).toBe(30);
    expect(def.quizBatchWeight).toBe(40);

    await expect(
      updateRankingConfiguration(
        {
          dailyWeight: 50,
          structuredAssessmentWeight: 50,
          quizBatchWeight: 20,
          qualifyingAttemptPolicy: "latest",
        },
        "admin-1"
      )
    ).rejects.toThrow();

    const updated = await updateRankingConfiguration(
      {
        dailyWeight: 25,
        structuredAssessmentWeight: 35,
        quizBatchWeight: 40,
        qualifyingAttemptPolicy: "best",
      },
      "admin-1"
    );
    expect(updated.structuredAssessmentWeight).toBe(35);
    expect(updated.qualifyingAttemptPolicy).toBe("best");
  });

  it("computes normalized weighted standings, prevents duplicates, excludes revoked, and breaks ties deterministically", async () => {
    const now = new Date().toISOString();
    for (const id of ["stu-1", "stu-2", "stu-3"]) {
      await fakeDb.collection("profiles").doc(id).set({
        email: `${id}@example.com`,
        full_name: `Student ${id}`,
        role: "student",
        is_active: true,
        created_at: now,
        updated_at: now,
      });
    }

    // stu-1: 100% daily (30), 100% structured (30), 100% quiz_batch (40) => 100%
    await recordRankingContribution({
      studentId: "stu-1",
      category: "daily",
      sourceId: "day-1",
      groupKey: "day-1",
      normalizedPercentage: 100,
      occurredAt: now,
    });
    // Duplicate contribution with same sourceId must not inflate count
    await recordRankingContribution({
      studentId: "stu-1",
      category: "daily",
      sourceId: "day-1",
      groupKey: "day-1",
      normalizedPercentage: 100,
      occurredAt: now,
    });
    await recordRankingContribution({
      studentId: "stu-1",
      category: "structured_assessment",
      sourceId: "att-1",
      groupKey: "top-1",
      subjectId: "sub-1",
      topicId: "top-1",
      normalizedPercentage: 100,
      occurredAt: now,
    });
    await recordRankingContribution({
      studentId: "stu-1",
      category: "quiz_batch",
      sourceId: "att-q1",
      groupKey: "batch-1",
      subjectId: "sub-1",
      normalizedPercentage: 100,
      occurredAt: now,
    });

    // stu-2: 100% quiz_batch (40) only => 40% composite (missing categories = 0, not full marks)
    await recordRankingContribution({
      studentId: "stu-2",
      category: "quiz_batch",
      sourceId: "att-q2",
      groupKey: "batch-1",
      subjectId: "sub-1",
      normalizedPercentage: 100,
      occurredAt: now,
    });

    // stu-3: 100% daily (30) + 33.33% structured (~10) => ~40% composite, but lower quizBatchScore than stu-2 -> loses tie-break to stu-2
    await recordRankingContribution({
      studentId: "stu-3",
      category: "daily",
      sourceId: "day-3",
      groupKey: "day-3",
      normalizedPercentage: 100,
      occurredAt: now,
    });
    await recordRankingContribution({
      studentId: "stu-3",
      category: "structured_assessment",
      sourceId: "att-3",
      groupKey: "top-1",
      subjectId: "sub-1",
      topicId: "top-1",
      normalizedPercentage: 33.33,
      occurredAt: now,
    });

    const board = await computeUnifiedLeaderboard({
      period: "all_time",
      scope: "global",
    });

    expect(board.entries).toHaveLength(3);
    expect(board.entries[0]?.studentId).toBe("stu-1");
    expect(board.entries[0]?.compositeScore).toBe(100);
    expect(board.entries[0]?.contributionsCount).toBe(3);

    // stu-2 (quizBatch=100, composite=40) beats stu-3 (quizBatch=0, composite=40)
    expect(board.entries[1]?.studentId).toBe("stu-2");
    expect(board.entries[2]?.studentId).toBe("stu-3");

    // Revoke stu-2's invalidated quiz batch contribution -> stu-2 drops out of active entries
    await revokeRankingContribution({
      studentId: "stu-2",
      category: "quiz_batch",
      sourceId: "att-q2",
    });

    const afterRevoke = await computeUnifiedLeaderboard({
      period: "all_time",
      scope: "global",
    });
    expect(afterRevoke.entries.map((e) => e.studentId)).toEqual(["stu-1", "stu-3"]);
  });
});
