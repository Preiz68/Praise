import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { startAssessmentSchema, uuidSchema } from "@/lib/validation/schemas";
import {
  getAssessmentEntryState,
  startOrResumeTopicAssessment,
} from "@/modules/assessment-engine/service";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/assessments/start",
    rateLimit: { keyPrefix: "assess-entry", maxRequests: 60, windowMs: 60_000 },
  },
  async ({ auth, request }) => {
    const topicId = request.nextUrl.searchParams.get("topicId") ?? "";
    if (!uuidSchema.safeParse(topicId).success) {
      throw Errors.validation("Invalid topic ID");
    }
    const rawSessionId = request.nextUrl.searchParams.get("sessionId") ?? undefined;
    const sessionId =
      rawSessionId && uuidSchema.safeParse(rawSessionId).success ? rawSessionId : undefined;
    return getAssessmentEntryState(auth.userId, topicId, sessionId);
  }
);

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/assessments/start",
    rateLimit: { keyPrefix: "assess-start", maxRequests: 30, windowMs: 60_000 },
    bodySchema: startAssessmentSchema,
  },
  async ({ auth, body }) => {
    return startOrResumeTopicAssessment(
      auth.userId,
      body.topicId,
      body.questionCount,
      body.sessionId
    );
  }
);
