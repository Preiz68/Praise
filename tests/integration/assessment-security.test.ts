import { describe, it, expect, beforeEach, vi } from "vitest";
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
  terminateAssessmentAttempt,
} from "@/modules/assessment-engine/service";
import { createStructuredQuestion } from "@/modules/question-bank/service";
import { isDomainError } from "@/lib/http/errors";

async function seedTwoTopics() {
  const db = fakeDb;
  const now = new Date().toISOString();

  await db.collection("subjects").doc("sub-sec").set({
    title: "Mathematics",
    slug: "math-sec",
    display_order: 1,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await db.collection("topics").doc("topic-sec-1").set({
    subject_id: "sub-sec",
    title: "Algebra",
    display_order: 1,
    mastery_threshold: 90,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await db.collection("topics").doc("topic-sec-2").set({
    subject_id: "sub-sec",
    title: "Geometry",
    display_order: 2,
    mastery_threshold: 90,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await db.collection("question_sets").doc("set-sec-1").set({
    topic_id: "topic-sec-1",
    title: "Set 1",
    is_active: true,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await db.collection("question_sets").doc("set-sec-2").set({
    topic_id: "topic-sec-2",
    title: "Set 2",
    is_active: true,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  for (let i = 0; i < 4; i++) {
    await createStructuredQuestion({
      questionSetId: "set-sec-1",
      questionType: "numerical",
      promptMarkdown: `Compute $1 + ${i}$`,
      difficulty: "easy",
      displayOrder: i + 1,
      status: "published",
      numericalAnswer: {
        value: i + 1,
        tolerance: 0,
        toleranceType: "absolute",
        unitRequired: false,
      },
    });
  }

  await createStructuredQuestion({
    questionSetId: "set-sec-2",
    questionType: "numerical",
    promptMarkdown: "Compute $2 + 2$",
    difficulty: "easy",
    displayOrder: 1,
    status: "published",
    numericalAnswer: {
      value: 4,
      tolerance: 0,
      toleranceType: "absolute",
      unitRequired: false,
    },
  });
}

async function seedStudent(id: string) {
  const db = fakeDb;
  const now = new Date().toISOString();
  await db.collection("profiles").doc(id).set({
    email: `${id}@example.com`,
    full_name: "Test Student",
    role: "student",
    is_active: true,
    created_at: now,
    updated_at: now,
  });
}

describe("Assessment Security, Session Locking & Strict Termination", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("preserves active attempt, countdown, and answers across legitimate refresh with matching sessionId", async () => {
    await seedTwoTopics();
    await seedStudent("stu-refresh");

    const started = await startOrResumeTopicAssessment("stu-refresh", "topic-sec-1");
    expect(started.sessionId).toBeTruthy();
    expect(started.deadlineAt).toBeTruthy();

    const firstQ = started.questions[0]!;
    await submitAssessmentAnswer({
      studentId: "stu-refresh",
      attemptId: started.attemptId,
      questionId: firstQ.id,
      answer: { questionType: "numerical", numericValue: String(firstQ.display_order) },
      timeSpentSeconds: 4,
      sessionId: started.sessionId,
    });

    // Simulate legitimate page refresh resuming with the same sessionId
    const resumed = await startOrResumeTopicAssessment(
      "stu-refresh",
      "topic-sec-1",
      undefined,
      started.sessionId
    );
    expect(resumed.resumed).toBe(true);
    expect(resumed.attemptId).toBe(started.attemptId);
    expect(resumed.deadlineAt).toBe(started.deadlineAt);
    expect(resumed.answeredCount).toBe(1);
    expect(resumed.responses).toHaveLength(1);
  });

  it("blocks concurrent assessment on another topic and rejects mismatched sessionId", async () => {
    await seedTwoTopics();
    await seedStudent("stu-lock");
    const db = fakeDb;

    const started = await startOrResumeTopicAssessment("stu-lock", "topic-sec-1");
    // Unlock topic-sec-2 manually to test cross-topic global session lock
    await db.collection("permanent_topic_unlocks").doc("stu-lock__topic-sec-2").set({
      student_id: "stu-lock",
      subject_id: "sub-sec",
      topic_id: "topic-sec-2",
      unlocked_at: new Date().toISOString(),
    });

    await expect(startOrResumeTopicAssessment("stu-lock", "topic-sec-2")).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "ACTIVE_ASSESSMENT_SESSION_EXISTS"
    );

    const firstQ = started.questions[0]!;
    await expect(
      submitAssessmentAnswer({
        studentId: "stu-lock",
        attemptId: started.attemptId,
        questionId: firstQ.id,
        answer: { questionType: "numerical", numericValue: String(firstQ.display_order) },
        timeSpentSeconds: 3,
        sessionId: "00000000-0000-4000-8000-000000000000",
      })
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.code === "SESSION_CONFLICT");
  });

  it("atomically terminates on APP_OR_TAB_EXIT, rejects delayed submissions, and excludes from history/mastery", async () => {
    await seedTwoTopics();
    await seedStudent("stu-term");
    const db = fakeDb;

    const started = await startOrResumeTopicAssessment("stu-term", "topic-sec-1");
    const firstQ = started.questions[0]!;
    await submitAssessmentAnswer({
      studentId: "stu-term",
      attemptId: started.attemptId,
      questionId: firstQ.id,
      answer: { questionType: "numerical", numericValue: String(firstQ.display_order) },
      timeSpentSeconds: 5,
      sessionId: started.sessionId,
    });

    const term1 = await terminateAssessmentAttempt(
      "stu-term",
      started.attemptId,
      "APP_OR_TAB_EXIT",
      started.sessionId
    );
    expect(term1.terminated).toBe(true);
    expect(term1.alreadyTerminal).toBe(false);

    // Duplicate termination is idempotent
    const term2 = await terminateAssessmentAttempt(
      "stu-term",
      started.attemptId,
      "APP_OR_TAB_EXIT",
      started.sessionId
    );
    expect(term2.alreadyTerminal).toBe(true);

    // Delayed answer submission cannot modify terminated attempt
    const secondQ = started.questions[1]!;
    await expect(
      submitAssessmentAnswer({
        studentId: "stu-term",
        attemptId: started.attemptId,
        questionId: secondQ.id,
        answer: { questionType: "numerical", numericValue: String(secondQ.display_order) },
        timeSpentSeconds: 5,
        sessionId: started.sessionId,
      })
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.code === "ATTEMPT_NOT_IN_PROGRESS");

    // Terminated attempt must not count toward completed attempts or topic mastery
    const curriculum = await getStudentCurriculumWithProgress("stu-term");
    const t1 = curriculum[0]!.topics.find((t) => t.id === "topic-sec-1")!;
    expect(t1.completedAttemptsCount).toBe(0);
    expect(t1.latestQualified).toBe(false);

    // Integrity events recorded
    const eventsSnap = await db.collection("assessment_integrity_events").get();
    const types = eventsSnap.docs.map((d) => d.data()?.event_type as string);
    expect(types).toContain("ASSESSMENT_STARTED");
    expect(types).toContain("APP_OR_TAB_EXIT");
    expect(types).toContain("ASSESSMENT_TERMINATED");
  });

  it("recovers cleanly when starting an assessment after an expired heartbeat lease", async () => {
    await seedTwoTopics();
    await seedStudent("stu-expired");
    const db = fakeDb;

    const first = await startOrResumeTopicAssessment("stu-expired", "topic-sec-1");
    expect(first.resumed).toBe(false);

    // Simulate stale heartbeat older than default 120s lease
    const staleIso = new Date(Date.now() - 180_000).toISOString();
    await db.collection("assessment_attempts").doc(first.attemptId).update({
      last_heartbeat_at: staleIso,
    });

    const restarted = await startOrResumeTopicAssessment("stu-expired", "topic-sec-1");
    expect(restarted.resumed).toBe(false);
    expect(restarted.attemptId).not.toBe(first.attemptId);

    const oldAttempt = await db.collection("assessment_attempts").doc(first.attemptId).get();
    expect(oldAttempt.data()?.status).toBe("abandoned");
    expect(oldAttempt.data()?.termination_reason).toBe("HEARTBEAT_EXPIRED");
  });
});
