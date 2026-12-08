import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

const fakeDb = new FakeFirestore();
let currentAuthUser: { userId: string; role: "admin" | "student"; is_active: boolean } | null =
  null;

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "__session" && currentAuthUser
        ? { name: "__session", value: `token-${currentAuthUser.userId}` }
        : undefined,
  }),
}));

vi.mock("@/lib/firebase/admin", () => ({
  SESSION_COOKIE_NAME: "__session",
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({
    verifySessionCookie: async (token: string) => {
      const uid = token.replace("token-", "");
      return { uid };
    },
  }),
}));

vi.mock("@/modules/auth/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/auth/server")>();
  return {
    ...actual,
    logAdminAudit: async () => {},
  };
});

import {
  bulkImportStructuredQuestions,
  createStructuredQuestion,
  fetchSanitizedQuestionsByIds,
} from "@/modules/question-bank/service";
import { verifySubmittedAnswer } from "@/modules/answer-verification";
import { requireAdmin } from "@/modules/auth/server";
import { PATCH as patchSubject } from "@/app/api/admin/subjects/[id]/route";
import { PATCH as patchTopic } from "@/app/api/admin/topics/[id]/route";
import { NextRequest } from "next/server";

describe("Question Bank Studio — Transactions, Answer-Key Security, Archival & Auth", () => {
  beforeEach(async () => {
    // Seed subject, topic, question_set
    await fakeDb.collection("subjects").doc("sub-1").set({
      title: "Physics",
      slug: "physics",
      description: "Physics curriculum",
      display_order: 1,
      is_published: true,
      is_archived: false,
    });
    await fakeDb.collection("topics").doc("top-1").set({
      subject_id: "sub-1",
      title: "Mechanics",
      description: "Force and motion",
      display_order: 1,
      is_published: true,
      is_archived: false,
      mastery_threshold: 90,
    });
    await fakeDb.collection("question_sets").doc("set-1").set({
      topic_id: "top-1",
      title: "Mechanics Core Set",
      is_active: true,
      is_published: true,
    });
  });

  it("executes bulk-import transactions for 150 questions with idempotency protection", async () => {
    const questions = Array.from({ length: 150 }, (_, i) => ({
      questionType: "mcq" as const,
      promptMarkdown: `Question ${i + 1}: What is ${i + 1} + 1?`,
      difficulty: "medium" as const,
      marks: 1,
      displayOrder: i + 1,
      status: "draft" as const,
      options: [
        { label: "A", text: String(i + 1), isCorrect: false },
        { label: "B", text: String(i + 2), isCorrect: true },
        { label: "C", text: String(i + 3), isCorrect: false },
        { label: "D", text: String(i + 4), isCorrect: false },
      ],
    }));

    const first = await bulkImportStructuredQuestions({
      adminId: "admin-1",
      questionSetId: "set-1",
      questions,
      idempotencyKey: "batch-key-150-unique",
      sourceType: "paste",
    });

    expect(first.duplicateSubmission).toBe(false);
    expect(first.importedCount).toBe(150);
    expect(first.failedCount).toBe(0);
    expect(first.createdIds).toHaveLength(150);

    // Retry with same idempotencyKey must NOT create duplicate records
    const retry = await bulkImportStructuredQuestions({
      adminId: "admin-1",
      questionSetId: "set-1",
      questions,
      idempotencyKey: "batch-key-150-unique",
      sourceType: "paste",
    });

    expect(retry.duplicateSubmission).toBe(true);
    expect(retry.batchId).toBe(first.batchId);
    expect(retry.importedCount).toBe(150);
  });

  it("handles partially invalid bulk imports without discarding valid questions", async () => {
    const result = await bulkImportStructuredQuestions({
      adminId: "admin-1",
      questionSetId: "set-1",
      questions: [
        {
          questionType: "short_answer",
          promptMarkdown: "Valid short answer ____",
          difficulty: "easy",
          marks: 1,
          displayOrder: 1,
          status: "draft",
          shortAnswers: {
            expected: "Newton",
            alternatives: ["N"],
            caseSensitive: false,
            trimWhitespace: true,
            collapseWhitespace: true,
          },
        },
        {
          // Invalid MCQ: 0 correct options
          questionType: "mcq",
          promptMarkdown: "Invalid MCQ without correct option",
          difficulty: "medium",
          marks: 1,
          displayOrder: 2,
          status: "draft",
          options: [
            { label: "A", text: "One", isCorrect: false },
            { label: "B", text: "Two", isCorrect: false },
          ],
        },
      ],
    });

    expect(result.importedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.errors[0]?.index).toBe(1);
  });

  it("strictly protects answer keys and essay marking guides in student-facing DTOs", async () => {
    const mcq = await createStructuredQuestion({
      questionSetId: "set-1",
      questionType: "mcq",
      promptMarkdown: "What is the SI unit of force?",
      difficulty: "easy",
      marks: 2,
      displayOrder: 1,
      status: "published",
      explanationPrivate: "SECRET_ADMIN_NOTE",
      options: [
        { label: "A", text: "Joule", isCorrect: false },
        { label: "B", text: "Newton", isCorrect: true },
      ],
    });

    const essay = await createStructuredQuestion({
      questionSetId: "set-1",
      questionType: "essay",
      promptMarkdown: "Explain electrolysis.",
      difficulty: "hard",
      marks: 10,
      displayOrder: 2,
      status: "published",
      essayConfig: {
        expectedAnswer: "SECRET_MODEL_ANSWER",
        markingGuide: "SECRET_MARKING_GUIDE",
        minWords: 20,
        maxWords: 300,
        requiresManualGrading: true,
      },
    });

    const dtos = await fetchSanitizedQuestionsByIds([mcq.id, essay.id]);
    const serialized = JSON.stringify(dtos);

    expect(serialized).not.toContain("SECRET_ADMIN_NOTE");
    expect(serialized).not.toContain("SECRET_MODEL_ANSWER");
    expect(serialized).not.toContain("SECRET_MARKING_GUIDE");
    expect(serialized).not.toContain("isCorrect");
    expect(serialized).not.toContain("correct_option_id");
    expect(dtos[1]!.question_type).toBe("essay");
    expect(dtos[1]!.essay_constraints).toEqual({ min_words: 20, max_words: 300 });
  });

  it("never auto-marks essay answers as correct via string comparison", () => {
    const isCorrect = verifySubmittedAnswer(
      { questionType: "essay", essayText: "Exact match text" },
      [
        {
          id: "ans-1",
          correct_option_id: null,
          answer_text: "Exact match text",
          case_sensitive: false,
          trim_whitespace: true,
          collapse_whitespace: true,
          numeric_value: null,
          numeric_tolerance: null,
          tolerance_type: "absolute",
          expected_unit: null,
          unit_required: false,
        },
      ]
    );
    expect(isCorrect).toBe(false);
  });

  it("enforces admin authorization and rejects student/unauthenticated callers", async () => {
    await fakeDb.collection("profiles").doc("stu-1").set({
      email: "stu-1@example.com",
      full_name: "Student One",
      role: "student",
      is_active: true,
    });
    await fakeDb.collection("profiles").doc("admin-1").set({
      email: "admin-1@example.com",
      full_name: "Admin One",
      role: "admin",
      is_active: true,
    });

    currentAuthUser = null;
    const unauth = await requireAdmin();
    expect(unauth.errorResponse?.status).toBe(401);

    currentAuthUser = { userId: "stu-1", role: "student", is_active: true };
    const forbidden = await requireAdmin();
    expect(forbidden.errorResponse?.status).toBe(403);

    currentAuthUser = { userId: "admin-1", role: "admin", is_active: true };
    const allowed = await requireAdmin();
    expect(allowed.errorResponse).toBeUndefined();
    expect(allowed.ctx?.userId).toBe("admin-1");
  });

  it("archives subjects and topics while preserving historical records", async () => {
    currentAuthUser = { userId: "admin-1", role: "admin", is_active: true };
    await fakeDb.collection("assessment_attempts").doc("att-1").set({
      student_id: "stu-1",
      subject_id: "sub-1",
      topic_id: "top-1",
      score_percentage: 95,
      status: "completed",
    });

    const subReq = new NextRequest("http://localhost/api/admin/subjects/sub-1", {
      method: "PATCH",
      body: JSON.stringify({ isArchived: true }),
      headers: { "Content-Type": "application/json" },
    });
    const subRes = await patchSubject(subReq, { params: Promise.resolve({ id: "sub-1" }) });
    expect(subRes.status).toBe(200);
    const subSnap = await fakeDb.collection("subjects").doc("sub-1").get();
    expect(subSnap.data()?.is_archived).toBe(true);
    expect(subSnap.data()?.is_published).toBe(false);

    const topReq = new NextRequest("http://localhost/api/admin/topics/top-1", {
      method: "PATCH",
      body: JSON.stringify({ isArchived: true }),
      headers: { "Content-Type": "application/json" },
    });
    const topRes = await patchTopic(topReq, { params: Promise.resolve({ id: "top-1" }) });
    expect(topRes.status).toBe(200);
    const topSnap = await fakeDb.collection("topics").doc("top-1").get();
    expect(topSnap.data()?.is_archived).toBe(true);
    expect(topSnap.data()?.is_published).toBe(false);

    // Historical attempt remains untouched
    const attemptSnap = await fakeDb.collection("assessment_attempts").doc("att-1").get();
    expect(attemptSnap.exists).toBe(true);
    expect(attemptSnap.data()?.score_percentage).toBe(95);
  });
});
