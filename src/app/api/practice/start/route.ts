import { createProtectedRoute } from "@/lib/http/handler";
import { startPracticeSchema } from "@/lib/validation/schemas";
import { startPracticeAttempt } from "@/modules/practice/service";

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/practice/start",
    rateLimit: { keyPrefix: "practice-start", maxRequests: 30, windowMs: 60_000 },
    bodySchema: startPracticeSchema,
  },
  async ({ auth, body }) => {
    return startPracticeAttempt({
      studentId: auth.userId,
      subjectId: body.subjectId,
      topicId: body.topicId ?? null,
      questionCount: body.questionCount,
    });
  }
);
