import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { getBattlePlayState } from "@/modules/arena/battle-service";

export const GET = createProtectedRoute<undefined, { battleId: string }>(
  {
    auth: "user",
    routeName: "GET /api/arena/battles/[battleId]",
    rateLimit: { keyPrefix: "arena-battle-poll", maxRequests: 120, windowMs: 60_000 },
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.battleId).success) throw Errors.validation("Invalid battle id");
    return getBattlePlayState(
      params.battleId,
      auth.userId,
      auth.profile.role === "admin" ? "admin" : "student"
    );
  }
);