import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Swords,
  Trophy,
  Target,
  Clock,
  Award,
  ArrowLeft,
  TrendingUp,
  BarChart3,
} from "lucide-react";
import { requireActiveUser } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import type { CompetitiveProfileDTO } from "@/types/arena";
import { AcademicStatusCard } from "@/components/arena/AcademicStatusCard";
import { RatingSparkline } from "@/components/arena/RatingSparkline";
import { AchievementBadgeCard } from "@/components/arena/AchievementBadgeCard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export default async function CompetitiveProfilePage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const { studentId } = await params;
  const resolvedId = studentId === "me" ? auth.ctx.userId : studentId;
  const isSelf = resolvedId === auth.ctx.userId;

  const profile = await serverApiFetch<CompetitiveProfileDTO>(
    `/api/arena/profile/${encodeURIComponent(resolvedId)}`
  );
  if (!profile) {
    notFound();
  }

  const initials = profile.displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/arena">
            <ArrowLeft className="h-4 w-4" />
            Back to Arena
          </Link>
        </Button>
        {!isSelf && (
          <Button asChild>
            <Link href={`/arena?tab=find&opponent=${profile.studentId}`}>
              <Swords className="h-4 w-4" />
              Challenge {profile.displayName.split(" ")[0]}
            </Link>
          </Button>
        )}
      </div>

      {/* Hero Competitive Identity Banner */}
      <div className="rounded-2xl border border-[#1d3c34] bg-[#0c1d19] p-5 text-slate-50 shadow-sm sm:p-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground ring-4 ring-emerald-400/25 sm:h-16 sm:w-16 sm:text-xl">
              {initials || "S"}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  {profile.displayName}
                </h1>
                <Badge className="border-emerald-400/30 bg-emerald-500/20 text-emerald-100">
                  Lv.{profile.academicStatus.level} · {profile.academicStatus.title}
                </Badge>
                {profile.globalProvisional && (
                  <Badge variant="outline" className="border-white/20 text-emerald-100/80">
                    Provisional Rating
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-emerald-100/70">
                {profile.academicStatus.distinctTopicsMastered} distinct topics mastered ·{" "}
                {profile.totalBattles} Academic Battle{profile.totalBattles === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-5 border-t border-white/10 pt-4 sm:border-t-0 sm:pt-0">
            <div className="text-left sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/70">
                Global Rating
              </p>
              <p className="text-3xl font-bold text-white tabular-nums">{profile.globalRating}</p>
            </div>
            <div className="h-10 w-px bg-white/15" />
            <div className="text-left sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/70">
                Global Rank
              </p>
              <p className="text-3xl font-bold text-[#f49d6e] tabular-nums">
                {profile.globalRank ? `#${profile.globalRank}` : "Unranked"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Battle Record (W-L-D)</span>
              <Trophy className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {profile.wins}-{profile.losses}-{profile.draws}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {profile.winRate}% Win Rate · Best Streak: {profile.bestWinStreak}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Battle Accuracy</span>
              <Target className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{profile.avgAccuracy}%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Verified head-to-head precision
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Avg Response Speed</span>
              <Clock className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {profile.avgResponseTimeMs > 0
                ? `${(profile.avgResponseTimeMs / 1000).toFixed(1)}s`
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Per battle question</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Earned Badges</span>
              <Award className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{profile.achievements.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Verified platform milestones
          </CardContent>
        </Card>
      </div>

      {/* Academic Status & Rating Trajectory */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <AcademicStatusCard status={profile.academicStatus} />
          {profile.nextMilestone && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Next Achievable Milestone</CardTitle>
                <CardDescription>{profile.nextMilestone.title}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-xs text-muted-foreground">{profile.nextMilestone.description}</p>
                <Progress
                  value={Math.round(
                    (profile.nextMilestone.currentValue /
                      Math.max(1, profile.nextMilestone.targetValue)) *
                      100
                  )}
                />
              </CardContent>
            </Card>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Competitive Rating Trajectory
            </CardTitle>
            <CardDescription>Global Elo progression over recent battles</CardDescription>
          </CardHeader>
          <CardContent>
            <RatingSparkline points={profile.ratingTrajectory} />
          </CardContent>
        </Card>
      </div>

      {/* Subject & Topic Rankings */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Subject Rankings
            </CardTitle>
            <CardDescription>Independent competitive standing by subject</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {profile.subjectRankings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No subject battles completed yet.</p>
            ) : (
              profile.subjectRankings.map((sr) => (
                <div
                  key={sr.subjectId}
                  className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-semibold text-foreground">{sr.subjectTitle}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {sr.battles} battle(s) · {sr.winRate}% win rate
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-bold text-foreground">{sr.rating}</p>
                    <p className="text-xs text-primary font-medium">
                      {sr.rank ? `Rank #${sr.rank}` : "Provisional"}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Topic Strengths &amp; Rankings</CardTitle>
            <CardDescription>Granular topic-level competitive ratings and accuracy</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {profile.topicRankings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No topic battles completed yet.</p>
            ) : (
              profile.topicRankings.slice(0, 8).map((tr) => (
                <div
                  key={tr.topicId}
                  className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-semibold text-foreground">{tr.topicTitle}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {tr.subjectTitle} · {tr.avgAccuracy}% avg accuracy
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-bold text-foreground">{tr.rating}</p>
                    <p className="text-xs text-primary font-medium">
                      {tr.rank ? `Rank #${tr.rank}` : "Provisional"}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Achievements Cabinet */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Achievements &amp; Badges</CardTitle>
          <CardDescription>Awarded exclusively through verified server-side milestones</CardDescription>
        </CardHeader>
        <CardContent>
          {profile.achievements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No badges earned yet. Win an Academic Battle or master topics to unlock your first
              insignia.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {profile.achievements.map((badge) => (
                <AchievementBadgeCard key={badge.code} badge={badge} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
