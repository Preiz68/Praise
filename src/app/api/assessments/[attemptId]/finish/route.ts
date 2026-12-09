import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { expireAssessmentAttempt } from "@/modules/assessment-engine/service";

export const POST = createProtectedRoute<undefined, { attemptId: string }>(
  {
    auth: "user",
    routeName: "POST /api/assessments/[attemptId]/finish",
    rateLimit: { keyPrefix: "assessment-finish", maxRequests: 20, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.attemptId).success) {
      throw Errors.validation("Invalid attempt ID");
    }
    return expireAssessmentAttempt(auth.userId, params.attemptId, true);
  }
);
