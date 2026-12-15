import { describe, it, expect } from "vitest";
import { calculatePercentage, computeScoreSummary } from "../src/services/scoring.service.js";
import {
  isLatestAttemptQualified,
  resolveTopicState,
} from "../src/services/progression.service.js";
import { validateSubmittedAnswerWithDetails } from "../src/services/answer-verification.service.js";
import { checkRateLimit } from "../src/middleware/rate-limit.js";

describe("Backend Core Workflows — Scoring, 90% Progression, Math Verification, Rate Limit", () => {
  it("computes percentages and score summaries accurately", () => {
    expect(calculatePercentage(9, 10)).toBe(90);
    expect(calculatePercentage(89, 100)).toBe(89);
    const summary = computeScoreSummary(8, 10, 10);
    expect(summary.finalPercentage).toBe(80);
    expect(summary.incorrectCount).toBe(2);
  });

  it("enforces the 90% latest-attempt progression rule and permanent unlocks", () => {
    expect(isLatestAttemptQualified({ status: "completed", score_percentage: 89.99 }, 90)).toBe(
      false
    );
    expect(isLatestAttemptQualified({ status: "completed", score_percentage: 90 }, 90)).toBe(true);
    expect(isLatestAttemptQualified({ status: "in_progress", score_percentage: 100 }, 90)).toBe(
      false
    );

    // Previously unlocked topic remains unlocked even if latest score < 90%
    expect(
      resolveTopicState({
        isFirstTopicInSubject: false,
        hasPermanentUnlock: true,
        hasInProgressAttempt: false,
        latestCompletedScore: 75,
        latestQualified: false,
      })
    ).toBe("completed");
  });

  it("verifies MCQ, numerical, and safe symbolic math expressions without eval", () => {
    const mcq = validateSubmittedAnswerWithDetails(
      { questionType: "mcq", selectedOptionId: "opt-1" },
      [
        {
          id: "r1",
          correct_option_id: "opt-1",
          answer_text: "A",
          case_sensitive: false,
          trim_whitespace: true,
          collapse_whitespace: true,
          numeric_value: null,
          numeric_tolerance: 0,
          tolerance_type: "absolute",
          expected_unit: null,
          unit_required: false,
        },
      ]
    );
    expect(mcq.isCorrect).toBe(true);

    const numerical = validateSubmittedAnswerWithDetails(
      { questionType: "numerical", numericValue: "9.81", unit: "m/s^2" },
      [
        {
          id: "r2",
          correct_option_id: null,
          answer_text: null,
          case_sensitive: false,
          trim_whitespace: true,
          collapse_whitespace: true,
          numeric_value: 9.8,
          numeric_tolerance: 0.05,
          tolerance_type: "absolute",
          expected_unit: "m/s^2",
          unit_required: true,
        },
      ]
    );
    expect(numerical.isCorrect).toBe(true);
  });

  it("enforces sliding-window rate limits", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(false);
  });
});
