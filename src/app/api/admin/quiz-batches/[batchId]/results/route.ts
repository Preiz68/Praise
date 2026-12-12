import { createProtectedRoute } from "@/lib/http/handler";
import { getQuizBatchResults } from "@/modules/quiz-batches/grading-service";

export const GET = createProtectedRoute<undefined, { batchId: string }>(
  {
    auth: "admin",
    routeName: "GET /api/admin/quiz-batches/[batchId]/results",
  },
  async ({ params }) => {
    return getQuizBatchResults(params.batchId);
  }
);
