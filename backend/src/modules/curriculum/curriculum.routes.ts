import { Router } from "express";
import { z } from "zod";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import {
  bulkImportQuestionsSchema,
  docIdSchema,
  questionInputSchema,
  questionSetInputSchema,
  reorderTopicsSchema,
  subjectInputSchema,
  topicInputSchema,
} from "../../utils/validation.js";
import {
  bumpQuestionSetVersion,
  createQuestionWithChildren,
  logAdminAudit,
  mapDbAcceptedAnswerToRecord,
  slugify,
  testQuestionValidation,
} from "./curriculum.service.js";
import type { SubmittedAnswerPayload } from "../../types/domain.js";

export const imagesRouter = Router();
imagesRouter.get("/:id", requireActiveUser, async (req, res) => {
  const id = String(req.params.id ?? "");
  if (!docIdSchema.safeParse(id).success) {
    throw Errors.validation("Invalid image ID");
  }
  const blob = await prisma.questionImageBlob.findUnique({ where: { id } });
  if (!blob) throw Errors.notFound("Image not found");

  const allowedMimes = new Set(["image/png", "image/jpeg", "image/webp"]);
  const mimeType = allowedMimes.has(blob.mimeType) ? blob.mimeType : "application/octet-stream";
  const buffer = Buffer.from(blob.dataBase64, "base64");

  res.setHeader("Content-Type", mimeType);
  res.setHeader("Content-Length", String(buffer.length));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, max-age=86400, immutable");
  res.send(buffer);
});

export const adminCurriculumRouter = Router();
adminCurriculumRouter.use(requireAdmin);

// --- SUBJECTS ---
adminCurriculumRouter.get("/subjects", async (_req, res) => {
  const subjects = await prisma.subject.findMany({
    orderBy: { displayOrder: "asc" },
    include: { _count: { select: { topics: true } } },
  });
  res.json({
    subjects: subjects.map((s) => ({
      id: s.id,
      title: s.title,
      slug: s.slug,
      subject_code: s.subjectCode,
      icon: s.icon,
      description: s.description,
      display_order: s.displayOrder,
      is_published: s.isPublished,
      is_archived: s.isArchived,
      topics_count: s._count.topics,
      created_at: s.createdAt.toISOString(),
      updated_at: s.updatedAt.toISOString(),
    })),
  });
});

adminCurriculumRouter.post("/subjects", validateBody(subjectInputSchema), async (req, res) => {
  const slug = req.body.slug || slugify(req.body.title);
  const subject = await prisma.subject.create({
    data: {
      title: req.body.title,
      slug,
      subjectCode: req.body.subjectCode || null,
      icon: req.body.icon ?? null,
      description: req.body.description,
      displayOrder: req.body.displayOrder,
      isPublished: req.body.isPublished,
      isArchived: req.body.isArchived,
    },
  });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "CREATE_SUBJECT",
    targetType: "subject",
    targetId: subject.id,
  });
  res.status(201).json({ subject });
});

adminCurriculumRouter.patch("/subjects/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const parsed = subjectInputSchema.partial().parse(req.body);
  const subject = await prisma.subject.update({
    where: { id },
    data: {
      ...(parsed.title !== undefined ? { title: parsed.title } : {}),
      ...(parsed.slug !== undefined ? { slug: parsed.slug } : {}),
      ...(parsed.subjectCode !== undefined ? { subjectCode: parsed.subjectCode } : {}),
      ...(parsed.icon !== undefined ? { icon: parsed.icon } : {}),
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.displayOrder !== undefined ? { displayOrder: parsed.displayOrder } : {}),
      ...(parsed.isPublished !== undefined ? { isPublished: parsed.isPublished } : {}),
      ...(parsed.isArchived !== undefined ? { isArchived: parsed.isArchived } : {}),
    },
  });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "UPDATE_SUBJECT",
    targetType: "subject",
    targetId: id,
  });
  res.json({ subject });
});

adminCurriculumRouter.delete("/subjects/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  await prisma.subject.update({ where: { id }, data: { isArchived: true, isPublished: false } });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "ARCHIVE_SUBJECT",
    targetType: "subject",
    targetId: id,
  });
  res.json({ ok: true });
});

// --- TOPICS ---
adminCurriculumRouter.get("/topics", async (req, res) => {
  const subjectId = typeof req.query.subjectId === "string" ? req.query.subjectId : undefined;
  const topics = await prisma.topic.findMany({
    where: subjectId ? { subjectId } : undefined,
    orderBy: [{ subjectId: "asc" }, { displayOrder: "asc" }],
  });
  res.json({
    topics: topics.map((t) => ({
      id: t.id,
      subject_id: t.subjectId,
      title: t.title,
      description: t.description,
      display_order: t.displayOrder,
      is_published: t.isPublished,
      is_archived: t.isArchived,
      mastery_threshold: t.masteryThreshold,
      created_at: t.createdAt.toISOString(),
      updated_at: t.updatedAt.toISOString(),
    })),
  });
});

adminCurriculumRouter.post("/topics", validateBody(topicInputSchema), async (req, res) => {
  const topic = await prisma.topic.create({
    data: {
      subjectId: req.body.subjectId,
      title: req.body.title,
      description: req.body.description,
      displayOrder: req.body.displayOrder,
      isPublished: req.body.isPublished,
      isArchived: req.body.isArchived,
      masteryThreshold: req.body.masteryThreshold,
    },
  });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "CREATE_TOPIC",
    targetType: "topic",
    targetId: topic.id,
  });
  res.status(201).json({ topic });
});

adminCurriculumRouter.post("/topics/reorder", validateBody(reorderTopicsSchema), async (req, res) => {
  const { subjectId, orderedTopicIds } = req.body;
  await prisma.$transaction(
    orderedTopicIds.map((topicId: string, idx: number) =>
      prisma.topic.updateMany({
        where: { id: topicId, subjectId },
        data: { displayOrder: idx + 1 },
      })
    )
  );
  res.json({ ok: true });
});

adminCurriculumRouter.patch("/topics/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const parsed = topicInputSchema.partial().parse(req.body);
  const topic = await prisma.topic.update({
    where: { id },
    data: {
      ...(parsed.title !== undefined ? { title: parsed.title } : {}),
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.displayOrder !== undefined ? { displayOrder: parsed.displayOrder } : {}),
      ...(parsed.isPublished !== undefined ? { isPublished: parsed.isPublished } : {}),
      ...(parsed.isArchived !== undefined ? { isArchived: parsed.isArchived } : {}),
      ...(parsed.masteryThreshold !== undefined ? { masteryThreshold: parsed.masteryThreshold } : {}),
    },
  });
  res.json({ topic });
});

adminCurriculumRouter.delete("/topics/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  await prisma.topic.update({ where: { id }, data: { isArchived: true, isPublished: false } });
  res.json({ ok: true });
});

// --- QUESTION SETS ---
adminCurriculumRouter.get("/question-sets", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : undefined;
  const sets = await prisma.questionSet.findMany({
    where: topicId ? { topicId } : undefined,
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { questions: true } } },
  });
  res.json({
    questionSets: sets.map((s) => ({
      id: s.id,
      topic_id: s.topicId,
      title: s.title,
      description: s.description,
      is_active: s.isActive,
      is_published: s.isPublished,
      is_archived: s.isArchived,
      version: s.version,
      questions_count: s._count.questions,
      created_at: s.createdAt.toISOString(),
    })),
  });
});

adminCurriculumRouter.post("/question-sets", validateBody(questionSetInputSchema), async (req, res) => {
  const qSet = await prisma.questionSet.create({
    data: {
      topicId: req.body.topicId,
      title: req.body.title,
      description: req.body.description,
      isActive: req.body.isActive,
      isPublished: req.body.isPublished,
    },
  });
  res.status(201).json({ questionSet: qSet });
});

adminCurriculumRouter.patch("/question-sets/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const parsed = questionSetInputSchema.partial().parse(req.body);
  const qSet = await prisma.questionSet.update({
    where: { id },
    data: {
      ...(parsed.title !== undefined ? { title: parsed.title } : {}),
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
      ...(parsed.isPublished !== undefined ? { isPublished: parsed.isPublished } : {}),
    },
  });
  await bumpQuestionSetVersion(id);
  res.json({ questionSet: qSet });
});

adminCurriculumRouter.delete("/question-sets/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  await prisma.questionSet.update({
    where: { id },
    data: { isArchived: true, isActive: false, isPublished: false },
  });
  res.json({ ok: true });
});

// --- QUESTIONS (Paginated) ---
adminCurriculumRouter.get("/questions", async (req, res) => {
  const questionSetId = typeof req.query.questionSetId === "string" ? req.query.questionSetId : undefined;
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));

  const where = {
    ...(questionSetId ? { questionSetId } : {}),
    ...(topicId ? { topicId } : {}),
    ...(status ? { status: status as "draft" | "needs_review" | "published" | "archived" } : {}),
  };

  const [total, items] = await Promise.all([
    prisma.question.count({ where }),
    prisma.question.findMany({
      where,
      orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        options: { orderBy: { displayOrder: "asc" } },
        acceptedAnswers: true,
        images: true,
      },
    }),
  ]);

  res.json({
    questions: items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
});

adminCurriculumRouter.post("/questions", validateBody(questionInputSchema), async (req, res) => {
  const question = await createQuestionWithChildren(req.body);
  res.status(201).json({ question });
});

adminCurriculumRouter.get("/questions/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const question = await prisma.question.findUnique({
    where: { id },
    include: { options: { orderBy: { displayOrder: "asc" } }, acceptedAnswers: true, images: true },
  });
  if (!question) throw Errors.notFound("Question not found");
  res.json({ question });
});

adminCurriculumRouter.patch("/questions/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const parsed = questionInputSchema.partial().parse(req.body);
  const existing = await prisma.question.findUnique({ where: { id } });
  if (!existing) throw Errors.notFound("Question not found");

  const updated = await prisma.question.update({
    where: { id },
    data: {
      ...(parsed.promptMarkdown !== undefined ? { promptMarkdown: parsed.promptMarkdown } : {}),
      ...(parsed.difficulty !== undefined ? { difficulty: parsed.difficulty } : {}),
      ...(parsed.marks !== undefined ? { marks: Math.round(parsed.marks) } : {}),
      ...(parsed.displayOrder !== undefined ? { displayOrder: parsed.displayOrder } : {}),
      ...(parsed.status !== undefined ? { status: parsed.status } : {}),
      ...(parsed.explanationPrivate !== undefined
        ? { explanationPrivate: parsed.explanationPrivate }
        : {}),
    },
  });
  await bumpQuestionSetVersion(existing.questionSetId);
  res.json({ question: updated });
});

adminCurriculumRouter.delete("/questions/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const existing = await prisma.question.findUnique({ where: { id } });
  if (!existing) throw Errors.notFound("Question not found");
  await prisma.question.update({ where: { id }, data: { status: "archived" } });
  await bumpQuestionSetVersion(existing.questionSetId);
  res.json({ ok: true });
});

adminCurriculumRouter.post(
  "/questions/bulk-action",
  validateBody(
    z.object({
      questionIds: z.array(docIdSchema).min(1).max(250),
      action: z.enum(["publish", "archive", "draft"]),
    })
  ),
  async (req, res) => {
    const statusMap = {
      publish: "published",
      archive: "archived",
      draft: "draft",
    } as const;
    const action = req.body.action as keyof typeof statusMap;
    await prisma.question.updateMany({
      where: { id: { in: req.body.questionIds } },
      data: { status: statusMap[action] },
    });
    res.json({ ok: true, updatedCount: req.body.questionIds.length });
  }
);

adminCurriculumRouter.post(
  "/questions/import",
  validateBody(bulkImportQuestionsSchema),
  async (req, res) => {
    const { questionSetId, sourceType, questions } = req.body;
    const qSet = await prisma.questionSet.findUnique({
      where: { id: questionSetId },
      include: { topic: true },
    });
    if (!qSet) throw Errors.notFound("Question set not found");

    const batch = await prisma.importBatch.create({
      data: {
        subjectId: qSet.topic.subjectId,
        topicId: qSet.topicId,
        questionSetId,
        adminId: req.authUser!.id,
        sourceFormat: sourceType,
        totalRows: questions.length,
        importedCount: 0,
        failedCount: 0,
      },
    });

    const createdIds: string[] = [];
    for (const q of questions) {
      const created = await createQuestionWithChildren({ ...q, questionSetId }, batch.id);
      createdIds.push(created.id);
    }

    await prisma.importBatch.update({
      where: { id: batch.id },
      data: { importedCount: createdIds.length, status: "completed" },
    });

    res.status(201).json({
      batchId: batch.id,
      importedCount: createdIds.length,
      questionIds: createdIds,
    });
  }
);

adminCurriculumRouter.post("/questions/test-validation", async (req, res) => {
  const { questionId, submitted } = req.body as {
    questionId: string;
    submitted: SubmittedAnswerPayload;
  };
  const answers = await prisma.acceptedAnswer.findMany({ where: { questionId } });
  const mapped = answers.map(mapDbAcceptedAnswerToRecord);
  const result = testQuestionValidation(submitted, mapped);
  res.json({ result });
});

adminCurriculumRouter.get("/import-batches", async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
  const batches = await prisma.importBatch.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  res.json({ batches });
});

adminCurriculumRouter.post(
  "/uploads/question-image",
  validateBody(
    z.object({
      mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
      dataBase64: z.string().min(10).max(5_000_000),
    })
  ),
  async (req, res) => {
    const byteSize = Buffer.byteLength(req.body.dataBase64, "base64");
    const blob = await prisma.questionImageBlob.create({
      data: {
        mimeType: req.body.mimeType,
        dataBase64: req.body.dataBase64,
        byteSize,
        createdBy: req.authUser!.id,
      },
    });
    res.status(201).json({
      id: blob.id,
      public_url: `/api/images/${blob.id}`,
      byteSize,
    });
  }
);
