import { NextResponse } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds, mapSnapDocs } from "@/lib/firebase/firestore-helpers";

export async function GET() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  const db = getAdminDb();
  const snap = await db
    .collection("practice_attempts")
    .where("student_id", "==", auth.ctx.userId)
    .get();

  const sorted = mapSnapDocs(snap.docs)
    .filter((a) => a.status === "completed")
    .sort((a, b) => String(b.started_at ?? "").localeCompare(String(a.started_at ?? "")))
    .slice(0, 50);

  const [subjectMap, topicMap] = await Promise.all([
    fetchDocsByIds<{ title: string }>(
      db.collection("subjects"),
      sorted.map((a) => String(a.subject_id))
    ),
    fetchDocsByIds<{ title: string }>(
      db.collection("topics"),
      sorted.filter((a) => Boolean(a.topic_id)).map((a) => String(a.topic_id))
    ),
  ]);

  const attempts = sorted.map((a) => ({
    ...a,
    subjects: subjectMap.get(String(a.subject_id)) ?? null,
    topics: a.topic_id ? (topicMap.get(String(a.topic_id)) ?? null) : null,
  }));

  const completed = attempts.filter((a) => (a as Record<string, unknown>).status === "completed");
  const averageScore =
    completed.length > 0
      ? Math.round(
          (completed.reduce(
            (s, a) => s + Number((a as Record<string, unknown>).score_percentage ?? 0),
            0
          ) /
            completed.length) *
            100
        ) / 100
      : null;

  return NextResponse.json({
    attempts,
    summary: {
      totalSessions: completed.length,
      averageScore,
      totalQuestionsPracticed: completed.reduce(
        (s, a) => s + Number((a as Record<string, unknown>).total_questions ?? 0),
        0
      ),
    },
  });
}
