import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { getCurrentSessionProfile, type AuthenticatedContext } from "@/modules/auth/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { DomainError, Errors, isDomainError } from "@/lib/http/errors";
import { logger } from "@/lib/observability/logger";

export type AuthLevel = "public" | "user" | "admin";

export interface RateLimitConfig {
  keyPrefix: string;
  maxRequests: number;
  windowMs: number;
}

export interface ApiHandlerContext<TBody = undefined, TParams = Record<string, string>> {
  request: NextRequest;
  requestId: string;
  auth: AuthenticatedContext;
  body: TBody;
  params: TParams;
}

export interface PublicApiHandlerContext<TBody = undefined, TParams = Record<string, string>> {
  request: NextRequest;
  requestId: string;
  auth: AuthenticatedContext | null;
  body: TBody;
  params: TParams;
}

/**
 * Validates that state-mutating browser requests originate from the same origin,
 * defending against Cross-Site Request Forgery (CSRF) even under SameSite=Lax or reverse proxies.
 */
export function verifySameOriginRequest(request: NextRequest): void {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw Errors.forbidden("Cross-site state-mutating requests are not permitted.");
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (!originHeader) {
    return;
  }

  let originHost: string;
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    throw Errors.forbidden("Malformed Origin header.");
  }

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const hostHeader = request.headers.get("host")?.trim().toLowerCase();
  const nextUrlHost = request.nextUrl.host.toLowerCase();

  let configuredAppHost: string | null = null;
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      configuredAppHost = new URL(process.env.NEXT_PUBLIC_APP_URL).host.toLowerCase();
    } catch {
      configuredAppHost = null;
    }
  }
  const vercelUrl = process.env.VERCEL_URL?.trim().toLowerCase() || null;
  const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim().toLowerCase() || null;
  const vercelBranchUrl = process.env.VERCEL_BRANCH_URL?.trim().toLowerCase() || null;

  const allowedHosts = new Set(
    [
      forwardedHost,
      hostHeader,
      nextUrlHost,
      configuredAppHost,
      vercelUrl,
      vercelProdUrl,
      vercelBranchUrl,
    ].filter((h): h is string => Boolean(h))
  );

  if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
    throw Errors.forbidden("Cross-origin request rejected.");
  }
}

export function extractClientIp(request: NextRequest): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "anonymous";
}

function attachStandardHeaders(response: NextResponse, requestId: string): NextResponse {
  response.headers.set("x-request-id", requestId);
  if (!response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

export function errorToNextResponse(err: unknown, requestId: string, route?: string): NextResponse {
  if (isDomainError(err)) {
    const res = NextResponse.json(
      {
        error: err.message,
        code: err.code,
        requestId,
      },
      { status: err.statusCode }
    );
    if (err.code === "RATE_LIMITED" && typeof err.details?.retryAfterSeconds === "number") {
      res.headers.set("Retry-After", String(err.details.retryAfterSeconds));
    }
    return attachStandardHeaders(res, requestId);
  }

  logger.error("Unhandled API exception", { requestId, route }, err);

  const res = NextResponse.json(
    {
      error: "An unexpected server error occurred. Please try again.",
      code: "INTERNAL_ERROR",
      requestId,
    },
    { status: 500 }
  );
  return attachStandardHeaders(res, requestId);
}

interface BaseRouteOptions<TSchema extends z.ZodTypeAny | undefined> {
  routeName?: string;
  rateLimit?: RateLimitConfig;
  bodySchema?: TSchema;
  allowEmptyJson?: boolean;
}

export function createProtectedRoute<
  TSchema extends z.ZodTypeAny | undefined = undefined,
  TParams extends Record<string, string> = Record<string, string>,
>(
  options: BaseRouteOptions<TSchema> & { auth: "user" | "admin" },
  handler: (
    ctx: ApiHandlerContext<TSchema extends z.ZodTypeAny ? z.infer<TSchema> : undefined, TParams>
  ) => Promise<NextResponse | object>
) {
  return async (
    request: NextRequest,
    routeContext?: { params?: Promise<TParams> }
  ): Promise<NextResponse> => {
    const requestId = request.headers.get("x-request-id")?.slice(0, 64) || crypto.randomUUID();
    const route = options.routeName ?? request.nextUrl.pathname;

    try {
      verifySameOriginRequest(request);

      const session = await getCurrentSessionProfile();
      if (!session) {
        throw Errors.unauthorized();
      }
      if (!session.profile.is_active) {
        throw Errors.accountInactive();
      }
      if (options.auth === "admin" && session.profile.role !== "admin") {
        throw Errors.forbidden();
      }

      let rlHeaders: Record<string, string> | null = null;
      if (options.rateLimit) {
        const rl = checkRateLimit(
          `${options.rateLimit.keyPrefix}:${session.userId}`,
          options.rateLimit.maxRequests,
          options.rateLimit.windowMs
        );
        rlHeaders = {
          "X-RateLimit-Remaining": String(rl.remaining),
          "X-RateLimit-Reset": String(Math.ceil(rl.resetAtMs / 1000)),
        };
        if (!rl.allowed) {
          const retryAfter = Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000));
          throw Errors.rateLimited("Too many requests. Please slow down.", retryAfter);
        }
      }

      let parsedBody: unknown = undefined;
      if (options.bodySchema) {
        let rawBody: unknown;
        try {
          rawBody = await request.json();
        } catch {
          if (options.allowEmptyJson) {
            rawBody = {};
          } else {
            throw Errors.validation("Invalid JSON request payload");
          }
        }
        const parsed = options.bodySchema.safeParse(rawBody);
        if (!parsed.success) {
          throw Errors.validation(parsed.error.issues[0]?.message ?? "Validation failed");
        }
        parsedBody = parsed.data;
      }

      const resolvedParams = routeContext?.params
        ? await routeContext.params
        : ({} as TParams);

      const result = await handler({
        request,
        requestId,
        auth: session,
        body: parsedBody as TSchema extends z.ZodTypeAny ? z.infer<TSchema> : undefined,
        params: resolvedParams,
      });

      const response =
        result instanceof NextResponse ? result : NextResponse.json(result);

      if (rlHeaders) {
        for (const [k, v] of Object.entries(rlHeaders)) {
          response.headers.set(k, v);
        }
      }

      return attachStandardHeaders(response, requestId);
    } catch (err) {
      return errorToNextResponse(err, requestId, route);
    }
  };
}

export function createPublicRoute<
  TSchema extends z.ZodTypeAny | undefined = undefined,
  TParams extends Record<string, string> = Record<string, string>,
>(
  options: BaseRouteOptions<TSchema>,
  handler: (
    ctx: PublicApiHandlerContext<
      TSchema extends z.ZodTypeAny ? z.infer<TSchema> : undefined,
      TParams
    >
  ) => Promise<NextResponse | object>
) {
  return async (
    request: NextRequest,
    routeContext?: { params?: Promise<TParams> }
  ): Promise<NextResponse> => {
    const requestId = request.headers.get("x-request-id")?.slice(0, 64) || crypto.randomUUID();
    const route = options.routeName ?? request.nextUrl.pathname;

    try {
      verifySameOriginRequest(request);

      let rlHeaders: Record<string, string> | null = null;
      if (options.rateLimit) {
        const ip = extractClientIp(request);
        const rl = checkRateLimit(
          `${options.rateLimit.keyPrefix}:${ip}`,
          options.rateLimit.maxRequests,
          options.rateLimit.windowMs
        );
        rlHeaders = {
          "X-RateLimit-Remaining": String(rl.remaining),
          "X-RateLimit-Reset": String(Math.ceil(rl.resetAtMs / 1000)),
        };
        if (!rl.allowed) {
          const retryAfter = Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000));
          throw Errors.rateLimited("Too many requests. Please try again shortly.", retryAfter);
        }
      }

      let parsedBody: unknown = undefined;
      if (options.bodySchema) {
        let rawBody: unknown;
        try {
          rawBody = await request.json();
        } catch {
          if (options.allowEmptyJson) {
            rawBody = {};
          } else {
            throw Errors.validation("Invalid JSON request payload");
          }
        }
        const parsed = options.bodySchema.safeParse(rawBody);
        if (!parsed.success) {
          throw Errors.validation(parsed.error.issues[0]?.message ?? "Validation failed");
        }
        parsedBody = parsed.data;
      }

      const resolvedParams = routeContext?.params
        ? await routeContext.params
        : ({} as TParams);

      const result = await handler({
        request,
        requestId,
        auth: null,
        body: parsedBody as TSchema extends z.ZodTypeAny ? z.infer<TSchema> : undefined,
        params: resolvedParams,
      });

      const response =
        result instanceof NextResponse ? result : NextResponse.json(result);

      if (rlHeaders) {
        for (const [k, v] of Object.entries(rlHeaders)) {
          response.headers.set(k, v);
        }
      }

      return attachStandardHeaders(response, requestId);
    } catch (err) {
      return errorToNextResponse(err, requestId, route);
    }
  };
}

export { DomainError, Errors, isDomainError };
