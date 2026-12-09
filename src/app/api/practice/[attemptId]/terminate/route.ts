import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { terminatePracticeAttempt } from "@/modules/practice/service";

export const POST = createProtectedRoute<undefined, { attemptId: string }>(
  {
    auth: "user",
    routeName: "POST /api/practice/[attemptId]/terminate",
    rateLimit: { keyPrefix: "practice-terminate", maxRequests: 30, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.attemptId).success) {
      throw Errors.validation("Invalid practice session ID");
    }
    return terminatePracticeAttempt(auth.userId, params.attemptId);
  }
);
