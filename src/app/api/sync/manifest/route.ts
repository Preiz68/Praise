import { createProtectedRoute } from "@/lib/http/handler";
import { getStudentSyncManifest } from "@/modules/sync/service";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/sync/manifest",
    rateLimit: { keyPrefix: "sync-manifest", maxRequests: 60, windowMs: 60_000 },
  },
  async ({ auth }) => {
    return getStudentSyncManifest(auth.userId);
  }
);
