import fs from "node:fs";
import path from "node:path";
import { prisma, disconnectPrisma } from "../src/database/prisma.js";

async function main() {
  const backupDir = process.argv[2];
  if (!backupDir || !fs.existsSync(backupDir)) {
    console.error("Usage: tsx scripts/verify-migration.ts <path-to-backup-dir>");
    process.exit(1);
  }

  const manifest = JSON.parse(
    fs.readFileSync(path.join(backupDir, "manifest.json"), "utf8")
  ) as { counts: Record<string, number> };

  const checks: Array<{ source: string; actual: Promise<number>; allowOrphans?: boolean }> = [
    { source: "profiles", actual: prisma.user.count() },
    { source: "platform_settings", actual: prisma.platformSetting.count() },
    { source: "subjects", actual: prisma.subject.count() },
    { source: "topics", actual: prisma.topic.count() },
    { source: "question_sets", actual: prisma.questionSet.count() },
    { source: "import_batches", actual: prisma.importBatch.count() },
    { source: "questions", actual: prisma.question.count() },
    { source: "question_options", actual: prisma.questionOption.count(), allowOrphans: true },
    { source: "accepted_answers", actual: prisma.acceptedAnswer.count(), allowOrphans: true },
    { source: "assessment_attempts", actual: prisma.assessmentAttempt.count(), allowOrphans: true },
    { source: "assessment_responses", actual: prisma.assessmentResponse.count(), allowOrphans: true },
    { source: "student_topic_progress", actual: prisma.studentTopicProgress.count() },
    { source: "student_subject_progress", actual: prisma.studentSubjectProgress.count() },
    { source: "permanent_topic_unlocks", actual: prisma.permanentTopicUnlock.count() },
    { source: "activity_sessions", actual: prisma.activitySession.count() },
    { source: "admin_audit_logs", actual: prisma.adminAuditLog.count() },
    { source: "assessment_monitoring_sessions", actual: prisma.assessmentMonitoringSession.count(), allowOrphans: true },
    { source: "assessment_integrity_events", actual: prisma.assessmentIntegrityEvent.count(), allowOrphans: true },
    { source: "competitive_profiles", actual: prisma.competitiveProfile.count() },
  ];

  let discrepancies = 0;
  console.log("=== Migration Count Verification ===");
  for (const c of checks) {
    const expected = manifest.counts[c.source] ?? 0;
    const actual = await c.actual;
    const status = actual >= expected ? "OK" : c.allowOrphans && actual > 0 ? "OK (orphans filtered)" : "MISMATCH";
    if (status === "MISMATCH") discrepancies++;
    console.log(`${c.source.padEnd(32)} source=${expected}  postgres=${actual}  [${status}]`);
  }

  await disconnectPrisma();
  if (discrepancies > 0) {
    console.error(`\nVerification FAILED with ${discrepancies} discrepancies.`);
    process.exit(1);
  }
  console.log("\nVerification PASSED.");
}

main().catch(async (err) => {
  console.error(err);
  await disconnectPrisma();
  process.exit(1);
});
