import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { createPublicRoute, Errors } from "@/lib/http/handler";
import { logger } from "@/lib/observability/logger";
import { registerSchema } from "@/lib/validation/schemas";

export const POST = createPublicRoute(
  {
    routeName: "POST /api/auth/register",
    rateLimit: { keyPrefix: "register", maxRequests: 10, windowMs: 60_000 },
    bodySchema: registerSchema,
  },
  async ({ body, requestId }) => {
    const { fullName, email, password } = body;
    const normalizedEmail = email.toLowerCase();
    const adminAuth = getAdminAuth();
    const db = getAdminDb();

    let createdUid: string | null = null;
    try {
      const userRecord = await adminAuth.createUser({
        email: normalizedEmail,
        password,
        displayName: fullName,
        emailVerified: false,
      });
      createdUid = userRecord.uid;

      // Always enforce 'student' role server-side
      await adminAuth.setCustomUserClaims(userRecord.uid, { role: "student" });

      const now = new Date().toISOString();
      await db.collection("profiles").doc(userRecord.uid).set({
        email: normalizedEmail,
        full_name: fullName,
        role: "student",
        is_active: true,
        avatar_url: null,
        last_active_at: now,
        created_at: now,
        updated_at: now,
      });

      const customToken = await adminAuth.createCustomToken(userRecord.uid, {
        role: "student",
      });

      return NextResponse.json(
        {
          user: {
            id: userRecord.uid,
            email: normalizedEmail,
            fullName,
            role: "student",
          },
          customToken,
        },
        { status: 201 }
      );
    } catch (err) {
      // Compensating cleanup if Firestore write failed after Auth user creation
      if (createdUid) {
        await adminAuth.deleteUser(createdUid).catch(() => {});
      }

      const code = (err as { code?: string } | null)?.code;
      if (code === "auth/email-already-exists") {
        throw Errors.conflict("An account with this email address already exists.");
      }
      if (code === "auth/invalid-password" || code === "auth/invalid-email") {
        throw Errors.validation("Please provide a valid email address and strong password.");
      }

      logger.error("Student registration failed", { requestId }, err);
      throw Errors.internal("Unable to create account right now. Please try again.");
    }
  }
);
