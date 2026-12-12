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
import {
  listStudentQuizBatches,
  startOrResumeQuizBatchAttempt,
} from "@/modules/quiz-batches/student-service";
import { submitAssessmentAnswer } from "@/modules/assessment-engine/service";
import {
  exportQuizBatchResultsCsv,
  finalizeQuizBatchAttempt,
  getQuizBatchResults,
} from "@/modules/quiz-batches/grading-service";

async function seedQuizEnvironment() {
  const now = new Date().toISOString();
  await fakeDb.collection("subjects").doc("sub-math").set({
    title: "Mathematics",
    slug: "mathematics",
    display_order: 1,
    is_published: true,
    is_archived: false,
    created_at: now,
    updated_at: now,
  });

  for (let i = 1; i <= 3; i++) {
    const qId = `math-q${i}`;
    await fakeDb.collection("questions").doc(qId).set({
      subject_id: "sub-math",
      question_type: "mcq",
      prompt_markdown: `Solve ${i} + ${i}`,
      difficulty: "easy",
      marks: 5,
      status: "published",
      created_at: now,
      updated_at: now,
    });
    await fakeDb.collection("question_options").doc(`${qId}-A`).set({
      question_id: qId,
      option_label: "A",
      option_text: `${i * 2}`,
      display_order: 1,
    });
    await fakeDb.collection("question_options").doc(`${qId}-B`).set({
      question_id: qId,
      option_label: "B",
      option_text: `${i * 3}`,
      display_order: 2,
    });
    await fakeDb.collection("accepted_answers").doc(`${qId}-ans`).set({
      question_id: qId,
      correct_option_id: `${qId}-A`,
    });
  }

  for (const id of ["stu-a", "stu-b"]) {
    await fakeDb.collection("profiles").doc(id).set({
      email: `${id}@example.com`,
      full_name: `Student ${id}`,
      role: "student",
      is_active: true,
      created_at: now,
      updated_at: now,
    });
  }

  await updateStudentSubjectCombination({
    studentId: "stu-a",
    subjectIds: ["sub-math"],
    updatedBy: "stu-a",
  });
}

describe("Phase 3: Student Quiz Experience, Monitoring Gate & Grading", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("enforces eligibility, monitoring checks, stable shuffle on refresh, and server grading", async () => {
    await seedQuizEnvironment();

    const now = Date.now();
    const batch = await createQuizBatch(
      {
        title: "Monitored Math Olympiad",
        description: "Official test",
        instructions: "No aids.",
        category: "official_exam",
        subjectIds: ["sub-math"],
        subjectAllocations: [
          {
            subjectId: "sub-math",
            questionCount: 2,
            marksPerQuestion: 5,
            subjectWeight: 1,
            selectionMode: "auto",
          },
        ],
        durationSeconds: 1800,
        opensAt: new Date(now - 60_000).toISOString(),
        closesAt: new Date(now + 3_600_000).toISOString(),
        maxAttempts: 1,
        isCompulsory: true,
        resultReleasePolicy: "immediate",
        allowAnswerReview: true,
        contributesToRanking: true,
        unlocksTopics: false,
        qualifyingThreshold: 80,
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

    await publishQuizBatch(batch.id, "admin-1");

    // stu-b has no matching combination -> sees 0 batches and cannot start
    expect(await listStudentQuizBatches("stu-b")).toHaveLength(0);
    await expect(
      startOrResumeQuizBatchAttempt({ studentId: "stu-b", batchId: batch.id })
    ).rejects.toThrow();

    // stu-a sees the batch with CAMERA_AND_MICROPHONE_REQUIRED
    const stuACards = await listStudentQuizBatches("stu-a");
    expect(stuACards).toHaveLength(1);
    expect(stuACards[0]?.monitoringMode).toBe("CAMERA_AND_MICROPHONE_REQUIRED");

    // Cannot bypass compulsory monitoring
    await expect(
      startOrResumeQuizBatchAttempt({
        studentId: "stu-a",
        batchId: batch.id,
        monitoringConsent: true,
        cameraVerified: true,
        micVerified: false,
      })
    ).rejects.toThrow();

    // Start with verified camera + mic
    const started = await startOrResumeQuizBatchAttempt({
      studentId: "stu-a",
      batchId: batch.id,
      monitoringConsent: true,
      cameraVerified: true,
      micVerified: true,
    });

    expect(started.resumed).toBe(false);
    expect(started.questions).toHaveLength(2);

    // Ensure zero answer key leakage
    const serialized = JSON.stringify(started.questions);
    expect(serialized).not.toContain("is_correct");
    expect(serialized).not.toContain("accepted_answers");

    // Refreshing/resuming returns exact same attemptId and question order
    const resumed = await startOrResumeQuizBatchAttempt({
      studentId: "stu-a",
      batchId: batch.id,
    });
    expect(resumed.resumed).toBe(true);
    expect(resumed.attemptId).toBe(started.attemptId);
    expect(resumed.questions.map((q) => q.id)).toEqual(started.questions.map((q) => q.id));

    // Answer both questions (finding option with label or text matching i*2; in test we know `-A` suffix)
    for (const q of started.questions) {
      const correctOpt = q.options.find((o) => o.id.endsWith("-A"))!;
      const res = await submitAssessmentAnswer({
        studentId: "stu-a",
        attemptId: started.attemptId,
        questionId: q.id,
        answer: { questionType: "mcq", selectedOptionId: correctOpt.id },
        timeSpentSeconds: 10,
      });
      // Quiz batches stay in_progress until explicitly finalized
      expect(res.completed).toBe(false);
    }

    const finalized = await finalizeQuizBatchAttempt({
      studentId: "stu-a",
      attemptId: started.attemptId,
      mode: "submit",
    });

    expect(finalized.scorePercentage).toBe(100);
    expect(finalized.earnedMarks).toBe(10);
    expect(finalized.totalMarks).toBe(10);
    expect(finalized.integrityStatus).toBe("APPROVED");

    const results = await getQuizBatchResults(batch.id);
    expect(results.summary.completed).toBe(1);
    expect(results.summary.averageScore).toBe(100);

    const csv = await exportQuizBatchResultsCsv(batch.id);
    expect(csv).toContain("Student stu-a");
    expect(csv).toContain("100");
  });
});
