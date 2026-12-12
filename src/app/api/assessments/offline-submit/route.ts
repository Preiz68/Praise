import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema, submittedAnswerSchema } from "@/lib/validation/schemas";
import { submitOfflineAssessmentSnapshot } from "@/modules/sync/offline-assessment";

const submitSchema = z.object({
  operationId: z.string().min(8).max(120),
  attemptId: docIdSchema,
  answers: z.record(docIdSchema, submittedAnswerSchema),
  integrityEvents: z
    .array(
      z.object({
        eventType: z.string().min(1).max(64),
        clientTimestamp: z.string().min(10),
        details: z.record(z.string(), z.unknown()).optional(),
      })
    )
    .max(100)
    .default([]),
  completedAt: z.string().min(10),
});

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/assessments/offline-submit",
    bodySchema: submitSchema,
    rateLimit: { keyPrefix: "offline-assess-submit", maxRequests: 30, windowMs: 60_000 },
  },
  async ({ auth, body }) => {
    return submitOfflineAssessmentSnapshot({
      studentId: auth.userId,
      operationId: body.operationId,
      attemptId: body.attemptId,
      answers: body.answers,
      integrityEvents: body.integrityEvents,
      completedAt: body.completedAt,
    });
  }
);
