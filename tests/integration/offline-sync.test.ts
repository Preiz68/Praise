import { describe, it, expect, beforeEach, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => fakeDb,
  SESSION_COOKIE_NAME: "__session",
  SESSION_MAX_AGE_SECONDS: 432000,
}));

import {
  bumpQuestionSetVersion,
  getStudentSyncManifest,
  getSyncSetChunk,
  processSyncPracticeCompletion,
} from "@/modules/sync/service";
import {
  prepareOfflineAssessmentSnapshot,
  submitOfflineAssessmentSnapshot,
} from "@/modules/sync/offline-assessment";
import { ASSESSMENT_SECURITY_DOC_ID } from "@/modules/assessment-security/types";
import { isDomainError } from "@/lib/http/errors";

async function seedOfflineTestData() {
  const db = fakeDb;
  const now = new Date().toISOString();

  await db.collection("profiles").doc("stu-1").set({
    email: "student@example.com",
    full_name: "Test Student",
    role: "student",
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  await db.collection("subjects").doc("sub-math").set({
    title: "Mathematics",
    slug: "mathematics",
    subject_code: "MTH",
    description: "Math",
    display_order: 1,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await db.collection("topics").doc("top-alg").set({
    subject_id: "sub-math",
    title: "Algebra",
    description: "Linear equations",
    display_order: 1,
    mastery_threshold: 90,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  // Default curriculum set (offline_policy unset -> defaults to practice_only)
  await db.collection("question_sets").doc("qset-default-practice").set({
    topic_id: "top-alg",
    title: "Curriculum Set (Default Offline Practice)",
    is_active: false,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  // Admin-organized quiz with offline explicitly disabled
  await db.collection("question_sets").doc("qset-admin-quiz-disabled").set({
    topic_id: "top-alg",
    title: "Admin Organized Quiz (Offline Disabled)",
    is_active: false,
    is_published: true,
    offline_policy: "disabled",
    created_at: now,
    updated_at: now,
  });

  // Explicit offline_assessment formal set
  await db.collection("question_sets").doc("qset-offline-exam").set({
    topic_id: "top-alg",
    title: "Offline Permitted Exam",
    is_active: true,
    is_published: true,
    offline_policy: "offline_assessment",
    version: 2,
    created_at: now,
    updated_at: now,
  });

  await db.collection("questions").doc("curr-q1").set({
    question_set_id: "qset-offline-exam",
    question_type: "mcq",
    prompt_markdown: "What is 2 + 2?",
    difficulty: "easy",
    display_order: 1,
    status: "published",
    explanation_private: "SECRET_EXPLANATION",
    created_at: now,
    updated_at: now,
  });

  await db.collection("question_options").doc("curr-q1-opt1").set({
    question_id: "curr-q1",
    option_label: "A",
    option_text: "4",
    display_order: 1,
  });

  await db.collection("question_options").doc("curr-q1-opt2").set({
    question_id: "curr-q1",
    option_label: "B",
    option_text: "5",
    display_order: 2,
  });

  await db.collection("accepted_answers").doc("curr-q1-ans").set({
    question_id: "curr-q1",
    correct_option_id: "curr-q1-opt1",
  });

  // Practice set (defaults to practice_only)
  await db.collection("practice_question_sets").doc("pset-1").set({
    subject_id: "sub-math",
    topic_id: "top-alg",
    title: "Algebra Practice",
    is_published: true,
    version: 1,
    created_at: now,
    updated_at: now,
  });

  await db.collection("practice_questions").doc("pq-1").set({
    practice_question_set_id: "pset-1",
    question_type: "mcq",
    prompt_markdown: "What is 3 + 5?",
    difficulty: "easy",
    created_at: now,
  });

  await db.collection("practice_question_options").doc("pq-1-opt1").set({
    practice_question_id: "pq-1",
    option_label: "A",
    option_text: "8",
    display_order: 1,
  });

  await db.collection("practice_accepted_answers").doc("pq-1-ans").set({
    practice_question_id: "pq-1",
    correct_option_id: "pq-1-opt1",
  });
}

describe("Offline Sync & Formal Assessment Policy", () => {
  beforeEach(async () => {
    fakeDb = new FakeFirestore();
    await seedOfflineTestData();
  });

  it("includes default curriculum sets for offline practice and excludes admin-disabled quizzes", async () => {
    const manifest = await getStudentSyncManifest("stu-1");
    const ids = manifest.questionSets.map((s) => s.id);
    expect(ids).toContain("qset-default-practice");
    expect(ids).not.toContain("qset-admin-quiz-disabled");
    expect(ids).toContain("pset-1");
    expect(ids).toContain("qset-offline-exam");
  });

  it("strips answer keys and private explanations from downloaded question chunks", async () => {
    const chunk = await getSyncSetChunk({
      kind: "curriculum",
      setId: "qset-offline-exam",
      cursor: 0,
      limit: 50,
    });
    expect(chunk.questions).toHaveLength(1);
    const q = chunk.questions[0] as unknown as Record<string, unknown>;
    expect(q.explanation_private).toBeUndefined();
    expect(q.correct_option_id).toBeUndefined();
    expect(q.accepted_answers).toBeUndefined();
  });

  it("blocks downloading question sets where offline_policy is disabled", async () => {
    await expect(
      getSyncSetChunk({
        kind: "curriculum",
        setId: "qset-admin-quiz-disabled",
        cursor: 0,
        limit: 50,
      })
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.statusCode === 403);
  });

  it("bumps question set version and checksum on update", async () => {
    const nextV = await bumpQuestionSetVersion("pset-1", "practice");
    expect(nextV).toBe(2);
    const snap = await fakeDb.collection("practice_question_sets").doc("pset-1").get();
    expect(snap.data()?.version).toBe(2);
    expect(typeof snap.data()?.content_checksum).toBe("string");
  });

  it("processes offline practice completion idempotently without modifying official unlocks", async () => {
    const now = new Date().toISOString();
    const first = await processSyncPracticeCompletion({
      studentId: "stu-1",
      operationId: "op-practice-12345",
      subjectId: "sub-math",
      topicId: "top-alg",
      startedAt: now,
      completedAt: now,
      answers: [
        {
          questionId: "pq-1",
          kind: "practice",
          answer: { questionType: "mcq", selectedOptionId: "pq-1-opt1" },
        },
      ],
    });
    expect(first.alreadyProcessed).toBe(false);
    expect(first.scorePercentage).toBe(100);

    // Duplicate operationId must be idempotent
    const second = await processSyncPracticeCompletion({
      studentId: "stu-1",
      operationId: "op-practice-12345",
      subjectId: "sub-math",
      topicId: "top-alg",
      startedAt: now,
      completedAt: now,
      answers: [
        {
          questionId: "pq-1",
          kind: "practice",
          answer: { questionType: "mcq", selectedOptionId: "pq-1-opt1" },
        },
      ],
    });
    expect(second.alreadyProcessed).toBe(true);
    expect(second.attemptId).toBe(first.attemptId);

    const unlocks = await fakeDb.collection("permanent_topic_unlocks").get();
    expect(unlocks.size).toBe(0);
  });

  it("enforces compulsory camera/mic online requirement and flags offline formal exams for integrity review", async () => {
    // Compulsory camera monitoring blocks offline formal assessment preparation
    await fakeDb.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID).set({
      value: { requireCameraPermission: true },
    });
    await expect(
      prepareOfflineAssessmentSnapshot({ studentId: "stu-1", topicId: "top-alg" })
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.statusCode === 403);

    // Disable compulsory camera permission -> offline snapshot allowed for explicitly enabled set
    await fakeDb.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID).set({
      value: { requireCameraPermission: false, requireMicrophonePermission: false },
    });

    const snapshot = await prepareOfflineAssessmentSnapshot({
      studentId: "stu-1",
      topicId: "top-alg",
    });
    expect(snapshot.questions).toHaveLength(1);

    const submitResult = await submitOfflineAssessmentSnapshot({
      studentId: "stu-1",
      operationId: "op-assess-99999",
      attemptId: snapshot.attemptId,
      answers: {
        "curr-q1": { questionType: "mcq", selectedOptionId: "curr-q1-opt1" },
      },
      integrityEvents: [],
      completedAt: new Date().toISOString(),
    });

    expect(submitResult.pendingIntegrityReview).toBe(true);
    expect(submitResult.scorePercentage).toBe(100);

    // Must not auto-qualify or grant unlocks before review
    const attemptSnap = await fakeDb
      .collection("assessment_attempts")
      .doc(snapshot.attemptId)
      .get();
    expect(attemptSnap.data()?.is_qualified).toBe(false);
    expect(attemptSnap.data()?.pending_integrity_review).toBe(true);

    const reviewSnap = await fakeDb
      .collection("assessment_integrity_reviews")
      .doc(snapshot.attemptId)
      .get();
    expect(reviewSnap.exists).toBe(true);
    expect(reviewSnap.data()?.status).toBe("pending");
  });
});
