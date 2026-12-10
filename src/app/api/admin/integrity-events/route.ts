import { NextResponse } from "next/server";
import { requireAdmin } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { listRecentIntegrityEvents } from "@/modules/assessment-security/integrity-log";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const events = await listRecentIntegrityEvents(80);
  const db = getAdminDb();

  const [studentMap, topicMap] = await Promise.all([
    fetchDocsByIds<{ full_name: string; email: string }>(
      db.collection("profiles"),
      events.map((e) => e.student_id)
    ),
    fetchDocsByIds<{ title: string }>(
      db.collection("topics"),
      events.map((e) => e.assessment_id)
    ),
  ]);

  return NextResponse.json({
    events: events.map((e) => ({
      ...e,
      studentName: studentMap.get(e.student_id)?.full_name ?? e.student_id,
      topicTitle: topicMap.get(e.assessment_id)?.title ?? e.assessment_id,
    })),
  });
}
