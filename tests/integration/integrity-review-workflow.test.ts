import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb = new FakeFirestore();

vi.mock("@/lib/firebase/admin", () => ({
  SESSION_COOKIE_NAME: "__session",
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({}),
}));

import { createStructuredQuestion } from "@/modules/question-bank/service";
import {
  startOrResumeTopicAssessment,
  submitAssessmentAnswer,
} from "@/modules/assessment-engine/service";
import { recordIntegrityEvent } from "@/modules/assessment-security/integrity-log";
import { resolveIntegrityReview } from "@/modules/assessment-security/review-service";

async function seedTwoTopics() {
  const now = new Date().toISOString();
  await fakeDb.collection("profiles").doc("stu-1").set({
    email: "stu1@example.com",
    full_name: "Ada Student",
    role: "student",
    is_active: true,
    created_at: now,
    updated_at: now,
  });
  await fakeDb.collection("subjects").doc("sub-1").set({
    title: "Chemistry",
    slug: "chemistry",
    display_order: 1,
    is_published: true,
    created_at: now,
    updated_at: now,
  });
  await fakeDb.collection("topics").doc("top-1").set({
    subject_id: "sub-1",
    title: "Atomic Structure",
    display_order: 1,
    is_published: true,
    mastery_threshold: 90,
    created_at: now,
    updated_at: now,
  });
  await fakeDb.collection("topics").doc("top-2").set({
    subject_id: "sub-1",
    title: "Chemical Bonding",
    display_order: 2,
    is_published: true,
    mastery_threshold: 90,
    created_at: now,
    updated_at: now,
  });
  await fakeDb.collection("question_sets").doc("set-1").set({
    topic_id: "top-1",
    title: "Core Set",
    is_active: true,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  for (let i = 1; i <= 10; i++) {
    await createStructuredQuestion({
      questionSetId: "set-1",
      questionType: "numerical",
      promptMarkdown: `Q${i}: What is ${i}?`,
      difficulty: "easy",
      displayOrder: i,
      status: "published",
      numericalAnswer: {
        value: i,
        tolerance: 0,
        toleranceType: "absolute",
        unitRequired: false,
      },
    });
  }
}

async function seedHighConcernEvents(attemptId: string) {
  await recordIntegrityEvent({
    studentId: "stu-1",
    assessmentId: "top-1",
    attemptId,
    eventType: "MULTIPLE_FACES_PRESENT",
    source: "camera",
    confidence: "high",
    durationMs: 10000,
    startTimestamp: "2026-12-11T10:00:00.000Z",
    endTimestamp: "2026-12-11T10:00:10.000Z",
  });
  await recordIntegrityEvent({
    studentId: "stu-1",
    assessmentId: "top-1",
    attemptId,
    eventType: "REPEATED_HEAD_TURNS",
    source: "camera",
    confidence: "high",
    durationMs: 9000,
    startTimestamp: "2026-12-11T10:00:15.000Z",
    endTimestamp: "2026-12-11T10:00:24.000Z",
  });
  await recordIntegrityEvent({
    studentId: "stu-1",
    assessmentId: "top-1",
    attemptId,
    eventType: "REPEATED_SPEECH_ACTIVITY",
    source: "audio",
    confidence: "high",
    durationMs: 9000,
    startTimestamp: "2026-12-11T10:00:25.000Z",
    endTimestamp: "2026-12-11T10:00:34.000Z",
  });
}

describe("Integrity Review Workflow & Progression Hold", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("holds 90% progression pending review, creates idempotent notification, and releases on admin APPROVAL", async () => {
    await seedTwoTopics();
    const session = await startOrResumeTopicAssessment("stu-1", "top-1", 10);
    await seedHighConcernEvents(session.attemptId);

    let lastRes;
    for (let i = 0; i < session.questions.length; i++) {
      const q = session.questions[i]!;
      const numMatch = /What is (\d+)\?/.exec(q.prompt_markdown);
      const correctVal = numMatch ? numMatch[1]! : "1";
      lastRes = await submitAssessmentAnswer({
        studentId: "stu-1",
        attemptId: session.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: i < 9 ? correctVal : "999" },
        timeSpentSeconds: 3,
      });
    }

    // Score is 90%, held pending integrity review -> Topic 2 MUST remain locked
    expect(lastRes?.scorePercentage).toBe(90);
    expect(lastRes?.pendingIntegrityReview).toBe(true);
    expect(lastRes?.isQualified).toBe(false);
    expect(lastRes?.unlockedNextTopicId).toBeNull();

    const unlockBefore = await fakeDb
      .collection("permanent_topic_unlocks")
      .doc("stu-1__top-2")
      .get();
    expect(unlockBefore.exists).toBe(false);

    const notifSnap = await fakeDb.collection("admin_notifications").get();
    expect(notifSnap.size).toBe(1);
    expect(notifSnap.docs[0]!.data()?.is_read).toBe(false);

    // Admin approves result -> releases progression & unlocks Topic 2
    const approved = await resolveIntegrityReview({
      reviewId: session.attemptId,
      adminId: "admin-1",
      decision: "APPROVED",
      notes: "Verified acceptable environment.",
    });
    expect(approved.idempotent).toBe(false);
    expect(approved.review.review_status).toBe("APPROVED");

    const unlockAfter = await fakeDb
      .collection("permanent_topic_unlocks")
      .doc("stu-1__top-2")
      .get();
    expect(unlockAfter.exists).toBe(true);

    // Duplicate approval is idempotent
    const dup = await resolveIntegrityReview({
      reviewId: session.attemptId,
      adminId: "admin-1",
      decision: "APPROVED",
    });
    expect(dup.idempotent).toBe(true);

    const auditSnap = await fakeDb.collection("integrity_review_audit_logs").get();
    expect(auditSnap.size).toBe(1);
  });

  it("prevents invalidated attempts from qualifying and blocks silent re-approval", async () => {
    await seedTwoTopics();
    const session = await startOrResumeTopicAssessment("stu-1", "top-1", 10);
    await seedHighConcernEvents(session.attemptId);

    for (let i = 0; i < session.questions.length; i++) {
      const q = session.questions[i]!;
      const numMatch = /What is (\d+)\?/.exec(q.prompt_markdown);
      await submitAssessmentAnswer({
        studentId: "stu-1",
        attemptId: session.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: numMatch ? numMatch[1]! : "1" },
        timeSpentSeconds: 3,
      });
    }

    const inv = await resolveIntegrityReview({
      reviewId: session.attemptId,
      adminId: "admin-1",
      decision: "INVALIDATED",
      notes: "Confirmed unauthorized external assistance.",
    });
    expect(inv.review.review_status).toBe("INVALIDATED");

    const unlockSnap = await fakeDb
      .collection("permanent_topic_unlocks")
      .doc("stu-1__top-2")
      .get();
    expect(unlockSnap.exists).toBe(false);

    const attemptSnap = await fakeDb.collection("assessment_attempts").doc(session.attemptId).get();
    expect(attemptSnap.data()?.score_percentage).toBe(100);
    expect(attemptSnap.data()?.is_qualified).toBe(false);

    // Cannot silently approve an invalidated attempt
    await expect(
      resolveIntegrityReview({
        reviewId: session.attemptId,
        adminId: "admin-1",
        decision: "APPROVED",
      })
    ).rejects.toThrow();
  });
});
