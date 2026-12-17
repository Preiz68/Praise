import { Router } from "express";
import { z } from "zod";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { shuffleArray } from "../../utils/shuffle.js";
import { calculatePercentage } from "../../services/scoring.service.js";
import { validateSubmittedAnswerWithDetails } from "../../services/answer-verification.service.js";
import { mapDbAcceptedAnswerToRecord } from "../curriculum/curriculum.service.js";
import { docIdSchema, submitAnswerPayloadSchema } from "../../utils/validation.js";
import type { SubmittedAnswerPayload } from "../../types/domain.js";

export const practiceRouter = Router();
practiceRouter.use(requireActiveUser);

practiceRouter.get("/topics", async (_req, res) => {
  const [subjects, sets] = await Promise.all([
    prisma.subject.findMany({
      where: { isPublished: true, isArchived: false },
      orderBy: { displayOrder: "asc" },
    }),
    prisma.practiceQuestionSet.findMany({
      where: { isPublished: true, isWithdrawn: false },
      include: {
        topic: { select: { id: true, title: true } },
        _count: { select: { questions: true } },
      },
    }),
  ]);

  res.json({
    subjects: subjects.map((s) => ({
      id: s.id,
      title: s.title,
      sets: sets
        .filter((set) => set.subjectId === s.id)
        .map((set) => ({
          id: set.id,
          title: set.title,
          description: set.description,
          topicId: set.topicId,
          topicTitle: set.topic?.title ?? null,
          questionCount: set._count.questions,
        })),
    })),
  });
});

practiceRouter.post(
  "/start",
  validateBody(
    z.object({
      practiceQuestionSetId: docIdSchema.optional(),
      subjectId: docIdSchema.optional(),
      topicId: docIdSchema.optional(),
      questionCount: z.number().int().min(1).max(100).optional(),
    })
  ),
  async (req, res) => {
    const { practiceQuestionSetId, subjectId, topicId, questionCount } = req.body;
    const set = practiceQuestionSetId
      ? await prisma.practiceQuestionSet.findUnique({ where: { id: practiceQuestionSetId } })
      : await prisma.practiceQuestionSet.findFirst({
          where: {
            isPublished: true,
            isWithdrawn: false,
            ...(subjectId ? { subjectId } : {}),
            ...(topicId ? { topicId } : {}),
          },
        });

    if (!set || !set.isPublished || set.isWithdrawn) {
      throw Errors.notFound("Practice question set not found");
    }

    const questions = await prisma.practiceQuestion.findMany({
      where: { practiceQuestionSetId: set.id, status: "published" },
      include: { options: { orderBy: { displayOrder: "asc" } } },
    });

    if (questions.length === 0) {
      throw Errors.notFound("No published practice questions available");
    }

    const selected = shuffleArray(questions).slice(
      0,
      Math.min(questionCount ?? questions.length, questions.length)
    );
    const questionOrder = selected.map((q) => q.id);
    const optionOrders: Record<string, string[]> = {};
    for (const q of selected) {
      optionOrders[q.id] = shuffleArray(q.options).map((o) => o.id);
    }

    const attempt = await prisma.practiceAttempt.create({
      data: {
        studentId: req.authUser!.id,
        subjectId: set.subjectId,
        topicId: set.topicId,
        practiceQuestionSetId: set.id,
        status: "in_progress",
        totalQuestions: selected.length,
        questionOrder,
        optionOrders,
      },
    });

    res.status(201).json({
      attempt: {
        id: attempt.id,
        subjectId: attempt.subjectId,
        topicId: attempt.topicId,
        totalQuestions: attempt.totalQuestions,
        startedAt: attempt.startedAt.toISOString(),
      },
      questions: selected.map((q) => ({
        id: q.id,
        question_type: q.questionType,
        prompt_markdown: q.promptMarkdown,
        difficulty: q.difficulty,
        display_order: q.displayOrder,
        marks: q.marks,
        requires_unit: q.requiresUnit,
        max_length: q.maxLength,
        options: (optionOrders[q.id] ?? [])
          .map((oid) => q.options.find((o) => o.id === oid))
          .filter((o): o is NonNullable<typeof o> => Boolean(o))
          .map((o, idx) => ({
            id: o.id,
            option_label: idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1),
            option_text: o.optionText,
            display_order: idx + 1,
          })),
        images: [],
      })),
    });
  }
);

practiceRouter.post(
  "/:attemptId/submit",
  validateBody(submitAnswerPayloadSchema),
  async (req, res) => {
    const attemptId = String(req.params.attemptId ?? "");
    const studentId = req.authUser!.id;
    const { questionId, activeDurationSeconds, ...answerFields } = req.body;

    const attempt = await prisma.practiceAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.studentId !== studentId) {
      throw Errors.notFound("Practice attempt not found");
    }
    if (attempt.status !== "in_progress") {
      throw Errors.conflict("Practice attempt already completed");
    }

    const question = await prisma.practiceQuestion.findUnique({
      where: { id: questionId },
      include: { acceptedAnswers: true },
    });
    if (!question) throw Errors.notFound("Practice question not found");

    const acceptedRecords = question.acceptedAnswers.map(mapDbAcceptedAnswerToRecord);
    const verification = validateSubmittedAnswerWithDetails(
      answerFields as SubmittedAnswerPayload,
      acceptedRecords
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.practiceResponse.upsert({
        where: { attemptId_practiceQuestionId: { attemptId, practiceQuestionId: questionId } },
        update: {
          submittedPayload: answerFields as object,
          isCorrect: verification.isCorrect,
          answeredAt: new Date(),
        },
        create: {
          attemptId,
          studentId,
          practiceQuestionId: questionId,
          submittedPayload: answerFields as object,
          isCorrect: verification.isCorrect,
        },
      });

      const responses = await tx.practiceResponse.findMany({ where: { attemptId } });
      const correctCount = responses.filter((r) => r.isCorrect).length;
      const scorePercentage = calculatePercentage(correctCount, attempt.totalQuestions);
      const completed = responses.length >= attempt.totalQuestions;

      return tx.practiceAttempt.update({
        where: { id: attemptId },
        data: {
          answeredCount: responses.length,
          correctCount,
          incorrectCount: Math.max(0, responses.length - correctCount),
          scorePercentage,
          status: completed ? "completed" : "in_progress",
          completedAt: completed ? new Date() : null,
          ...(activeDurationSeconds !== undefined ? { activeDurationSeconds } : {}),
        },
      });
    });

    res.json({
      isCorrect: verification.isCorrect,
      explanation: question.explanationPrivate,
      answeredCount: updated.answeredCount,
      totalQuestions: updated.totalQuestions,
      correctCount: updated.correctCount,
      scorePercentage: updated.scorePercentage,
      completed: updated.status === "completed",
    });
  }
);

practiceRouter.post("/:attemptId/terminate", async (req, res) => {
  const attemptId = String(req.params.attemptId ?? "");
  const attempt = await prisma.practiceAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.studentId !== req.authUser!.id) {
    throw Errors.notFound("Practice attempt not found");
  }
  if (attempt.status === "in_progress") {
    await prisma.practiceAttempt.update({
      where: { id: attemptId },
      data: { status: "completed", completedAt: new Date() },
    });
  }
  res.json({ ok: true });
});

practiceRouter.get("/history", async (req, res) => {
  const attempts = await prisma.practiceAttempt.findMany({
    where: { studentId: req.authUser!.id },
    orderBy: { startedAt: "desc" },
    take: 50,
    include: {
      subject: { select: { title: true } },
      topic: { select: { title: true } },
    },
  });
  res.json({ attempts });
});

// Admin practice management
export const adminPracticeRouter = Router();
adminPracticeRouter.use(requireAdmin);

adminPracticeRouter.get("/sets", async (_req, res) => {
  const sets = await prisma.practiceQuestionSet.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      subject: { select: { title: true } },
      _count: { select: { questions: true } },
    },
  });
  res.json({
    practiceSets: sets.map((s) => ({
      id: s.id,
      subject_id: s.subjectId,
      topic_id: s.topicId,
      title: s.title,
      description: s.description,
      is_published: s.isPublished,
      subjects: { title: s.subject.title },
      questions_count: s._count.questions,
    })),
  });
});

adminPracticeRouter.post("/sets", async (req, res) => {
  const { subjectId, topicId, title, description, isPublished } = req.body as {
    subjectId: string;
    topicId?: string;
    title: string;
    description?: string;
    isPublished?: boolean;
  };
  const set = await prisma.practiceQuestionSet.create({
    data: {
      subjectId,
      topicId: topicId ?? null,
      title,
      description: description ?? "",
      isPublished: Boolean(isPublished),
    },
  });
  res.status(201).json({ practiceSet: set });
});

adminPracticeRouter.get("/questions", async (req, res) => {
  const setId =
    typeof req.query.practiceSetId === "string"
      ? req.query.practiceSetId
      : typeof req.query.setId === "string"
        ? req.query.setId
        : undefined;
  const questions = await prisma.practiceQuestion.findMany({
    where: setId ? { practiceQuestionSetId: setId } : undefined,
    include: { options: true, acceptedAnswers: true },
    take: 100,
  });
  res.json({
    questions: questions.map((q) => ({
      id: q.id,
      question_type: q.questionType,
      prompt_markdown: q.promptMarkdown,
      status: q.status,
      difficulty: q.difficulty,
      marks: q.marks,
    })),
  });
});

adminPracticeRouter.post("/questions", async (req, res) => {
  const body = req.body as {
    practiceQuestionSetId: string;
    subjectId: string;
    topicId?: string;
    questionType: "mcq" | "multiple_select" | "short_answer" | "numerical" | "essay";
    promptMarkdown: string;
    difficulty?: "easy" | "medium" | "hard" | "very_hard";
    marks?: number;
    explanationPrivate?: string;
    options?: Array<{ label: string; text: string; isCorrect: boolean }>;
    expectedAnswer?: string;
  };
  const q = await prisma.practiceQuestion.create({
    data: {
      practiceQuestionSetId: body.practiceQuestionSetId,
      subjectId: body.subjectId,
      topicId: body.topicId ?? null,
      questionType: body.questionType,
      promptMarkdown: body.promptMarkdown,
      difficulty: body.difficulty ?? "medium",
      marks: body.marks ?? 1,
      explanationPrivate: body.explanationPrivate ?? null,
      options: body.options?.length
        ? {
            create: body.options.map((o, i) => ({
              optionLabel: o.label,
              optionText: o.text,
              displayOrder: i + 1,
              isCorrect: o.isCorrect,
            })),
          }
        : undefined,
      acceptedAnswers: body.expectedAnswer
        ? {
            create: [{ answerText: body.expectedAnswer, normalizedText: body.expectedAnswer.trim().toLowerCase() }],
          }
        : undefined,
    },
  });
  res.status(201).json({ question: q });
});
