import { describe, it, expect } from "vitest";
import { computeScoreSummary } from "@/modules/scoring-engine";
import {
  isLatestAttemptQualified,
  resolveTopicState,
} from "@/modules/progression-engine";
import { sanitizedQuestionOutputSchema } from "@/lib/validation/schemas";

/**
 * Stateful in-memory progression simulator matching PostgreSQL RPC Rules A, B, C, and Practice isolation.
 */
class AccountabilitySimulator {
  permanentUnlocks = new Set<string>();
  latestCompletedAttempt: { status: "completed"; score_percentage: number } | null = null;
  inProgressAttempt: { status: "in_progress"; score_percentage: number; answered: number; total: number } | null = null;
  completedHistory: number[] = [];
  practiceHistory: number[] = [];

  completeStructuredAttempt(topicId: string, nextTopicId: string | null, score: number) {
    this.completedHistory.push(score);
    this.latestCompletedAttempt = { status: "completed", score_percentage: score };
    this.inProgressAttempt = null;

    const qualified = isLatestAttemptQualified(this.latestCompletedAttempt, 90);
    if (qualified && nextTopicId) {
      this.permanentUnlocks.add(nextTopicId);
    }
    return qualified;
  }

  recordIncompleteAttempt(runningScore: number, answered: number, total: number) {
    this.inProgressAttempt = {
      status: "in_progress",
      score_percentage: runningScore,
      answered,
      total,
    };
    // Rule A.6: Incomplete attempts NEVER update latestCompletedAttempt or permanentUnlocks
  }

  completePracticeAttempt(score: number) {
    this.practiceHistory.push(score);
    // Rule Practice Isolation: NEVER alters permanentUnlocks or latestCompletedAttempt
  }
}

describe("Mandatory Assessment & Progression Rules (Cases 1–7)", () => {
  it("calculates real-time running and final scores accurately", () => {
    expect(computeScoreSummary(1, 1, 3).runningPercentage).toBe(100);
    expect(computeScoreSummary(1, 2, 3).runningPercentage).toBe(50);
    expect(computeScoreSummary(2, 3, 3).finalPercentage).toBe(66.67);
  });

  it("Test Case 1: Latest score = 95% -> Next topic unlocked", () => {
    const sim = new AccountabilitySimulator();
    const qualified = sim.completeStructuredAttempt("topic-1", "topic-2", 95);
    expect(qualified).toBe(true);
    expect(sim.permanentUnlocks.has("topic-2")).toBe(true);
  });

  it("Test Case 2: Latest score = 85%, no previous unlock -> Next topic remains locked", () => {
    const sim = new AccountabilitySimulator();
    const qualified = sim.completeStructuredAttempt("topic-1", "topic-2", 85);
    expect(qualified).toBe(false);
    expect(sim.permanentUnlocks.has("topic-2")).toBe(false);
    expect(
      resolveTopicState({
        isFirstTopicInSubject: false,
        hasPermanentUnlock: sim.permanentUnlocks.has("topic-2"),
        hasInProgressAttempt: false,
        latestCompletedScore: null,
        latestQualified: false,
      })
    ).toBe("locked");
  });

  it("Test Case 3: Previous score = 95%, latest score = 80%, no previous unlock -> Next topic remains locked", () => {
    const sim = new AccountabilitySimulator();
    // Suppose Topic 1 had 95% before Topic 2 was added (no prior unlock for topic-2), then latest retake is 80%
    sim.completeStructuredAttempt("topic-1", null, 95);
    const latestQualified = sim.completeStructuredAttempt("topic-1", "topic-2", 80);

    expect(latestQualified).toBe(false);
    expect(sim.permanentUnlocks.has("topic-2")).toBe(false);
    expect(sim.completedHistory).toEqual([95, 80]);
  });

  it("Test Case 4: Previous 95% unlocked Topic 2, latest retake = 70% -> Topic 2 remains permanently accessible", () => {
    const sim = new AccountabilitySimulator();
    expect(sim.completeStructuredAttempt("topic-1", "topic-2", 95)).toBe(true);
    expect(sim.permanentUnlocks.has("topic-2")).toBe(true);

    // Retake Topic 1 with 70%
    const latestQualified = sim.completeStructuredAttempt("topic-1", "topic-2", 70);
    expect(latestQualified).toBe(false);

    // Topic 1 state reflects latest attempt < 90% ('completed'), while Topic 2 remains 'available'
    expect(
      resolveTopicState({
        isFirstTopicInSubject: true,
        hasPermanentUnlock: true,
        hasInProgressAttempt: false,
        latestCompletedScore: 70,
        latestQualified: false,
      })
    ).toBe("completed");

    expect(
      resolveTopicState({
        isFirstTopicInSubject: false,
        hasPermanentUnlock: sim.permanentUnlocks.has("topic-2"),
        hasInProgressAttempt: false,
        latestCompletedScore: null,
        latestQualified: false,
      })
    ).toBe("available");
  });

  it("Test Case 5: Incomplete attempt with running score > 90% -> No progression granted", () => {
    const sim = new AccountabilitySimulator();
    sim.recordIncompleteAttempt(100, 9, 10);

    expect(isLatestAttemptQualified(sim.latestCompletedAttempt, 90)).toBe(false);
    expect(sim.permanentUnlocks.has("topic-2")).toBe(false);
  });

  it("Test Case 6: Practice assessment score = 100% -> No structured topic unlock", () => {
    const sim = new AccountabilitySimulator();
    sim.completePracticeAttempt(100);

    expect(sim.practiceHistory).toEqual([100]);
    expect(sim.permanentUnlocks.size).toBe(0);
    expect(sim.latestCompletedAttempt).toBeNull();
  });

  it("Test Case 7: Sanitized question DTO strips all answer keys and private explanations", () => {
    const rawQuestionWithSecrets = {
      id: "11111111-1111-4111-8111-111111111111",
      question_type: "mcq",
      prompt_markdown: "What is $2 + 2$?",
      difficulty: "easy",
      display_order: 1,
      explanation_private: "Because 2 + 2 = 4",
      accepted_answers: [{ answer_text: "4", correct_option_id: "22222222-2222-4222-8222-222222222222" }],
      options: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          option_label: "A",
          option_text: "4",
          display_order: 1,
          is_correct: true,
        },
      ],
      images: [],
    };

    const sanitized = sanitizedQuestionOutputSchema.parse(rawQuestionWithSecrets);
    const serialized = JSON.stringify(sanitized);

    expect(serialized).not.toContain("explanation_private");
    expect(serialized).not.toContain("accepted_answers");
    expect(serialized).not.toContain("correct_option_id");
    expect(serialized).not.toContain("is_correct");
    expect(serialized).not.toContain("Because 2 + 2 = 4");
  });
});
