import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildSessionCookieOptions,
  getAdminAuth,
  getAdminDb,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/firebase/admin";
import { createPublicRoute, Errors, isDomainError } from "@/lib/http/handler";
import { logger } from "@/lib/observability/logger";

/**
 * Firebase recommends only issuing long-lived session cookies for recently minted ID tokens
 * (<= 5 minutes old) to prevent stolen/stale ID tokens from creating 5-day sessions.
 */
const MAX_ID_TOKEN_AUTH_AGE_SECONDS = 5 * 60;

const sessionRequestSchema = z.object({
  idToken: z.string().min(20),
});

export const POST = createPublicRoute(
  {
    routeName: "POST /api/auth/session",
    rateLimit: { keyPrefix: "auth-session", maxRequests: 100, windowMs: 60_000 },
    bodySchema: sessionRequestSchema,
  },
  async ({ body, requestId }) => {
    try {
      const adminAuth = getAdminAuth();
      const decoded = await adminAuth.verifyIdToken(body.idToken, true);

      const nowSeconds = Math.floor(Date.now() / 1000);
      const tokenIssuedAge = nowSeconds - Number(decoded.iat ?? 0);
      if (tokenIssuedAge > MAX_ID_TOKEN_AUTH_AGE_SECONDS) {
        throw Errors.unauthorized("Authentication token is too old. Please sign in again.");
      }

      const db = getAdminDb();
      const profileRef = db.collection("profiles").doc(decoded.uid);
      const profileSnap = await profileRef.get();

      const now = new Date().toISOString();
      let role: "student" | "admin" = "student";
      let isActive = true;

      if (!profileSnap.exists) {
        await profileRef.set({
          email: (decoded.email ?? "").toLowerCase(),
          full_name: decoded.name || (decoded.email ?? "Student").split("@")[0],
          role: "student",
          is_active: true,
          avatar_url: null,
          last_active_at: now,
          created_at: now,
          updated_at: now,
        });
      } else {
        const data = profileSnap.data()!;
        role = data.role === "admin" ? "admin" : "student";
        isActive = Boolean(data.is_active);
        await profileRef.update({ last_active_at: now }).catch(() => {});
      }

      if (!isActive) {
        throw Errors.accountInactive();
      }

      // Keep Firebase custom claims aligned with authoritative Firestore profile role
      if (decoded.role !== role) {
        await adminAuth.setCustomUserClaims(decoded.uid, { role }).catch(() => {});
      }

      const sessionCookie = await adminAuth.createSessionCookie(body.idToken, {
        expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
      });

      const response = NextResponse.json({ role });
      response.cookies.set(
        SESSION_COOKIE_NAME,
        sessionCookie,
        buildSessionCookieOptions(SESSION_MAX_AGE_SECONDS)
      );

      return response;
    } catch (err) {
      if (isDomainError(err)) {
        throw err;
      }
      const code = (err as { code?: string } | null)?.code;
      logger.warn("Session cookie establishment failed", { requestId, code }, err);
      if (code === "auth/id-token-expired") {
        throw Errors.unauthorized(
          "Authentication token expired or server clock is out of sync. Please ensure your device/server date & time are synced and retry."
        );
      }
      throw Errors.unauthorized("Invalid or expired authentication credentials.");
    }
  }
);

/**
 * Issues a short-lived Firebase Custom Token for an already authenticated active session
 * so the browser Firebase Client SDK can stay synced across reloads / multi-tab sessions
 * (e.g., for Firestore real-time `battle_live_states` telemetry).
 */
export const GET = createPublicRoute(
  {
    routeName: "GET /api/auth/session",
    rateLimit: { keyPrefix: "auth-session-sync", maxRequests: 120, windowMs: 60_000 },
  },
  async ({ request }) => {
    const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!sessionCookie) {
      throw Errors.unauthorized();
    }

    try {
      const adminAuth = getAdminAuth();
      const decoded = await adminAuth.verifySessionCookie(sessionCookie, true);
      const profileSnap = await getAdminDb().collection("profiles").doc(decoded.uid).get();
      if (!profileSnap.exists) {
        throw Errors.unauthorized();
      }

      const data = profileSnap.data()!;
      if (!data.is_active) {
        throw Errors.accountInactive();
      }

      const role: "student" | "admin" = data.role === "admin" ? "admin" : "student";
      const customToken = await adminAuth.createCustomToken(decoded.uid, { role });

      return NextResponse.json({
        uid: decoded.uid,
        role,
        customToken,
      });
    } catch (err) {
      if (isDomainError(err)) {
        const res = NextResponse.json(
          { error: err.message, code: err.code },
          { status: err.statusCode }
        );
        res.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
        return res;
      }
      const res = NextResponse.json(
        { error: "Authentication required", code: "UNAUTHORIZED" },
        { status: 401 }
      );
      res.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
      return res;
    }
  }
);
