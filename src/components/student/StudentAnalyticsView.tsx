"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Clock,
  Flame,
  Target,
  TrendingUp,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils/cn";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import type { StudentTopicSummary } from "@/types/domain";

type Period = "daily" | "weekly" | "monthly";

export interface StudentAnalyticsPayload {
  overview: {
    totalQuestionsAttempted: number;
    totalCorrect: number;
    totalIncorrect: number;
    overallAverage: number | null;
    totalCompletedAttempts: number;
    subjectsCount: number;
    totalTopics: number;
    completedTopics: number;
    masteredTopics: number;
    currentStreakDays: number;
    totalStudySeconds: number;
  };
  trends: {
    dailyScores: { date: string; averageScore: number; attempts: number }[];
    weeklyAverages: { weekStart: string; averageScore: number; attempts: number }[];
    monthlyAverages: { month: string; averageScore: number; attempts: number }[];
  };
  subjects: {
    id: string;
    title: string;
    totalTopics: number;
    unlockedTopics: number;
    masteredTopics: number;
    topics: StudentTopicSummary[];
  }[];
}

export function StudentAnalyticsView({ data }: { data: StudentAnalyticsPayload }) {
  const [period, setPeriod] = useState<Period>("daily");
  const { overview, trends, subjects } = data;

  const accuracyPct =
    overview.totalQuestionsAttempted > 0
      ? Math.round((overview.totalCorrect / overview.totalQuestionsAttempted) * 1000) / 10
      : null;

  const periodRows = useMemo(() => {
    if (period === "daily") {
      return trends.dailyScores.map((d) => ({
        key: d.date,
        label: d.date,
        averageScore: d.averageScore,
        attempts: d.attempts,
      }));
    }
    if (period === "weekly") {
      return trends.weeklyAverages.map((w) => ({
        key: w.weekStart,
        label: `Wk ${w.weekStart}`,
        averageScore: w.averageScore,
        attempts: w.attempts,
      }));
    }
    return trends.monthlyAverages.map((m) => ({
      key: m.month,
      label: m.month,
      averageScore: m.averageScore,
      attempts: m.attempts,
    }));
  }, [period, trends]);

  const subjectComparisons = useMemo(() => {
    return subjects.map((sub) => {
      const attempted = sub.topics.filter((t) => t.completedAttemptsCount > 0);
      const avgScores = attempted
        .map((t) => t.averageScore ?? t.latestScore)
        .filter((v): v is number => typeof v === "number");
      const avgScore =
        avgScores.length > 0
          ? Math.round((avgScores.reduce((s, n) => s + n, 0) / avgScores.length) * 10) / 10
          : null;
      const totalSeconds = sub.topics.reduce((s, t) => s + t.totalTimeSeconds, 0);
      const masteryPct =
        sub.totalTopics > 0 ? Math.round((sub.masteredTopics / sub.totalTopics) * 100) : 0;

      return {
        id: sub.id,
        title: sub.title,
        masteredTopics: sub.masteredTopics,
        totalTopics: sub.totalTopics,
        masteryPct,
        avgScore,
        totalSeconds,
        attemptedCount: attempted.length,
      };
    });
  }, [subjects]);

  const { strengths, weaknesses } = useMemo(() => {
    const attemptedTopics = subjects.flatMap((s) =>
      s.topics
        .filter((t) => t.completedAttemptsCount > 0 && t.latestScore !== null)
        .map((t) => ({
          id: t.id,
          title: t.title,
          subjectTitle: s.title,
          latestScore: t.latestScore ?? 0,
          bestScore: t.bestScore ?? 0,
          attempts: t.completedAttemptsCount,
          qualified: t.latestQualified,
        }))
    );

    const strong = [...attemptedTopics]
      .filter((t) => t.latestScore >= 90)
      .sort((a, b) => b.latestScore - a.latestScore || b.bestScore - a.bestScore)
      .slice(0, 5);

    const weak = [...attemptedTopics]
      .filter((t) => t.latestScore < 90)
      .sort((a, b) => a.latestScore - b.latestScore)
      .slice(0, 5);

    return { strengths: strong, weaknesses: weak };
  }, [subjects]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Academic Analytics
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
            Performance &amp; Insights
          </h1>
          <p className="text-sm text-muted-foreground">
            Track your assessment trends, study consistency, subject comparisons, and topic mastery.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/history">
            Assessment History
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Assessment Avg</span>
              <TrendingUp className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatPercent(overview.overallAverage)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {overview.totalCompletedAttempts} completed attempt
            {overview.totalCompletedAttempts === 1 ? "" : "s"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Question Accuracy</span>
              <Target className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {accuracyPct !== null ? `${accuracyPct}%` : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {overview.totalCorrect}/{overview.totalQuestionsAttempted} correct
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Active Study Time</span>
              <Clock className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatDuration(overview.totalStudySeconds)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            Across {overview.completedTopics} attempted topic
            {overview.completedTopics === 1 ? "" : "s"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Learning Consistency</span>
              <Flame className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {overview.currentStreakDays}d streak
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {trends.dailyScores.length} active study day{trends.dailyScores.length === 1 ? "" : "s"} logged
          </CardContent>
        </Card>
      </div>

      {/* Historical Performance Trends with Period Selector */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Performance Trends
            </CardTitle>
            <CardDescription>
              Average assessment scores vs. the 90% permanent-unlock threshold
            </CardDescription>
          </div>
          <div
            role="tablist"
            aria-label="Trend time period"
            className="grid grid-cols-3 rounded-xl bg-secondary p-1 sm:inline-flex"
          >
            {(
              [
                { id: "daily", label: "Daily" },
                { id: "weekly", label: "Weekly" },
                { id: "monthly", label: "Monthly" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={period === tab.id}
                onClick={() => setPeriod(tab.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                  period === tab.id
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {periodRows.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title={`No ${period} data yet`}
              description="Complete topic assessments to build your historical performance chart."
              className="py-8"
            />
          ) : (
            <div className="space-y-5">
              {/* Compact Visual Bar Chart */}
              <div className="relative rounded-xl border border-border/80 bg-secondary/25 p-4">
                <div className="flex h-36 items-end gap-2 sm:gap-3">
                  {periodRows.map((row) => {
                    const heightPct = Math.max(8, Math.min(100, Math.round(row.averageScore)));
                    const qualified = row.averageScore >= 90;
                    return (
                      <div
                        key={row.key}
                        className="flex flex-1 flex-col items-center justify-end gap-1.5 min-w-0"
                        title={`${row.label}: ${formatPercent(row.averageScore)} (${row.attempts} attempts)`}
                      >
                        <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">
                          {Math.round(row.averageScore)}%
                        </span>
                        <div className="w-full max-w-[32px] h-24 flex items-end rounded-t-md bg-secondary/60 overflow-hidden">
                          <div
                            className={cn(
                              "w-full rounded-t-md transition-all",
                              qualified ? "bg-emerald-600" : "bg-primary"
                            )}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="w-full truncate text-center text-[10px] text-muted-foreground">
                          {row.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Detailed Period Rows */}
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {periodRows.map((row) => (
                  <div
                    key={row.key}
                    className="rounded-xl border border-border/80 bg-background/50 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-muted-foreground">{row.label}</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatPercent(row.averageScore)}{" "}
                        <span className="font-normal text-muted-foreground">
                          ({row.attempts})
                        </span>
                      </span>
                    </div>
                    <Progress
                      value={row.averageScore}
                      thresholdMarker={90}
                      indicatorClassName={row.averageScore >= 90 ? "bg-emerald-600" : "bg-primary"}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Subject-by-Subject Comparison */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-primary" />
              Subject-by-Subject Comparison
            </CardTitle>
            <CardDescription>Mastery completion, average score, and study time per subject</CardDescription>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/subjects">Subjects</Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {subjectComparisons.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="h-5 w-5" />}
              title="No subjects published yet"
              description="Subject comparisons will appear here once curriculum subjects are available."
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {subjectComparisons.map((sub) => (
                <div
                  key={sub.id}
                  className="rounded-xl border border-border/90 bg-background/50 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{sub.title}</span>
                    <Badge
                      variant={sub.masteryPct === 100 && sub.totalTopics > 0 ? "success" : "secondary"}
                      className="tabular-nums"
                    >
                      {sub.masteredTopics}/{sub.totalTopics} mastered
                    </Badge>
                  </div>
                  <Progress
                    value={sub.masteryPct}
                    indicatorClassName={sub.masteryPct === 100 ? "bg-emerald-600" : "bg-primary"}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                    <span>Avg score: {formatPercent(sub.avgScore)}</span>
                    <span>Time: {formatDuration(sub.totalSeconds)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Topic-Level Strengths & Weaknesses */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Topic Strengths
            </CardTitle>
            <CardDescription>Topics where you have qualified (≥ 90%)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {strengths.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">
                Score 90% or higher on an assessment to establish your topic strengths.
              </p>
            ) : (
              strengths.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/80 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{t.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {t.subjectTitle} · {t.attempts} attempt{t.attempts === 1 ? "" : "s"}
                    </p>
                  </div>
                  <Badge variant="success" className="shrink-0 tabular-nums">
                    {formatPercent(t.latestScore)}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Focus Areas
            </CardTitle>
            <CardDescription>Attempted topics below the 90% mastery threshold</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {weaknesses.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">
                No attempted topics currently below 90%. Great consistency!
              </p>
            ) : (
              weaknesses.map((t) => (
                <Link
                  key={t.id}
                  href={`/topics/${t.id}/assess`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/80 px-3.5 py-2.5 text-sm transition-colors hover:bg-secondary/50"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{t.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {t.subjectTitle} · Best: {formatPercent(t.bestScore)}
                    </p>
                  </div>
                  <Badge variant="warning" className="shrink-0 tabular-nums">
                    {formatPercent(t.latestScore)}
                  </Badge>
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
