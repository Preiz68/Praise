import { createProtectedRoute } from "@/lib/http/handler";
import { quizBatchLifecycleSchema } from "@/modules/quiz-batches/schemas";
import { transitionQuizBatchLifecycle } from "@/modules/quiz-batches/service";

export const POST = createProtectedRoute<typeof quizBatchLifecycleSchema, { batchId: string }>(
  {
    auth: "admin",
    routeName: "POST /api/admin/quiz-batches/[batchId]/lifecycle",
    rateLimit: { keyPrefix: "admin-quiz-batch-lifecycle", maxRequests: 20, windowMs: 60_000 },
    bodySchema: quizBatchLifecycleSchema,
  },
  async ({ auth, body, params }) => {
    const batch = await transitionQuizBatchLifecycle({
      batchId: params.batchId,
      action: body.action,
      adminId: auth.userId,
      reason: body.reason,
    });
    return { batch };
  }
);
