import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import { getTrustedOrigins, env } from "./config/env.js";
import { Errors } from "./utils/errors.js";
import {
  errorHandler,
  notFoundHandler,
  requestIdMiddleware,
} from "./middleware/error-handler.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { activityRouter, profileRouter, studentRouter } from "./modules/users/users.routes.js";
import { adminCurriculumRouter, imagesRouter } from "./modules/curriculum/curriculum.routes.js";
import { assessmentsRouter } from "./modules/assessments/assessments.routes.js";
import { adminPracticeRouter, practiceRouter } from "./modules/practice/practice.routes.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import {
  adminQuizBatchesRouter,
  studentQuizBatchesRouter,
} from "./modules/quiz-batches/quiz-batches.routes.js";
import {
  adminRankingConfigRouter,
  rankingsRouter,
} from "./modules/rankings/rankings.routes.js";
import { adminIntegrityRouter } from "./modules/integrity/integrity.routes.js";
import { adminArenaRouter, arenaRouter } from "./modules/arena/arena.routes.js";
import { adminSyncOverviewRouter, syncRouter } from "./modules/sync/sync.routes.js";
import {
  adminDepartmentsRouter,
  publicDepartmentsRouter,
  studentAcademicRouter,
} from "./modules/departments/departments.routes.js";
import {
  adminStudyNotesRouter,
  publicStudyNoteDetailRouter,
  studentStudyRouter,
  subjectNotesRouter,
} from "./modules/study-notes/study-notes.routes.js";

export function createApp() {
  const app = express();
  const trustedOrigins = getTrustedOrigins();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(requestIdMiddleware);
  const helmetFn =
    (helmet as unknown as { default?: (opts?: Record<string, unknown>) => express.RequestHandler })
      .default ??
    (helmet as unknown as (opts?: Record<string, unknown>) => express.RequestHandler);

  app.use(
    helmetFn({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, "");
        if (trustedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        if (
          env.NODE_ENV !== "production" &&
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)
        ) {
          return callback(null, true);
        }
        return callback(Errors.forbidden(`CORS origin not allowed: ${origin}`));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
    })
  );
  app.use(compression());
  app.use(cookieParser());

  // Better Auth MUST be mounted before express.json() so it handles raw request bodies
  app.all("/api/auth/*splat", toNodeHandler(auth));

  app.use(express.json({ limit: "6mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));

  // Public & authenticated core routes
  app.get("/", (_req, res) => {
    res.json({ ok: true, service: "praevail-backend", health: "/api/health" });
  });
  app.use("/api/health", healthRouter);
  app.use("/api/departments", publicDepartmentsRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/activity", activityRouter);
  app.use("/api/student", studentRouter);
  app.use("/api/students/me", studentAcademicRouter);
  app.use("/api/study", studentStudyRouter);
  app.use("/api/subjects", subjectNotesRouter);
  app.use("/api/study-notes", publicStudyNoteDetailRouter);
  app.use("/api/student/quiz-batches", studentQuizBatchesRouter);
  app.use("/api/images", imagesRouter);
  app.use("/api/assessments", assessmentsRouter);
  app.use("/api/practice", practiceRouter);
  app.use("/api/rankings", rankingsRouter);
  app.use("/api/arena", arenaRouter);
  app.use("/api/sync", syncRouter);

  // Administrator routes
  app.use("/api/admin", adminRouter);
  app.use("/api/admin", adminCurriculumRouter);
  app.use("/api/admin", adminIntegrityRouter);
  app.use("/api/admin/practice", adminPracticeRouter);
  app.use("/api/admin/quiz-batches", adminQuizBatchesRouter);
  app.use("/api/admin/ranking-config", adminRankingConfigRouter);
  app.use("/api/admin/arena", adminArenaRouter);
  app.use("/api/admin/sync-overview", adminSyncOverviewRouter);
  app.use("/api/admin/departments", adminDepartmentsRouter);
  app.use("/api/admin/study-notes", adminStudyNotesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp();
