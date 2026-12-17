"use client";

import React from "react";
import Link from "next/link";
import {
  Users,
  BookOpen,
  FileQuestion,
  CheckCircle2,
  AlertTriangle,
  UserX,
  Download,
  ArrowRight,
  Unlock,
  RefreshCw,
  ShieldAlert,
  Layers,
  Upload,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import {
  useAdminOverviewQuery,
  type AdminOverviewDTO,
} from "@/hooks/queries/useAdminQueries";
import { AdminSyncManagementCard } from "@/components/admin/AdminSyncManagementCard";

export function AdminOverviewClient({ initialData }: { initialData: AdminOverviewDTO }) {
  const overviewQuery = useAdminOverviewQuery(initialData);
  const data = overviewQuery.data ?? initialData;
  const { kpis, strugglingTopics, inactiveStudents, recentAttempts, recentUnlocks } = data;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Admin Console
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
            Administrator Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Platform accountability, curriculum health, and student progression monitoring.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="outline"
            onClick={() => overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${overviewQuery.isFetching ? "animate-spin" : ""}`} />
            {overviewQuery.isFetching ? "Syncing..." : "Refresh"}
          </Button>
          <Button variant="outline" asChild>
            <a href="/api/admin/reports/export?type=attempts">
              <Download className="h-4 w-4" />
              Export Attempts CSV
            </a>
          </Button>
          <Button asChild>
            <Link href="/admin/curriculum">
              Manage Curriculum
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Students (Active / Total)</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-primary">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="pt-1 text-2xl sm:text-3xl font-bold tabular-nums">
              {kpis.activeStudents}{" "}
              <span className="text-base font-medium text-muted-foreground">
                / {kpis.totalStudents}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Registered learner accounts</CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Curriculum Content</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
                <BookOpen className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="pt-1 text-2xl sm:text-3xl font-bold tabular-nums">
              {kpis.totalSubjects}{" "}
              <span className="text-base font-medium text-muted-foreground">
                / {kpis.totalTopics}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Subjects / Topics</CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Question Bank</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <FileQuestion className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="pt-1 text-2xl sm:text-3xl font-bold tabular-nums">
              {kpis.totalQuestions}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {kpis.totalCompletedAttempts} completed attempts
          </CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs font-medium">Overall Performance</CardDescription>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="pt-1 text-2xl sm:text-3xl font-bold tabular-nums">
              {formatPercent(kpis.overallPerformance)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Mean across completed attempts
          </CardContent>
        </Card>
      </div>

      {/* Actionable Operations Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/admin/integrity-reviews"
          className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/35"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Pending Reviews</p>
              <p className="text-base font-bold tabular-nums text-foreground">
                {kpis.pendingIntegrityReviews ?? 0}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>

        <Link
          href="/admin/quiz-batches"
          className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/35"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
              <Layers className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Active Quiz Batches</p>
              <p className="text-base font-bold tabular-nums text-foreground">
                {kpis.activeQuizBatches ?? 0}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>

        <Link
          href="/admin/curriculum/bulk-import"
          className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/35"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
              <Upload className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Question Bank</p>
              <p className="truncate text-sm font-semibold text-foreground">Bulk Import</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>

        <Link
          href="/admin/students"
          className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/35"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
              <Users className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Directory</p>
              <p className="truncate text-sm font-semibold text-foreground">Manage Students</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>
      </div>

      {/* Struggling Topics & Inactive Students */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Topics Needing Attention
              </CardTitle>
              <CardDescription>Sorted by lowest latest-attempt average score</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/analytics">Analytics</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {strugglingTopics.length === 0 ? (
              <EmptyState
                icon={<AlertTriangle className="h-5 w-5" />}
                title="No topic attempts recorded yet"
                description="Struggling topics will surface here as students complete assessments."
                className="py-6"
              />
            ) : (
              strugglingTopics.map((t) => (
                <div
                  key={t.topicId}
                  className="space-y-2 rounded-xl border border-border/90 bg-background/40 p-3.5 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{t.title}</p>
                      <p className="truncate text-xs text-muted-foreground tabular-nums">
                        {t.subjectTitle} · {t.studentCount} student(s) · {t.passRate}% qualified
                      </p>
                    </div>
                    <Badge
                      variant={t.averageLatestScore >= 90 ? "success" : "warning"}
                      className="shrink-0 tabular-nums"
                    >
                      {formatPercent(t.averageLatestScore)}
                    </Badge>
                  </div>
                  <Progress
                    value={t.averageLatestScore}
                    thresholdMarker={90}
                    indicatorClassName={t.averageLatestScore >= 90 ? "bg-emerald-600" : "bg-amber-500"}
                  />
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserX className="h-4 w-4 text-muted-foreground" />
                Inactive Students (&gt; 7 days)
              </CardTitle>
              <CardDescription>Active accounts with no recent learning activity</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/students">Students</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {inactiveStudents.length === 0 ? (
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="All active students are engaged"
                description="No active student accounts have been idle for more than 7 days."
                className="py-6"
              />
            ) : (
              inactiveStudents.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-background/40 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{s.full_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{s.email}</p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {s.last_active_at
                      ? `Last: ${new Date(s.last_active_at).toLocaleDateString()}`
                      : "Never active"}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Attempts & Unlocks */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Latest Assessment Results</CardTitle>
            <CardDescription>Most recent completed structured attempts</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {recentAttempts.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-5 w-5" />}
                title="No completed attempts yet"
                className="py-6"
              />
            ) : (
              recentAttempts.slice(0, 10).map((a) => {
                const p = a.profiles as unknown as { full_name?: string } | null;
                const t = a.topics as unknown as { title?: string } | null;
                return (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-background/40 px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{p?.full_name ?? "Student"}</p>
                      <p className="truncate text-xs text-muted-foreground tabular-nums">
                        {t?.title ?? "Topic"} · {formatDuration(a.active_duration_seconds)}
                      </p>
                    </div>
                    <Badge variant={a.is_qualified ? "success" : "warning"} className="shrink-0 tabular-nums">
                      {formatPercent(a.score_percentage)}
                    </Badge>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Unlock className="h-4 w-4 text-emerald-600" />
              Permanent Topic Unlock History
            </CardTitle>
            <CardDescription>Immutable progression grants</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {recentUnlocks.length === 0 ? (
              <EmptyState
                icon={<Unlock className="h-5 w-5" />}
                title="No unlocks recorded yet"
                className="py-6"
              />
            ) : (
              recentUnlocks.slice(0, 10).map((u) => {
                const p = u.profiles as unknown as { full_name?: string } | null;
                const t = u.topics as unknown as { title?: string } | null;
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/90 bg-background/40 px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{p?.full_name ?? "Student"}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {t?.title ?? "Topic"} · {u.unlock_source}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {new Date(u.unlocked_at).toLocaleDateString()}
                    </span>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <AdminSyncManagementCard />
    </div>
  );
}
