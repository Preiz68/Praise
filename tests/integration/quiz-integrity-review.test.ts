import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb = new FakeFirestore();

vi.mock("@/lib/firebase/admin", () => ({
  SESSION_COOKIE_NAME: "__session",
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({}),
}));

import { updateStudentSubjectCombination } from "@/modules/users/subjects";
import { createQuizBatch, publishQuizBatch } from "@/modules/quiz-batches/service";
import { startOrResumeQuizBatchAttempt } from "@/modules/quiz-batches/student-service";
import { submitAssessmentAnswer } from "@/modules/assessment-engine/service";
import { finalizeQuizBatchAttempt } from "@/modules/quiz-batches/grading-service";
import { recordIntegrityEvent } from "@/modules/assessment-security/integrity-log";
import { evaluateIntegrityEvidence } from "@/modules/assessment-security/evidence-engine";
import { resolveIntegrityReview } from "@/modules/assessment-security/review-service";
import { DEFAULT_ASSESSMENT_SECURITY_CONFIG } from "@/modules/assessment-security/types";

describe("Phase 5 & 6: Integrity Detection, Review Decisions & Notifications", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("classifies repeated monitoring unavailability with no reliable signals as INSUFFICIENT_EVIDENCE", () => {
    const evalRes = evaluateIntegrityEvidence(
      [
        {
          id: "e1",
          student_id: "s1",
          assessment_id: "b1",
          attempt_id: "a1",
          session_id: "sess-1",
          event_type: "MONITORING_UNAVAILABLE",
          source: "camera",
          timestamp: new Date().toISOString(),
          start_timestamp: new Date().toISOString(),
          end_timestamp: new Date().toISOString(),
          duration_ms: 0,
          frequency: 1,
          confidence: "low",
          reliability: "unavailable",
          is_repeated: false,
          corroborated: false,
          conditions: "Camera unavailable",
          dedupe_key: "e1",
          metadata: {},
        },
        {
          id: "e2",
          student_id: "s1",
          assessment_id: "b1",
          attempt_id: "a1",
          session_id: "sess-1",
          event_type: "MONITORING_UNAVAILABLE",
          source: "audio",
          timestamp: new Date().toISOString(),
          start_timestamp: new Date().toISOString(),
          end_timestamp: new Date().toISOString(),
          duration_ms: 0,
          frequency: 1,
          confidence: "low",
          reliability: "unavailable",
          is_repeated: false,
          corroborated: false,
          conditions: "Mic unavailable",
          dedupe_key: "e2",
          metadata: {},
        },
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );

    expect(evalRes.concernLevel).toBe("INSUFFICIENT_EVIDENCE");
  });

  it("triggers review, requires reason on invalidation, grants retake, and notifies student", async () => {
    const now = new Date().toISOString();
    await fakeDb.collection("subjects").doc("sub-1").set({
      title: "Physics",
      slug: "physics",
      display_order: 1,
      is_published: true,
      is_archived: false,
      created_at: now,
      updated_at: now,
    });
    await fakeDb.collection("questions").doc("q1").set({
      subject_id: "sub-1",
      question_type: "mcq",
      prompt_markdown: "Unit of force?",
      difficulty: "easy",
      marks: 10,
      status: "published",
      created_at: now,
      updated_at: now,
    });
    await fakeDb.collection("question_options").doc("q1-A").set({
      question_id: "q1",
      option_label: "A",
      option_text: "Newton",
      display_order: 1,
    });
    await fakeDb.collection("accepted_answers").doc("q1-ans").set({
      question_id: "q1",
      correct_option_id: "q1-A",
    });
    await fakeDb.collection("profiles").doc("stu-1").set({
      email: "stu1@example.com",
      full_name: "Ada Student",
      role: "student",
      is_active: true,
      created_at: now,
      updated_at: now,
    });
    await updateStudentSubjectCombination({
      studentId: "stu-1",
      subjectIds: ["sub-1"],
      updatedBy: "stu-1",
    });

    const batch = await createQuizBatch(
      {
        title: "Physics Official Exam",
        description: "Monitored exam",
        instructions: "Stay in frame.",
        category: "official_exam",
        subjectIds: ["sub-1"],
        subjectAllocations: [
          {
            subjectId: "sub-1",
            questionCount: 1,
            marksPerQuestion: 10,
            subjectWeight: 1,
            selectionMode: "auto",
          },
        ],
        durationSeconds: 1800,
        opensAt: new Date(Date.now() - 60_000).toISOString(),
        closesAt: new Date(Date.now() + 3_600_000).toISOString(),
        maxAttempts: 1,
        isCompulsory: true,
        resultReleasePolicy: "immediate",
        allowAnswerReview: true,
        contributesToRanking: true,
        unlocksTopics: false,
        qualifyingThreshold: 90,
        qualifyingAttemptPolicy: "latest",
        monitoringMode: "CAMERA_REQUIRED",
        integrityPolicy: {
          requireFullscreen: true,
          terminateOnExit: false,
          terminateOnFullscreenExit: false,
          allowRetakeAfterInvalidation: true,
          reviewBandMarginPercent: 5,
          highConcernAlwaysReview: true,
          evidenceRetentionDays: 90,
          sensitivity: "standard",
        },
      },
      "admin-1"
    );
    await publishQuizBatch(batch.id, "admin-1");

    const session = await startOrResumeQuizBatchAttempt({
      studentId: "stu-1",
      batchId: batch.id,
      monitoringConsent: true,
      cameraVerified: true,
    });

    await submitAssessmentAnswer({
      studentId: "stu-1",
      attemptId: session.attemptId,
      questionId: session.questions[0]!.id,
      answer: { questionType: "mcq", selectedOptionId: session.questions[0]!.options[0]!.id },
      timeSpentSeconds: 15,
    });

    // Record corroborated severe/high-concern integrity events
    await recordIntegrityEvent({
      studentId: "stu-1",
      assessmentId: batch.id,
      attemptId: session.attemptId,
      eventType: "MULTIPLE_FACES_PRESENT",
      source: "camera",
      confidence: "high",
      reliability: "reliable",
    });
    await recordIntegrityEvent({
      studentId: "stu-1",
      assessmentId: batch.id,
      attemptId: session.attemptId,
      eventType: "APP_OR_TAB_EXIT",
      source: "browser",
      confidence: "high",
      reliability: "reliable",
    });

    const finalized = await finalizeQuizBatchAttempt({
      studentId: "stu-1",
      attemptId: session.attemptId,
      mode: "submit",
    });

    expect(finalized.integrityStatus).toBe("PENDING_INTEGRITY_REVIEW");
    expect(finalized.scorePercentage).toBe(100);

    // Invalidating without a reason must fail
    await expect(
      resolveIntegrityReview({
        reviewId: session.attemptId,
        adminId: "admin-1",
        decision: "INVALIDATED",
        notes: "   ",
      })
    ).rejects.toThrow();

    // Invalidating with a reason preserves score, grants retake, and notifies student
    const invalidated = await resolveIntegrityReview({
      reviewId: session.attemptId,
      adminId: "admin-1",
      decision: "INVALIDATED",
      notes: "Multiple faces and tab switching corroborated.",
    });

    expect(invalidated.review.review_status).toBe("INVALIDATED");

    const attemptAfter = (
      await fakeDb.collection("assessment_attempts").doc(session.attemptId).get()
    ).data()!;
    expect(attemptAfter.score_percentage).toBe(100);
    expect(attemptAfter.integrity_status).toBe("INVALIDATED");

    const eligAfter = (
      await fakeDb.collection("quiz_eligible_students").doc(`${batch.id}__stu-1`).get()
    ).data()!;
    expect(eligAfter.retake_granted).toBe(true);

    const stuNotif = (
      await fakeDb.collection("student_notifications").doc(`review_${session.attemptId}`).get()
    ).data()!;
    expect(stuNotif.retake_required).toBe(true);
    expect(stuNotif.title).toBe("Assessment Result Not Approved");
  });
});
