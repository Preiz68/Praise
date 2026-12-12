import { createProtectedRoute } from "@/lib/http/handler";
import { publishQuizBatch } from "@/modules/quiz-batches/service";

export const POST = createProtectedRoute<undefined, { batchId: string }>(
  {
    auth: "admin",
    routeName: "POST /api/admin/quiz-batches/[batchId]/publish",
    rateLimit: { keyPrefix: "admin-quiz-batch-publish", maxRequests: 15, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    return publishQuizBatch(params.batchId, auth.userId);
  }
);
