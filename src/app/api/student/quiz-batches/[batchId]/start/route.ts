import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { startOrResumeQuizBatchAttempt } from "@/modules/quiz-batches/student-service";

const startBatchSchema = z.object({
  sessionId: z.string().trim().min(4).max(128).optional(),
  monitoringConsent: z.boolean().optional(),
  cameraVerified: z.boolean().optional(),
  micVerified: z.boolean().optional(),
});

export const POST = createProtectedRoute<typeof startBatchSchema, { batchId: string }>(
  {
    auth: "user",
    routeName: "POST /api/student/quiz-batches/[batchId]/start",
    rateLimit: { keyPrefix: "student-quiz-batch-start", maxRequests: 20, windowMs: 60_000 },
    bodySchema: startBatchSchema,
    allowEmptyJson: true,
  },
  async ({ auth, body, params }) => {
    return startOrResumeQuizBatchAttempt({
      studentId: auth.userId,
      batchId: params.batchId,
      sessionId: body.sessionId,
      monitoringConsent: body.monitoringConsent,
      cameraVerified: body.cameraVerified,
      micVerified: body.micVerified,
    });
  }
);
