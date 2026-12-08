import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { createProtectedRoute } from "@/lib/http/handler";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/import-batches",
  },
  async ({ request }) => {
    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 100) : 50;

    const db = getAdminDb();
    const [batchesSnap, subjectsSnap, topicsSnap, setsSnap] = await Promise.all([
      db.collection("import_batches").get(),
      db.collection("subjects").get(),
      db.collection("topics").get(),
      db.collection("question_sets").get(),
    ]);

    const subjectNames = new Map<string, string>();
    for (const d of subjectsSnap.docs) subjectNames.set(d.id, String(d.data().title ?? ""));
    const topicNames = new Map<string, string>();
    for (const d of topicsSnap.docs) topicNames.set(d.id, String(d.data().title ?? ""));
    const setNames = new Map<string, string>();
    for (const d of setsSnap.docs) setNames.set(d.id, String(d.data().title ?? ""));

    const batches = mapSnapDocs(batchesSnap.docs)
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
      .slice(0, limit)
      .map((b) => ({
        ...b,
        subject_title: subjectNames.get(String(b.subject_id ?? "")) ?? null,
        topic_title: topicNames.get(String(b.topic_id ?? "")) ?? null,
        question_set_title: setNames.get(String(b.question_set_id ?? "")) ?? null,
      }));

    return { batches };
  }
);
