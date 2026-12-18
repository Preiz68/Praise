"use client";

import React from "react";
import Link from "next/link";
import {
  Users,
  AlertTriangle,
  UserX,
  Download,
  ArrowRight,
  Unlock,
  RefreshCw,
  ShieldAlert,
  Layers,
  Upload,
  FileText,
  Building2,
} from "lucide-react";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { StatStrip } from "@/components/ui/stat-strip";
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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin Console"
        title="Overview"
        description="Platform accountability, curriculum health, integrity queue, and student progression."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => overviewQuery.refetch()}
              disabled={overviewQuery.isFetching}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${overviewQuery.isFetching ? "animate-spin" : ""}`}
              />
              {overviewQuery.isFetching ? "Syncing..." : "Refresh"}
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/admin/reports/export?type=attempts">
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
            </Button>
            <Button size="sm" asChild>
              <Link href="/admin/study-notes">
                <FileText className="h-3.5 w-3.5" />
                Study Notes
              </Link>
            </Button>
          </>
        }
      />

      {/* Stripe-Style Hairline Metric Strip */}
      <StatStrip
        items={[
          {
            label: "Active / Total Students",
            value: (
              <>
                {kpis.activeStudents}
                <span className="text-sm font-normal text-muted-foreground">
                  /{kpis.totalStudents}
                </span>
              </>
            ),
            detail: "Registered learner accounts",
          },
          {
            label: "Subjects / Topics",
            value: (
              <>
                {kpis.totalSubjects}
                <span className="text-sm font-normal text-muted-foreground">
                  /{kpis.totalTopics}
                </span>
              </>
            ),
            detail: "Published & draft curriculum",
          },
          {
            label: "Question Bank",
            value: kpis.totalQuestions,
            detail: `${kpis.totalCompletedAttempts} completed attempts`,
          },
          {
            label: "Mean Performance",
            value: formatPercent(kpis.overallPerformance),
            detail: "Across completed attempts",
            tone:
              (kpis.overallPerformance ?? 0) >= 90
                ? "success"
                : (kpis.overallPerformance ?? 0) >= 70
                  ? "primary"
                  : "default",
          },
          {
            label: "Integrity Queue",
            value: kpis.pendingIntegrityReviews ?? 0,
            detail: `${kpis.activeQuizBatches ?? 0} active quiz batches`,
            tone: (kpis.pendingIntegrityReviews ?? 0) > 0 ? "warning" : "default",
          },
        ]}
      />

      {/* Quick Operations Bar */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/admin/integrity-reviews"
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">Integrity Reviews</p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {kpis.pendingIntegrityReviews ?? 0} pending
              </p>
            </div>
          </div>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Link>

        <Link
          href="/admin/departments"
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Building2 className="h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">Departments</p>
              <p className="text-[11px] text-muted-foreground">Science · Art · Commercial</p>
            </div>
          </div>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Link>

        <Link
          href="/admin/quiz-batches"
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Layers className="h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">Quiz Batches</p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {kpis.activeQuizBatches ?? 0} active
              </p>
            </div>
          </div>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Link>

        <Link
          href="/admin/curriculum/bulk-import"
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Upload className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">Bulk Import</p>
              <p className="text-[11px] text-muted-foreground">Import questions fast</p>
            </div>
          </div>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Link>
      </div>

      {/* Struggling Topics & Inactive Students */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-2.5">
          <SectionHeader
            title="Topics Needing Attention"
            description="Lowest latest-attempt average scores"
            action={
              <Link href="/admin/analytics" className="text-xs font-medium text-primary hover:underline">
                Analytics →
              </Link>
            }
          />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {strugglingTopics.length === 0 ? (
              <EmptyState
                icon={<AlertTriangle className="h-5 w-5" />}
                title="No topic attempts recorded yet"
                description="Struggling topics will surface here as students complete assessments."
                className="border-0 py-8"
              />
            ) : (
              <div className="divide-y divide-border">
                {strugglingTopics.map((t) => (
                  <div key={t.topicId} className="space-y-2 px-4 py-3 text-sm">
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
                      indicatorClassName={
                        t.averageLatestScore >= 90 ? "bg-emerald-600" : "bg-amber-500"
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="space-y-2.5">
          <SectionHeader
            title="Inactive Students (> 7 days)"
            description="Active accounts with no recent study activity"
            action={
              <Link href="/admin/students" className="text-xs font-medium text-primary hover:underline">
                Directory →
              </Link>
            }
          />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {inactiveStudents.length === 0 ? (
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="All active students are engaged"
                description="No active student accounts have been idle for more than 7 days."
                className="border-0 py-8"
              />
            ) : (
              <div className="divide-y divide-border">
                {inactiveStudents.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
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
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Recent Attempts & Unlocks */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-2.5">
          <SectionHeader
            title="Latest Assessment Results"
            description="Most recent completed structured attempts"
          />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {recentAttempts.length === 0 ? (
              <EmptyState
                icon={<UserX className="h-5 w-5" />}
                title="No completed attempts yet"
                className="border-0 py-8"
              />
            ) : (
              <div className="divide-y divide-border">
                {recentAttempts.slice(0, 10).map((a) => {
                  const p = a.profiles as unknown as { full_name?: string } | null;
                  const t = a.topics as unknown as { title?: string } | null;
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {p?.full_name ?? "Student"}
                        </p>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">
                          {t?.title ?? "Topic"} · {formatDuration(a.active_duration_seconds)}
                        </p>
                      </div>
                      <Badge
                        variant={a.is_qualified ? "success" : "warning"}
                        className="shrink-0 tabular-nums"
                      >
                        {formatPercent(a.score_percentage)}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="space-y-2.5">
          <SectionHeader
            title="Permanent Topic Unlock History"
            description="Immutable progression grants"
          />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {recentUnlocks.length === 0 ? (
              <EmptyState
                icon={<Unlock className="h-5 w-5" />}
                title="No unlocks recorded yet"
                className="border-0 py-8"
              />
            ) : (
              <div className="divide-y divide-border">
                {recentUnlocks.slice(0, 10).map((u) => {
                  const p = u.profiles as unknown as { full_name?: string } | null;
                  const t = u.topics as unknown as { title?: string } | null;
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {p?.full_name ?? "Student"}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {t?.title ?? "Topic"} · {u.unlock_source}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {new Date(u.unlocked_at).toLocaleDateString()}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      <AdminSyncManagementCard />
    </div>
  );
}
