import { createProtectedRoute } from "@/lib/http/handler";
import { listStudentArenaOverview } from "@/modules/arena/battle-service";

export const GET = createProtectedRoute(
  { auth: "user", routeName: "GET /api/arena/overview" },
  async ({ auth }) => listStudentArenaOverview(auth.userId)
);