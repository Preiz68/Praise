import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, normalizeFirebasePrivateKey } from "@/lib/firebase/admin";

export const dynamic = "force-dynamic";

/**
 * Safe deployment diagnostic endpoint (never exposes secret values).
 */
export async function GET() {
  const privateKey = normalizeFirebasePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  const envCheck = {
    hasPublicApiKey: Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
    hasPublicAuthDomain: Boolean(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
    hasPublicProjectId: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
    hasPublicAppId: Boolean(process.env.NEXT_PUBLIC_FIREBASE_APP_ID),
    hasAdminProjectId: Boolean(
      process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
    ),
    hasAdminClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
    hasAdminPrivateKey: Boolean(privateKey),
    privateKeyHasPemHeader: Boolean(privateKey?.includes("BEGIN PRIVATE KEY")),
  };

  let firebaseAdminReady = false;
  let firestoreReachable = false;
  let diagnosticError: string | null = null;

  try {
    getAdminAuth();
    firebaseAdminReady = true;
    await getAdminDb().collection("platform_settings").limit(1).get();
    firestoreReachable = true;
  } catch (err) {
    diagnosticError = err instanceof Error ? err.message : "Firebase Admin check failed";
  }

  const ok =
    envCheck.hasPublicApiKey &&
    envCheck.hasPublicProjectId &&
    firebaseAdminReady &&
    firestoreReachable;

  return NextResponse.json(
    {
      ok,
      env: envCheck,
      firebaseAdminReady,
      firestoreReachable,
      diagnosticError,
    },
    { status: ok ? 200 : 500 }
  );
}
