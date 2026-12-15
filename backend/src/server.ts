import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { disconnectPrisma } from "./database/prisma.js";
import { logger } from "./utils/logger.js";

const app = createApp();

if (!process.env.VERCEL) {
  const server = app.listen(env.PORT, () => {
    logger.info("Praevail Express backend started", {
      port: env.PORT,
      env: env.NODE_ENV,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await disconnectPrisma().catch(() => {});
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

export default app;
