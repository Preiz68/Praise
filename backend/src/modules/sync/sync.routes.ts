import { Router } from "express";
import { z } from "zod";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { calculatePercentage } from "../../services/scoring.service.js";
import { validateSubmittedAnswerWithDetails } from "../../services/answer-verification.service.js";
import { mapDbAcceptedAnswerToRecord } from "../curriculum/curriculum.service.js";
import {
  assertStudentSubjectAccess,
  getAuthorizedStudentSubjectIds,
} from "../departments/departments.service.js";
import type { SubmittedAnswerPayload } from "../../types/domain.js";

export const syncRouter = Router();
syncRouter.use(requireActiveUser);

syncRouter.get("/manifest", async (req, res) => {
  const studentId = req.authUser!.id;
  const access = await getAuthorizedStudentSubjectIds(studentId);
  if (access.subjectIds.length === 0) {
    return res.json({
      serverTime: new Date().toISOString(),
      subjects: [],
      topics: [],
      sets: [],
    });
  }

  const [subjects, topics, unlocks, curriculumSets, practiceSets] = await Promise.all([
    prisma.subject.findMany({
      where: { id: { in: access.subjectIds }, isPublished: true, isArchived: false },
      orderBy: { displayOrder: "asc" },
    }),
    prisma.topic.findMany({
      where: { subjectId: { in: access.subjectIds }, isPublished: true, isArchived: false },
      orderBy: { displayOrder: "asc" },
    }),
    prisma.permanentTopicUnlock.findMany({ where: { studentId } }),
    prisma.questionSet.findMany({
      where: {
        isPublished: true,
        isArchived: false,
        isWithdrawn: false,
        topic: { subjectId: { in: access.subjectIds } },
      },
      include: {
        topic: { include: { subject: true } },
        _count: { select: { questions: true } },
      },
    }),
    prisma.practiceQuestionSet.findMany({
      where: {
        subjectId: { in: access.subjectIds },
        isPublished: true,
        isWithdrawn: false,
      },
      include: {
        subject: true,
        topic: true,
        _count: { select: { questions: true } },
      },
    }),
  ]);

  const unlockSet = new Set(unlocks.map((u) => u.topicId));
  const firstTopicsBySubject = new Map<string, string>();
  for (const t of topics) {
    if (!firstTopicsBySubject.has(t.subjectId)) {
      firstTopicsBySubject.set(t.subjectId, t.id);
    }
  }

  const sets = [
    ...curriculumSets
      .filter((s) => s.offlinePolicy !== "disabled")
      .map((s) => ({
        id: s.id,
        kind: "curriculum" as const,
        subjectId: s.topic.subjectId,
        subjectTitle: s.topic.subject.title,
        topicId: s.topicId,
        topicTitle: s.topic.title,
        title: s.title,
        description: s.description,
        version: s.version,
        contentChecksum: s.contentChecksum,
        questionCount: s._count.questions,
        estimatedBytes: s._count.questions * 1200,
        offlinePolicy: s.offlinePolicy,
        updatedAt: s.updatedAt.toISOString(),
        isWithdrawn: s.isWithdrawn,
      })),
    ...practiceSets
      .filter((s) => s.offlinePolicy !== "disabled")
      .map((s) => ({
        id: s.id,
        kind: "practice" as const,
        subjectId: s.subjectId,
        subjectTitle: s.subject.title,
        topicId: s.topicId,
        topicTitle: s.topic?.title ?? null,
        title: s.title,
        description: s.description,
        version: s.version,
        contentChecksum: s.contentChecksum,
        questionCount: s._count.questions,
        estimatedBytes: s._count.questions * 1200,
        offlinePolicy: s.offlinePolicy === "offline_assessment" ? "practice_only" : s.offlinePolicy,
        updatedAt: s.updatedAt.toISOString(),
        isWithdrawn: s.isWithdrawn,
      })),
  ];

  res.json({
    serverTime: new Date().toISOString(),
    subjects: subjects.map((s) => ({
      id: s.id,
      title: s.title,
      slug: s.slug,
      subjectCode: s.subjectCode ?? "",
      icon: s.icon,
      description: s.description,
      displayOrder: s.displayOrder,
      updatedAt: s.updatedAt.toISOString(),
    })),
    topics: topics.map((t) => ({
      id: t.id,
      subjectId: t.subjectId,
      title: t.title,
      description: t.description,
      displayOrder: t.displayOrder,
      masteryThreshold: t.masteryThreshold,
      permanentlyUnlocked:
        firstTopicsBySubject.get(t.subjectId) === t.id || unlockSet.has(t.id),
      updatedAt: t.updatedAt.toISOString(),
    })),
    sets,
  });
});

syncRouter.get("/sets/:setId", async (req, res) => {
  const setId = String(req.params.setId ?? "");
  const kind = req.query.kind === "practice" ? "practice" : "curriculum";
  const cursor = Math.max(0, Number(req.query.cursor ?? 0) || 0);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));

  if (kind === "practice") {
    const set = await prisma.practiceQuestionSet.findUnique({ where: { id: setId } });
    if (!set || !set.isPublished || set.isWithdrawn || set.offlinePolicy === "disabled") {
      throw Errors.notFound("Practice question set not available offline");
    }
    await assertStudentSubjectAccess(req.authUser!.id, set.subjectId);
    const total = await prisma.practiceQuestion.count({
      where: { practiceQuestionSetId: setId, status: "published" },
    });
    const questions = await prisma.practiceQuestion.findMany({
      where: { practiceQuestionSetId: setId, status: "published" },
      orderBy: { displayOrder: "asc" },
      skip: cursor,
      take: limit,
      include: { options: { orderBy: { displayOrder: "asc" } } },
    });
    const hasMore = cursor + questions.length < total;
    return res.json({
      setId: set.id,
      kind: "practice",
      subjectId: set.subjectId,
      topicId: set.topicId,
      version: set.version,
      nextCursor: hasMore ? cursor + questions.length : null,
      hasMore,
      questions: questions.map((q) => ({
        id: q.id,
        question_type: q.questionType,
        prompt_markdown: q.promptMarkdown,
        difficulty: q.difficulty,
        marks: q.marks,
        display_order: q.displayOrder,
        options: q.options.map((o) => ({
          id: o.id,
          option_label: o.optionLabel,
          option_text: o.optionText,
          display_order: o.displayOrder,
        })),
        images: [],
      })),
    });
  }

  const set = await prisma.questionSet.findUnique({
    where: { id: setId },
    include: { topic: true },
  });
  if (!set || !set.isPublished || set.isWithdrawn || set.offlinePolicy === "disabled") {
    throw Errors.notFound("Question set not available offline");
  }
  await assertStudentSubjectAccess(req.authUser!.id, set.topic.subjectId);

  const total = await prisma.question.count({
    where: { questionSetId: setId, status: "published" },
  });
  const questions = await prisma.question.findMany({
    where: { questionSetId: setId, status: "published" },
    orderBy: { displayOrder: "asc" },
    skip: cursor,
    take: limit,
    include: { options: { orderBy: { displayOrder: "asc" } }, images: true },
  });
  const hasMore = cursor + questions.length < total;

  res.json({
    setId: set.id,
    kind: "curriculum",
    subjectId: set.topic.subjectId,
    topicId: set.topicId,
    version: set.version,
    nextCursor: hasMore ? cursor + questions.length : null,
    hasMore,
    questions: questions.map((q) => ({
      id: q.id,
      question_type: q.questionType,
      prompt_markdown: q.promptMarkdown,
      difficulty: q.difficulty,
      marks: q.marks,
      display_order: q.displayOrder,
      options: q.options.map((o) => ({
        id: o.id,
        option_label: o.optionLabel,
        option_text: o.optionText,
        display_order: o.displayOrder,
      })),
      images: q.images.map((i) => ({
        id: i.id,
        public_url: i.publicUrl,
        alt_text: i.altText,
        width: i.width,
        height: i.height,
      })),
    })),
  });
});

syncRouter.post(
  "/activity",
  validateBody(
    z.object({
      operationId: z.string().min(8).max(128),
      type: z.enum(["practice_completion", "offline_assessment_submit"]),
      payload: z.record(z.string(), z.unknown()),
    })
  ),
  async (req, res) => {
    const userId = req.authUser!.id;
    const { operationId, type, payload } = req.body;

    // Idempotent check
    const existing = await prisma.syncOperation.findUnique({ where: { operationId } });
    if (existing) {
      if (existing.userId !== userId) {
        throw Errors.forbidden("Operation belongs to another account");
      }
      return res.json({ alreadyProcessed: true, result: existing.result });
    }

    const answers = (payload.answers ?? {}) as Record<string, SubmittedAnswerPayload>;
    const subjectId = String(payload.subjectId ?? "");
    const topicId = typeof payload.topicId === "string" ? payload.topicId : null;
    const setId = typeof payload.setId === "string" ? payload.setId : null;
    const questionIds = Array.isArray(payload.questionIds) ? (payload.questionIds as string[]) : [];

    // Server-authoritative grading for offline practice
    const practiceQuestions = await prisma.practiceQuestion.findMany({
      where: { id: { in: questionIds } },
      include: { acceptedAnswers: true },
    });
    const qMap = new Map(practiceQuestions.map((q) => [q.id, q]));

    let correctCount = 0;
    for (const qid of questionIds) {
      const q = qMap.get(qid);
      const ans = answers[qid];
      if (!q || !ans) continue;
      const check = validateSubmittedAnswerWithDetails(
        ans,
        q.acceptedAnswers.map(mapDbAcceptedAnswerToRecord)
      );
      if (check.isCorrect) correctCount++;
    }

    const scorePercentage = calculatePercentage(correctCount, questionIds.length);
    const result = await prisma.$transaction(async (tx) => {
      const attempt = await tx.practiceAttempt.create({
        data: {
          studentId: userId,
          subjectId,
          topicId,
          practiceQuestionSetId: setId,
          status: "completed",
          totalQuestions: questionIds.length,
          answeredCount: Object.keys(answers).length,
          correctCount,
          incorrectCount: Math.max(0, Object.keys(answers).length - correctCount),
          scorePercentage,
          completedAt: new Date(),
        },
      });

      const summary = {
        attemptId: attempt.id,
        correctCount,
        totalQuestions: questionIds.length,
        scorePercentage,
      };

      await tx.syncOperation.create({
        data: {
          operationId,
          userId,
          type,
          status: "completed",
          result: summary,
        },
      });

      return summary;
    });

    res.json({ alreadyProcessed: false, result });
  }
);

syncRouter.post(
  "/ack",
  validateBody(
    z.object({
      setId: z.string().min(1),
      kind: z.enum(["practice", "curriculum"]),
      version: z.number().int().positive(),
    })
  ),
  async (req, res) => {
    const studentId = req.authUser!.id;
    const { setId, kind, version } = req.body;
    await prisma.studentSyncAcknowledgment.upsert({
      where: { studentId_setId_kind: { studentId, setId, kind } },
      update: { version, ackedAt: new Date() },
      create: { studentId, setId, kind, version },
    });
    res.json({ ok: true });
  }
);

export const adminSyncOverviewRouter = Router();
adminSyncOverviewRouter.use(requireAdmin);

adminSyncOverviewRouter.get("/", async (_req, res) => {
  const [curriculumSets, practiceSets, acks] = await Promise.all([
    prisma.questionSet.findMany({
      where: { isArchived: false },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.practiceQuestionSet.findMany({
      orderBy: { updatedAt: "desc" },
    }),
    prisma.studentSyncAcknowledgment.findMany(),
  ]);

  const acksByKey = new Map<string, { students: Set<string>; latest: Date | null }>();
  for (const a of acks) {
    const key = `${a.kind}:${a.setId}`;
    const entry = acksByKey.get(key) ?? { students: new Set<string>(), latest: null };
    entry.students.add(a.studentId);
    if (!entry.latest || a.ackedAt > entry.latest) entry.latest = a.ackedAt;
    acksByKey.set(key, entry);
  }

  const sets = [
    ...curriculumSets.map((s) => {
      const ack = acksByKey.get(`curriculum:${s.id}`);
      return {
        id: s.id,
        kind: "curriculum" as const,
        title: s.title,
        isPublished: s.isPublished,
        isWithdrawn: s.isWithdrawn,
        version: s.version,
        offlinePolicy: s.offlinePolicy,
        syncedStudentsCount: ack?.students.size ?? 0,
        latestSyncedAt: ack?.latest?.toISOString() ?? null,
        updatedAt: s.updatedAt.toISOString(),
      };
    }),
    ...practiceSets.map((s) => {
      const ack = acksByKey.get(`practice:${s.id}`);
      return {
        id: s.id,
        kind: "practice" as const,
        title: s.title,
        isPublished: s.isPublished,
        isWithdrawn: s.isWithdrawn,
        version: s.version,
        offlinePolicy: s.offlinePolicy,
        syncedStudentsCount: ack?.students.size ?? 0,
        latestSyncedAt: ack?.latest?.toISOString() ?? null,
        updatedAt: s.updatedAt.toISOString(),
      };
    }),
  ];

  res.json({ sets });
});

adminSyncOverviewRouter.patch("/", async (req, res) => {
  const { setId, kind, offlinePolicy, isWithdrawn, bumpVersion } = req.body as {
    setId: string;
    kind: "curriculum" | "practice";
    offlinePolicy?: "disabled" | "practice_only" | "offline_assessment";
    isWithdrawn?: boolean;
    bumpVersion?: boolean;
  };

  if (kind === "practice") {
    await prisma.practiceQuestionSet.update({
      where: { id: setId },
      data: {
        ...(offlinePolicy !== undefined ? { offlinePolicy } : {}),
        ...(isWithdrawn !== undefined ? { isWithdrawn } : {}),
        ...(bumpVersion ? { version: { increment: 1 } } : {}),
      },
    });
  } else {
    await prisma.questionSet.update({
      where: { id: setId },
      data: {
        ...(offlinePolicy !== undefined ? { offlinePolicy } : {}),
        ...(isWithdrawn !== undefined ? { isWithdrawn } : {}),
        ...(bumpVersion ? { version: { increment: 1 } } : {}),
      },
    });
  }

  res.json({ ok: true });
});
