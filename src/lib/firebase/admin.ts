import type { App } from "firebase-admin/app";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { Errors } from "@/lib/http/errors";

let cachedAdminApp: App | null = null;
let cachedAdminDb: Firestore | null = null;

export function normalizeFirebasePrivateKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw.trim();

  // Strip surrounding single/double quotes (including accidental doubled quotes when pasting into Vercel UI)
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Handle accidental JSON object paste (e.g. pasting entire serviceAccountKey.json into FIREBASE_PRIVATE_KEY)
  if (cleaned.startsWith("{") && cleaned.includes('"private_key"')) {
    try {
      const parsed = JSON.parse(cleaned) as { private_key?: string };
      if (typeof parsed.private_key === "string") {
        cleaned = parsed.private_key.trim();
      }
    } catch {
      // Fall through to standard normalization
    }
  }

  // Handle base64-encoded PEM keys if provided without header
  if (!cleaned.includes("BEGIN") && /^[A-Za-z0-9+/=\s]+$/.test(cleaned) && cleaned.length > 500) {
    try {
      const decoded = Buffer.from(cleaned.replace(/\s+/g, ""), "base64").toString("utf8");
      if (decoded.includes("BEGIN") && decoded.includes("PRIVATE KEY")) {
        cleaned = decoded.trim();
      }
    } catch {
      // Keep original string if not base64 PEM
    }
  }

  cleaned = cleaned
    .replace(/\\\\r\\\\n/g, "\n")
    .replace(/\\\\n/g, "\n")
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  // Re-flow single-line PEM keys where newlines between header/body/footer were stripped into spaces
  const singleLineMatch = cleaned.match(
    /^(-----BEGIN [A-Z ]*PRIVATE KEY-----)\s*([A-Za-z0-9+/=\s]+?)\s*(-----END [A-Z ]*PRIVATE KEY-----)$/
  );
  if (singleLineMatch && !cleaned.includes("\n")) {
    const [, header, body, footer] = singleLineMatch;
    const compactBody = (body ?? "").replace(/\s+/g, "");
    const wrapped = compactBody.match(/.{1,64}/g)?.join("\n") ?? compactBody;
    cleaned = `${header}\n${wrapped}\n${footer}\n`;
  }

  return cleaned || undefined;
}

function getAdminApp(): App {
  if (typeof window !== "undefined") {
    throw new Error("SECURITY VIOLATION: Firebase Admin SDK cannot be used in browser");
  }

  if (cachedAdminApp) return cachedAdminApp;

  // Lazy-require firebase-admin/app so public routes (/login, /register, /)
  // never evaluate Firebase Admin at module load time on Vercel.
  let adminAppModule: typeof import("firebase-admin/app");
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    adminAppModule = require("firebase-admin/app") as typeof import("firebase-admin/app");
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw Errors.internal(`Failed to load firebase-admin/app (${detail}).`);
  }

  if (adminAppModule.getApps().length > 0) {
    cachedAdminApp = adminAppModule.getApp();
    return cachedAdminApp;
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  )?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = normalizeFirebasePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  const missing: string[] = [];
  if (!projectId) missing.push("FIREBASE_PROJECT_ID");
  if (!clientEmail) missing.push("FIREBASE_CLIENT_EMAIL");
  if (!privateKey) missing.push("FIREBASE_PRIVATE_KEY");

  if (missing.length > 0) {
    throw Errors.internal(
      `Server Firebase Admin credentials are missing (${missing.join(", ")}). Add them in Vercel Project Settings -> Environment Variables and redeploy.`
    );
  }

  if (!privateKey!.includes("BEGIN") || !privateKey!.includes("PRIVATE KEY")) {
    throw Errors.internal(
      "Server FIREBASE_PRIVATE_KEY is invalid (missing PEM header). Paste the full private_key from your Firebase service account JSON in Vercel Environment Variables and redeploy."
    );
  }

  try {
    cachedAdminApp = adminAppModule.initializeApp({
      credential: adminAppModule.cert({
        projectId: projectId!,
        clientEmail: clientEmail!,
        privateKey: privateKey!,
      }),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to parse service account certificate";
    throw Errors.internal(
      `Firebase Admin initialization failed (${detail}). Check FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in Vercel Environment Variables.`
    );
  }

  return cachedAdminApp;
}

export function getAdminAuth(): Auth {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getAuth } = require("firebase-admin/auth") as typeof import("firebase-admin/auth");
    return getAuth(getAdminApp());
  } catch (err) {
    if (err && typeof err === "object" && "statusCode" in err) throw err;
    const detail = err instanceof Error ? err.message : String(err);
    throw Errors.internal(`Failed to load firebase-admin/auth (${detail}).`);
  }
}

export function getAdminDb(): Firestore {
  if (cachedAdminDb) return cachedAdminDb;
  const app = getAdminApp();
  let firestoreModule: typeof import("firebase-admin/firestore");
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    firestoreModule = require("firebase-admin/firestore") as typeof import("firebase-admin/firestore");
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw Errors.internal(`Failed to load firebase-admin/firestore (${detail}).`);
  }
  const preferRest = process.env.FIRESTORE_PREFER_REST !== "false";
  try {
    cachedAdminDb = firestoreModule.initializeFirestore(app, { preferRest });
  } catch {
    cachedAdminDb = firestoreModule.getFirestore(app);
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
