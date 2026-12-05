import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAdminAuth,
  getAdminDb,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/firebase/admin";
import { createPublicRoute, Errors, isDomainError } from "@/lib/http/handler";
import { logger } from "@/lib/observability/logger";

const sessionRequestSchema = z.object({
  idToken: z.string().min(20),
});

export const POST = createPublicRoute(
  {
    routeName: "POST /api/auth/session",
    rateLimit: { keyPrefix: "auth-session", maxRequests: 25, windowMs: 60_000 },
    bodySchema: sessionRequestSchema,
  },
  async ({ body, requestId }) => {
    try {
      const adminAuth = getAdminAuth();
      const decoded = await adminAuth.verifyIdToken(body.idToken, true);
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
      }

      if (!isActive) {
        throw Errors.accountInactive();
      }

      const sessionCookie = await adminAuth.createSessionCookie(body.idToken, {
        expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
      });

      const response = NextResponse.json({ role });
      response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE_SECONDS,
      });

      return response;
    } catch (err) {
      if (isDomainError(err)) {
        throw err;
      }
      logger.warn("Session cookie establishment failed", { requestId }, err);
      throw Errors.unauthorized("Invalid or expired authentication credentials.");
    }
  }
);
