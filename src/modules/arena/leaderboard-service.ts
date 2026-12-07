import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { getAcademicLevelsConfig, getArenaConfig } from "@/modules/arena/config";
import { computeAcademicStatusFromCount } from "@/modules/arena/academic-status";
import type {
  LeaderboardEntryDTO,
  LeaderboardPeriod,
  RatingScopeType,
} from "@/types/arena";

const SNAPSHOT_TTL_MS = 20_000; // 20s cache TTL + invalidated immediately on battle completion

export function computeCurrentPeriodKeys(now = new Date()): {
  weekKey: string;
  monthKey: string;
} {
  const iso = now.toISOString();
  const monthKey = `monthly_${iso.slice(0, 7)}`;

  // ISO week calculation
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const weekKey = `weekly_${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

  return { weekKey, monthKey };
}

export function buildScopeKey(scopeType: RatingScopeType, scopeId?: string | null): string {
  if (scopeType === "global") return "global__all";
  return `${scopeType}__${scopeId ?? "unknown"}`;
}

export async function invalidateLeaderboardSnapshots(subjectId: string, topicId: string) {
  const db = getAdminDb();
  const { weekKey, monthKey } = computeCurrentPeriodKeys();
  const scopes = ["global__all", `subject__${subjectId}`, `topic__${topicId}`];
  const periods = ["all_time", weekKey, monthKey];

  const batch = db.batch();
  for (const sc of scopes) {
    for (const p of periods) {
      batch.delete(db.collection("leaderboard_snapshots").doc(`${sc}__${p}`));
    }
  }
  await batch.commit().catch(() => {});
}

export async function getLeaderboard(params: {
  scopeType: RatingScopeType;
  scopeId?: string | null;
  period: LeaderboardPeriod;
  currentStudentId: string;
  limit?: number;
}): Promise<{
  entries: LeaderboardEntryDTO[];
  currentStudentEntry: LeaderboardEntryDTO | null;
  totalEligible: number;
  scopeKey: string;
  period: LeaderboardPeriod;
}> {
  const db = getAdminDb();
  const limit = Math.min(100, Math.max(10, params.limit ?? 50));
  const scopeKey = buildScopeKey(params.scopeType, params.scopeId);
  const { weekKey, monthKey } = computeCurrentPeriodKeys();
  const periodBucket =
    params.period === "all_time"
      ? "all_time"
      : params.period === "weekly"
        ? weekKey
        : monthKey;

  const snapshotId = `${scopeKey}__${periodBucket}`;
  const snapshotRef = db.collection("leaderboard_snapshots").doc(snapshotId);
  const snapshotSnap = await snapshotRef.get();

  let fullRanked: LeaderboardEntryDTO[] | null = null;

  if (snapshotSnap.exists) {
    const data = snapshotSnap.data()!;
    const updatedAtMs = data.updated_at ? Date.parse(String(data.updated_at)) : 0;
    if (Date.now() - updatedAtMs < SNAPSHOT_TTL_MS && Array.isArray(data.entries)) {
      fullRanked = data.entries as LeaderboardEntryDTO[];
    }
  }

  if (!fullRanked) {
    const [arenaConfig, levels] = await Promise.all([
      getArenaConfig(),
      getAcademicLevelsConfig(),
    ]);

    type RawRow = {
      studentId: string;
      rating: number;
      battles: number;
      wins: number;
      losses: number;
      draws: number;
      ratingDelta?: number;
    };

    const rawRows: RawRow[] = [];

    if (params.period === "all_time") {
      const ratingsSnap = await db
        .collection("competitive_ratings")
        .where("scope_key", "==", scopeKey)
        .get();

      for (const doc of ratingsSnap.docs) {
        const d = doc.data();
        const battles = Number(d.battles_count ?? 0);
        if (battles <= 0) continue;
        rawRows.push({
          studentId: String(d.student_id),
          rating: Number(d.rating ?? arenaConfig.initialRating),
          battles,
          wins: Number(d.wins ?? 0),
          losses: Number(d.losses ?? 0),
          draws: Number(d.draws ?? 0),
        });
      }
    } else {
      const periodScopeKey = `${periodBucket}__${scopeKey}`;
      const periodSnap = await db
        .collection("competitive_period_stats")
        .where("period_scope_key", "==", periodScopeKey)
        .get();

      for (const doc of periodSnap.docs) {
        const d = doc.data();
        const battles = Number(d.battles ?? 0);
        if (battles <= 0) continue;
        rawRows.push({
          studentId: String(d.student_id),
          rating: Number(d.current_rating ?? arenaConfig.initialRating),
          battles,
          wins: Number(d.wins ?? 0),
          losses: Number(d.losses ?? 0),
          draws: Number(d.draws ?? 0),
          ratingDelta: Number(d.rating_delta ?? 0),
        });
      }
    }

    // Filter to active student profiles and enrich with Academic Status
    const studentIds = rawRows.map((r) => r.studentId);
    const [profilesMap, compProfilesMap] = await Promise.all([
      fetchDocsByIds<{ full_name: string; avatar_url: string | null; is_active: boolean; role: string }>(
        db.collection("profiles"),
        studentIds
      ),
      fetchDocsByIds<{
        academic_level: number;
        academic_title: string;
        distinct_topics_mastered: number;
      }>(db.collection("competitive_profiles"), studentIds),
    ]);

    const filtered = rawRows.filter((r) => {
      const p = profilesMap.get(r.studentId);
      return p && p.is_active !== false && p.role === "student";
    });

    // Order primarily by competitive rating (or period rating), tie-breaking by wins then win rate
    filtered.sort((a, b) => {
      if (b.rating !== a.rating) return b.rating - a.rating;
      if (b.wins !== a.wins) return b.wins - a.wins;
      const wrA = a.battles > 0 ? a.wins / a.battles : 0;
      const wrB = b.battles > 0 ? b.wins / b.battles : 0;
      return wrB - wrA;
    });

    fullRanked = filtered.map((r, idx) => {
      const prof = profilesMap.get(r.studentId)!;
      const comp = compProfilesMap.get(r.studentId);
      const fallbackStatus = computeAcademicStatusFromCount(
        Number(comp?.distinct_topics_mastered ?? 0),
        levels
      );
      return {
        position: idx + 1,
        studentId: r.studentId,
        displayName: prof.full_name || "Student",
        avatarUrl: prof.avatar_url ?? null,
        academicLevel: comp?.academic_level ?? fallbackStatus.level,
        academicTitle: comp?.academic_title ?? fallbackStatus.title,
        rating: r.rating,
        provisional: r.battles < arenaConfig.provisionalBattlesCount,
        battles: r.battles,
        wins: r.wins,
        losses: r.losses,
        draws: r.draws,
        winRate: r.battles > 0 ? Math.round((r.wins / r.battles) * 10000) / 100 : 0,
        ratingDelta: r.ratingDelta,
      };
    });

    await snapshotRef
      .set({
        scope_key: scopeKey,
        period_bucket: periodBucket,
        total_eligible: fullRanked.length,
        entries: fullRanked.slice(0, 150),
        updated_at: new Date().toISOString(),
      })
      .catch(() => {});
  }

  const currentStudentEntry =
    fullRanked.find((e) => e.studentId === params.currentStudentId) ?? null;

  return {
    entries: fullRanked.slice(0, limit),
    currentStudentEntry,
    totalEligible: fullRanked.length,
    scopeKey,
    period: params.period,
  };
}
