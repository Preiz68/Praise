import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { terminateAssessmentAttempt } from "@/modules/assessment-engine/service";

export const POST = createProtectedRoute<undefined, { attemptId: string }>(
  {
    auth: "user",
    routeName: "POST /api/assessments/[attemptId]/terminate",
    rateLimit: { keyPrefix: "assessment-terminate", maxRequests: 30, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.attemptId).success) {
      throw Errors.validation("Invalid attempt ID");
    }
    return terminateAssessmentAttempt(auth.userId, params.attemptId);
  }
);
