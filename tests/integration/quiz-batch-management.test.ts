import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb = new FakeFirestore();

vi.mock("@/lib/firebase/admin", () => ({
  SESSION_COOKIE_NAME: "__session",
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({}),
}));

import { updateStudentSubjectCombination } from "@/modules/users/subjects";
import {
  createQuizBatch,
  getQuizBatchDetail,
  previewBatchCombinations,
  publishQuizBatch,
  transitionQuizBatchLifecycle,
  updateQuizBatchDraft,
} from "@/modules/quiz-batches/service";
import { validateSubmittedAnswerWithDetails } from "@/modules/answer-verification";

async function seedSubjectsAndQuestions() {
  const now = new Date().toISOString();
  const subjects = [
    { id: "sub-math", title: "Mathematics", order: 1 },
    { id: "sub-eng", title: "English", order: 2 },
    { id: "sub-phy", title: "Physics", order: 3 },
    { id: "sub-bio", title: "Biology", order: 4 },
  ];

  for (const s of subjects) {
    await fakeDb.collection("subjects").doc(s.id).set({
      title: s.title,
      slug: s.title.toLowerCase(),
      display_order: s.order,
      is_published: true,
      is_archived: false,
      created_at: now,
      updated_at: now,
    });

    // Seed 3 published questions per subject
    for (let i = 1; i <= 3; i++) {
      const qId = `${s.id}-q${i}`;
      await fakeDb.collection("questions").doc(qId).set({
        subject_id: s.id,
        question_type: "mcq",
        prompt_markdown: `${s.title} Question ${i}`,
        difficulty: "medium",
        marks: 2,
        status: "published",
        created_at: now,
        updated_at: now,
      });

      const optA = `${qId}-optA`;
      const optB = `${qId}-optB`;
      await fakeDb.collection("question_options").doc(optA).set({
        question_id: qId,
        option_label: "A",
        option_text: "Correct",
        display_order: 1,
      });
      await fakeDb.collection("question_options").doc(optB).set({
        question_id: qId,
        option_label: "B",
        option_text: "Wrong",
        display_order: 2,
      });
      await fakeDb.collection("accepted_answers").doc(`${qId}-ans`).set({
        question_id: qId,
        correct_option_id: optA,
      });
    }
  }

  for (const stu of ["stu-1", "stu-2", "stu-3", "stu-4"]) {
    await fakeDb.collection("profiles").doc(stu).set({
      email: `${stu}@example.com`,
      full_name: `Student ${stu}`,
      role: "student",
      is_active: true,
      created_at: now,
      updated_at: now,
    });
  }
}

describe("Phase 2: Quiz Batch Management & Subject Combinations", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("generates combination-specific immutable versions on publish and enforces draft-only edits", async () => {
    await seedSubjectsAndQuestions();

    // stu-1 & stu-2 share Math + English + Physics
    await updateStudentSubjectCombination({
      studentId: "stu-1",
      subjectIds: ["sub-math", "sub-eng", "sub-phy"],
      updatedBy: "stu-1",
    });
    await updateStudentSubjectCombination({
      studentId: "stu-2",
      subjectIds: ["sub-phy", "sub-math", "sub-eng"],
      updatedBy: "stu-2",
    });
    // stu-3 offers Math + English + Biology
    await updateStudentSubjectCombination({
      studentId: "stu-3",
      subjectIds: ["sub-math", "sub-eng", "sub-bio"],
      updatedBy: "stu-3",
    });
    // stu-4 has no registered subjects yet -> should not be eligible

    const now = Date.now();
    const batch = await createQuizBatch(
      {
        title: "December General Academic Challenge",
        description: "Centralized multi-combination exam",
        instructions: "Answer all questions.",
        category: "official_exam",
        subjectIds: ["sub-math", "sub-eng", "sub-phy", "sub-bio"],
        subjectAllocations: [
          { subjectId: "sub-math", questionCount: 2, marksPerQuestion: 2, subjectWeight: 1, selectionMode: "auto" },
          { subjectId: "sub-eng", questionCount: 2, marksPerQuestion: 2, subjectWeight: 1, selectionMode: "auto" },
          { subjectId: "sub-phy", questionCount: 2, marksPerQuestion: 2, subjectWeight: 1, selectionMode: "auto" },
          { subjectId: "sub-bio", questionCount: 2, marksPerQuestion: 2, subjectWeight: 1, selectionMode: "auto" },
        ],
        durationSeconds: 3600,
        opensAt: new Date(now - 60_000).toISOString(),
        closesAt: new Date(now + 86_400_000).toISOString(),
        maxAttempts: 1,
        isCompulsory: true,
        resultReleasePolicy: "immediate",
        allowAnswerReview: true,
        contributesToRanking: true,
        unlocksTopics: false,
        qualifyingThreshold: 90,
        qualifyingAttemptPolicy: "latest",
        monitoringMode: "CAMERA_AND_MICROPHONE_REQUIRED",
        integrityPolicy: {
          requireFullscreen: true,
          terminateOnExit: true,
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

    expect(batch.status).toBe("DRAFT");

    const preview = await previewBatchCombinations(batch.id);
    expect(preview.totalEligibleStudents).toBe(3);
    expect(preview.combinations).toHaveLength(2);
    expect(preview.combinations.every((c) => c.isValid)).toBe(true);

    const published = await publishQuizBatch(batch.id, "admin-1");
    expect(published.batch.status).toBe("AVAILABLE");
    expect(published.batch.published_version_count).toBe(2);
    expect(published.batch.eligible_student_count).toBe(3);

    // stu-1 and stu-2 share the same version_id
    const elig1 = (
      await fakeDb.collection("quiz_eligible_students").doc(`${batch.id}__stu-1`).get()
    ).data()!;
    const elig2 = (
      await fakeDb.collection("quiz_eligible_students").doc(`${batch.id}__stu-2`).get()
    ).data()!;
    const elig3 = (
      await fakeDb.collection("quiz_eligible_students").doc(`${batch.id}__stu-3`).get()
    ).data()!;
    const elig4Snap = await fakeDb
      .collection("quiz_eligible_students")
      .doc(`${batch.id}__stu-4`)
      .get();

    expect(elig1.version_id).toBe(elig2.version_id);
    expect(elig3.version_id).not.toBe(elig1.version_id);
    expect(elig4Snap.exists).toBe(false);

    // Frozen snapshots exist and match question count (3 subjects * 2 questions = 6)
    const detail = await getQuizBatchDetail(batch.id);
    expect(detail.versions).toHaveLength(2);
    expect(detail.versions[0]?.total_questions).toBe(6);
    expect(detail.versions[0]?.total_marks).toBe(12);

    // Published batch cannot be edited
    await expect(
      updateQuizBatchDraft(batch.id, { title: "Tampered Title" }, "admin-1")
    ).rejects.toThrow();

    // Lifecycle transitions
    const closed = await transitionQuizBatchLifecycle({
      batchId: batch.id,
      action: "close",
      adminId: "admin-1",
    });
    expect(closed.status).toBe("CLOSED");
  });

  it("verifies multiple_select answers strictly by exact option set", () => {
    const accepted = [
      {
        id: "r1",
        correct_option_id: "opt-1",
        answer_text: null,
        case_sensitive: false,
        trim_whitespace: true,
        collapse_whitespace: true,
        numeric_value: null,
        numeric_tolerance: 0,
        tolerance_type: "absolute" as const,
        expected_unit: null,
        unit_required: false,
      },
      {
        id: "r2",
        correct_option_id: "opt-3",
        answer_text: null,
        case_sensitive: false,
        trim_whitespace: true,
        collapse_whitespace: true,
        numeric_value: null,
        numeric_tolerance: 0,
        tolerance_type: "absolute" as const,
        expected_unit: null,
        unit_required: false,
      },
    ];

    expect(
      validateSubmittedAnswerWithDetails(
        { questionType: "multiple_select", selectedOptionIds: ["opt-3", "opt-1"] },
        accepted
      ).isCorrect
    ).toBe(true);

    expect(
      validateSubmittedAnswerWithDetails(
        { questionType: "multiple_select", selectedOptionIds: ["opt-1"] },
        accepted
      ).isCorrect
    ).toBe(false);

    expect(
      validateSubmittedAnswerWithDetails(
        { questionType: "multiple_select", selectedOptionIds: ["opt-1", "opt-2", "opt-3"] },
        accepted
      ).isCorrect
    ).toBe(false);
  });
});
