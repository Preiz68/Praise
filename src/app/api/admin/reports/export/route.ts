import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { toCsv } from "@/lib/utils/csv";
import { cleanupOrphanedUserData } from "@/modules/users/cleanup";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const reportType = request.nextUrl.searchParams.get("type") ?? "attempts";
  const db = getAdminDb();

  const [studentsSnap, subjectsSnap, topicsSnap] = await Promise.all([
    db.collection("profiles").where("role", "==", "student").get(),
    db.collection("subjects").get(),
    db.collection("topics").get(),
  ]);

  const studentMap = new Map(studentsSnap.docs.map((d) => [d.id, d.data()]));
  const subjectMap = new Map(subjectsSnap.docs.map((d) => [d.id, d.data()]));
  const topicMap = new Map(topicsSnap.docs.map((d) => [d.id, d.data()]));

  let csv = "";
  let filename = "report.csv";

  if (reportType === "unlocks") {
    const unlocksSnap = await db.collection("permanent_topic_unlocks").get();
    const allUnlocks = unlocksSnap.docs.map((d) => d.data());
    const hasOrphans = allUnlocks.some((r) => !studentMap.has(String(r.student_id)));
    if (hasOrphans) await cleanupOrphanedUserData({ force: true }).catch(() => {});

    const sorted = allUnlocks
      .filter((r) => studentMap.has(String(r.student_id)))
      .sort((a, b) => String(b.unlocked_at ?? "").localeCompare(String(a.unlocked_at ?? "")))
      .slice(0, 5000);

    csv = toCsv(
      ["Student Name", "Student Email", "Subject", "Topic", "Source", "Unlocked At"],
      sorted.map((r) => {
        const p = studentMap.get(String(r.student_id));
        const s = subjectMap.get(String(r.subject_id));
        const t = topicMap.get(String(r.topic_id));
        return [
          String(p?.full_name ?? ""),
          String(p?.email ?? ""),
          String(s?.title ?? ""),
          String(t?.title ?? ""),
          String(r.unlock_source ?? ""),
          String(r.unlocked_at ?? ""),
        ];
      })
    );
    filename = "permanent-unlocks-report.csv";
  } else if (reportType === "students") {
    const progSnap = await db.collection("student_topic_progress").get();
    const progressDocs = progSnap.docs.map((d) => d.data());

    csv = toCsv(
      [
        "Student Name",
        "Email",
        "Active",
        "Mastered Topics",
        "Latest Avg Score (%)",
        "Total Study Seconds",
        "Last Active",
      ],
      studentsSnap.docs.map((doc) => {
        const s = doc.data();
        const myProg = progressDocs.filter((p) => p.student_id === doc.id);
        const scores = myProg
          .filter((p) => p.latest_score !== null && p.latest_score !== undefined)
          .map((p) => Number(p.latest_score));
        const avg =
          scores.length > 0
            ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)
            : "";
        const timeSec = myProg.reduce((sum, p) => sum + Number(p.total_time_seconds ?? 0), 0);
        return [
          String(s.full_name ?? ""),
          String(s.email ?? ""),
          s.is_active ? "Yes" : "No",
          myProg.filter((p) => p.latest_qualified).length,
          avg,
          timeSec,
          String(s.last_active_at ?? ""),
        ];
      })
    );
    filename = "students-summary-report.csv";
  } else {
    const attemptsSnap = await db
      .collection("assessment_attempts")
      .where("status", "==", "completed")
      .get();

    const allAttempts = attemptsSnap.docs.map((d) => d.data());
    const hasOrphans = allAttempts.some((a) => !studentMap.has(String(a.student_id)));
    if (hasOrphans) await cleanupOrphanedUserData({ force: true }).catch(() => {});

    const sorted = allAttempts
      .filter((a) => studentMap.has(String(a.student_id)))
      .sort((a, b) => String(b.completed_at ?? "").localeCompare(String(a.completed_at ?? "")))
      .slice(0, 5000);

    csv = toCsv(
      [
        "Student Name",
        "Email",
        "Subject",
        "Topic",
        "Attempt #",
        "Score (%)",
        "Qualified (>=90%)",
        "Correct",
        "Incorrect",
        "Total Questions",
        "Active Seconds",
        "Completed At",
      ],
      sorted.map((a) => {
        const p = studentMap.get(String(a.student_id));
        const s = subjectMap.get(String(a.subject_id));
        const t = topicMap.get(String(a.topic_id));
        return [
          String(p?.full_name ?? ""),
          String(p?.email ?? ""),
          String(s?.title ?? ""),
          String(t?.title ?? ""),
          Number(a.attempt_number ?? 1),
          Number(a.score_percentage ?? 0),
          a.is_qualified ? "Yes" : "No",
          Number(a.correct_count ?? 0),
          Number(a.incorrect_count ?? 0),
          Number(a.total_questions ?? 0),
          Number(a.active_duration_seconds ?? 0),
          String(a.completed_at ?? ""),
        ];
      })
    );
    filename = "assessment-attempts-report.csv";
  }

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "report.export_csv",
    targetType: "report",
    details: { reportType },
  });

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
