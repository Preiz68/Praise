import type { App } from "firebase-admin/app";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";

let cachedAdminApp: App | null = null;
let cachedAdminDb: Firestore | null = null;

export function normalizeFirebasePrivateKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1);
  }
  return cleaned.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r\n/g, "\n");
}

function getAdminApp(): App {
  if (typeof window !== "undefined") {
    throw new Error("SECURITY VIOLATION: Firebase Admin SDK cannot be used in browser");
  }

  if (cachedAdminApp) return cachedAdminApp;

  // Lazy-require firebase-admin/app so routes that do not touch Firebase Admin
  // (such as public landing pages without a session cookie) never evaluate it at module load.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const adminAppModule = require("firebase-admin/app") as typeof import("firebase-admin/app");

  if (adminAppModule.getApps().length > 0) {
    cachedAdminApp = adminAppModule.getApp();
    return cachedAdminApp;
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  )?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = normalizeFirebasePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, or FIREBASE_PRIVATE_KEY"
    );
  }

  cachedAdminApp = adminAppModule.initializeApp({
    credential: adminAppModule.cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });

  return cachedAdminApp;
}

export function getAdminAuth(): Auth {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getAuth } = require("firebase-admin/auth") as typeof import("firebase-admin/auth");
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  if (cachedAdminDb) return cachedAdminDb;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getFirestore, initializeFirestore } = require("firebase-admin/firestore") as typeof import("firebase-admin/firestore");
  const app = getAdminApp();
  const preferRest = process.env.FIRESTORE_PREFER_REST !== "false";
  try {
    cachedAdminDb = initializeFirestore(app, { preferRest });
  } catch {
    cachedAdminDb = getFirestore(app);
  }
  return cachedAdminDb;
}

export const SESSION_COOKIE_NAME = "__session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 5; // 5 days

export function buildSessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
