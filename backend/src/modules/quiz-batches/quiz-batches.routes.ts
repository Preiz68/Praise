import { Router } from "express";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { shuffleArray } from "../../utils/shuffle.js";
import { buildSubjectCombinationKey } from "../users/users.service.js";
import { logAdminAudit } from "../curriculum/curriculum.service.js";
import { calculatePercentage } from "../../services/scoring.service.js";

export const adminQuizBatchesRouter = Router();
adminQuizBatchesRouter.use(requireAdmin);

adminQuizBatchesRouter.get("/", async (_req, res) => {
  const batches = await prisma.quizBatch.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { versions: true, eligibleStudents: true, attempts: true } } },
  });
  res.json({ batches });
});

adminQuizBatchesRouter.post("/", async (req, res) => {
  const b = req.body as Record<string, unknown>;
  const batch = await prisma.quizBatch.create({
    data: {
      title: String(b.title ?? "Untitled Quiz Batch"),
      description: String(b.description ?? ""),
      instructions: String(b.instructions ?? ""),
      category: (b.category as "normal_quiz" | "official_exam") ?? "normal_quiz",
      status: "DRAFT",
      subjectIds: Array.isArray(b.subjectIds) ? (b.subjectIds as string[]) : [],
      subjectAllocations: (b.subjectAllocations ?? []) as object,
      durationSeconds: Number(b.durationSeconds ?? 1800),
      opensAt: new Date(String(b.opensAt ?? new Date().toISOString())),
      closesAt: new Date(String(b.closesAt ?? new Date(Date.now() + 86_400_000).toISOString())),
      maxAttempts: Number(b.maxAttempts ?? 1),
      isCompulsory: Boolean(b.isCompulsory),
      resultReleasePolicy: (b.resultReleasePolicy as "immediate" | "after_review") ?? "immediate",
      allowAnswerReview: b.allowAnswerReview !== false,
      contributesToRanking: b.contributesToRanking !== false,
      unlocksTopics: Boolean(b.unlocksTopics),
      qualifyingThreshold: Number(b.qualifyingThreshold ?? 90),
      monitoringMode:
        (b.monitoringMode as "DISABLED" | "CAMERA_REQUIRED" | "CAMERA_AND_MICROPHONE_REQUIRED") ??
        "DISABLED",
      integrityPolicy: (b.integrityPolicy ?? {}) as object,
      createdBy: req.authUser!.id,
    },
  });
  res.status(201).json({ batch });
});

adminQuizBatchesRouter.get("/:batchId", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const batch = await prisma.quizBatch.findUnique({
    where: { id: batchId },
    include: { versions: true, eligibleStudents: true },
  });
  if (!batch) throw Errors.notFound("Quiz batch not found");
  res.json({ batch });
});

adminQuizBatchesRouter.patch("/:batchId", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const b = req.body as Record<string, unknown>;
  const batch = await prisma.quizBatch.update({
    where: { id: batchId },
    data: {
      ...(b.title !== undefined ? { title: String(b.title) } : {}),
      ...(b.description !== undefined ? { description: String(b.description) } : {}),
      ...(b.instructions !== undefined ? { instructions: String(b.instructions) } : {}),
      ...(b.durationSeconds !== undefined ? { durationSeconds: Number(b.durationSeconds) } : {}),
      ...(b.opensAt !== undefined ? { opensAt: new Date(String(b.opensAt)) } : {}),
      ...(b.closesAt !== undefined ? { closesAt: new Date(String(b.closesAt)) } : {}),
    },
  });
  res.json({ batch });
});

adminQuizBatchesRouter.post("/:batchId/preview-combinations", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const batch = await prisma.quizBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw Errors.notFound("Quiz batch not found");

  const [students, subjects] = await Promise.all([
    prisma.user.findMany({
      where: { role: "student", isActive: true },
      include: { profile: true },
    }),
    prisma.subject.findMany({
      where: { id: { in: batch.subjectIds } },
      select: { id: true, title: true },
    }),
  ]);
  const titleMap = new Map(subjects.map((s) => [s.id, s.title]));
  const allocations = (batch.subjectAllocations ?? []) as Array<{
    subjectId: string;
    questionCount: number;
    marksPerQuestion?: number;
  }>;

  const comboMap = new Map<string, { subjectIds: string[]; studentCount: number }>();
  for (const s of students) {
    const matched = (s.profile?.registeredSubjectIds ?? []).filter((id) =>
      batch.subjectIds.includes(id)
    );
    if (matched.length === 0) continue;
    const key = buildSubjectCombinationKey(matched);
    const entry = comboMap.get(key) ?? { subjectIds: matched.sort(), studentCount: 0 };
    entry.studentCount++;
    comboMap.set(key, entry);
  }

  const combinations = Array.from(comboMap.entries()).map(([combinationKey, g]) => {
    let totalQuestions = 0;
    let totalMarks = 0;
    for (const sid of g.subjectIds) {
      const alloc = allocations.find((a) => a.subjectId === sid);
      const qCount = alloc?.questionCount ?? 10;
      totalQuestions += qCount;
      totalMarks += qCount * (alloc?.marksPerQuestion ?? 1);
    }
    return {
      combinationKey,
      combinationLabel: g.subjectIds.map((id) => titleMap.get(id) ?? id).join(", "),
      subjectIds: g.subjectIds,
      subjectTitles: g.subjectIds.map((id) => titleMap.get(id) ?? id),
      studentCount: g.studentCount,
      totalQuestions,
      totalMarks,
      validationIssues: [],
      isValid: true,
    };
  });

  res.json({
    batchId,
    combinations,
    totalEligibleStudents: combinations.reduce((s, c) => s + c.studentCount, 0),
  });
});

adminQuizBatchesRouter.post("/:batchId/publish", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const batch = await prisma.quizBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw Errors.notFound("Quiz batch not found");

  const students = await prisma.user.findMany({
    where: { role: "student", isActive: true },
    include: { profile: true },
  });

  const allocations = (batch.subjectAllocations ?? []) as Array<{
    subjectId: string;
    questionCount: number;
    marksPerQuestion?: number;
  }>;

  const comboMap = new Map<string, { subjectIds: string[]; studentIds: string[] }>();
  for (const s of students) {
    const regIds = s.profile?.registeredSubjectIds ?? [];
    const matched = regIds.filter((id) => batch.subjectIds.includes(id));
    if (matched.length === 0) continue;
    const key = buildSubjectCombinationKey(matched);
    const entry = comboMap.get(key) ?? { subjectIds: matched.sort(), studentIds: [] };
    entry.studentIds.push(s.id);
    comboMap.set(key, entry);
  }

  const subjects = await prisma.subject.findMany({
    where: { id: { in: batch.subjectIds } },
    select: { id: true, title: true },
  });
  const titleMap = new Map(subjects.map((s) => [s.id, s.title]));

  const result = await prisma.$transaction(async (tx) => {
    let versionCount = 0;
    let eligibleCount = 0;

    for (const [combinationKey, group] of comboMap.entries()) {
      const version = await tx.quizBatchVersion.upsert({
        where: { batchId_combinationKey: { batchId, combinationKey } },
        update: {},
        create: {
          batchId,
          combinationKey,
          combinationLabel: group.subjectIds.map((id) => titleMap.get(id) ?? id).join(", "),
          subjectIds: group.subjectIds,
          subjectTitles: group.subjectIds.map((id) => titleMap.get(id) ?? id),
          eligibleStudentCount: group.studentIds.length,
        },
      });

      const snapshotIds: string[] = [];
      let totalMarks = 0;
      let order = 1;

      for (const sid of group.subjectIds) {
        const alloc = allocations.find((a) => a.subjectId === sid);
        const count = alloc?.questionCount ?? 10;
        const pool = await tx.question.findMany({
          where: { subjectId: sid, status: "published" },
          include: { options: true, acceptedAnswers: true, images: true },
        });
        const picked = shuffleArray(pool).slice(0, count);

        for (const q of picked) {
          const marks = alloc?.marksPerQuestion ?? q.marks;
          const snap = await tx.quizQuestionSnapshot.create({
            data: {
              batchId,
              versionId: version.id,
              sourceQuestionId: q.id,
              subjectId: sid,
              questionType: q.questionType,
              promptMarkdown: q.promptMarkdown,
              difficulty: q.difficulty,
              marks,
              allocatedSeconds: q.allocatedSeconds ?? 60,
              displayOrder: order++,
              options: q.options.map((o) => ({
                id: o.id,
                option_label: o.optionLabel,
                option_text: o.optionText,
                display_order: o.displayOrder,
                is_correct: o.isCorrect,
              })),
              acceptedAnswers: q.acceptedAnswers.map((a) => ({
                id: a.id,
                answer_text: a.answerText,
                numeric_value: a.numericValue,
                tolerance_type: a.toleranceType,
                numeric_tolerance: a.toleranceValue,
                expected_unit: a.unit,
                case_sensitive: a.caseSensitive,
                ...((a.metadata as object) ?? {}),
              })),
              essayConfig: (q.essayConfig ?? undefined) as object | undefined,
              requiresUnit: q.requiresUnit,
              maxLength: q.maxLength,
              imageIds: q.images.map((i) => i.blobId ?? i.id),
            },
          });
          snapshotIds.push(snap.id);
          totalMarks += marks;
        }
      }

      await tx.quizBatchVersion.update({
        where: { id: version.id },
        data: {
          questionSnapshotIds: snapshotIds,
          totalQuestions: snapshotIds.length,
          totalMarks,
        },
      });

      for (const studentId of group.studentIds) {
        await tx.quizEligibleStudent.upsert({
          where: { batchId_studentId: { batchId, studentId } },
          update: { combinationKey, versionId: version.id },
          create: { batchId, studentId, combinationKey, versionId: version.id },
        });
        eligibleCount++;
      }
      versionCount++;
    }

    const updatedBatch = await tx.quizBatch.update({
      where: { id: batchId },
      data: {
        status: batch.opensAt <= new Date() ? "AVAILABLE" : "SCHEDULED",
        publishedAt: new Date(),
        publishedVersionCount: versionCount,
        eligibleStudentCount: eligibleCount,
      },
    });

    return updatedBatch;
  });

  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "PUBLISH_QUIZ_BATCH",
    targetType: "quiz_batch",
    targetId: batchId,
  });

  res.json({ batch: result });
});

adminQuizBatchesRouter.post("/:batchId/lifecycle", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const { status } = req.body as {
    status: "SCHEDULED" | "AVAILABLE" | "IN_PROGRESS" | "COMPLETED" | "CLOSED" | "CANCELLED" | "ARCHIVED";
  };
  const batch = await prisma.quizBatch.update({
    where: { id: batchId },
    data: { status },
  });
  res.json({ batch });
});

adminQuizBatchesRouter.get("/:batchId/results", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const attempts = await prisma.assessmentAttempt.findMany({
    where: { quizBatchId: batchId },
    include: {
      student: { select: { id: true, name: true, email: true } },
    },
    orderBy: { scorePercentage: "desc" },
  });
  res.json({ attempts });
});

// Student Quiz Batches
export const studentQuizBatchesRouter = Router();
studentQuizBatchesRouter.use(requireActiveUser);

studentQuizBatchesRouter.get("/", async (req, res) => {
  const studentId = req.authUser!.id;
  const eligible = await prisma.quizEligibleStudent.findMany({
    where: { studentId },
    include: { batch: true },
    orderBy: { createdAt: "desc" },
  });
  res.json({
    batches: eligible
      .filter((e) => e.batch.status !== "DRAFT" && e.batch.status !== "ARCHIVED")
      .map((e) => ({
        ...e.batch,
        combinationKey: e.combinationKey,
        versionId: e.versionId,
      })),
  });
});

studentQuizBatchesRouter.post("/:batchId/start", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const studentId = req.authUser!.id;

  const eligible = await prisma.quizEligibleStudent.findUnique({
    where: { batchId_studentId: { batchId, studentId } },
    include: { batch: true },
  });
  if (!eligible || !eligible.versionId) {
    throw Errors.forbidden("You are not eligible for this quiz batch");
  }

  const now = new Date();
  if (now < eligible.batch.opensAt || now > eligible.batch.closesAt) {
    throw Errors.forbidden("This quiz batch is not currently open");
  }

  const version = await prisma.quizBatchVersion.findUnique({
    where: { id: eligible.versionId },
    include: { snapshots: { orderBy: { displayOrder: "asc" } } },
  });
  if (!version) throw Errors.notFound("Quiz batch version not found");

  type SnapshotOption = {
    id: string;
    option_label: string;
    option_text: string;
    display_order: number;
  };

  function formatOrderedSnapshotOptions(
    rawOptions: SnapshotOption[],
    orderIds?: string[]
  ): SnapshotOption[] {
    const ordered = orderIds?.length
      ? [
          ...orderIds
            .map((oid) => rawOptions.find((o) => o.id === oid))
            .filter((o): o is SnapshotOption => Boolean(o)),
          ...rawOptions.filter((o) => !orderIds.includes(o.id)),
        ]
      : rawOptions;

    return ordered.map((opt, idx) => ({
      id: opt.id,
      option_label: idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1),
      option_text: opt.option_text,
      display_order: idx + 1,
    }));
  }

  // Resume existing in-progress attempt if present so refresh/navigation preserves question & option order
  const existingAttempt = await prisma.assessmentAttempt.findFirst({
    where: { studentId, quizBatchId: batchId, status: "in_progress" },
    include: { responses: true },
    orderBy: { startedAt: "desc" },
  });

  if (existingAttempt) {
    const snapMap = new Map(version.snapshots.map((s) => [s.id, s]));
    const orderedSnaps = existingAttempt.questionOrder
      .map((sid) => snapMap.get(sid))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    const savedOptionOrders = (existingAttempt.optionOrders ?? {}) as Record<string, string[]>;

    return res.status(200).json({
      attempt: existingAttempt,
      resumed: true,
      questions: orderedSnaps.map((s) => ({
        id: s.id,
        question_type: s.questionType,
        prompt_markdown: s.promptMarkdown,
        difficulty: s.difficulty,
        display_order: s.displayOrder,
        marks: s.marks,
        allocated_seconds: s.allocatedSeconds,
        options: formatOrderedSnapshotOptions(
          (s.options as SnapshotOption[]) ?? [],
          savedOptionOrders[s.id]
        ),
        images: s.imageIds.map((id) => ({
          id,
          public_url: `/api/images/${id}`,
          alt_text: "Question diagram",
          width: null,
          height: null,
        })),
      })),
    });
  }

  const priorAttemptsCount = await prisma.assessmentAttempt.count({
    where: { studentId, quizBatchId: batchId },
  });
  if (priorAttemptsCount >= eligible.batch.maxAttempts) {
    throw Errors.forbidden("You have reached the maximum number of attempts for this quiz batch");
  }

  const shuffledSnapshots = shuffleArray(version.snapshots);
  const questionOrder = shuffledSnapshots.map((s) => s.id);
  const optionOrders: Record<string, string[]> = {};
  for (const s of shuffledSnapshots) {
    const rawOpts = (s.options as SnapshotOption[]) ?? [];
    optionOrders[s.id] = shuffleArray(rawOpts).map((o) => o.id);
  }

  const firstTopic = await prisma.topic.findFirst({
    where: { subjectId: version.subjectIds[0] ?? "" },
    select: { id: true, subjectId: true },
  });
  const firstSet = firstTopic
    ? await prisma.questionSet.findFirst({ where: { topicId: firstTopic.id }, select: { id: true } })
    : null;

  const attempt = await prisma.assessmentAttempt.create({
    data: {
      studentId,
      subjectId: firstTopic?.subjectId ?? version.subjectIds[0] ?? "",
      topicId: firstTopic?.id ?? "",
      questionSetId: firstSet?.id ?? "",
      attemptKind: "quiz_batch",
      attemptNumber: priorAttemptsCount + 1,
      quizBatchId: batchId,
      quizVersionId: version.id,
      combinationKey: eligible.combinationKey,
      status: "in_progress",
      lifecycleState: "ACTIVE",
      totalQuestions: shuffledSnapshots.length,
      totalMarks: version.totalMarks,
      questionOrder,
      optionOrders,
      serverDeadlineAt: new Date(now.getTime() + eligible.batch.durationSeconds * 1000),
    },
  });

  res.status(201).json({
    attempt,
    resumed: false,
    questions: shuffledSnapshots.map((s) => ({
      id: s.id,
      question_type: s.questionType,
      prompt_markdown: s.promptMarkdown,
      difficulty: s.difficulty,
      display_order: s.displayOrder,
      marks: s.marks,
      allocated_seconds: s.allocatedSeconds,
      options: formatOrderedSnapshotOptions(
        (s.options as SnapshotOption[]) ?? [],
        optionOrders[s.id]
      ),
      images: s.imageIds.map((id) => ({
        id,
        public_url: `/api/images/${id}`,
        alt_text: "Question diagram",
        width: null,
        height: null,
      })),
    })),
  });
});

studentQuizBatchesRouter.post("/:batchId/finalize", async (req, res) => {
  const batchId = String(req.params.batchId ?? "");
  const studentId = req.authUser!.id;
  const { attemptId } = req.body as { attemptId: string };

  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: { responses: true },
  });
  if (!attempt || attempt.studentId !== studentId || attempt.quizBatchId !== batchId) {
    throw Errors.notFound("Quiz batch attempt not found");
  }
  if (attempt.status === "completed") {
    return res.json({ alreadyCompleted: true, attempt });
  }

  const now = new Date();
  const correctCount = attempt.responses.filter((r) => r.isCorrect).length;
  const earnedMarks = attempt.responses.reduce((s, r) => s + r.earnedMarks, 0);
  const scorePercentage =
    attempt.totalMarks > 0
      ? Math.round((earnedMarks / attempt.totalMarks) * 10000) / 100
      : calculatePercentage(correctCount, attempt.totalQuestions);

  const updated = await prisma.$transaction(async (tx) => {
    const resAttempt = await tx.assessmentAttempt.update({
      where: { id: attemptId },
      data: {
        status: "completed",
        lifecycleState: "SUBMITTED",
        answeredCount: attempt.responses.length,
        correctCount,
        incorrectCount: Math.max(0, attempt.responses.length - correctCount),
        earnedMarks,
        scorePercentage,
        submittedAt: now,
        completedAt: now,
      },
    });

    const dayKey = now.toISOString().slice(0, 10);
    await tx.rankingContribution.create({
      data: {
        studentId,
        category: "quiz_batch",
        sourceId: attemptId,
        groupKey: batchId,
        normalizedPercentage: scorePercentage,
        periodDay: dayKey,
        periodWeek: dayKey,
        periodMonth: dayKey.slice(0, 7),
        status: "ACTIVE",
        occurredAt: now,
      },
    });

    return resAttempt;
  });

  res.json({ alreadyCompleted: false, attempt: updated });
});
