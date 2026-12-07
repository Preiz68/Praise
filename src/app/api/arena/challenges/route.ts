import { createProtectedRoute } from "@/lib/http/handler";
import { createBattleChallengeSchema } from "@/lib/validation/arena-schemas";
import { createBattleChallenge } from "@/modules/arena/battle-service";

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/arena/challenges",
    bodySchema: createBattleChallengeSchema,
    rateLimit: { keyPrefix: "arena-challenge-create", maxRequests: 15, windowMs: 60_000 },
  },
  async ({ auth, body }) => {
    const liveState = await createBattleChallenge({
      hostId: auth.userId,
      mode: body.mode,
      topicId: body.topicId,
      invitedIds: body.invitedIds,
      maxParticipants: body.maxParticipants,
      questionCount: body.questionCount,
      durationSeconds: body.durationSeconds,
    });
    return { battleId: liveState.battle_id, liveState };
  }
);