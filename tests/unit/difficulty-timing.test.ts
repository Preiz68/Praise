import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => fakeDb,
  SESSION_COOKIE_NAME: "__session",
  SESSION_MAX_AGE_SECONDS: 432000,
}));

import {
  computeTotalAssessmentSeconds,
  DEFAULT_DIFFICULTY_TIMINGS,
  formatDurationHuman,
  resolveQuestionTiming,
} from "@/lib/timing/difficulty";
import { parseBulkQuestions } from "@/modules/question-bank/bulk-parser";
import { createStructuredQuestion } from "@/modules/question-bank/service";
import {
  expireAssessmentAttempt,
  startOrResumeTopicAssessment,
} from "@/modules/assessment-engine/service";

describe("Difficulty-Based Question Timing Engine (Unit)", () => {
  it("assigns 30s, 45s, 60s, and 90s for EASY, MEDIUM, HARD, and VERY_HARD", () => {
    expect(resolveQuestionTiming({ difficulty: "easy" }).effectiveDurationSeconds).toBe(30);
    expect(resolveQuestionTiming({ difficulty: "medium" }).effectiveDurationSeconds).toBe(45);
    expect(resolveQuestionTiming({ difficulty: "hard" }).effectiveDurationSeconds).toBe(60);
    expect(resolveQuestionTiming({ difficulty: "very_hard" }).effectiveDurationSeconds).toBe(90);
  });

  it("applies a 75s override without altering question difficulty", () => {
    const resolved = resolveQuestionTiming({
      difficulty: "hard",
      timeOverrideSeconds: 75,
    });
    expect(resolved.difficulty).toBe("hard");
    expect(resolved.defaultDifficultyDurationSeconds).toBe(60);
    expect(resolved.timeOverrideSeconds).toBe(75);
    expect(resolved.effectiveDurationSeconds).toBe(75);
    expect(resolved.timingSource).toBe("time_override");
  });

  it("calculates total assessment time and formats 255s as '4 minutes 15 seconds'", () => {
    const items = [
      resolveQuestionTiming({ difficulty: "easy" }),
      resolveQuestionTiming({ difficulty: "medium" }),
      resolveQuestionTiming({ difficulty: "hard" }),
      resolveQuestionTiming({ difficulty: "very_hard" }),
      resolveQuestionTiming({ difficulty: "easy" }),
    ];
    const total = computeTotalAssessmentSeconds(items);
    expect(total).toBe(255);
    expect(formatDurationHuman(total)).toBe("4 minutes 15 seconds");
  });

  it("parses DIFFICULTY, MODE, CORRECT, --- separators, and TIME_OVERRIDE in bulk import", () => {
    const raw = `
TYPE: MCQ
MODE: SINGLE
DIFFICULTY: EASY
QUESTION: What is 2^3?

A. 4
B. 6
C. 8
D. 9

CORRECT: C
MARKS: 2

---

TYPE: SHORT_ANSWER
DIFFICULTY: VERY_HARD
QUESTION: Solve 3^(x+1) = 81.

ANSWER: 3
MARKS: 2

---

TYPE: MCQ
DIFFICULTY: HARD
TIME_OVERRIDE: 75s
QUESTION: Example timed question.

A. Yes
B. No

CORRECT: A
`;

    const res = parseBulkQuestions(raw);
    expect(res.questions).toHaveLength(3);

    const [q1, q2, q3] = res.questions;
    expect(q1?.difficulty).toBe("easy");
    expect(q1?.effectiveDurationSeconds).toBe(30);
    expect(q1?.timingSource).toBe("default_difficulty");
    expect(q1?.options.find((o) => o.isCorrect)?.label).toBe("C");

    expect(q2?.difficulty).toBe("very_hard");
    expect(q2?.effectiveDurationSeconds).toBe(90);
    expect(q2?.shortAnswers.expected).toBe("3");

    expect(q3?.difficulty).toBe("hard");
    expect(q3?.timeOverrideSeconds).toBe(75);
    expect(q3?.effectiveDurationSeconds).toBe(75);
    expect(q3?.timingSource).toBe("time_override");

    expect(res.summary.totalAllocatedSeconds).toBe(30 + 90 + 75);
    expect(res.summary.missingDifficultyCount).toBe(0);
  });

  it("detects and flags missing DIFFICULTY unless explicitly configured to apply a fallback", () => {
    const raw = `
1. What is 5 + 5?
A. 8
B. 10
ANSWER: B
`;

    const strictRes = parseBulkQuestions(raw);
    expect(strictRes.questions[0]?.missingDifficulty).toBe(true);
    expect(strictRes.questions[0]?.needsReview).toBe(true);
    expect(
      strictRes.questions[0]?.reviewReasons.some((r) => r.includes("Missing DIFFICULTY"))
    ).toBe(true);
    expect(strictRes.summary.missingDifficultyCount).toBe(1);

    const fallbackRes = parseBulkQuestions(raw, {
      applyDefaultDifficultyWhenMissing: true,
      defaultDifficulty: "hard",
    });
    expect(fallbackRes.questions[0]?.missingDifficulty).toBe(false);
    expect(fallbackRes.questions[0]?.difficulty).toBe("hard");
    expect(fallbackRes.questions[0]?.effectiveDurationSeconds).toBe(60);
  });
});

describe("Difficulty Timing Snapshot Isolation & Deadline Expiration (Integration)", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("snapshots timing on attempt creation, isolates active attempts from setting changes, and applies updates to future attempts", async () => {
    const now = new Date().toISOString();

    await fakeDb.collection("profiles").doc("stu-1").set({
      full_name: "Student One",
      role: "student",
      is_active: true,
      created_at: now,
    });
    await fakeDb.collection("profiles").doc("stu-2").set({
      full_name: "Student Two",
      role: "student",
      is_active: true,
      created_at: now,
    });
    await fakeDb.collection("subjects").doc("subj-1").set({
      title: "Mathematics",
      slug: "math",
      display_order: 1,
      is_published: true,
      created_at: now,
    });
    await fakeDb.collection("topics").doc("topic-1").set({
      subject_id: "subj-1",
      title: "Exponents",
      display_order: 1,
      is_published: true,
      mastery_threshold: 90,
      assessment_config: { shuffle_questions: false, allow_retakes: true },
      created_at: now,
    });
    await fakeDb.collection("question_sets").doc("set-1").set({
      topic_id: "topic-1",
      title: "Set 1",
      is_published: true,
      is_active: true,
      created_at: now,
      updated_at: now,
    });

    await createStructuredQuestion({
      questionSetId: "set-1",
      questionType: "numerical",
      promptMarkdown: "Compute 2^3",
      difficulty: "easy",
      marks: 1,
      displayOrder: 1,
      status: "published",
      numericalAnswer: { value: 8, tolerance: 0, toleranceType: "absolute", unitRequired: false },
    });
    await createStructuredQuestion({
      questionSetId: "set-1",
      questionType: "numerical",
      promptMarkdown: "Solve 3^(x+1)=81",
      difficulty: "very_hard",
      marks: 1,
      displayOrder: 2,
      status: "published",
      numericalAnswer: { value: 3, tolerance: 0, toleranceType: "absolute", unitRequired: false },
    });

    // Attempt 1 for stu-1 uses default timings: 30s + 90s = 120s
    const stu1Attempt = await startOrResumeTopicAssessment("stu-1", "topic-1");
    expect(stu1Attempt.totalAllocatedSeconds).toBe(120);
    expect(stu1Attempt.questions[0]?.allocated_seconds).toBe(30);
    expect(stu1Attempt.questions[1]?.allocated_seconds).toBe(90);

    // Admin updates difficulty timings: easy=20s, very_hard=120s
    await fakeDb.collection("platform_settings").doc("difficulty_timings").set({
      value: {
        ...DEFAULT_DIFFICULTY_TIMINGS,
        easy: 20,
        very_hard: 120,
      },
      updated_at: new Date().toISOString(),
    });

    // Resuming stu-1's existing active attempt MUST keep original 120s snapshot!
    const stu1Resumed = await startOrResumeTopicAssessment("stu-1", "topic-1");
    expect(stu1Resumed.resumed).toBe(true);
    expect(stu1Resumed.totalAllocatedSeconds).toBe(120);
    expect(stu1Resumed.questions[0]?.allocated_seconds).toBe(30);
    expect(stu1Resumed.questions[1]?.allocated_seconds).toBe(90);

    // Future attempt for stu-2 picks up updated timings: 20s + 120s = 140s
    const stu2Attempt = await startOrResumeTopicAssessment("stu-2", "topic-1");
    expect(stu2Attempt.resumed).toBe(false);
    expect(stu2Attempt.totalAllocatedSeconds).toBe(140);
    expect(stu2Attempt.questions[0]?.allocated_seconds).toBe(20);
    expect(stu2Attempt.questions[1]?.allocated_seconds).toBe(120);

    // Expiring stu-1's attempt when deadline passes finalizes cleanly
    await fakeDb
      .collection("assessment_attempts")
      .doc(stu1Attempt.attemptId)
      .update({ deadline_at: new Date(Date.now() - 5_000).toISOString() });

    const expiredRes = await expireAssessmentAttempt("stu-1", stu1Attempt.attemptId);
    expect(expiredRes.completed).toBe(true);
    expect(expiredRes.attemptStatus).toBe("completed");
  });
});
