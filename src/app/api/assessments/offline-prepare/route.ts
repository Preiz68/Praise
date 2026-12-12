import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { prepareOfflineAssessmentSnapshot } from "@/modules/sync/offline-assessment";

const prepareSchema = z.object({
  topicId: docIdSchema,
});

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/assessments/offline-prepare",
    bodySchema: prepareSchema,
    rateLimit: { keyPrefix: "offline-assess-prepare", maxRequests: 20, windowMs: 60_000 },
  },
  async ({ auth, body }) => {
    return prepareOfflineAssessmentSnapshot({
      studentId: auth.userId,
      topicId: body.topicId,
    });
  }
);
