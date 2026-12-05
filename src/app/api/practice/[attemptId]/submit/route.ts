import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, submitAnswerSchema } from "@/lib/validation/schemas";
import { submitPracticeAnswer } from "@/modules/practice/service";

export const POST = createProtectedRoute<typeof submitAnswerSchema, { attemptId: string }>(
  {
    auth: "user",
    routeName: "POST /api/practice/[attemptId]/submit",
    rateLimit: { keyPrefix: "practice-submit", maxRequests: 120, windowMs: 60_000 },
    bodySchema: submitAnswerSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.attemptId).success) {
      throw Errors.validation("Invalid attempt ID");
    }

    return submitPracticeAnswer({
      studentId: auth.userId,
      attemptId: params.attemptId,
      questionId: body.questionId,
      answer: body.answer,
      timeSpentSeconds: body.timeSpentSeconds,
      idempotencyKey: body.idempotencyKey,
    });
  }
);
