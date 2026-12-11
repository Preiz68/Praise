import { z } from "zod";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { getAdminDb } from "@/lib/firebase/admin";
import { getAssessmentSecurityConfig } from "@/modules/assessment-security/config";
import { recordIntegrityEvent } from "@/modules/assessment-security/integrity-log";

const monitoringSessionSchema = z.object({
  assessmentId: docIdSchema,
  sessionId: docIdSchema.optional(),
  consentAcknowledged: z.boolean(),
  cameraStatus: z.enum(["granted", "denied", "unavailable", "disabled"]),
  microphoneStatus: z.enum(["granted", "denied", "unavailable", "disabled"]),
  alternativeArrangementRequested: z.boolean().default(false),
  deviceSummary: z.string().max(200).optional(),
});

export const POST = createProtectedRoute<typeof monitoringSessionSchema, { attemptId: string }>(
  {
    auth: "user",
    routeName: "POST /api/assessments/[attemptId]/monitoring-session",
    bodySchema: monitoringSessionSchema,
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

    const config = await getAssessmentSecurityConfig();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + config.evidenceRetentionDays * 24 * 60 * 60 * 1000
    ).toISOString();

    await db
      .collection("assessment_monitoring_sessions")
      .doc(params.attemptId)
      .set(
        {
          attempt_id: params.attemptId,
          student_id: auth.userId,
          assessment_id: body.assessmentId,
          session_id: body.sessionId ?? null,
          consent_acknowledged: body.consentAcknowledged,
          camera_status: body.cameraStatus,
          microphone_status: body.microphoneStatus,
          alternative_arrangement_requested: body.alternativeArrangementRequested,
          device_summary: body.deviceSummary ?? null,
          raw_media_retained: false,
          retention_expires_at: expiresAt,
          updated_at: now.toISOString(),
        },
        { merge: true }
      );

    await recordIntegrityEvent({
      studentId: auth.userId,
      assessmentId: body.assessmentId,
      attemptId: params.attemptId,
      sessionId: body.sessionId ?? null,
      eventType: "MONITORING_CONSENT_RECORDED",
      source: "system",
      confidence: "high",
      reliability:
        body.cameraStatus === "granted" || body.microphoneStatus === "granted"
          ? "reliable"
          : "unavailable",
      dedupeKey: `consent_${params.attemptId}`,
      metadata: {
        cameraStatus: body.cameraStatus,
        microphoneStatus: body.microphoneStatus,
        alternativeArrangement: body.alternativeArrangementRequested,
      },
    });

    return { ok: true };
  }
);
