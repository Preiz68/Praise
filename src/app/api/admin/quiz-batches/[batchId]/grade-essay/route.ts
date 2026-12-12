import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { gradeBatchEssayResponse } from "@/modules/quiz-batches/grading-service";

const gradeEssaySchema = z.object({
  attemptId: z.string().trim().min(1).max(128),
  questionId: z.string().trim().min(1).max(128),
  awardedMarks: z.number().min(0).max(1000),
  feedback: z.string().trim().max(2000).optional(),
});

export const POST = createProtectedRoute<typeof gradeEssaySchema, { batchId: string }>(
  {
    auth: "admin",
    routeName: "POST /api/admin/quiz-batches/[batchId]/grade-essay",
    rateLimit: { keyPrefix: "admin-grade-essay", maxRequests: 60, windowMs: 60_000 },
    bodySchema: gradeEssaySchema,
  },
  async ({ auth, body, params }) => {
    return gradeBatchEssayResponse({
      batchId: params.batchId,
      attemptId: body.attemptId,
      questionId: body.questionId,
      awardedMarks: body.awardedMarks,
      feedback: body.feedback,
      adminId: auth.userId,
    });
  }
);
