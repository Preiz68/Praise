import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { acceptOrJoinBattle } from "@/modules/arena/battle-service";

export const POST = createProtectedRoute<undefined, { battleId: string }>(
  {
    auth: "user",
    routeName: "POST /api/arena/challenges/[battleId]/join",
    rateLimit: { keyPrefix: "arena-join", maxRequests: 30, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.battleId).success) throw Errors.validation("Invalid battle id");
    const liveState = await acceptOrJoinBattle(params.battleId, auth.userId);
    return { battleId: params.battleId, liveState };
  }
);