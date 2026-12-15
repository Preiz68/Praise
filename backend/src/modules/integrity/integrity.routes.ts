import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";

export const adminIntegrityRouter = Router();
adminIntegrityRouter.use(requireAdmin);

adminIntegrityRouter.get("/integrity-events", async (req, res) => {
  const attemptId = typeof req.query.attemptId === "string" ? req.query.attemptId : undefined;
  const events = await prisma.assessmentIntegrityEvent.findMany({
    where: attemptId ? { attemptId } : undefined,
    orderBy: { occurredAt: "desc" },
    take: 200,
  });
  res.json({ events });
});

adminIntegrityRouter.get("/integrity-reviews", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const reviews = await prisma.assessmentIntegrityReview.findMany({
    where: status
      ? {
          reviewStatus: status as
            | "PENDING_INTEGRITY_REVIEW"
            | "APPROVED"
            | "INVALIDATED"
            | "INCONCLUSIVE",
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json({ reviews });
});

adminIntegrityRouter.get("/integrity-reviews/:reviewId", async (req, res) => {
  const reviewId = String(req.params.reviewId ?? "");
  const review = await prisma.assessmentIntegrityReview.findUnique({
    where: { id: reviewId },
    include: {
      auditLogs: { orderBy: { createdAt: "desc" } },
      attempt: {
        include: {
          integrityEvents: { orderBy: { occurredAt: "asc" } },
          monitoringSession: true,
        },
      },
    },
  });
  if (!review) throw Errors.notFound("Integrity review case not found");
  res.json({ review });
});

adminIntegrityRouter.patch(
  "/integrity-reviews/:reviewId",
  validateBody(
    z.object({
      decision: z.enum(["APPROVED", "INVALIDATED", "INCONCLUSIVE"]),
      adminNotes: z.string().max(2000).optional(),
    })
  ),
  async (req, res) => {
    const reviewId = String(req.params.reviewId ?? "");
    const adminId = req.authUser!.id;
    const { decision, adminNotes } = req.body;

    const updated = await prisma.$transaction(async (tx) => {
      const review = await tx.assessmentIntegrityReview.findUnique({
        where: { id: reviewId },
        include: { attempt: { include: { topic: true } } },
      });
      if (!review) throw Errors.notFound("Integrity review case not found");

      const previousStatus = review.reviewStatus;
      const now = new Date();

      const nextReview = await tx.assessmentIntegrityReview.update({
        where: { id: reviewId },
        data: {
          reviewStatus: decision,
          progressionHeld: decision !== "APPROVED",
          adminNotes: adminNotes ?? null,
          resolvedBy: adminId,
          resolvedAt: now,
        },
      });

      await tx.integrityReviewAuditLog.create({
        data: {
          reviewCaseId: reviewId,
          attemptId: review.attemptId,
          adminId,
          action: `DECISION_${decision}`,
          previousStatus,
          newStatus: decision,
          notes: adminNotes ?? null,
        },
      });

      if (decision === "APPROVED") {
        const qualified = review.scorePercentage >= review.masteryThreshold;
        await tx.assessmentAttempt.update({
          where: { id: review.attemptId },
          data: { integrityStatus: "APPROVED", isQualified: qualified },
        });

        // Apply 90% progression if eligible
        if (qualified) {
          await tx.permanentTopicMastery.upsert({
            where: {
              studentId_topicId: { studentId: review.studentId, topicId: review.topicId },
            },
            update: { masteredByAttemptId: review.attemptId, masteredScore: review.scorePercentage },
            create: {
              studentId: review.studentId,
              subjectId: review.subjectId,
              topicId: review.topicId,
              masteredByAttemptId: review.attemptId,
              masteredScore: review.scorePercentage,
            },
          });

          const nextTopic = await tx.topic.findFirst({
            where: {
              subjectId: review.subjectId,
              isPublished: true,
              isArchived: false,
              displayOrder: { gt: review.attempt.topic.displayOrder },
            },
            orderBy: { displayOrder: "asc" },
            select: { id: true },
          });

          if (nextTopic) {
            await tx.permanentTopicUnlock.upsert({
              where: {
                studentId_topicId: { studentId: review.studentId, topicId: nextTopic.id },
              },
              update: {},
              create: {
                studentId: review.studentId,
                subjectId: review.subjectId,
                topicId: nextTopic.id,
                unlockedByAttemptId: review.attemptId,
                unlockSource: "integrity_review_approved",
              },
            });
          }
        }

        const dayKey = now.toISOString().slice(0, 10);
        await tx.rankingContribution.create({
          data: {
            studentId: review.studentId,
            category: "structured_assessment",
            sourceId: review.attemptId,
            groupKey: review.topicId,
            subjectId: review.subjectId,
            topicId: review.topicId,
            normalizedPercentage: review.scorePercentage,
            periodDay: dayKey,
            periodWeek: dayKey,
            periodMonth: dayKey.slice(0, 7),
            status: "ACTIVE",
            occurredAt: review.attempt.completedAt ?? now,
          },
        });
      } else if (decision === "INVALIDATED") {
        await tx.assessmentAttempt.update({
          where: { id: review.attemptId },
          data: { integrityStatus: "INVALIDATED", isQualified: false },
        });
        await tx.rankingContribution.updateMany({
          where: { sourceId: review.attemptId },
          data: { status: "REVOKED" },
        });
      } else {
        await tx.assessmentAttempt.update({
          where: { id: review.attemptId },
          data: { integrityStatus: "INCONCLUSIVE", isQualified: false },
        });
      }

      return nextReview;
    });

    res.json({ review: updated });
  }
);
