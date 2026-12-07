import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { getLeaderboard } from "@/modules/arena/leaderboard-service";
import type { LeaderboardPeriod, RatingScopeType } from "@/types/arena";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/arena/leaderboards",
  },
  async ({ auth, request }) => {
    const sp = request.nextUrl.searchParams;
    const rawScope = sp.get("scopeType") ?? "global";
    const rawPeriod = sp.get("period") ?? "all_time";
    const scopeId = sp.get("scopeId");

    if (!["global", "subject", "topic"].includes(rawScope)) {
      throw Errors.validation("Invalid leaderboard scopeType");
    }
    if (!["all_time", "weekly", "monthly"].includes(rawPeriod)) {
      throw Errors.validation("Invalid leaderboard period");
    }

    const scopeType = rawScope as RatingScopeType;
    const period = rawPeriod as LeaderboardPeriod;

    if (scopeType !== "global") {
      if (!scopeId || !docIdSchema.safeParse(scopeId).success) {
        throw Errors.validation(`Valid scopeId is required for ${scopeType} leaderboard`);
      }
    }

    return getLeaderboard({
      scopeType,
      scopeId,
      period,
      currentStudentId: auth.userId,
    });
  }
);
