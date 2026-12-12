import { createProtectedRoute } from "@/lib/http/handler";
import { createQuizBatchSchema } from "@/modules/quiz-batches/schemas";
import { createQuizBatch, listQuizBatches } from "@/modules/quiz-batches/service";
import type { QuizBatchStatus } from "@/modules/quiz-batches/types";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/quiz-batches",
  },
  async ({ request }) => {
    const statusParam = request.nextUrl.searchParams.get("status") as QuizBatchStatus | null;
    const batches = await listQuizBatches(statusParam ?? undefined);
    return { batches };
  }
);

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/quiz-batches",
    rateLimit: { keyPrefix: "admin-quiz-batch-create", maxRequests: 20, windowMs: 60_000 },
    bodySchema: createQuizBatchSchema,
  },
  async ({ auth, body }) => {
    const batch = await createQuizBatch(body, auth.userId);
    return { batch };
  }
);
