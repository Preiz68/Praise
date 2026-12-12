import { createProtectedRoute } from "@/lib/http/handler";
import { computeUnifiedLeaderboard } from "@/modules/ranking/service";
import type { GlobalLeaderboardPeriod, GlobalLeaderboardScope } from "@/modules/ranking/types";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/rankings/unified",
  },
  async ({ request }) => {
    const period = (request.nextUrl.searchParams.get("period") ?? "all_time") as GlobalLeaderboardPeriod;
    const scope = (request.nextUrl.searchParams.get("scope") ?? "global") as GlobalLeaderboardScope;
    const scopeId = request.nextUrl.searchParams.get("scopeId");
    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? 50);

    return computeUnifiedLeaderboard({
      period,
      scope,
      scopeId,
      limit: Number.isFinite(limitParam) ? limitParam : 50,
    });
  }
);
