import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import {
  getMutuallyUnlockedBattleTopics,
  listEligibleOpponents,
} from "@/modules/arena/eligibility-service";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/arena/opponents",
    rateLimit: { keyPrefix: "arena-opponents", maxRequests: 60, windowMs: 60_000 },
  },
  async ({ auth, request }) => {
    const sp = request.nextUrl.searchParams;
    const search = (sp.get("q") ?? "").slice(0, 80);
    const rawIds = (sp.get("opponentIds") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (rawIds.length > 15) {
      throw Errors.validation("Too many opponents selected.");
    }
    for (const id of rawIds) {
      if (!docIdSchema.safeParse(id).success) {
        throw Errors.validation("Invalid opponent identifier.");
      }
    }

    const [opponents, mutualTopics] = await Promise.all([
      listEligibleOpponents(auth.userId, search),
      rawIds.length > 0
        ? getMutuallyUnlockedBattleTopics([auth.userId, ...rawIds], 1)
        : Promise.resolve(null),
    ]);

    return { opponents, mutualTopics };
  }
);