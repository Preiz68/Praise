import React from "react";
import Link from "next/link";
import {
  Flame,
  Clock,
  CheckCircle2,
  BookOpen,
  Award,
  TrendingUp,
  ArrowRight,
  Unlock,
  Sparkles,
  BarChart3,
} from "lucide-react";
import { requireActiveUser } from "@/modules/auth/server";
import { getStudentDashboardAnalytics } from "@/modules/performance-analytics/service";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDuration, formatPercent } from "@/lib/utils/format";

export default async function StudentDashboardPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const data = await getStudentDashboardAnalytics(auth.ctx.userId);
  const { overview, trends, recentAttempts, recentUnlocks, subjects } = data;

  return (
    <div className="space-y-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Student Dashboard
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
            Welcome back, {auth.ctx.profile.full_name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Score at least 90% on your latest completed assessment to permanently unlock the next
            topic.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" asChild>
            <Link href="/practice">
              <Sparkles className="h-4 w-4 text-primary" />
              Practice Mode
            </Link>
          </Button>
          <Button asChild>
            <Link href="/subjects">
              Continue Learning
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>

      {/* Overview KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Overall Average</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-primary">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-bold tabular-nums pt-1">
              {formatPercent(overview.overallAverage)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {overview.totalCompletedAttempts} completed assessment
            {overview.totalCompletedAttempts === 1 ? "" : "s"}
          </CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Questions Answered</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-bold tabular-nums pt-1">
              {overview.totalQuestionsAttempted}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            <span className="font-medium text-emerald-700">{overview.totalCorrect} correct</span>
            {" · "}
            <span>{overview.totalIncorrect} incorrect</span>
          </CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Topics Mastered</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
                <Award className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-bold tabular-nums pt-1">
              {overview.masteredTopics}{" "}
              <span className="text-base font-medium text-muted-foreground">
                / {overview.totalTopics}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {overview.subjectsCount} subjects active · {overview.completedTopics} attempted
          </CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Streak &amp; Study Time</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <Flame className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-bold tabular-nums pt-1">
              {overview.currentStreakDays} day{overview.currentStreakDays === 1 ? "" : "s"}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <Clock className="h-3.5 w-3.5" />
            <span>{formatDuration(overview.totalStudySeconds)} active study</span>
          </CardContent>
        </Card>
      </div>

      {/* Trends: Daily / Weekly / Monthly */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Daily Scores</CardTitle>
              <Badge variant="outline" className="text-[11px]">90% gate</Badge>
            </div>
            <CardDescription>Recent active days</CardDescription>
          </CardHeader>
          <CardContent>
            {trends.dailyScores.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" />}
                title="No daily data yet"
                description="Complete an assessment to track daily mastery trends."
                className="py-6"
              />
            ) : (
              <div className="space-y-3">
                {trends.dailyScores.slice(-6).map((d) => (
                  <div key={d.date} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">{d.date}</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatPercent(d.averageScore)}{" "}
                        <span className="font-normal text-muted-foreground">({d.attempts})</span>
                      </span>
                    </div>
                    <Progress
                      value={d.averageScore}
                      thresholdMarker={90}
                      indicatorClassName={d.averageScore >= 90 ? "bg-emerald-600" : "bg-primary"}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Weekly Averages</CardTitle>
            <CardDescription>Week-over-week progression</CardDescription>
          </CardHeader>
          <CardContent>
            {trends.weeklyAverages.length === 0 ? (
              <EmptyState
                icon={<TrendingUp className="h-5 w-5" />}
                title="No weekly trends yet"
                description="Your weekly mastery averages will appear as you complete topics."
                className="py-6"
              />
            ) : (
              <div className="space-y-3">
                {trends.weeklyAverages.map((w) => (
                  <div key={w.weekStart} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Week of {w.weekStart}</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatPercent(w.averageScore)}{" "}
                        <span className="font-normal text-muted-foreground">({w.attempts})</span>
                      </span>
                    </div>
                    <Progress
                      value={w.averageScore}
                      thresholdMarker={90}
                      indicatorClassName={w.averageScore >= 90 ? "bg-emerald-600" : "bg-primary"}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monthly Averages</CardTitle>
            <CardDescription>Long-term retention</CardDescription>
          </CardHeader>
          <CardContent>
            {trends.monthlyAverages.length === 0 ? (
              <EmptyState
                icon={<Award className="h-5 w-5" />}
                title="No monthly trends yet"
                description="Consistent study across months builds long-term mastery data."
                className="py-6"
              />
            ) : (
              <div className="space-y-3">
                {trends.monthlyAverages.map((m) => (
                  <div key={m.month} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">{m.month}</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatPercent(m.averageScore)}{" "}
                        <span className="font-normal text-muted-foreground">({m.attempts})</span>
                      </span>
                    </div>
                    <Progress
                      value={m.averageScore}
                      thresholdMarker={90}
                      indicatorClassName={m.averageScore >= 90 ? "bg-emerald-600" : "bg-primary"}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Subject Progress & Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <BookOpen className="h-4 w-4 text-primary" />
                Subject Progress
              </CardTitle>
              <CardDescription>Latest mastery vs permanent unlock status</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/subjects">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {subjects.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="h-5 w-5" />}
                title="No published subjects yet"
                description="Once an instructor publishes curriculum subjects, they will appear here."
              />
            ) : (
              subjects.map((sub) => {
                const pct =
                  sub.totalTopics > 0
                    ? Math.round((sub.masteredTopics / sub.totalTopics) * 100)
                    : 0;
                return (
                  <Link
                    key={sub.id}
                    href="/subjects"
                    className="block rounded-xl border border-border/90 bg-background/50 p-4 space-y-2.5 transition-all hover:border-primary/35 hover:bg-card hover:shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{sub.title}</span>
                      <Badge
                        variant={pct === 100 && sub.totalTopics > 0 ? "success" : "secondary"}
                        className="tabular-nums"
                      >
                        {sub.masteredTopics}/{sub.totalTopics} mastered
                      </Badge>
                    </div>
                    <Progress
                      value={pct}
                      indicatorClassName={pct === 100 ? "bg-emerald-600" : "bg-primary"}
                    />
                    <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                      <span>{sub.unlockedTopics} permanently unlocked</span>
                      <span>{sub.totalTopics - sub.unlockedTopics} locked</span>
                    </div>
                  </Link>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Recent Activity &amp; Unlocks</CardTitle>
              <CardDescription>Latest completed assessments and permanent unlocks</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/history">History</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-5">
            {recentUnlocks.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Newly Unlocked Topics
                </p>
                {recentUnlocks.slice(0, 3).map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between rounded-xl border border-emerald-200/80 bg-emerald-50/55 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Unlock className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span className="truncate font-medium text-emerald-950">
                        {u.subjectTitle} · {u.topicTitle}
                      </span>
                    </div>
                    <span className="shrink-0 pl-2 text-emerald-700 tabular-nums">
                      {new Date(u.unlockedAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Recent Completed Attempts
              </p>
              {recentAttempts.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 className="h-5 w-5" />}
                  title="No completed attempts yet"
                  description="Start your first topic assessment to build your mastery record."
                  action={
                    <Button size="sm" asChild>
                      <Link href="/subjects">Explore Subjects</Link>
                    </Button>
                  }
                />
              ) : (
                recentAttempts.slice(0, 5).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-background/40 px-3.5 py-2.5 text-sm transition-colors hover:bg-secondary/45"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{a.topicTitle}</p>
                      <p className="truncate text-xs text-muted-foreground tabular-nums">
                        {a.subjectTitle} · Attempt #{a.attemptNumber} ·{" "}
                        {formatDuration(a.durationSeconds)}
                      </p>
                    </div>
                    <Badge variant={a.isQualified ? "success" : "warning"} className="shrink-0 tabular-nums">
                      {formatPercent(a.scorePercentage)}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
