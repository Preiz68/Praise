import { Router } from "express";
import { z } from "zod";
import { requireActiveUser } from "../../middleware/auth.js";
import { rateLimitMiddleware } from "../../middleware/rate-limit.js";
import { validateBody } from "../../middleware/validate.js";
import { prisma } from "../../database/prisma.js";
import {
  startAssessmentSchema,
  submitAnswerPayloadSchema,
  terminateAssessmentSchema,
} from "../../utils/validation.js";
import {
  finishAssessmentAttempt,
  getAssessmentAttemptPayload,
  getTopicAssessmentEntry,
  startTopicAssessment,
  submitAssessmentAnswer,
  terminateOrExpireAttempt,
} from "./assessments.service.js";
import type { SubmittedAnswerPayload } from "../../types/domain.js";

export const assessmentsRouter = Router();
assessmentsRouter.use(requireActiveUser);

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post("/offline-submit", async (req, res) => {
  res.status(403).json({
    error: "Offline formal assessments are disabled by platform policy.",
    code: "FORBIDDEN",
  });
});

assessmentsRouter.post(
  "/start",
  rateLimitMiddleware({ keyPrefix: "assessment-start", maxRequests: 20, windowMs: 60_000 }),
  validateBody(startAssessmentSchema),
  async (req, res) => {
    const payload = await startTopicAssessment({
      studentId: req.authUser!.id,
      topicId: req.body.topicId,
      questionCount: req.body.questionCount,
      sessionId: req.body.sessionId,
    });
    res.json(payload);
  }
);

assessmentsRouter.get("/:attemptId", async (req, res) => {
  const payload = await getAssessmentAttemptPayload(
    String(req.params.attemptId ?? ""),
    req.authUser!.id
  );
  res.json(payload);
});

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post(
  "/:attemptId/submit",
  rateLimitMiddleware({ keyPrefix: "assessment-submit", maxRequests: 120, windowMs: 60_000 }),
  validateBody(submitAnswerPayloadSchema),
  async (req, res) => {
    const body = req.body as {
      questionId: string;
      activeDurationSeconds?: number;
      answer?: SubmittedAnswerPayload;
    } & Partial<SubmittedAnswerPayload>;
    const payload = (body.answer ?? {
      questionType: body.questionType!,
      selectedOptionId: body.selectedOptionId,
      selectedOptionIds: body.selectedOptionIds,
      textAnswer: body.textAnswer,
      numericValue: body.numericValue,
      unit: body.unit,
      essayText: body.essayText,
    }) as SubmittedAnswerPayload;

    const result = await submitAssessmentAnswer({
      attemptId: String(req.params.attemptId ?? ""),
      studentId: req.authUser!.id,
      questionId: body.questionId,
      payload,
      activeDurationSeconds: body.activeDurationSeconds,
    });
    res.json(result);
  }
);

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post(
  "/:attemptId/finish",
  rateLimitMiddleware({ keyPrefix: "assessment-finish", maxRequests: 20, windowMs: 60_000 }),
  async (req, res) => {
    const activeDurationSeconds =
      typeof req.body?.activeDurationSeconds === "number"
        ? req.body.activeDurationSeconds
        : undefined;
    const result = await finishAssessmentAttempt({
      attemptId: String(req.params.attemptId ?? ""),
      studentId: req.authUser!.id,
      activeDurationSeconds,
    });
    res.json(result);
  }
);

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post("/:attemptId/expire", async (req, res) => {
  const result = await terminateOrExpireAttempt({
    attemptId: String(req.params.attemptId ?? ""),
    studentId: req.authUser!.id,
    lifecycleState: "EXPIRED",
    reason: "TIME_EXPIRED",
  });
  res.json(result);
});

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post(
  "/:attemptId/terminate",
  validateBody(terminateAssessmentSchema),
  async (req, res) => {
    const result = await terminateOrExpireAttempt({
      attemptId: String(req.params.attemptId ?? ""),
      studentId: req.authUser!.id,
      lifecycleState: "TERMINATED",
      reason: req.body.reason,
    });
    res.json(result);
  }
);

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post(
  "/:attemptId/events",
  validateBody(
    z.object({
      eventType: z.string().min(1).max(80),
      source: z.string().min(1).max(40).default("client"),
      confidence: z.string().min(1).max(40).default("LOW"),
      durationMs: z.number().int().min(0).default(0),
      details: z.record(z.string(), z.unknown()).optional(),
      dedupeKey: z.string().max(128).optional(),
    })
  ),
  async (req, res) => {
    const attemptId = String(req.params.attemptId ?? "");
    const event = await prisma.assessmentIntegrityEvent.create({
      data: {
        attemptId,
        studentId: req.authUser!.id,
        eventType: req.body.eventType,
        source: req.body.source,
        confidence: req.body.confidence,
        durationMs: req.body.durationMs,
        details: (req.body.details ?? {}) as object,
        dedupeKey: req.body.dedupeKey ?? null,
      },
    });
    res.status(201).json({ ok: true, eventId: event.id });
  }
);

assessmentsRouter.get("/start", async (req, res) => {
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : "";
  if (!topicId) {
    return res.status(400).json({ error: "topicId is required", code: "VALIDATION_ERROR" });
  }
  const payload = await getTopicAssessmentEntry({
    studentId: req.authUser!.id,
    topicId,
  });
  res.json(payload);
});

assessmentsRouter.post(
  "/:attemptId/monitoring-session",
  validateBody(
    z.object({
      cameraEnabled: z.boolean().default(false),
      microphoneEnabled: z.boolean().default(false),
      permissionState: z.record(z.string(), z.unknown()).optional(),
      limitations: z.array(z.string()).optional(),
    })
  ),
  async (req, res) => {
    const attemptId = String(req.params.attemptId ?? "");
    const session = await prisma.assessmentMonitoringSession.upsert({
      where: { attemptId },
      update: {
        cameraEnabled: req.body.cameraEnabled,
        microphoneEnabled: req.body.microphoneEnabled,
        permissionState: (req.body.permissionState ?? {}) as object,
        limitations: req.body.limitations ?? [],
      },
      create: {
        attemptId,
        studentId: req.authUser!.id,
        cameraEnabled: req.body.cameraEnabled,
        microphoneEnabled: req.body.microphoneEnabled,
        permissionState: (req.body.permissionState ?? {}) as object,
        limitations: req.body.limitations ?? [],
      },
    });
    res.json({ ok: true, session });
  }
);
