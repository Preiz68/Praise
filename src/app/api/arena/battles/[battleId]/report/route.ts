import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { submitBattleReportSchema } from "@/lib/validation/arena-schemas";
import { submitBattleReport } from "@/modules/arena/battle-service";

export const POST = createProtectedRoute<typeof submitBattleReportSchema, { battleId: string }>(
  {
    auth: "user",
    routeName: "POST /api/arena/battles/[battleId]/report",
    bodySchema: submitBattleReportSchema,
    rateLimit: { keyPrefix: "arena-report", maxRequests: 5, windowMs: 60_000 },
  },
  async ({ auth, params, body }) => {
    if (!docIdSchema.safeParse(params.battleId).success) throw Errors.validation("Invalid battle id");
    return submitBattleReport({
      battleId: params.battleId,
      reporterId: auth.userId,
      category: body.category,
      reason: body.reason,
    });
  }
);