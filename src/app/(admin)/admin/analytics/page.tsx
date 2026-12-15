import React from "react";
import { Download, BarChart3, Users, Unlock } from "lucide-react";
import { requireAdmin } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import type { AdminOverviewDTO } from "@/hooks/queries/useAdminQueries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { formatPercent } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export default async function AdminAnalyticsPage() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return null;

  const data = (await serverApiFetch<AdminOverviewDTO>("/api/admin/overview")) ?? {
    kpis: {
      totalStudents: 0,
      activeStudents: 0,
      totalSubjects: 0,
      totalTopics: 0,
      totalQuestions: 0,
      totalCompletedAttempts: 0,
      overallPerformance: null,
    },
    strugglingTopics: [],
    inactiveStudents: [],
    recentAttempts: [],
    recentUnlocks: [],
  };

  return (
    <div className="space-y-7">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">Reporting</p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
          Analytics &amp; CSV Reports
        </h1>
        <p className="text-sm text-muted-foreground">
          Export audit-safe CSV reports and compare topic mastery across the cohort.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-primary">
              <BarChart3 className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">Assessment Attempts CSV</CardTitle>
            <CardDescription>All completed structured attempts, scores, and durations.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button className="w-full" asChild>
              <a href="/api/admin/reports/export?type=attempts">
                <Download className="h-4 w-4" /> Download CSV
              </a>
            </Button>
          </CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <Users className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">Students Summary CSV</CardTitle>
            <CardDescription>Mastered topics, latest averages, and total study time.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button className="w-full" variant="outline" asChild>
              <a href="/api/admin/reports/export?type=students">
                <Download className="h-4 w-4" /> Download CSV
              </a>
            </Button>
          </CardContent>
        </Card>

        <Card className="hover:shadow-[var(--shadow-elevated)]">
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Unlock className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">Permanent Unlocks CSV</CardTitle>
            <CardDescription>Immutable topic progression grant history and sources.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button className="w-full" variant="outline" asChild>
              <a href="/api/admin/reports/export?type=unlocks">
                <Download className="h-4 w-4" /> Download CSV
              </a>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Topic Performance Comparison</CardTitle>
          <CardDescription>
            Latest qualification rate and mean score across active topics (90% threshold marked)
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.strugglingTopics.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="No topic analytics available yet"
              description="Topic performance comparisons will populate once students complete assessments."
            />
          ) : (
            data.strugglingTopics.map((t) => (
              <div
                key={t.topicId}
                className="space-y-2 rounded-xl border border-border/90 bg-background/40 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-foreground">{t.title}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {t.subjectTitle} · {t.studentCount} evaluated student(s)
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-medium text-muted-foreground tabular-nums">
                      Pass rate: {t.passRate}%
                    </span>
                    <Badge
                      variant={t.averageLatestScore >= 90 ? "success" : "warning"}
                      className="tabular-nums"
                    >
                      Avg {formatPercent(t.averageLatestScore)}
                    </Badge>
                  </div>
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
    </div>
  );
}
