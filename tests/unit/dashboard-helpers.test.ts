import { describe, it, expect } from "vitest";
import {
  computeShortTermTrend,
  resolveContinueLearningTarget,
  type DashboardSubjectSummary,
} from "@/components/student/dashboard/dashboard-helpers";
import type { StudentTopicSummary } from "@/types/domain";

function makeTopic(overrides: Partial<StudentTopicSummary>): StudentTopicSummary {
  return {
    id: "t1",
    subjectId: "s1",
    title: "Topic 1",
    description: "",
    displayOrder: 1,
    masteryThreshold: 90,
    state: "available",
    permanentlyUnlocked: true,
    hasActiveQuestionSet: true,
    latestScore: null,
    latestQualified: false,
    bestScore: null,
    averageScore: null,
    completedAttemptsCount: 0,
    totalTimeSeconds: 0,
    ...overrides,
  };
}

describe("resolveContinueLearningTarget", () => {
  it("prioritizes an in_progress topic over available and completed topics", () => {
    const subjects: DashboardSubjectSummary[] = [
      {
        id: "s1",
        title: "Mathematics",
        totalTopics: 3,
        unlockedTopics: 2,
        masteredTopics: 0,
        topics: [
          makeTopic({ id: "t1", title: "Algebra", state: "available" }),
          makeTopic({ id: "t2", title: "Geometry", state: "in_progress", displayOrder: 2 }),
        ],
      },
    ];

    const target = resolveContinueLearningTarget(subjects);
    expect(target?.topicId).toBe("t2");
    expect(target?.actionLabel).toBe("Resume Learning");
  });

  it("prioritizes a completed (<90%) topic over a fresh available topic", () => {
    const subjects: DashboardSubjectSummary[] = [
      {
        id: "s1",
        title: "Physics",
        totalTopics: 2,
        unlockedTopics: 2,
        masteredTopics: 0,
        topics: [
          makeTopic({ id: "t1", title: "Kinematics", state: "available" }),
          makeTopic({
            id: "t2",
            title: "Dynamics",
            state: "completed",
            latestScore: 82,
            displayOrder: 2,
          }),
        ],
      },
    ];

    const target = resolveContinueLearningTarget(subjects);
    expect(target?.topicId).toBe("t2");
    expect(target?.actionLabel).toBe("Retake to Qualify");
    expect(target?.statusLabel).toContain("82%");
  });

  it("ignores locked topics and topics without active question sets", () => {
    const subjects: DashboardSubjectSummary[] = [
      {
        id: "s1",
        title: "Chemistry",
        totalTopics: 2,
        unlockedTopics: 1,
        masteredTopics: 0,
        topics: [
          makeTopic({
            id: "t1",
            title: "Atomic Structure",
            state: "available",
            hasActiveQuestionSet: false,
          }),
          makeTopic({
            id: "t2",
            title: "Bonding",
            state: "locked",
            permanentlyUnlocked: false,
            displayOrder: 2,
          }),
        ],
      },
    ];

    expect(resolveContinueLearningTarget(subjects)).toBeNull();
  });
});

describe("computeShortTermTrend", () => {
  it("returns null values when there are no attempts", () => {
    expect(computeShortTermTrend([])).toEqual({ recentAvg: null, delta: null });
  });

  it("computes recent average without delta when fewer than 4 attempts", () => {
    const res = computeShortTermTrend([
      { scorePercentage: 90 },
      { scorePercentage: 80 },
    ]);
    expect(res).toEqual({ recentAvg: 85, delta: null });
  });

  it("computes positive delta comparing last 3 attempts to prior 3", () => {
    const res = computeShortTermTrend([
      { scorePercentage: 95 },
      { scorePercentage: 90 },
      { scorePercentage: 85 },
      { scorePercentage: 75 },
      { scorePercentage: 70 },
      { scorePercentage: 65 },
    ]);
    expect(res).toEqual({ recentAvg: 90, delta: 20 });
  });
});
