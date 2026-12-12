import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { createPublicRoute, Errors, isDomainError } from "@/lib/http/handler";
import { logger } from "@/lib/observability/logger";
import { registerSchema } from "@/lib/validation/schemas";

export const POST = createPublicRoute(
  {
    routeName: "POST /api/auth/register",
    rateLimit: { keyPrefix: "register", maxRequests: 60, windowMs: 60_000 },
    bodySchema: registerSchema,
  },
  async ({ body, requestId }) => {
    const { fullName, email, password } = body;
    const normalizedEmail = email.toLowerCase();

    let createdUid: string | null = null;
    let adminAuth: ReturnType<typeof getAdminAuth> | null = null;
    try {
      adminAuth = getAdminAuth();
      const db = getAdminDb();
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
      if (createdUid && adminAuth) {
        await adminAuth.deleteUser(createdUid).catch(() => {});
      }

      if (isDomainError(err)) {
        throw err;
      }

      const code = String((err as { code?: string | number } | null)?.code ?? "");
      const msg = err instanceof Error ? err.message : "";

      if (code === "auth/email-already-exists") {
        throw Errors.conflict("An account with this email address already exists.");
      }
      if (
        code === "auth/invalid-password" ||
        code === "auth/invalid-email" ||
        code === "auth/password-does-not-meet-requirements"
      ) {
        throw Errors.validation("Please provide a valid email address and strong password.");
      }
      if (code === "auth/operation-not-allowed" || code === "auth/configuration-not-found") {
        throw Errors.internal(
          "Email/Password sign-in is not enabled in Firebase Authentication. Enable Email/Password in Firebase Console -> Authentication -> Sign-in method."
        );
      }
      if (
        code === "auth/invalid-credential" ||
        msg.includes("invalid_grant") ||
        msg.includes("Invalid JWT Signature") ||
        msg.includes("account not found")
      ) {
        throw Errors.internal(
          "Firebase Admin service account credentials were rejected by Google (invalid_grant). Generate a fresh Private Key in Firebase Console -> Project Settings -> Service accounts and update Vercel Environment Variables."
        );
      }
      if (code === "5" || msg.includes("NOT_FOUND")) {
        throw Errors.internal(
          "Cloud Firestore database was not found for this Firebase project. Create the default Firestore database in Firebase Console."
        );
      }
      if (code === "7" || msg.includes("PERMISSION_DENIED")) {
        throw Errors.internal(
          "Firebase service account lacks IAM permission to access Auth or Firestore. Ensure the service account belongs to the same Firebase project."
        );
      }

      logger.error("Student registration failed", { requestId, code }, err);
      throw Errors.internal("Unable to create account right now. Please try again.");
    }
  }
);
