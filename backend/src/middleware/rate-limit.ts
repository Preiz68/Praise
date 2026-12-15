import type { NextFunction, Request, Response } from "express";
import { Errors } from "../utils/errors.js";

interface WindowBucket {
  timestamps: number[];
}

const buckets = new Map<string, WindowBucket>();

export function extractClientIp(req: Request): string {
  const realIp = req.header("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return (req.ip || "anonymous").slice(0, 64);
}

export function checkRateLimit(key: string, maxRequests: number, windowMs: number) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = buckets.get(key) ?? { timestamps: [] };
  existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

  if (existing.timestamps.length >= maxRequests) {
    const oldest = existing.timestamps[0] ?? now;
    buckets.set(key, existing);
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: oldest + windowMs,
    };
  }

  existing.timestamps.push(now);
  buckets.set(key, existing);

  if (buckets.size > 5000) {
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) {
        buckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.timestamps.length),
    resetAtMs: now + windowMs,
  };
}

export function rateLimitMiddleware(options: {
  keyPrefix: string;
  maxRequests: number;
  windowMs: number;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const identity = req.authUser?.id ?? extractClientIp(req);
    const key = `${options.keyPrefix}:${identity}`;
    const result = checkRateLimit(key, options.maxRequests, options.windowMs);
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    if (!result.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((result.resetAtMs - Date.now()) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      throw Errors.rateLimited("Too many requests. Please slow down.", retryAfterSeconds);
    }
    next();
  };
}
