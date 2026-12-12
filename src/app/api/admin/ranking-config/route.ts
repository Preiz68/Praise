import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import {
  getRankingConfiguration,
  updateRankingConfiguration,
} from "@/modules/ranking/service";

const updateRankingConfigSchema = z.object({
  dailyWeight: z.number().min(0).max(100),
  structuredAssessmentWeight: z.number().min(0).max(100),
  quizBatchWeight: z.number().min(0).max(100),
  qualifyingAttemptPolicy: z.enum(["latest", "best", "first"]).default("latest"),
});

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/ranking-config",
  },
  async () => {
    const config = await getRankingConfiguration();
    return { config };
  }
);

export const PATCH = createProtectedRoute(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/ranking-config",
    rateLimit: { keyPrefix: "admin-ranking-config", maxRequests: 20, windowMs: 60_000 },
    bodySchema: updateRankingConfigSchema,
  },
  async ({ auth, body }) => {
    const config = await updateRankingConfiguration(body, auth.userId);
    return { config };
  }
);
