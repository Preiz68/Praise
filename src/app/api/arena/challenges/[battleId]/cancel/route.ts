import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { declineOrCancelBattle } from "@/modules/arena/battle-service";

export const POST = createProtectedRoute<undefined, { battleId: string }>(
  {
    auth: "user",
    routeName: "POST /api/arena/challenges/[battleId]/cancel",
    rateLimit: { keyPrefix: "arena-cancel", maxRequests: 30, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.battleId).success) throw Errors.validation("Invalid battle id");
    return declineOrCancelBattle(params.battleId, auth.userId);
  }
);