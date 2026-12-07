import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Safe deployment diagnostic endpoint (never exposes secret values).
 * Always returns HTTP 200 JSON so browsers render the diagnostic payload directly.
 */
export async function GET() {
  let firebaseAdminReady = false;
  let firestoreReachable = false;
  let diagnosticError: string | null = null;
  let privateKeyHasPemHeader = false;
  let hasAdminPrivateKey = false;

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
  }

  const envCheck = {
    nodeVersion: process.version,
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

  return NextResponse.json({
    ok,
    status: ok ? "healthy" : "misconfigured",
    env: envCheck,
    firebaseAdminReady,
    firestoreReachable,
    diagnosticError,
  });
}
