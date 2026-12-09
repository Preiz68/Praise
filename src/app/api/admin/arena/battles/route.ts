import { createProtectedRoute } from "@/lib/http/handler";
import { getAdminDb } from "@/lib/firebase/admin";
import { cleanupOrphanedUserData } from "@/modules/users/cleanup";

export const dynamic = "force-dynamic";

export const GET = createProtectedRoute(
  { auth: "admin", routeName: "GET /api/admin/arena/battles" },
  async () => {
    const db = getAdminDb();
    const [profilesSnap, battlesSnap, reportsSnap] = await Promise.all([
      db.collection("profiles").get(),
      db.collection("battle_challenges").orderBy("created_at", "desc").limit(100).get(),
      db.collection("battle_reports").orderBy("created_at", "desc").limit(100).get(),
    ]);

    const existingProfileIds = new Set(profilesSnap.docs.map((d) => d.id));
    const hasOrphans =
      battlesSnap.docs.some((d) => {
        const pIds = (d.data().participant_ids as string[] | undefined) ?? [];
        return pIds.length > 0 && !pIds.some((pid) => existingProfileIds.has(pid));
      }) ||
      reportsSnap.docs.some((d) => {
        const rid = d.data().reporter_id ? String(d.data().reporter_id) : "";
        return rid.length > 0 && !existingProfileIds.has(rid);
      });

    if (hasOrphans) {
      await cleanupOrphanedUserData({ force: true, existingProfileIds }).catch(() => {});
    }

    const battles = battlesSnap.docs
      .filter((d) => {
        const pIds = (d.data().participant_ids as string[] | undefined) ?? [];
        return pIds.length === 0 || pIds.some((pid) => existingProfileIds.has(pid));
      })
      .map((d) => {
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

    const validBattleIds = new Set(battles.map((b) => b.battleId));
    const reports = reportsSnap.docs
      .filter((d) => {
        const rid = d.data().reporter_id ? String(d.data().reporter_id) : "";
        const bid = d.data().battle_id ? String(d.data().battle_id) : "";
        return (!rid || existingProfileIds.has(rid)) && (!bid || validBattleIds.has(bid));
      })
      .map((d) => {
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