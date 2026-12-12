import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema, submittedAnswerSchema } from "@/lib/validation/schemas";
import { processSyncPracticeCompletion } from "@/modules/sync/service";

const activitySchema = z.object({
  operationId: z.string().min(8).max(120),
  type: z.literal("practice_completion"),
  payload: z.object({
    subjectId: docIdSchema,
    topicId: docIdSchema.nullable().optional(),
    startedAt: z.string().min(10),
    completedAt: z.string().min(10),
    answers: z
      .array(
        z.object({
          questionId: docIdSchema,
          kind: z.enum(["practice", "curriculum"]),
          answer: submittedAnswerSchema,
        })
      )
      .min(1)
      .max(200),
  }),
});

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/sync/activity",
    bodySchema: activitySchema,
    rateLimit: { keyPrefix: "sync-activity", maxRequests: 60, windowMs: 60_000 },
  },
  async ({ auth, body }) => {
    const result = await processSyncPracticeCompletion({
      studentId: auth.userId,
      operationId: body.operationId,
      subjectId: body.payload.subjectId,
      topicId: body.payload.topicId ?? null,
      startedAt: body.payload.startedAt,
      completedAt: body.payload.completedAt,
      answers: body.payload.answers,
    });
    return result;
  }
);
