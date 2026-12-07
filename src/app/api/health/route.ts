import { NextResponse } from "next/server";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { logger } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";

/**
 * Safe deployment diagnostic endpoint (never exposes secret values).
 * Redacts internal infrastructure details for unauthenticated callers in production
 * while preserving detailed diagnostics for authenticated administrators.
 */
export async function GET() {
  let firebaseAdminReady = false;
  let firestoreReachable = false;
  let diagnosticError: string | null = null;
  let privateKeyHasPemHeader = false;
  let hasAdminPrivateKey = false;
  let isAdminCaller = false;

  try {
    const session = await getCurrentSessionProfile();
    isAdminCaller = Boolean(session?.profile.is_active && session.profile.role === "admin");
  } catch {
    isAdminCaller = false;
  }

  try {
    const { getAdminAuth, getAdminDb, normalizeFirebasePrivateKey } = await import(
      "@/lib/firebase/admin"
    );
    const privateKey = normalizeFirebasePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
    hasAdminPrivateKey = Boolean(privateKey);
    privateKeyHasPemHeader = Boolean(privateKey?.includes("BEGIN PRIVATE KEY"));

    getAdminAuth();
    firebaseAdminReady = true;
    await getAdminDb().collection("platform_settings").limit(1).get();
    firestoreReachable = true;
  } catch (err) {
    diagnosticError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    logger.error("Health check diagnostic failure", { route: "GET /api/health" }, err);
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
  };

  const ok =
    envCheck.hasPublicApiKey &&
    envCheck.hasPublicProjectId &&
    firebaseAdminReady &&
    firestoreReachable;

  const exposeVerboseDiagnostics = process.env.NODE_ENV !== "production" || isAdminCaller;

  if (!exposeVerboseDiagnostics) {
    return NextResponse.json(
      {
        ok,
        status: ok ? "healthy" : "degraded",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      ok,
      status: ok ? "healthy" : "misconfigured",
      env: {
        nodeVersion: process.version,
        ...envCheck,
      },
      firebaseAdminReady,
      firestoreReachable,
      diagnosticError,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
