import { createProtectedRoute } from "@/lib/http/handler";
import { startAssessmentSchema } from "@/lib/validation/schemas";
import { startOrResumeTopicAssessment } from "@/modules/assessment-engine/service";

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/assessments/start",
    rateLimit: { keyPrefix: "assess-start", maxRequests: 30, windowMs: 60_000 },
    bodySchema: startAssessmentSchema,
  },
  async ({ auth, body }) => {
    return startOrResumeTopicAssessment(auth.userId, body.topicId);
  }
);
