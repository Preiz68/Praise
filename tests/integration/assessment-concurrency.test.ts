import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => fakeDb,
  SESSION_COOKIE_NAME: "__session",
  SESSION_MAX_AGE_SECONDS: 432000,
}));

import {
  getStudentCurriculumWithProgress,
  startOrResumeTopicAssessment,
  submitAssessmentAnswer,
} from "@/modules/assessment-engine/service";
import { createStructuredQuestion, fetchSanitizedQuestionsByIds } from "@/modules/question-bank/service";
import { isDomainError } from "@/lib/http/errors";

async function seedCurriculumWithQuestions(questionCount = 5) {
  const now = new Date().toISOString();

  await fakeDb.collection("subjects").doc("subj-math").set({
    title: "Calculus I",
    slug: "calculus-1",
    description: "Limits and derivatives",
    display_order: 1,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("topics").doc("topic-1").set({
    subject_id: "subj-math",
    title: "Limits & Continuity",
    description: "Foundational limits",
    display_order: 1,
    is_published: true,
    mastery_threshold: 90,
    assessment_config: { shuffle_questions: false, allow_retakes: true },
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("topics").doc("topic-2").set({
    subject_id: "subj-math",
    title: "Differentiation Rules",
    description: "Power, product, chain rules",
    display_order: 2,
    is_published: true,
    mastery_threshold: 90,
    assessment_config: { shuffle_questions: false, allow_retakes: true },
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("question_sets").doc("set-topic-1").set({
    topic_id: "topic-1",
    title: "Topic 1 Mastery Set",
    is_published: true,
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("question_sets").doc("set-topic-2").set({
    topic_id: "topic-2",
    title: "Topic 2 Mastery Set",
    is_published: true,
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  const createdQuestionIds: string[] = [];
  for (let i = 0; i < questionCount; i++) {
    const q = await createStructuredQuestion({
      questionSetId: "set-topic-1",
      questionType: "numerical",
      promptMarkdown: `Compute $2 \\times ${i + 1}$`,
      difficulty: "easy",
      displayOrder: i + 1,
      status: "published",
      explanationPrivate: `SECRET_TEACHER_SOLUTION_${i}`,
      numericalAnswer: {
        value: (i + 1) * 2,
        tolerance: 0,
        toleranceType: "absolute",
        unitRequired: false,
      },
    });
    createdQuestionIds.push(q.id);
  }

  await createStructuredQuestion({
    questionSetId: "set-topic-2",
    questionType: "short_answer",
    promptMarkdown: "Derivative of $x^2$?",
    difficulty: "medium",
    displayOrder: 1,
    status: "published",
    explanationPrivate: "PRIVATE_CHAIN_RULE_NOTE",
    shortAnswers: {
      expected: "2x",
      alternatives: ["2*x"],
      caseSensitive: false,
      trimWhitespace: true,
      collapseWhitespace: true,
    },
  });

  return { createdQuestionIds };
}

async function seedStudent(studentId: string) {
  const now = new Date().toISOString();
  await fakeDb.collection("profiles").doc(studentId).set({
    email: `${studentId}@example.com`,
    full_name: `Student ${studentId}`,
    role: "student",
    is_active: true,
    created_at: now,
    updated_at: now,
  });
}

describe("Production Assessment Engine — Concurrency, Security & Mastery Invariants", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("strips all answer keys and private explanations from student DTOs", async () => {
    const { createdQuestionIds } = await seedCurriculumWithQuestions(2);
    const sanitized = await fetchSanitizedQuestionsByIds(createdQuestionIds);

    expect(sanitized).toHaveLength(2);
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain("SECRET_TEACHER_SOLUTION");
    expect(serialized).not.toContain("explanation_private");
    expect(serialized).not.toContain("numeric_value");
    expect(serialized).not.toContain("accepted_answers");
  });

  it("serializes concurrent startOrResumeTopicAssessment calls via per-topic lock", async () => {
    await seedCurriculumWithQuestions(3);
    await seedStudent("student-race");

    // Fire 8 concurrent assessment start calls for the exact same student & topic
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        startOrResumeTopicAssessment("student-race", "topic-1")
      )
    );

    const uniqueAttemptIds = new Set(results.map((r) => r.attemptId));
    expect(uniqueAttemptIds.size).toBe(1);
    expect(results[0]!.attemptNumber).toBe(1);
  });

  it("enforces 90% latest-attempt qualification while keeping earned unlocks permanent", async () => {
    await seedCurriculumWithQuestions(10);
    await seedStudent("student-mastery");

    // Topic 2 must reject direct start before Topic 1 mastery
    await expect(
      startOrResumeTopicAssessment("student-mastery", "topic-2")
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.code === "TOPIC_LOCKED");

    // Attempt #1 on Topic 1: score 9/10 (90%) -> qualifies & permanently unlocks Topic 2
    const attempt1 = await startOrResumeTopicAssessment("student-mastery", "topic-1");
    let finalRes1;
    for (let i = 0; i < attempt1.questions.length; i++) {
      const q = attempt1.questions[i]!;
      const val = i < 9 ? String((i + 1) * 2) : "999999";
      finalRes1 = await submitAssessmentAnswer({
        studentId: "student-mastery",
        attemptId: attempt1.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: val },
        timeSpentSeconds: 5,
      });
    }

    expect(finalRes1?.completed).toBe(true);
    expect(finalRes1?.scorePercentage).toBe(90);
    expect(finalRes1?.isQualified).toBe(true);
    expect(finalRes1?.unlockedNextTopicId).toBe("topic-2");

    // Attempt #2 (Retake) on Topic 1: score 5/10 (50%) -> Topic 1 becomes NOT qualified,
    // while Topic 2 stays PERMANENTLY unlocked!
    const attempt2 = await startOrResumeTopicAssessment("student-mastery", "topic-1");
    expect(attempt2.attemptNumber).toBe(2);

    for (let i = 0; i < attempt2.questions.length; i++) {
      const q = attempt2.questions[i]!;
      const val = i < 5 ? String(q.display_order * 2) : "999999";
      await submitAssessmentAnswer({
        studentId: "student-mastery",
        attemptId: attempt2.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: val },
        timeSpentSeconds: 4,
      });
    }

    const curriculum = await getStudentCurriculumWithProgress("student-mastery");
    const t1 = curriculum[0]!.topics.find((t) => t.id === "topic-1")!;
    const t2 = curriculum[0]!.topics.find((t) => t.id === "topic-2")!;

    expect(t1.bestScore).toBe(90);
    expect(t1.latestScore).toBe(50);
    expect(t1.latestQualified).toBe(false);
    expect(t1.state).toBe("completed");

    expect(t2.permanentlyUnlocked).toBe(true);
    expect(t2.state).toBe("available");

    // Confirm student can still start Topic 2 despite lower retake on Topic 1
    const topic2Session = await startOrResumeTopicAssessment("student-mastery", "topic-2");
    expect(topic2Session.status).toBe("in_progress");
  });

  it("handles 50+ concurrent active students, duplicate retries, and cross-student isolation", async () => {
    await seedCurriculumWithQuestions(5);
    const studentCount = 55;

    await Promise.all(
      Array.from({ length: studentCount }, (_, i) => seedStudent(`stu-${i}`))
    );

    const sessions = await Promise.all(
      Array.from({ length: studentCount }, (_, i) =>
        startOrResumeTopicAssessment(`stu-${i}`, "topic-1")
      )
    );

    // Cross-student tampering must be rejected with ATTEMPT_NOT_FOUND
    await expect(
      submitAssessmentAnswer({
        studentId: "stu-1",
        attemptId: sessions[0]!.attemptId,
        questionId: sessions[0]!.questions[0]!.id,
        answer: { questionType: "numerical", numericValue: "2" },
        timeSpentSeconds: 3,
      })
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.code === "ATTEMPT_NOT_FOUND");

    // Submit all questions concurrently across all 55 students + duplicate retries
    await Promise.all(
      sessions.map(async (sess, sIdx) => {
        for (let qIdx = 0; qIdx < sess.questions.length; qIdx++) {
          const q = sess.questions[qIdx]!;
          const correctVal = String((qIdx + 1) * 2);
          const [first, duplicate] = await Promise.all([
            submitAssessmentAnswer({
              studentId: `stu-${sIdx}`,
              attemptId: sess.attemptId,
              questionId: q.id,
              answer: { questionType: "numerical", numericValue: correctVal },
              timeSpentSeconds: 3,
              idempotencyKey: `idem-${sIdx}-${qIdx}`,
            }),
            submitAssessmentAnswer({
              studentId: `stu-${sIdx}`,
              attemptId: sess.attemptId,
              questionId: q.id,
              answer: { questionType: "numerical", numericValue: correctVal },
              timeSpentSeconds: 3,
              idempotencyKey: `idem-${sIdx}-${qIdx}`,
            }),
          ]);

          // Exactly one records fresh, and the concurrent duplicate hits idempotent guard
          expect([first.alreadyRecorded, duplicate.alreadyRecorded].sort()).toEqual([false, true]);
        }
      })
    );

    const checkStudent = await getStudentCurriculumWithProgress("stu-54");
    expect(checkStudent[0]!.topics[0]!.latestScore).toBe(100);
    expect(checkStudent[0]!.topics[0]!.latestQualified).toBe(true);
    expect(checkStudent[0]!.topics[1]!.permanentlyUnlocked).toBe(true);
  });

  it("allows changing an answer at most twice per question and rejects the third change", async () => {
    await seedCurriculumWithQuestions(3);
    await seedStudent("stu-revise");

    const session = await startOrResumeTopicAssessment("stu-revise", "topic-1");
    const q1 = session.questions[0]!;

    // Initial submission (wrong answer "99"): 0 changes used, 2 remaining
    const initial = await submitAssessmentAnswer({
      studentId: "stu-revise",
      attemptId: session.attemptId,
      questionId: q1.id,
      answer: { questionType: "numerical", numericValue: "99" },
      timeSpentSeconds: 5,
      idempotencyKey: "revise-0",
    });
    expect(initial.alreadyRecorded).toBe(false);
    expect(initial.isCorrect).toBe(false);
    expect(initial.changeCount).toBe(0);
    expect(initial.remainingChanges).toBe(2);
    expect(initial.answeredCount).toBe(1);

    // Identical answer with new key does NOT consume a change
    const unchanged = await submitAssessmentAnswer({
      studentId: "stu-revise",
      attemptId: session.attemptId,
      questionId: q1.id,
      answer: { questionType: "numerical", numericValue: "99" },
      timeSpentSeconds: 2,
      idempotencyKey: "revise-unchanged",
    });
    expect(unchanged.alreadyRecorded).toBe(true);
    expect(unchanged.changeCount).toBe(0);
    expect(unchanged.remainingChanges).toBe(2);

    // 1st change -> correct ("2"): 1 change used, 1 remaining
    const change1 = await submitAssessmentAnswer({
      studentId: "stu-revise",
      attemptId: session.attemptId,
      questionId: q1.id,
      answer: { questionType: "numerical", numericValue: "2" },
      timeSpentSeconds: 4,
      idempotencyKey: "revise-1",
    });
    expect(change1.alreadyRecorded).toBe(false);
    expect(change1.isCorrect).toBe(true);
    expect(change1.correctCount).toBe(1);
    expect(change1.answeredCount).toBe(1);
    expect(change1.changeCount).toBe(1);
    expect(change1.remainingChanges).toBe(1);

    // 2nd change -> wrong ("77"): 2 changes used, 0 remaining
    const change2 = await submitAssessmentAnswer({
      studentId: "stu-revise",
      attemptId: session.attemptId,
      questionId: q1.id,
      answer: { questionType: "numerical", numericValue: "77" },
      timeSpentSeconds: 3,
      idempotencyKey: "revise-2",
    });
    expect(change2.alreadyRecorded).toBe(false);
    expect(change2.isCorrect).toBe(false);
    expect(change2.correctCount).toBe(0);
    expect(change2.answeredCount).toBe(1);
    expect(change2.changeCount).toBe(2);
    expect(change2.remainingChanges).toBe(0);

    // 3rd change -> rejected with MAX_ANSWER_CHANGES_REACHED
    await expect(
      submitAssessmentAnswer({
        studentId: "stu-revise",
        attemptId: session.attemptId,
        questionId: q1.id,
        answer: { questionType: "numerical", numericValue: "2" },
        timeSpentSeconds: 2,
        idempotencyKey: "revise-3",
      })
    ).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "MAX_ANSWER_CHANGES_REACHED"
    );
  });
});
