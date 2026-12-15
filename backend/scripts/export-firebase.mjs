import fs from "node:fs";
import path from "node:path";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const COLLECTIONS = [
  "profiles",
  "platform_settings",
  "admin_audit_logs",
  "activity_sessions",
  "subjects",
  "topics",
  "question_sets",
  "import_batches",
  "questions",
  "question_options",
  "accepted_answers",
  "question_images",
  "question_image_blobs",
  "practice_question_sets",
  "practice_questions",
  "practice_question_options",
  "practice_accepted_answers",
  "practice_attempts",
  "practice_responses",
  "assessment_attempts",
  "assessment_responses",
  "student_topic_progress",
  "student_subject_progress",
  "permanent_topic_unlocks",
  "permanent_topic_masteries",
  "student_topic_locks",
  "student_active_assessment_locks",
  "quiz_batches",
  "quiz_batch_versions",
  "quiz_question_snapshots",
  "quiz_eligible_students",
  "ranking_configurations",
  "ranking_contributions",
  "leaderboard_snapshots",
  "student_notifications",
  "assessment_monitoring_sessions",
  "assessment_integrity_events",
  "assessment_integrity_reviews",
  "admin_notifications",
  "integrity_review_audit_logs",
  "competitive_profiles",
  "competitive_ratings",
  "competitive_period_stats",
  "matchmaking_queue",
  "battle_challenges",
  "battle_live_states",
  "battle_participants",
  "battle_submissions",
  "battle_results",
  "battle_pair_daily_counts",
  "battle_reports",
  "rating_history",
  "achievement_definitions",
  "student_achievements",
  "sync_operations",
  "student_sync_acknowledgments",
];

function normalizeKey(raw) {
  if (!raw) return undefined;
  let cleaned = raw.trim();
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r\n/g, "\n");
}

const projectId = (
  process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
)?.trim();
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
const privateKey = normalizeKey(process.env.FIREBASE_PRIVATE_KEY);

if (!projectId || !clientEmail || !privateKey) {
  console.error(
    "Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, or FIREBASE_PRIVATE_KEY in environment."
  );
  process.exit(1);
}

const app = initializeApp({
  credential: cert({ projectId, clientEmail, privateKey }),
});
const auth = getAuth(app);
const db = getFirestore(app);

async function exportAll() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.resolve("migration-backup", stamp);
  fs.mkdirSync(outDir, { recursive: true });

  const counts = {};

  // Export Firebase Auth users (without modifying Firebase)
  const authUsers = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const u of page.users) {
      authUsers.push({
        uid: u.uid,
        email: u.email ?? null,
        displayName: u.displayName ?? null,
        emailVerified: u.emailVerified,
        disabled: u.disabled,
        customClaims: u.customClaims ?? {},
        creationTime: u.metadata.creationTime,
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);

  fs.writeFileSync(path.join(outDir, "auth_users.json"), JSON.stringify(authUsers, null, 2));
  counts.auth_users = authUsers.length;
  console.log(`Exported auth_users: ${authUsers.length}`);

  for (const col of COLLECTIONS) {
    const snap = await db.collection(col).get();
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    fs.writeFileSync(path.join(outDir, `${col}.json`), JSON.stringify(docs, null, 2));
    counts[col] = docs.length;
    console.log(`Exported ${col}: ${docs.length}`);
  }

  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify({ exportedAt: new Date().toISOString(), projectId, counts }, null, 2)
  );
  console.log(`\nBackup complete at: ${outDir}`);
}

exportAll().catch((err) => {
  console.error("Firebase export failed:", err);
  process.exit(1);
});
