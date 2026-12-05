import { NextResponse, type NextRequest } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds, mapSnapDocs } from "@/lib/firebase/firestore-helpers";

export async function GET(request: NextRequest) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? 1));
  const pageSize = Math.min(50, Math.max(5, Number(request.nextUrl.searchParams.get("pageSize") ?? 20)));

  const db = getAdminDb();
  const snap = await db
    .collection("assessment_attempts")
    .where("student_id", "==", auth.ctx.userId)
    .where("status", "==", "completed")
    .get();

  const sorted = mapSnapDocs(snap.docs).sort((a, b) =>
    String(b.completed_at ?? "").localeCompare(String(a.completed_at ?? ""))
  );

  const start = (page - 1) * pageSize;
  const pageItems = sorted.slice(start, start + pageSize);

  const [subjectMap, topicMap] = await Promise.all([
    fetchDocsByIds<{ title: string }>(
      db.collection("subjects"),
      pageItems.map((a) => String(a.subject_id))
    ),
    fetchDocsByIds<{ title: string }>(
      db.collection("topics"),
      pageItems.map((a) => String(a.topic_id))
    ),
  ]);

  const attempts = pageItems.map((a) => ({
    ...a,
    subjects: subjectMap.get(String(a.subject_id)) ?? null,
    topics: topicMap.get(String(a.topic_id)) ?? null,
  }));

  return NextResponse.json({
    attempts,
    page,
    pageSize,
    totalCount: sorted.length,
  });
}
