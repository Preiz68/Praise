import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { isDomainError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const headerId = req.header("x-request-id")?.trim();
  const requestId = headerId || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: "Endpoint not found",
    code: "NOT_FOUND",
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.requestId ?? "unknown";

  if (isDomainError(err)) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: "Validation failed",
      code: "VALIDATION_ERROR",
      details: err.flatten(),
    });
    return;
  }

  logger.error(
    "Unhandled API exception",
    {
      requestId,
      method: req.method,
      path: req.originalUrl,
    },
    err
  );

  res.status(500).json({
    error: "An unexpected server error occurred. Please try again.",
    code: "INTERNAL_ERROR",
  });
}
