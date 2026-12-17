import { describe, it, expect } from "vitest";
import { shuffleArray, shuffleMcqOptions } from "@/lib/utils/shuffle";
import { startAssessmentSchema, startPracticeSchema } from "@/lib/validation/schemas";

describe("startAssessmentSchema questionCount limits", () => {
  const topicId = "11111111-1111-4111-8111-111111111111";

  it("accepts omitted questionCount or values between 30 and 100", () => {
    expect(startAssessmentSchema.safeParse({ topicId }).success).toBe(true);
    expect(startAssessmentSchema.safeParse({ topicId, questionCount: 30 }).success).toBe(true);
    expect(startAssessmentSchema.safeParse({ topicId, questionCount: 100 }).success).toBe(true);
  });

  it("rejects questionCount below 30 or above 100", () => {
    expect(startAssessmentSchema.safeParse({ topicId, questionCount: 29 }).success).toBe(false);
    expect(startAssessmentSchema.safeParse({ topicId, questionCount: 101 }).success).toBe(false);
  });
});

describe("startPracticeSchema questionCount limits", () => {
  const validIds = {
    subjectId: "11111111-1111-4111-8111-111111111111",
    topicId: null,
  };

  it("defaults questionCount to 30 and accepts 30..100", () => {
    expect(startPracticeSchema.parse(validIds).questionCount).toBe(30);
    expect(startPracticeSchema.parse({ ...validIds, questionCount: 30 }).questionCount).toBe(30);
    expect(startPracticeSchema.parse({ ...validIds, questionCount: 65 }).questionCount).toBe(65);
    expect(startPracticeSchema.parse({ ...validIds, questionCount: 100 }).questionCount).toBe(100);
  });

  it("rejects questionCount below 30 or above 100", () => {
    expect(startPracticeSchema.safeParse({ ...validIds, questionCount: 29 }).success).toBe(false);
    expect(startPracticeSchema.safeParse({ ...validIds, questionCount: 101 }).success).toBe(false);
  });
});

describe("shuffleArray & shuffleMcqOptions", () => {
  it("preserves all elements without mutating input", () => {
    const original = [1, 2, 3, 4, 5, 6];
    const shuffled = shuffleArray(original, "attempt-1");
    expect(original).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shuffled).toHaveLength(original.length);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
  });

  it("shuffles MCQ options deterministically by seed and relabels A..D", () => {
    const opts = [
      { id: "o1", option_label: "A", option_text: "One", display_order: 1 },
      { id: "o2", option_label: "B", option_text: "Two", display_order: 2 },
      { id: "o3", option_label: "C", option_text: "Three", display_order: 3 },
      { id: "o4", option_label: "D", option_text: "Four", display_order: 4 },
    ];

    const run1 = shuffleMcqOptions(opts, "attempt-2:q1");
    const run1Repeat = shuffleMcqOptions(opts, "attempt-2:q1");
    expect(run1).toEqual(run1Repeat);
    expect(run1.map((o) => o.option_label)).toEqual(["A", "B", "C", "D"]);
    expect(run1.map((o) => o.display_order)).toEqual([1, 2, 3, 4]);
    expect(run1.map((o) => o.id).sort()).toEqual(["o1", "o2", "o3", "o4"]);
  });

  it("keeps sequential labels for 2, 3, and 5 options and preserves option identity", () => {
    const twoOpts = [
      { id: "t1", option_label: "A", option_text: "True", display_order: 1 },
      { id: "t2", option_label: "B", option_text: "False", display_order: 2 },
    ];
    const shuffledTwo = shuffleMcqOptions(twoOpts, "seed-2");
    expect(shuffledTwo.map((o) => o.option_label)).toEqual(["A", "B"]);
    expect(shuffledTwo.find((o) => o.id === "t1")?.option_text).toBe("True");

    const fiveOpts = ["A", "B", "C", "D", "E"].map((lbl, idx) => ({
      id: `opt-${idx + 1}`,
      option_label: lbl,
      option_text: `Choice ${lbl}`,
      display_order: idx + 1,
    }));
    const shuffledFive = shuffleMcqOptions(fiveOpts, "seed-5");
    expect(shuffledFive.map((o) => o.option_label)).toEqual(["A", "B", "C", "D", "E"]);
    expect(shuffledFive.map((o) => o.display_order)).toEqual([1, 2, 3, 4, 5]);
    expect(shuffledFive.find((o) => o.id === "opt-3")?.option_text).toBe("Choice C");
  });
});
