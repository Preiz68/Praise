import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { logAdminAudit } from "../curriculum/curriculum.service.js";
import { updateStudentSubjectCombination } from "../users/users.service.js";
import { subjectCombinationSchema } from "../../utils/validation.js";

export const adminRouter = Router();
adminRouter.use(requireAdmin);

adminRouter.get("/overview", async (_req, res) => {
  const [
    totalStudents,
    activeStudents,
    totalSubjects,
    totalTopics,
    totalQuestions,
    totalCompletedAttempts,
    avgAgg,
    recentAttempts,
    recentUnlocks,
    inactiveUsers,
    topicProgress,
    activeQuizBatches,
    pendingIntegrityReviews,
  ] = await Promise.all([
    prisma.user.count({ where: { role: "student" } }),
    prisma.user.count({ where: { role: "student", isActive: true } }),
    prisma.subject.count({ where: { isArchived: false } }),
    prisma.topic.count({ where: { isArchived: false } }),
    prisma.question.count({ where: { status: "published" } }),
    prisma.assessmentAttempt.count({ where: { status: "completed" } }),
    prisma.assessmentAttempt.aggregate({
      where: { status: "completed" },
      _avg: { scorePercentage: true },
    }),
    prisma.assessmentAttempt.findMany({
      where: { status: "completed" },
      orderBy: { completedAt: "desc" },
      take: 10,
      include: {
        student: { select: { name: true } },
        topic: { select: { title: true } },
      },
    }),
    prisma.permanentTopicUnlock.findMany({
      orderBy: { unlockedAt: "desc" },
      take: 10,
      include: {
        student: { select: { name: true } },
        topic: { select: { title: true } },
        subject: { select: { title: true } },
      },
    }),
    prisma.user.findMany({
      where: { role: "student", isActive: false },
      take: 15,
      include: { profile: true },
    }),
    prisma.studentTopicProgress.findMany({
      where: { latestScore: { not: null } },
      include: {
        topic: { include: { subject: { select: { title: true } } } },
      },
    }),
    prisma.quizBatch.count({
      where: { status: { in: ["AVAILABLE", "IN_PROGRESS", "SCHEDULED"] } },
    }),
    prisma.assessmentIntegrityReview.count({
      where: { reviewStatus: "PENDING_INTEGRITY_REVIEW" },
    }),
  ]);

  const topicMap = new Map<
    string,
    { title: string; subjectTitle: string; scores: number[]; qualified: number }
  >();
  for (const tp of topicProgress) {
    if (tp.latestScore === null) continue;
    const entry = topicMap.get(tp.topicId) ?? {
      title: tp.topic.title,
      subjectTitle: tp.topic.subject.title,
      scores: [],
      qualified: 0,
    };
    entry.scores.push(tp.latestScore);
    if (tp.latestQualified) entry.qualified++;
    topicMap.set(tp.topicId, entry);
  }

  const strugglingTopics = Array.from(topicMap.entries())
    .map(([topicId, d]) => ({
      topicId,
      title: d.title,
      subjectTitle: d.subjectTitle,
      studentCount: d.scores.length,
      averageLatestScore:
        Math.round((d.scores.reduce((a, b) => a + b, 0) / d.scores.length) * 100) / 100,
      passRate: Math.round((d.qualified / d.scores.length) * 10000) / 100,
    }))
    .filter((t) => t.averageLatestScore < 90)
    .sort((a, b) => a.averageLatestScore - b.averageLatestScore)
    .slice(0, 8);

  res.json({
    kpis: {
      totalStudents,
      activeStudents,
      totalSubjects,
      totalTopics,
      totalQuestions,
      totalCompletedAttempts,
      activeQuizBatches,
      pendingIntegrityReviews,
      overallPerformance:
        avgAgg._avg.scorePercentage !== null
          ? Math.round(avgAgg._avg.scorePercentage * 100) / 100
          : null,
    },
    strugglingTopics,
    inactiveStudents: inactiveUsers.map((u) => ({
      id: u.id,
      full_name: u.name,
      email: u.email,
      is_active: u.isActive,
      last_active_at: u.profile?.lastActiveAt?.toISOString() ?? null,
    })),
    recentAttempts: recentAttempts.map((a) => ({
      id: a.id,
      score_percentage: a.scorePercentage,
      is_qualified: a.isQualified,
      active_duration_seconds: a.activeDurationSeconds,
      profiles: { full_name: a.student.name },
      topics: { title: a.topic.title },
    })),
    recentUnlocks: recentUnlocks.map((u) => ({
      id: u.id,
      unlock_source: u.unlockSource,
      unlocked_at: u.unlockedAt.toISOString(),
      profiles: { full_name: u.student.name },
      topics: { title: u.topic.title },
      subjects: { title: u.subject.title },
    })),
  });
});

adminRouter.get("/students", async (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));

  const [total, students] = await Promise.all([
    prisma.user.count({ where: { role: "student" } }),
    prisma.user.findMany({
      where: { role: "student" },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        profile: true,
        _count: {
          select: {
            assessmentAttempts: true,
            permanentTopicUnlocks: true,
          },
        },
      },
    }),
  ]);

  res.json({
    students: students.map((s) => ({
      id: s.id,
      email: s.email,
      full_name: s.name,
      role: s.role,
      is_active: s.isActive,
      registered_subject_ids: s.profile?.registeredSubjectIds ?? [],
      subject_combination_key: s.profile?.subjectCombinationKey ?? null,
      subject_combination_label: s.profile?.subjectCombinationLabel ?? null,
      last_active_at: s.profile?.lastActiveAt?.toISOString() ?? null,
      attempts_count: s._count.assessmentAttempts,
      unlocks_count: s._count.permanentTopicUnlocks,
      created_at: s.createdAt.toISOString(),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

adminRouter.get("/students/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const student = await prisma.user.findUnique({
    where: { id },
    include: {
      profile: true,
      permanentTopicUnlocks: {
        orderBy: { unlockedAt: "desc" },
        include: { topic: { select: { title: true } }, subject: { select: { title: true } } },
      },
      assessmentAttempts: {
        orderBy: { startedAt: "desc" },
        take: 50,
        include: { topic: { select: { title: true } } },
      },
    },
  });
  if (!student) throw Errors.notFound("Student not found");

  res.json({
    student: {
      id: student.id,
      email: student.email,
      full_name: student.name,
      is_active: student.isActive,
      last_active_at: student.profile?.lastActiveAt?.toISOString() ?? null,
      created_at: student.createdAt.toISOString(),
      masteredTopicsCount: student.permanentTopicUnlocks.length,
      completedAttemptsCount: student.assessmentAttempts.filter((a) => a.status === "completed")
        .length,
      latestAverageScore: null,
      totalStudySeconds: 0,
    },
    unlocks: student.permanentTopicUnlocks.map((u) => ({
      id: u.id,
      unlock_source: u.unlockSource,
      unlocked_at: u.unlockedAt.toISOString(),
      topics: { title: u.topic.title },
      subjects: { title: u.subject.title },
    })),
    attempts: student.assessmentAttempts.map((a) => ({
      id: a.id,
      attempt_number: a.attemptNumber,
      status: a.status,
      score_percentage: a.scorePercentage,
      is_qualified: a.isQualified,
      active_duration_seconds: a.activeDurationSeconds,
      started_at: a.startedAt.toISOString(),
      topics: { title: a.topic.title },
    })),
  });
});

adminRouter.delete("/students/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  await prisma.user.update({ where: { id }, data: { isActive: false } });
  await prisma.session.deleteMany({ where: { userId: id } });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "DEACTIVATE_STUDENT",
    targetType: "user",
    targetId: id,
  });
  res.json({ ok: true });
});

adminRouter.patch(
  "/students/:id",
  validateBody(
    z.object({
      isActive: z.boolean().optional(),
      fullName: z.string().trim().min(2).max(100).optional(),
    })
  ),
  async (req, res) => {
    const id = String(req.params.id ?? "");
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound("Student not found");

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
        ...(req.body.fullName !== undefined ? { name: req.body.fullName } : {}),
      },
    });

    if (req.body.isActive === false) {
      await prisma.session.deleteMany({ where: { userId: id } });
    }

    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "UPDATE_STUDENT",
      targetType: "user",
      targetId: id,
      details: req.body,
    });

    res.json({ student: updated });
  }
);

adminRouter.put(
  "/students/:studentId/subjects",
  validateBody(subjectCombinationSchema),
  async (req, res) => {
    const studentId = String(req.params.studentId ?? "");
    const result = await updateStudentSubjectCombination(studentId, req.body.subjectIds);
    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "UPDATE_STUDENT_SUBJECTS",
      targetType: "user",
      targetId: studentId,
      details: { subjectIds: req.body.subjectIds },
    });
    res.json(result);
  }
);

adminRouter.get("/settings", async (_req, res) => {
  const settings = await prisma.platformSetting.findMany();
  res.json({
    settings: settings.map((s) => ({
      key: s.key,
      value: s.value,
      updated_at: s.updatedAt.toISOString(),
    })),
  });
});

const handleUpdateSettings = async (
  req: import("express").Request,
  res: import("express").Response
) => {
  const body = req.body as Record<string, unknown>;
  const adminId = req.authUser!.id;

  const keyMap: Record<string, string> = {
    maxHeartbeatCapSeconds: "max_heartbeat_cap_seconds",
    inactivityTimeoutSeconds: "inactivity_timeout_seconds",
    difficultyTimings: "difficulty_timings",
    assessmentSecurity: "assessment_security",
  };

  const ops = Object.entries(body)
    .filter(([, value]) => value !== undefined)
    .map(([rawKey, value]) => {
      const key = keyMap[rawKey] ?? rawKey;
      return prisma.platformSetting.upsert({
        where: { key },
        update: { value: value as object, updatedBy: adminId },
        create: { key, value: value as object, updatedBy: adminId },
      });
    });

  if (ops.length > 0) {
    await prisma.$transaction(ops);
  }

  await logAdminAudit({
    adminId,
    action: "UPDATE_PLATFORM_SETTINGS",
    targetType: "platform_settings",
    details: { keys: Object.keys(body) },
  });

  res.json({ ok: true });
};

adminRouter.put("/settings", handleUpdateSettings);
adminRouter.patch("/settings", handleUpdateSettings);

adminRouter.get("/notifications", async (_req, res) => {
  const notifications = await prisma.adminNotification.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ notifications });
});

adminRouter.get("/students/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  const student = await prisma.user.findUnique({
    where: { id },
    include: {
      profile: true,
      permanentTopicUnlocks: {
        orderBy: { unlockedAt: "desc" },
        include: { topic: { select: { title: true } }, subject: { select: { title: true } } },
      },
      assessmentAttempts: {
        orderBy: { startedAt: "desc" },
        take: 50,
        include: { topic: { select: { title: true } } },
      },
    },
  });
  if (!student) throw Errors.notFound("Student not found");

  res.json({
    student: {
      id: student.id,
      email: student.email,
      full_name: student.name,
      is_active: student.isActive,
      last_active_at: student.profile?.lastActiveAt?.toISOString() ?? null,
      created_at: student.createdAt.toISOString(),
      masteredTopicsCount: student.permanentTopicUnlocks.length,
      completedAttemptsCount: student.assessmentAttempts.filter((a) => a.status === "completed")
        .length,
      latestAverageScore: null,
      totalStudySeconds: 0,
    },
    unlocks: student.permanentTopicUnlocks.map((u) => ({
      id: u.id,
      unlock_source: u.unlockSource,
      unlocked_at: u.unlockedAt.toISOString(),
      topics: { title: u.topic.title },
      subjects: { title: u.subject.title },
    })),
    attempts: student.assessmentAttempts.map((a) => ({
      id: a.id,
      attempt_number: a.attemptNumber,
      status: a.status,
      score_percentage: a.scorePercentage,
      is_qualified: a.isQualified,
      active_duration_seconds: a.activeDurationSeconds,
      started_at: a.startedAt.toISOString(),
      topics: { title: a.topic.title },
    })),
  });
});

adminRouter.delete("/students/:id", async (req, res) => {
  const id = String(req.params.id ?? "");
  await prisma.user.update({ where: { id }, data: { isActive: false } });
  await prisma.session.deleteMany({ where: { userId: id } });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "DEACTIVATE_STUDENT",
    targetType: "user",
    targetId: id,
  });
  res.json({ ok: true });
});

adminRouter.patch("/notifications", async (req, res) => {
  const { notificationIds, markAll } = (req.body ?? {}) as {
    notificationIds?: string[];
    markAll?: boolean;
  };
  const now = new Date();
  if (markAll) {
    await prisma.adminNotification.updateMany({
      where: { isRead: false },
      data: { isRead: true, readAt: now },
    });
  } else if (notificationIds?.length) {
    await prisma.adminNotification.updateMany({
      where: { id: { in: notificationIds } },
      data: { isRead: true, readAt: now },
    });
  }
  res.json({ ok: true });
});

adminRouter.get("/reports/export", async (_req, res) => {
  const attempts = await prisma.assessmentAttempt.findMany({
    where: { status: "completed" },
    orderBy: { completedAt: "desc" },
    take: 1000,
    include: {
      student: { select: { name: true, email: true } },
      subject: { select: { title: true } },
      topic: { select: { title: true } },
    },
  });

  const rows = [
    ["Attempt ID", "Student Name", "Email", "Subject", "Topic", "Score %", "Qualified", "Completed At"].join(","),
    ...attempts.map((a) =>
      [
        a.id,
        `"${a.student.name.replace(/"/g, '""')}"`,
        a.student.email,
        `"${a.subject.title.replace(/"/g, '""')}"`,
        `"${a.topic.title.replace(/"/g, '""')}"`,
        a.scorePercentage,
        a.isQualified,
        a.completedAt?.toISOString() ?? "",
      ].join(",")
    ),
  ].join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="praevail-report.csv"');
  res.send(rows);
});

adminRouter.post("/cleanup", async (req, res) => {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const expiredLocks = await prisma.studentActiveAssessmentLock.deleteMany({
    where: { lastHeartbeat: { lt: cutoff } },
  });
  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "RUN_CLEANUP",
    targetType: "system",
    details: { expiredLocksRemoved: expiredLocks.count },
  });
  res.json({ ok: true, expiredLocksRemoved: expiredLocks.count });
});
