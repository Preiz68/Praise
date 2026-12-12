import { createProtectedRoute } from "@/lib/http/handler";
import { updateQuizBatchDraftSchema } from "@/modules/quiz-batches/schemas";
import { getQuizBatchDetail, updateQuizBatchDraft } from "@/modules/quiz-batches/service";

export const GET = createProtectedRoute<undefined, { batchId: string }>(
  {
    auth: "admin",
    routeName: "GET /api/admin/quiz-batches/[batchId]",
  },
  async ({ params }) => {
    return getQuizBatchDetail(params.batchId);
  }
);

export const PATCH = createProtectedRoute<typeof updateQuizBatchDraftSchema, { batchId: string }>(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/quiz-batches/[batchId]",
    rateLimit: { keyPrefix: "admin-quiz-batch-update", maxRequests: 30, windowMs: 60_000 },
    bodySchema: updateQuizBatchDraftSchema,
  },
  async ({ auth, body, params }) => {
    const batch = await updateQuizBatchDraft(params.batchId, body, auth.userId);
    return { batch };
  }
);
