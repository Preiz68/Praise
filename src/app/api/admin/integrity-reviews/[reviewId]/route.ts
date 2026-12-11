import { z } from "zod";
import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { listAttemptIntegrityEvents } from "@/modules/assessment-security/integrity-log";
import {
  resolveIntegrityReview,
  type IntegrityReviewRecord,
} from "@/modules/assessment-security/review-service";

export const GET = createProtectedRoute<undefined, { reviewId: string }>(
  {
    auth: "admin",
    routeName: "GET /api/admin/integrity-reviews/[reviewId]",
  },
  async ({ params }) => {
    if (!docIdSchema.safeParse(params.reviewId).success) {
      throw Errors.validation("Invalid review ID");
    }

    const db = getAdminDb();
    const reviewSnap = await db
      .collection("assessment_integrity_reviews")
      .doc(params.reviewId)
      .get();
    if (!reviewSnap.exists) {
      throw Errors.notFound("Integrity review case not found");
    }

    const review = reviewSnap.data() as IntegrityReviewRecord;

    const [events, auditSnap, monitoringSnap] = await Promise.all([
      listAttemptIntegrityEvents(review.attempt_id),
      db
        .collection("integrity_review_audit_logs")
        .where("review_case_id", "==", params.reviewId)
        .get(),
      db.collection("assessment_monitoring_sessions").doc(review.attempt_id).get(),
    ]);

    const auditLogs = auditSnap.docs
      .map((d) => d.data())
      .sort((a, b) => String(b.timestamp ?? "").localeCompare(String(a.timestamp ?? "")));

    return {
      review,
      events,
      auditLogs,
      monitoringSession: monitoringSnap.exists ? monitoringSnap.data() : null,
    };
  }
);

const decisionSchema = z.object({
  decision: z.enum(["APPROVED", "INVALIDATED", "INCONCLUSIVE"]),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const POST = createProtectedRoute<typeof decisionSchema, { reviewId: string }>(
  {
    auth: "admin",
    routeName: "POST /api/admin/integrity-reviews/[reviewId]",
    bodySchema: decisionSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.reviewId).success) {
      throw Errors.validation("Invalid review ID");
    }

    if (body.decision === "INVALIDATED" && (!body.notes || body.notes.trim().length < 5)) {
      throw Errors.validation("A brief audit reason (at least 5 characters) is required to invalidate an attempt.");
    }

    const result = await resolveIntegrityReview({
      reviewId: params.reviewId,
      adminId: auth.userId,
      decision: body.decision,
      notes: body.notes ?? null,
    });

    if (!result.idempotent) {
      await logAdminAudit({
        adminId: auth.userId,
        action: `integrity_review.${body.decision.toLowerCase()}`,
        targetType: "assessment_integrity_review",
        targetId: params.reviewId,
        details: {
          attemptId: result.review.attempt_id,
          decision: body.decision,
          notes: body.notes ?? null,
        },
      });
    }

    return result;
  }
);
