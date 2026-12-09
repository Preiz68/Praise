import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { cleanupOrphanedUserData } from "@/modules/users/cleanup";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  const statusFilter = request.nextUrl.searchParams.get("status");
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? 1));
  const pageSize = Math.min(50, Math.max(5, Number(request.nextUrl.searchParams.get("pageSize") ?? 20)));

  const db = getAdminDb();
  const [allProfilesSnap, progressSnap, activitySnap] = await Promise.all([
    db.collection("profiles").get(),
    db.collection("student_topic_progress").get(),
    db.collection("activity_sessions").get(),
  ]);

  const existingProfileIds = new Set(allProfilesSnap.docs.map((d) => d.id));
  const hasOrphans =
    progressSnap.docs.some((d) => !existingProfileIds.has(String(d.data().student_id ?? ""))) ||
    activitySnap.docs.some((d) => !existingProfileIds.has(String(d.data().student_id ?? "")));

  await cleanupOrphanedUserData({
    force: hasOrphans,
    existingProfileIds,
  }).catch(() => {});

  let students = mapSnapDocs(
    allProfilesSnap.docs.filter((d) => d.data().role === "student")
  ).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

  if (statusFilter === "active") {
    students = students.filter((s) => Boolean(s.is_active));
  } else if (statusFilter === "inactive") {
    students = students.filter((s) => !s.is_active);
  }

  if (q) {
    students = students.filter(
      (s) =>
        String(s.full_name ?? "").toLowerCase().includes(q) ||
        String(s.email ?? "").toLowerCase().includes(q)
    );
  }

  const totalCount = students.length;
  const start = (page - 1) * pageSize;
  const paged = students.slice(start, start + pageSize);

  const progressDocs = progressSnap.docs.map((d) => d.data());
  const activityDocs = activitySnap.docs.map((d) => d.data());

  const enriched = paged.map((s) => {
    const myProg = progressDocs.filter((p) => p.student_id === s.id);
    const myTime = activityDocs
      .filter((a) => a.student_id === s.id)
      .reduce((sum, a) => sum + Number(a.active_seconds ?? 0), 0);
    const scores = myProg
      .filter((p) => p.latest_score !== null && p.latest_score !== undefined)
      .map((p) => Number(p.latest_score));
    const latestAvg =
      scores.length > 0
        ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100
        : null;

    return {
      ...s,
      masteredTopicsCount: myProg.filter((p) => p.latest_qualified).length,
      completedAttemptsCount: myProg.reduce(
        (sum, p) => sum + Number(p.completed_attempts_count ?? 0),
        0
      ),
      latestAverageScore: latestAvg,
      totalStudySeconds: myTime,
    };
  });

  return NextResponse.json(
    {
      students: enriched,
      totalCount,
      page,
      pageSize,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
