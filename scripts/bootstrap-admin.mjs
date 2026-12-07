import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function normalizeBootstrapPrivateKey(raw) {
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

const projectId = (
  process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
)?.trim();
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
const privateKey = normalizeBootstrapPrivateKey(process.env.FIREBASE_PRIVATE_KEY);
const email = (process.env.ADMIN_BOOTSTRAP_EMAIL ?? "admin@example.com").toLowerCase();
const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

if (!projectId || !clientEmail || !privateKey || !password) {
  console.error(
    "Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, or ADMIN_BOOTSTRAP_PASSWORD"
  );
  process.exit(1);
}

const app = initializeApp({
  credential: cert({ projectId, clientEmail, privateKey }),
});

const auth = getAuth(app);
const db = getFirestore(app);

async function main() {
  let uid;
  try {
    const existing = await auth.getUserByEmail(email);
    uid = existing.uid;
  } catch {
    const created = await auth.createUser({
      email,
      password,
      displayName: "Platform Administrator",
      emailVerified: true,
    });
    uid = created.uid;
  }

  await auth.setCustomUserClaims(uid, { role: "admin" });

  const now = new Date().toISOString();
  await db.collection("profiles").doc(uid).set(
    {
      email,
      full_name: "Platform Administrator",
      role: "admin",
      is_active: true,
      avatar_url: null,
      last_active_at: now,
      created_at: now,
      updated_at: now,
    },
    { merge: true }
  );

  // Ensure default platform settings exist
  await db.collection("platform_settings").doc("max_heartbeat_cap_seconds").set(
    { value: 45, updated_by: uid, updated_at: now },
    { merge: true }
  );
  await db.collection("platform_settings").doc("inactivity_timeout_seconds").set(
    { value: 60, updated_by: uid, updated_at: now },
    { merge: true }
  );

  console.log(`Firebase Admin account ready: ${email} (${uid})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
