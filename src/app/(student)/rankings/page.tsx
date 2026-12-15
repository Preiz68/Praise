import React from "react";
import Link from "next/link";
import { Trophy, TrendingUp, Swords, Crown, ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import { requireActiveUser } from "@/modules/auth/server";
import type { CompetitiveProfileDTO } from "@/types/arena";
import { LeaderboardsPanel } from "@/components/arena/LeaderboardsPanel";
import { UnifiedLeaderboardPanel } from "@/components/ranking/UnifiedLeaderboardPanel";
import { RatingSparkline } from "@/components/arena/RatingSparkline";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function StudentRankingsPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const backendUrl = (
    process.env.BACKEND_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:4000"
  ).replace(/\/+$/, "");

  const [profileRes, subjectsRes] = await Promise.all([
    fetch(`${backendUrl}/api/arena/profile/${encodeURIComponent(auth.ctx.userId)}`, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
    }).catch(() => null),
    fetch(`${backendUrl}/api/student/subjects`, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
    }).catch(() => null),
  ]);

  const rawProfile = profileRes?.ok ? ((await profileRes.json()) as Partial<CompetitiveProfileDTO>) : {};
  const profile: CompetitiveProfileDTO = {
    studentId: auth.ctx.userId,
    displayName: rawProfile.displayName ?? auth.ctx.profile.full_name,
    avatarUrl: rawProfile.avatarUrl ?? null,
    academicStatus: rawProfile.academicStatus ?? {
      level: 1,
      title: "Apprentice",
      distinctTopicsMastered: 0,
      currentTierMin: 0,
      nextLevel: null,
      progressPercentage: 0,
      remainingTopicsToNextLevel: 1,
    },
    globalRank: rawProfile.globalRank ?? null,
    globalRating: rawProfile.globalRating ?? 1200,
    globalProvisional: rawProfile.globalProvisional ?? true,
    totalBattles: rawProfile.totalBattles ?? 0,
    wins: rawProfile.wins ?? 0,
    losses: rawProfile.losses ?? 0,
    draws: rawProfile.draws ?? 0,
    winRate: rawProfile.winRate ?? 0,
    currentWinStreak: rawProfile.currentWinStreak ?? 0,
    bestWinStreak: rawProfile.bestWinStreak ?? 0,
    avgAccuracy: rawProfile.avgAccuracy ?? 0,
    avgResponseTimeMs: rawProfile.avgResponseTimeMs ?? 0,
    subjectRankings: rawProfile.subjectRankings ?? [],
    topicRankings: rawProfile.topicRankings ?? [],
    ratingTrajectory: rawProfile.ratingTrajectory ?? [],
    achievements: rawProfile.achievements ?? [],
    nextMilestone: rawProfile.nextMilestone ?? null,
    recentBattles: rawProfile.recentBattles ?? [],
  };

  const subjectsJson = subjectsRes?.ok
    ? ((await subjectsRes.json()) as {
        subjects?: Array<{ id: string; title: string; topics?: Array<{ id: string; title: string }> }>;
      })
    : { subjects: [] };
  const subjects = (subjectsJson.subjects ?? []).map((s) => ({
    id: s.id,
    title: s.title,
    topics: (s.topics ?? []).map((t) => ({ id: t.id, title: t.title })),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Competitive Standings
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
            Rankings &amp; Leaderboards
          </h1>
          <p className="text-sm text-muted-foreground">
            Global, subject, and topic leaderboards alongside your verified competitive rating history.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/arena/profile/me">
              Competitive Profile
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="spark" asChild>
            <Link href="/arena?tab=find">
              <Swords className="h-3.5 w-3.5" />
              Battle Arena
            </Link>
          </Button>
        </div>
      </div>

      {/* Current Position & Competitive Summary */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Global Position</span>
              <Crown className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {profile.globalRank ? `#${profile.globalRank}` : "Unranked"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {profile.globalProvisional ? "Provisional standing" : "Verified ranked pool"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Competitive Rating</span>
              <TrendingUp className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {profile.globalRating}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {profile.totalBattles} battle{profile.totalBattles === 1 ? "" : "s"} completed
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Record (W-L-D)</span>
              <Trophy className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {profile.wins}-{profile.losses}-{profile.draws}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            Best streak: {profile.bestWinStreak}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Win Rate</span>
              <Swords className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {profile.winRate}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {profile.avgAccuracy}% avg battle accuracy
          </CardContent>
        </Card>
      </div>

      {/* Subject Rankings & Rating History */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your Subject &amp; Topic Rankings</CardTitle>
            <CardDescription>Elo standing across individual subjects</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {profile.subjectRankings.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">
                Compete in Academic Arena battles to establish subject-level rankings.
              </p>
            ) : (
              profile.subjectRankings.map((sr) => (
                <div
                  key={sr.subjectId}
                  className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{sr.subjectTitle}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {sr.battles} battle{sr.battles === 1 ? "" : "s"} · {sr.winRate}% win rate
                    </p>
                  </div>
                  <div className="text-right tabular-nums shrink-0 pl-3">
                    <p className="font-bold text-foreground">{sr.rating}</p>
                    <Badge variant="outline" className="text-[11px]">
                      {sr.rank ? `Rank #${sr.rank}` : "Provisional"}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Competitive Rating History</CardTitle>
            <CardDescription>Global Elo trajectory across recent battles</CardDescription>
          </CardHeader>
          <CardContent>
            <RatingSparkline points={profile.ratingTrajectory} />
          </CardContent>
        </Card>
      </div>

      {/* Unified Academic Standings (Daily + Structured Assessments + Quiz Batches) */}
      <UnifiedLeaderboardPanel subjects={subjects} />

      {/* Interactive Global, Subject, and Topic Leaderboards */}
      <LeaderboardsPanel subjects={subjects} currentUserId={auth.ctx.userId} />
    </div>
  );
}
