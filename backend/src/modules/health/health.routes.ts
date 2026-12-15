import { Router } from "express";
import { prisma } from "../../database/prisma.js";
import { logger } from "../../utils/logger.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  let dbReachable = false;
  let diagnosticCode: string | null = null;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbReachable = true;
  } catch (err) {
    diagnosticCode = "DATABASE_UNREACHABLE";
    logger.error("Health check database failure", { route: "GET /api/health", diagnosticCode }, err);
  }

  const ok = dbReachable;
  res.status(ok ? 200 : 503).json({
    ok,
    status: ok ? "healthy" : "degraded",
    database: dbReachable ? "connected" : "disconnected",
    diagnosticCode,
    timestamp: new Date().toISOString(),
  });
});
