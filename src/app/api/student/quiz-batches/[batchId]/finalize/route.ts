import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { finalizeQuizBatchAttempt } from "@/modules/quiz-batches/grading-service";

const finalizeSchema = z.object({
  attemptId: z.string().trim().min(1).max(128),
  mode: z.enum(["submit", "expire", "terminate"]).default("submit"),
  reason: z.string().trim().max(300).optional(),
});

export const POST = createProtectedRoute<typeof finalizeSchema, { batchId: string }>(
  {
    auth: "user",
    routeName: "POST /api/student/quiz-batches/[batchId]/finalize",
    rateLimit: { keyPrefix: "student-quiz-batch-finalize", maxRequests: 20, windowMs: 60_000 },
    bodySchema: finalizeSchema,
  },
  async ({ auth, body }) => {
    return finalizeQuizBatchAttempt({
      studentId: auth.userId,
      attemptId: body.attemptId,
      mode: body.mode,
      reason: body.reason,
    });
  }
);
