import { createProtectedRoute } from "@/lib/http/handler";
import { enterMatchmakingSchema } from "@/lib/validation/arena-schemas";
import {
  enterMatchmakingQueue,
  getMatchmakingStatus,
  leaveMatchmakingQueue,
} from "@/modules/arena/battle-service";

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/arena/matchmaking",
    bodySchema: enterMatchmakingSchema,
    allowEmptyJson: true,
    rateLimit: { keyPrefix: "arena-mm", maxRequests: 40, windowMs: 60_000 },
  },
  async ({ auth, body }) =>
    enterMatchmakingQueue({
      studentId: auth.userId,
      subjectId: body.subjectId ?? null,
      topicId: body.topicId ?? null,
      desiredParticipants: body.desiredParticipants,
    })
);

export const GET = createProtectedRoute(
  { auth: "user", routeName: "GET /api/arena/matchmaking" },
  async ({ auth }) => getMatchmakingStatus(auth.userId)
);

export const DELETE = createProtectedRoute(
  { auth: "user", routeName: "DELETE /api/arena/matchmaking" },
  async ({ auth }) => leaveMatchmakingQueue(auth.userId)
);