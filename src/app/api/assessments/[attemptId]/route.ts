import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { getAttemptSummaryForStudent } from "@/modules/assessment-engine/service";

export const GET = createProtectedRoute<undefined, { attemptId: string }>(
  {
    auth: "user",
    routeName: "GET /api/assessments/[attemptId]",
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.attemptId).success) {
      throw Errors.validation("Invalid attempt ID");
    }

    const summary = await getAttemptSummaryForStudent(auth.userId, params.attemptId);
    if (!summary) {
      throw Errors.notFound("Assessment attempt not found", "ATTEMPT_NOT_FOUND");
    }

    return summary;
  }
);
