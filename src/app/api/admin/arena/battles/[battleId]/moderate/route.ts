import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { adminModerateBattleSchema } from "@/lib/validation/arena-schemas";
import { adminModerateBattle } from "@/modules/arena/battle-service";

export const POST = createProtectedRoute<typeof adminModerateBattleSchema, { battleId: string }>(
  {
    auth: "admin",
    routeName: "POST /api/admin/arena/battles/[battleId]/moderate",
    bodySchema: adminModerateBattleSchema,
  },
  async ({ auth, params, body }) => {
    if (!docIdSchema.safeParse(params.battleId).success) throw Errors.validation("Invalid battle id");
    return adminModerateBattle({
      adminId: auth.userId,
      battleId: params.battleId,
      action: body.action,
      reason: body.reason,
    });
  }
);