import { Router } from "express";
import { z } from "zod";
import { requireActiveUser } from "../../middleware/auth.js";
import { rateLimitMiddleware } from "../../middleware/rate-limit.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import {
  heartbeatSchema,
  subjectCombinationSchema,
  updateProfileSchema,
} from "../../utils/validation.js";
import {
  getStudentSubjectCombination,
  getUserProfile,
  recordHeartbeat,
  updateStudentSubjectCombination,
  updateUserProfileName,
} from "./users.service.js";
import {
  getStudentCurriculumWithProgress,
  getStudentDashboardAnalytics,
  getStudentHistory,
} from "./analytics.service.js";

export const profileRouter = Router();
profileRouter.use(requireActiveUser);

profileRouter.get("/", async (req, res) => {
  const profile = await getUserProfile(req.authUser!.id);
  res.json({ profile });
});

profileRouter.patch(
  "/",
  rateLimitMiddleware({ keyPrefix: "profile-update", maxRequests: 15, windowMs: 60_000 }),
  validateBody(updateProfileSchema),
  async (req, res) => {
    const profile = await updateUserProfileName(req.authUser!.id, req.body.fullName);
    res.json({ profile });
  }
);

profileRouter.get("/subjects", async (req, res) => {
  const [combination, available] = await Promise.all([
    getStudentSubjectCombination(req.authUser!.id),
    prisma.subject.findMany({
      where: { isPublished: true, isArchived: false },
      orderBy: { displayOrder: "asc" },
      select: { id: true, title: true, subjectCode: true },
    }),
  ]);
  res.json({
    combination,
    availableSubjects: available,
  });
});

const handleUpdateSubjects = async (req: import("express").Request, res: import("express").Response) => {
  const combination = await updateStudentSubjectCombination(
    req.authUser!.id,
    req.body.subjectIds
  );
  res.json({ combination });
};

profileRouter.put(
  "/subjects",
  rateLimitMiddleware({ keyPrefix: "profile-subjects", maxRequests: 15, windowMs: 60_000 }),
  validateBody(subjectCombinationSchema),
  handleUpdateSubjects
);

profileRouter.patch(
  "/subjects",
  rateLimitMiddleware({ keyPrefix: "profile-subjects", maxRequests: 15, windowMs: 60_000 }),
  validateBody(subjectCombinationSchema),
  handleUpdateSubjects
);

export const activityRouter = Router();
activityRouter.use(requireActiveUser);

activityRouter.post(
  "/heartbeat",
  rateLimitMiddleware({ keyPrefix: "heartbeat", maxRequests: 25, windowMs: 60_000 }),
  validateBody(heartbeatSchema),
  async (req, res) => {
    const result = await recordHeartbeat({
      studentId: req.authUser!.id,
      ...req.body,
    });
    res.json(result);
  }
);

export const studentRouter = Router();
studentRouter.use(requireActiveUser);

studentRouter.get("/dashboard", async (req, res) => {
  const dashboard = await getStudentDashboardAnalytics(req.authUser!.id);
  res.json(dashboard);
});

studentRouter.get("/subjects", async (req, res) => {
  const subjects = await getStudentCurriculumWithProgress(req.authUser!.id);
  res.json({ subjects });
});

studentRouter.get("/history", async (req, res) => {
  const history = await getStudentHistory(req.authUser!.id);
  res.json(history);
});

studentRouter.get("/notifications", async (req, res) => {
  const notifications = await prisma.studentNotification.findMany({
    where: { studentId: req.authUser!.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({
    notifications: notifications.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      metadata: n.metadata,
      is_read: n.isRead,
      read_at: n.readAt?.toISOString() ?? null,
      created_at: n.createdAt.toISOString(),
    })),
  });
});

studentRouter.patch(
  "/notifications",
  validateBody(z.object({ notificationIds: z.array(z.string()).optional(), markAll: z.boolean().optional() })),
  async (req, res) => {
    const now = new Date();
    if (req.body.markAll) {
      await prisma.studentNotification.updateMany({
        where: { studentId: req.authUser!.id, isRead: false },
        data: { isRead: true, readAt: now },
      });
    } else if (req.body.notificationIds?.length) {
      await prisma.studentNotification.updateMany({
        where: { studentId: req.authUser!.id, id: { in: req.body.notificationIds } },
        data: { isRead: true, readAt: now },
      });
    }
    res.json({ ok: true });
  }
);
