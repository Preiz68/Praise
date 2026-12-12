import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { recordSyncAcknowledgment } from "@/modules/sync/service";

const ackSchema = z.object({
  items: z
    .array(
      z.object({
        setId: docIdSchema,
        kind: z.enum(["practice", "curriculum"]),
        version: z.number().int().min(1),
        questionCount: z.number().int().min(0),
      })
    )
    .max(200),
});

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/sync/ack",
    bodySchema: ackSchema,
    rateLimit: { keyPrefix: "sync-ack", maxRequests: 60, windowMs: 60_000 },
  },
  async ({ auth, body }) => {
    await recordSyncAcknowledgment(auth.userId, body.items);
    return { acknowledged: body.items.length };
  }
);
