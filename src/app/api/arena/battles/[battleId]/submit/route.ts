import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { submitBattleAnswerSchema } from "@/lib/validation/arena-schemas";
import { submitBattleAnswer } from "@/modules/arena/battle-service";

export const POST = createProtectedRoute<typeof submitBattleAnswerSchema, { battleId: string }>(
  {
    auth: "user",
    routeName: "POST /api/arena/battles/[battleId]/submit",
    bodySchema: submitBattleAnswerSchema,
    rateLimit: { keyPrefix: "arena-submit", maxRequests: 90, windowMs: 60_000 },
  },
  async ({ auth, params, body }) => {
    if (!docIdSchema.safeParse(params.battleId).success) throw Errors.validation("Invalid battle id");
    return submitBattleAnswer({
      battleId: params.battleId,
      studentId: auth.userId,
      questionId: body.questionId,
      answer: body.answer,
      idempotencyKey: body.idempotencyKey,
    });
  }
);