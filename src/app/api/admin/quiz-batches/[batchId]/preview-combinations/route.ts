import { createProtectedRoute } from "@/lib/http/handler";
import { previewBatchCombinations } from "@/modules/quiz-batches/service";

export const POST = createProtectedRoute<undefined, { batchId: string }>(
  {
    auth: "admin",
    routeName: "POST /api/admin/quiz-batches/[batchId]/preview-combinations",
    rateLimit: { keyPrefix: "admin-quiz-batch-preview", maxRequests: 30, windowMs: 60_000 },
  },
  async ({ params }) => {
    return previewBatchCombinations(params.batchId);
  }
);
