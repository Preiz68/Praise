import { NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminDb,
  normalizeFirebasePrivateKey,
} from "@/lib/firebase/admin";
import { logger } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";

/**
 * Safe deployment diagnostic endpoint (never exposes secret values).
 * Reports boolean environment flags and a sanitized diagnostic code so Vercel deployments
 * can be verified immediately without exposing credentials or stack traces.
 */
export async function GET() {
  let firebaseAdminReady = false;
  let firebaseAuthReachable = false;
  let firestoreReachable = false;
  let diagnosticCode: string | null = null;

  const privateKey = normalizeFirebasePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
  const hasAdminPrivateKey = Boolean(privateKey);
  const privateKeyHasPemHeader = Boolean(
    privateKey?.includes("BEGIN") && privateKey?.includes("PRIVATE KEY")
  );

  try {
    const adminAuth = getAdminAuth();
    firebaseAdminReady = true;

    await adminAuth.listUsers(1);
    firebaseAuthReachable = true;

    await getAdminDb().collection("platform_settings").limit(1).get();
    firestoreReachable = true;
  } catch (err) {
    const code = (err as { code?: string | number } | null)?.code;
    const msg = err instanceof Error ? err.message : String(err);
    if (!hasAdminPrivateKey || !process.env.FIREBASE_CLIENT_EMAIL) {
      diagnosticCode = "MISSING_FIREBASE_ADMIN_ENV";
    } else if (!privateKeyHasPemHeader) {
      diagnosticCode = "MALFORMED_FIREBASE_PRIVATE_KEY";
    } else if (msg.includes("invalid_grant") || msg.includes("Invalid JWT Signature")) {
      diagnosticCode = "SERVICE_ACCOUNT_KEY_REVOKED_OR_INVALID";
    } else if (code) {
      diagnosticCode = String(code);
    } else {
      diagnosticCode = "FIREBASE_CONNECTION_ERROR";
    }
    logger.error("Health check diagnostic failure", { route: "GET /api/health", diagnosticCode }, err);
  }

  const envCheck = {
    hasPublicApiKey: Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
    hasPublicAuthDomain: Boolean(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
    hasPublicProjectId: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
    hasPublicAppId: Boolean(process.env.NEXT_PUBLIC_FIREBASE_APP_ID),
    hasAdminProjectId: Boolean(
      process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
    ),
    hasAdminClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
    hasAdminPrivateKey,
    privateKeyHasPemHeader,
    projectIdsMatch:
      !process.env.FIREBASE_PROJECT_ID ||
      !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
      process.env.FIREBASE_PROJECT_ID.trim() ===
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID.trim(),
  };

  const ok =
    envCheck.hasPublicApiKey &&
    envCheck.hasPublicProjectId &&
    envCheck.projectIdsMatch &&
    firebaseAdminReady &&
    firebaseAuthReachable &&
    firestoreReachable;

  return NextResponse.json(
    {
      ok,
      status: ok ? "healthy" : "misconfigured",
      env: envCheck,
      firebaseAdminReady,
      firebaseAuthReachable,
      firestoreReachable,
      diagnosticCode,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
