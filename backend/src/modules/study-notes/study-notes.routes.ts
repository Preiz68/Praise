import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { logAdminAudit, slugify } from "../curriculum/curriculum.service.js";
import {
  assertStudentSubjectAccess,
  getAuthorizedStudentSubjectIds,
} from "../departments/departments.service.js";
import { getStudentCurriculumWithProgress } from "../users/analytics.service.js";

const UNSAFE_SCRIPT_PATTERN = /<\s*script\b|javascript\s*:|on(?:error|load|click|mouseover)\s*=/i;

function assertSafeAcademicText(val: string, ctx: z.RefinementCtx) {
  if (UNSAFE_SCRIPT_PATTERN.test(val)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Content contains disallowed script or unsafe HTML attributes.",
    });
  }
}

const safeText = (maxLen: number) =>
  z.string().max(maxLen).superRefine(assertSafeAcademicText);

const blockMetadataSchema = z
  .object({
    items: z.array(safeText(2000)).max(50).optional(),
    headers: z.array(safeText(300)).max(15).optional(),
    rows: z.array(z.array(safeText(1000)).max(15)).max(60).optional(),
    imageUrl: z
      .string()
      .trim()
      .max(1000)
      .refine(
        (url) => !url || url.startsWith("/api/images/") || /^https:\/\//i.test(url),
        "Image URL must be an uploaded platform image or HTTPS URL"
      )
      .optional(),
    altText: safeText(300).optional(),
    caption: safeText(500).optional(),
  })
  .optional();

const studyNoteBlockInputSchema = z.object({
  type: z.enum([
    "EXPLANATION",
    "REACTION",
    "EQUATION",
    "WORKED_EXAMPLE",
    "SUBHEADING",
    "BULLET_LIST",
    "TABLE",
    "IMAGE",
  ]),
  label: safeText(120).optional().nullable(),
  content: safeText(12000).default(""),
  metadata: blockMetadataSchema,
});

const studyNotePointInputSchema = z.object({
  statement: safeText(8000).transform((s) => s.trim()),
  blocks: z.array(studyNoteBlockInputSchema).max(30).default([]),
});

const studyNoteSaveSchema = z.object({
  subjectId: z.string().min(1, "Subject is required"),
  topicId: z.string().min(1, "Topic is required"),
  title: safeText(200).transform((s) => s.trim()).refine((s) => s.length >= 2, "Title is too short"),
  summary: safeText(600).default(""),
  displayOrder: z.number().int().min(1).max(1000).default(1),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  points: z.array(studyNotePointInputSchema).max(250).default([]),
});

async function buildUniqueNoteSlug(topicId: string, title: string, excludeNoteId?: string) {
  const base = slugify(title) || "study-note";
  let candidate = base;
  let counter = 2;

  while (true) {
    const existing = await prisma.studyNote.findUnique({
      where: { topicId_slug: { topicId, slug: candidate } },
      select: { id: true },
    });
    if (!existing || existing.id === excludeNoteId) {
      return candidate;
    }
    candidate = `${base}-${counter}`;
    counter++;
  }
}

function serializeFullNote(note: {
  id: string;
  subjectId: string;
  topicId: string;
  title: string;
  slug: string;
  summary: string;
  status: string;
  version: number;
  displayOrder: number;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  subject?: { id: string; title: string; subjectCode: string | null };
  topic?: { id: string; title: string; displayOrder: number };
  points: Array<{
    id: string;
    position: number;
    statement: string;
    blocks: Array<{
      id: string;
      position: number;
      type: string;
      label: string | null;
      content: string;
      metadata: Prisma.JsonValue | null;
    }>;
  }>;
}) {
  return {
    id: note.id,
    subjectId: note.subjectId,
    subjectTitle: note.subject?.title,
    subjectCode: note.subject?.subjectCode ?? null,
    topicId: note.topicId,
    topicTitle: note.topic?.title,
    title: note.title,
    slug: note.slug,
    summary: note.summary,
    status: note.status,
    version: note.version,
    displayOrder: note.displayOrder,
    publishedAt: note.publishedAt?.toISOString() ?? null,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
    subject: note.subject ?? null,
    topic: note.topic ?? null,
    points: note.points.map((pt, pIdx) => ({
      id: pt.id,
      position: pIdx + 1,
      statement: pt.statement,
      blocks: pt.blocks.map((blk, bIdx) => ({
        id: blk.id,
        position: bIdx + 1,
        type: blk.type,
        label: blk.label,
        content: blk.content,
        metadata: blk.metadata ?? undefined,
      })),
    })),
  };
}

// ============================================================================
// STUDENT STUDY & NOTES ROUTERS
// ============================================================================

export const studentStudyRouter = Router();
studentStudyRouter.use(requireActiveUser);

studentStudyRouter.get("/subjects", async (req, res) => {
  const studentId = req.authUser!.id;
  const access = await getAuthorizedStudentSubjectIds(studentId);
  if (access.subjectIds.length === 0) {
    return res.json({
      department: access.departmentId
        ? { id: access.departmentId, code: access.departmentCode, name: access.departmentName }
        : null,
      onboardingCompleted: access.onboardingCompleted,
      subjects: [],
    });
  }

  const [curriculumSubjects, noteCounts, practiceSets] = await Promise.all([
    getStudentCurriculumWithProgress(studentId),
    prisma.studyNote.groupBy({
      by: ["subjectId"],
      where: {
        subjectId: { in: access.subjectIds },
        status: "PUBLISHED",
        topic: { isPublished: true, isArchived: false },
      },
      _count: { id: true },
    }),
    prisma.practiceQuestionSet.findMany({
      where: {
        subjectId: { in: access.subjectIds },
        isPublished: true,
        isWithdrawn: false,
      },
      include: {
        _count: { select: { questions: { where: { status: "published" } } } },
      },
    }),
  ]);

  const noteCountMap = new Map(noteCounts.map((n) => [n.subjectId, n._count.id]));
  const practiceBySubject = new Map<string, { setsCount: number; questionsCount: number }>();
  for (const ps of practiceSets) {
    const curr = practiceBySubject.get(ps.subjectId) ?? { setsCount: 0, questionsCount: 0 };
    curr.setsCount += 1;
    curr.questionsCount += ps._count.questions;
    practiceBySubject.set(ps.subjectId, curr);
  }

  res.json({
    department: access.departmentId
      ? { id: access.departmentId, code: access.departmentCode, name: access.departmentName }
      : null,
    onboardingCompleted: access.onboardingCompleted,
    subjects: curriculumSubjects.map((s) => ({
      ...s,
      publishedNotesCount: noteCountMap.get(s.id) ?? 0,
      practiceSetsCount: practiceBySubject.get(s.id)?.setsCount ?? 0,
      practiceQuestionsCount: practiceBySubject.get(s.id)?.questionsCount ?? 0,
    })),
  });
});

export const subjectNotesRouter = Router();
subjectNotesRouter.use(requireActiveUser);

subjectNotesRouter.get("/:subjectId/notes", async (req, res) => {
  const studentId = req.authUser!.id;
  const subjectId = String(req.params.subjectId ?? "");

  await assertStudentSubjectAccess(studentId, subjectId);

  const [subject, topics, notes] = await Promise.all([
    prisma.subject.findUnique({
      where: { id: subjectId },
      select: { id: true, title: true, slug: true, subjectCode: true, description: true },
    }),
    prisma.topic.findMany({
      where: { subjectId, isPublished: true, isArchived: false },
      orderBy: { displayOrder: "asc" },
      select: { id: true, title: true, description: true, displayOrder: true },
    }),
    prisma.studyNote.findMany({
      where: {
        subjectId,
        status: "PUBLISHED",
        topic: { isPublished: true, isArchived: false },
      },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        _count: { select: { points: true } },
      },
    }),
  ]);

  if (!subject) {
    throw Errors.notFound("Subject not found");
  }

  res.json({
    subject,
    topics: topics.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      displayOrder: t.displayOrder,
      notes: notes
        .filter((n) => n.topicId === t.id)
        .map((n) => ({
          id: n.id,
          topicId: n.topicId,
          title: n.title,
          slug: n.slug,
          summary: n.summary,
          displayOrder: n.displayOrder,
          pointsCount: n._count.points,
          publishedAt: n.publishedAt?.toISOString() ?? null,
          updatedAt: n.updatedAt.toISOString(),
        })),
    })),
  });
});

export const publicStudyNoteDetailRouter = Router();
publicStudyNoteDetailRouter.use(requireActiveUser);

publicStudyNoteDetailRouter.get("/", async (req, res) => {
  const studentId = req.authUser!.id;
  const subjectId = typeof req.query.subjectId === "string" ? req.query.subjectId : undefined;
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : undefined;

  let authorizedSubjectIds: string[] | null = null;
  if (req.authUser!.role === "student") {
    const authSet = await getAuthorizedStudentSubjectIds(studentId);
    if (!authSet.onboardingCompleted || authSet.subjectIds.length === 0) {
      return res.json({ notes: [] });
    }
    if (subjectId && !authSet.subjectIds.includes(subjectId)) {
      throw Errors.forbidden(
        "You do not have access to this subject.",
        "SUBJECT_ACCESS_DENIED"
      );
    }
    authorizedSubjectIds = authSet.subjectIds;
  }

  const notes = await prisma.studyNote.findMany({
    where: {
      status: "PUBLISHED",
      ...(subjectId ? { subjectId } : {}),
      ...(topicId ? { topicId } : {}),
      ...(authorizedSubjectIds ? { subjectId: { in: authorizedSubjectIds } } : {}),
      subject: { isPublished: true, isArchived: false },
      topic: { isPublished: true, isArchived: false },
    },
    orderBy: [
      { subject: { displayOrder: "asc" } },
      { topic: { displayOrder: "asc" } },
      { displayOrder: "asc" },
    ],
    include: {
      subject: { select: { id: true, title: true, subjectCode: true } },
      topic: { select: { id: true, title: true, displayOrder: true } },
      _count: { select: { points: true } },
    },
  });

  res.json({
    notes: notes.map((n) => ({
      id: n.id,
      subjectId: n.subjectId,
      subjectTitle: n.subject.title,
      subjectCode: n.subject.subjectCode,
      topicId: n.topicId,
      topicTitle: n.topic.title,
      topicOrder: n.topic.displayOrder,
      title: n.title,
      slug: n.slug,
      summary: n.summary,
      status: n.status,
      version: n.version,
      pointsCount: n._count.points,
      publishedAt: n.publishedAt?.toISOString() ?? null,
      updatedAt: n.updatedAt.toISOString(),
    })),
  });
});

publicStudyNoteDetailRouter.get("/:noteId", async (req, res) => {
  const studentId = req.authUser!.id;
  const noteId = String(req.params.noteId ?? "");

  const note = await prisma.studyNote.findUnique({
    where: { id: noteId },
    include: {
      subject: { select: { id: true, title: true, subjectCode: true, isPublished: true, isArchived: true } },
      topic: { select: { id: true, title: true, displayOrder: true, isPublished: true, isArchived: true } },
      points: {
        orderBy: { position: "asc" },
        include: {
          blocks: { orderBy: { position: "asc" } },
        },
      },
    },
  });

  if (
    !note ||
    note.status !== "PUBLISHED" ||
    !note.subject.isPublished ||
    note.subject.isArchived ||
    !note.topic.isPublished ||
    note.topic.isArchived
  ) {
    throw Errors.notFound("Study note not found or unpublished", "NOTE_NOT_FOUND");
  }

  if (req.authUser!.role === "student") {
    await assertStudentSubjectAccess(studentId, note.subjectId);
  }

  const siblingNotes = await prisma.studyNote.findMany({
    where: {
      subjectId: note.subjectId,
      status: "PUBLISHED",
      topic: { isPublished: true, isArchived: false },
    },
    select: {
      id: true,
      title: true,
      displayOrder: true,
      createdAt: true,
      topic: { select: { id: true, title: true, displayOrder: true } },
    },
  });

  siblingNotes.sort((a, b) => {
    if (a.topic.displayOrder !== b.topic.displayOrder) {
      return a.topic.displayOrder - b.topic.displayOrder;
    }
    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  const idx = siblingNotes.findIndex((n) => n.id === note.id);
  const previousNote =
    idx > 0
      ? {
          id: siblingNotes[idx - 1]!.id,
          title: siblingNotes[idx - 1]!.title,
          topicTitle: siblingNotes[idx - 1]!.topic.title,
        }
      : null;
  const nextNote =
    idx >= 0 && idx < siblingNotes.length - 1
      ? {
          id: siblingNotes[idx + 1]!.id,
          title: siblingNotes[idx + 1]!.title,
          topicTitle: siblingNotes[idx + 1]!.topic.title,
        }
      : null;

  res.json({
    note: serializeFullNote(note),
    previousNote,
    nextNote,
  });
});

// ============================================================================
// ADMIN STUDY NOTES MANAGEMENT ROUTER (/api/admin/study-notes)
// ============================================================================

export const adminStudyNotesRouter = Router();
adminStudyNotesRouter.use(requireAdmin);

adminStudyNotesRouter.get("/", async (req, res) => {
  const subjectId =
    typeof req.query.subjectId === "string" && req.query.subjectId ? req.query.subjectId : undefined;
  const topicId =
    typeof req.query.topicId === "string" && req.query.topicId ? req.query.topicId : undefined;
  const status =
    typeof req.query.status === "string" && req.query.status !== "all"
      ? (req.query.status as "DRAFT" | "PUBLISHED" | "ARCHIVED")
      : undefined;
  const search =
    typeof req.query.search === "string" && req.query.search.trim()
      ? req.query.search.trim()
      : undefined;

  const notes = await prisma.studyNote.findMany({
    where: {
      ...(subjectId ? { subjectId } : {}),
      ...(topicId ? { topicId } : {}),
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              { summary: { contains: search, mode: "insensitive" } },
              { topic: { title: { contains: search, mode: "insensitive" } } },
              { subject: { title: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: {
      subject: { select: { id: true, title: true, subjectCode: true } },
      topic: { select: { id: true, title: true, displayOrder: true } },
      _count: { select: { points: true } },
    },
    orderBy: [
      { subject: { displayOrder: "asc" } },
      { topic: { displayOrder: "asc" } },
      { displayOrder: "asc" },
      { updatedAt: "desc" },
    ],
  });

  res.json({
    notes: notes.map((n) => ({
      id: n.id,
      subjectId: n.subjectId,
      topicId: n.topicId,
      title: n.title,
      slug: n.slug,
      summary: n.summary,
      status: n.status,
      version: n.version,
      displayOrder: n.displayOrder,
      pointsCount: n._count.points,
      subject: n.subject,
      topic: n.topic,
      publishedAt: n.publishedAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    })),
  });
});

adminStudyNotesRouter.get("/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const note = await prisma.studyNote.findUnique({
    where: { id },
    include: {
      subject: { select: { id: true, title: true, subjectCode: true } },
      topic: { select: { id: true, title: true, displayOrder: true } },
      points: {
        orderBy: { position: "asc" },
        include: { blocks: { orderBy: { position: "asc" } } },
      },
    },
  });

  if (!note) throw Errors.notFound("Study note not found");

  res.json({ note: serializeFullNote(note) });
});

adminStudyNotesRouter.post("/", validateBody(studyNoteSaveSchema), async (req, res) => {
  const { subjectId, topicId, title, summary, displayOrder, status, points } = req.body;

  const topic = await prisma.topic.findUnique({
    where: { id: topicId },
    select: { id: true, subjectId: true },
  });
  if (!topic || topic.subjectId !== subjectId) {
    throw Errors.validation("Selected topic does not belong to the selected subject.");
  }

  const validPoints = points.filter(
    (p: { statement: string; blocks: unknown[] }) => p.statement.length > 0 || p.blocks.length > 0
  );
  const nextStatus = status ?? "DRAFT";

  if (nextStatus === "PUBLISHED" && validPoints.length === 0) {
    throw Errors.validation("Add at least one numbered point before publishing a study note.");
  }

  const slug = await buildUniqueNoteSlug(topicId, title);
  const now = new Date();

  const created = await prisma.$transaction(async (tx) => {
    const note = await tx.studyNote.create({
      data: {
        subjectId,
        topicId,
        title,
        slug,
        summary: summary ?? "",
        displayOrder,
        status: nextStatus,
        publishedAt: nextStatus === "PUBLISHED" ? now : null,
        createdBy: req.authUser!.id,
      },
    });

    for (let i = 0; i < validPoints.length; i++) {
      const pt = validPoints[i]!;
      const createdPt = await tx.studyNotePoint.create({
        data: {
          noteId: note.id,
          position: i + 1,
          statement: pt.statement,
        },
      });

      if (pt.blocks.length > 0) {
        await tx.studyNoteBlock.createMany({
          data: pt.blocks.map(
            (
              blk: {
                type:
                  | "EXPLANATION"
                  | "REACTION"
                  | "EQUATION"
                  | "WORKED_EXAMPLE"
                  | "SUBHEADING"
                  | "BULLET_LIST"
                  | "TABLE"
                  | "IMAGE";
                label?: string | null;
                content: string;
                metadata?: Record<string, unknown>;
              },
              bIdx: number
            ) => ({
              pointId: createdPt.id,
              position: bIdx + 1,
              type: blk.type,
              label: blk.label?.trim() || null,
              content: blk.content ?? "",
              metadata: blk.metadata ? (blk.metadata as Prisma.InputJsonValue) : Prisma.JsonNull,
            })
          ),
        });
      }
    }

    return tx.studyNote.findUniqueOrThrow({
      where: { id: note.id },
      include: {
        subject: { select: { id: true, title: true, subjectCode: true } },
        topic: { select: { id: true, title: true, displayOrder: true } },
        points: {
          orderBy: { position: "asc" },
          include: { blocks: { orderBy: { position: "asc" } } },
        },
      },
    });
  });

  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "CREATE_STUDY_NOTE",
    targetType: "study_note",
    targetId: created.id,
    details: { title: created.title, status: created.status, pointsCount: validPoints.length },
  });

  res.status(201).json({ note: serializeFullNote(created) });
});

adminStudyNotesRouter.put("/:id", validateBody(studyNoteSaveSchema), async (req, res) => {
  const id = String(req.params.id ?? "");
  const { subjectId, topicId, title, summary, displayOrder, status, points } = req.body;

  const existing = await prisma.studyNote.findUnique({ where: { id } });
  if (!existing) throw Errors.notFound("Study note not found");

  const topic = await prisma.topic.findUnique({
    where: { id: topicId },
    select: { id: true, subjectId: true },
  });
  if (!topic || topic.subjectId !== subjectId) {
    throw Errors.validation("Selected topic does not belong to the selected subject.");
  }

  const validPoints = points.filter(
    (p: { statement: string; blocks: unknown[] }) => p.statement.length > 0 || p.blocks.length > 0
  );
  const nextStatus = status ?? existing.status;

  if (nextStatus === "PUBLISHED" && validPoints.length === 0) {
    throw Errors.validation("A published study note must contain at least one numbered point.");
  }

  const slug =
    existing.title !== title || existing.topicId !== topicId
      ? await buildUniqueNoteSlug(topicId, title, id)
      : existing.slug;
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    await tx.studyNotePoint.deleteMany({ where: { noteId: id } });

    await tx.studyNote.update({
      where: { id },
      data: {
        subjectId,
        topicId,
        title,
        slug,
        summary: summary ?? "",
        displayOrder,
        status: nextStatus,
        version: { increment: 1 },
        publishedAt:
          nextStatus === "PUBLISHED" ? (existing.publishedAt ?? now) : existing.publishedAt,
      },
    });

    for (let i = 0; i < validPoints.length; i++) {
      const pt = validPoints[i]!;
      const createdPt = await tx.studyNotePoint.create({
        data: {
          noteId: id,
          position: i + 1,
          statement: pt.statement,
        },
      });

      if (pt.blocks.length > 0) {
        await tx.studyNoteBlock.createMany({
          data: pt.blocks.map(
            (
              blk: {
                type:
                  | "EXPLANATION"
                  | "REACTION"
                  | "EQUATION"
                  | "WORKED_EXAMPLE"
                  | "SUBHEADING"
                  | "BULLET_LIST"
                  | "TABLE"
                  | "IMAGE";
                label?: string | null;
                content: string;
                metadata?: Record<string, unknown>;
              },
              bIdx: number
            ) => ({
              pointId: createdPt.id,
              position: bIdx + 1,
              type: blk.type,
              label: blk.label?.trim() || null,
              content: blk.content ?? "",
              metadata: blk.metadata ? (blk.metadata as Prisma.InputJsonValue) : Prisma.JsonNull,
            })
          ),
        });
      }
    }

    return tx.studyNote.findUniqueOrThrow({
      where: { id },
      include: {
        subject: { select: { id: true, title: true, subjectCode: true } },
        topic: { select: { id: true, title: true, displayOrder: true } },
        points: {
          orderBy: { position: "asc" },
          include: { blocks: { orderBy: { position: "asc" } } },
        },
      },
    });
  });

  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "UPDATE_STUDY_NOTE",
    targetType: "study_note",
    targetId: id,
    details: { title: updated.title, status: updated.status, pointsCount: validPoints.length },
  });

  res.json({ note: serializeFullNote(updated) });
});

adminStudyNotesRouter.post(
  "/:id/publish",
  validateBody(
    z.object({
      action: z.enum(["PUBLISH", "UNPUBLISH", "ARCHIVE"]).default("PUBLISH"),
    })
  ),
  async (req, res) => {
    const id = String(req.params.id ?? "");
    const { action } = req.body;

    const existing = await prisma.studyNote.findUnique({
      where: { id },
      include: { _count: { select: { points: true } } },
    });
    if (!existing) throw Errors.notFound("Study note not found");

    if (action === "PUBLISH" && existing._count.points === 0) {
      throw Errors.validation("Cannot publish an empty study note. Add at least one numbered point.");
    }

    const nextStatus =
      action === "PUBLISH" ? "PUBLISHED" : action === "UNPUBLISH" ? "DRAFT" : "ARCHIVED";

    const updated = await prisma.studyNote.update({
      where: { id },
      data: {
        status: nextStatus,
        ...(action === "PUBLISH" ? { publishedAt: existing.publishedAt ?? new Date() } : {}),
      },
    });

    await logAdminAudit({
      adminId: req.authUser!.id,
      action: `${action}_STUDY_NOTE`,
      targetType: "study_note",
      targetId: id,
    });

    res.json({ note: updated });
  }
);

adminStudyNotesRouter.delete("/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const forceDelete = req.query.force === "1";

  const existing = await prisma.studyNote.findUnique({ where: { id } });
  if (!existing) throw Errors.notFound("Study note not found");

  if (existing.status === "PUBLISHED" && !forceDelete) {
    const archived = await prisma.studyNote.update({
      where: { id },
      data: { status: "ARCHIVED" },
    });
    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "ARCHIVE_STUDY_NOTE",
      targetType: "study_note",
      targetId: id,
    });
    return res.json({ ok: true, archived: true, note: archived });
  }

  await prisma.studyNote.delete({ where: { id } });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "DELETE_STUDY_NOTE",
    targetType: "study_note",
    targetId: id,
  });

  res.json({ ok: true, archived: false });
});
