import { createProtectedRoute } from "@/lib/http/handler";
import { getAdminDb } from "@/lib/firebase/admin";

export const GET = createProtectedRoute(
  { auth: "admin", routeName: "GET /api/admin/arena/battles" },
  async () => {
    const db = getAdminDb();
    const [battlesSnap, reportsSnap] = await Promise.all([
      db.collection("battle_challenges").orderBy("created_at", "desc").limit(100).get(),
      db.collection("battle_reports").orderBy("created_at", "desc").limit(100).get(),
    ]);

    const battles = battlesSnap.docs.map((d) => {
      const b = d.data();
      const participants = (b.participants ?? {}) as Record<
        string,
        { displayName?: string; answeredCount?: number }
      >;
      return {
        battleId: d.id,
        mode: String(b.mode ?? "direct"),
        status: String(b.status ?? ""),
        subjectTitle: String(b.subject_title ?? ""),
        topicTitle: String(b.topic_title ?? ""),
        questionCount: Number(b.question_count ?? 0),
        durationSeconds: Number(b.duration_seconds ?? 0),
        participantNames: ((b.participant_ids as string[]) ?? []).map(
          (uid) => participants[uid]?.displayName ?? uid
        ),
        suspiciousFlag: (b.suspicious_flag as string | null) ?? null,
        ratingsRevertedAt: (b.ratings_reverted_at as string | null) ?? null,
        createdAt: String(b.created_at ?? ""),
      };
    });

    const reports = reportsSnap.docs.map((d) => {
      const r = d.data();
      return {
        id: d.id,
        battleId: String(r.battle_id ?? ""),
        reporterId: String(r.reporter_id ?? ""),
        category: String(r.category ?? ""),
        reason: String(r.reason ?? ""),
        status: String(r.status ?? "open"),
        createdAt: String(r.created_at ?? ""),
        resolutionNote: (r.resolution_note as string | null) ?? null,
      };
    });

    return { battles, reports };
  }
);