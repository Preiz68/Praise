import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, integrityEventSchema } from "@/lib/validation/schemas";
import { getAdminDb } from "@/lib/firebase/admin";
import { recordIntegrityEvent } from "@/modules/assessment-security/integrity-log";

export const POST = createProtectedRoute<typeof integrityEventSchema, { attemptId: string }>(
  {
    auth: "user",
    routeName: "POST /api/assessments/[attemptId]/events",
    rateLimit: { keyPrefix: "assess-events", maxRequests: 120, windowMs: 60_000 },
    bodySchema: integrityEventSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.attemptId).success) {
      throw Errors.validation("Invalid attempt ID");
    }

    const db = getAdminDb();
    const attemptSnap = await db.collection("assessment_attempts").doc(params.attemptId).get();
    if (!attemptSnap.exists || attemptSnap.data()?.student_id !== auth.userId) {
      throw Errors.notFound("Attempt not found", "ATTEMPT_NOT_FOUND");
    }

    const event = await recordIntegrityEvent({
      studentId: auth.userId,
      assessmentId: body.assessmentId,
      attemptId: params.attemptId,
      sessionId: body.sessionId ?? (attemptSnap.data()?.active_session_id as string | null) ?? null,
      eventType: body.eventType,
      source: body.source,
      startTimestamp: body.startTimestamp,
      endTimestamp: body.endTimestamp,
      durationMs: body.durationMs,
      frequency: body.frequency,
      confidence: body.confidence,
      reliability: body.reliability,
      isRepeated: body.isRepeated,
      conditions: body.conditions ?? null,
      dedupeKey: body.dedupeKey ?? null,
      metadata: body.metadata ?? {},
    });

    return { recorded: true, eventId: event.id };
  }
);
