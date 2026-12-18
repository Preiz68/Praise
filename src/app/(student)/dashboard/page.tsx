import React from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, FileText, Sparkles } from "lucide-react";
import { requireActiveUser } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import { DashboardHeader } from "@/components/student/dashboard/DashboardHeader";
import { ContinueLearningCard } from "@/components/student/dashboard/ContinueLearningCard";
import { CompetitiveOverviewCard } from "@/components/student/dashboard/CompetitiveOverviewCard";
import { PerformancePreviewCard } from "@/components/student/dashboard/PerformancePreviewCard";
import { RecentActivityCard } from "@/components/student/dashboard/RecentActivityCard";
import { DashboardFocusRefresher } from "@/components/student/dashboard/DashboardFocusRefresher";
import { QuestionBankSyncCard } from "@/components/student/dashboard/QuestionBankSyncCard";
import { AcademicProfileBanner } from "@/components/student/AcademicProfileBanner";
import { StatStrip } from "@/components/ui/stat-strip";
import { SectionHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import {
  computeShortTermTrend,
  resolveContinueLearningTarget,
} from "@/components/student/dashboard/dashboard-helpers";
import { computeAcademicStatusFromCount } from "@/modules/arena/academic-status";
import { formatPercent } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export default async function StudentDashboardPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const [dashRes, arenaRes, batchesRes, notifsRes] = await Promise.all([
    serverApiFetch<{
      overview: {
        totalQuestionsAttempted: number;
        totalCorrect: number;
        totalIncorrect: number;
        overallAverage: number;
        totalCompletedAttempts: number;
        subjectsCount: number;
        totalTopics: number;
        completedTopics: number;
        masteredTopics: number;
        currentStreakDays: number;
        totalStudySeconds: number;
      };
      recentAttempts: Array<{
        id: string;
        subjectTitle: string;
        topicTitle: string;
        attemptNumber: number;
        scorePercentage: number;
        isQualified: boolean;
        completedAt: string;
      }>;
      recentUnlocks: Array<{
        id: string;
        topicTitle: string;
        subjectTitle: string;
        unlockSource: string;
        unlockedAt: string;
      }>;
      subjects: Parameters<typeof resolveContinueLearningTarget>[0];
    }>("/api/student/dashboard"),
    serverApiFetch<{
      profile?: {
        globalRating?: number;
        globalProvisional?: boolean;
        globalRank?: number | null;
        totalBattles?: number;
        wins?: number;
        losses?: number;
        draws?: number;
        currentWinStreak?: number;
        bestWinStreak?: number;
        avgAccuracy?: number;
        avgResponseTimeMs?: number;
      };
      activeBattles?: Array<{ id: string; status?: string; invitedIds?: string[] }>;
    }>("/api/arena/overview"),
    serverApiFetch<{
      batches?: Array<{
        id: string;
        title: string;
        status: string;
        opensAt: string;
        closesAt: string;
        durationSeconds: number;
      }>;
    }>("/api/student/quiz-batches"),
    serverApiFetch<{
      notifications?: Array<{
        id: string;
        title: string;
        message: string;
        type: string;
        is_read: boolean;
      }>;
    }>("/api/student/notifications"),
  ]);

  const data = dashRes ?? {
    overview: {
      totalQuestionsAttempted: 0,
      totalCorrect: 0,
      totalIncorrect: 0,
      overallAverage: 0,
      totalCompletedAttempts: 0,
      subjectsCount: 0,
      totalTopics: 0,
      completedTopics: 0,
      masteredTopics: 0,
      currentStreakDays: 0,
      totalStudySeconds: 0,
    },
    recentAttempts: [],
    recentUnlocks: [],
    subjects: [],
  };
  const totalBattles = arenaRes?.profile?.totalBattles ?? 0;
  const wins = arenaRes?.profile?.wins ?? 0;
  const activeBattles = arenaRes?.activeBattles ?? [];
  const incomingChallenges = activeBattles.filter(
    (b) => b.status === "pending_invite" && (b.invitedIds ?? []).includes(auth.ctx.userId)
  );
  const liveBattles = activeBattles.filter((b) => b.status !== "pending_invite");

  const arena = {
    profile: {
      studentId: auth.ctx.userId,
      displayName: auth.ctx.profile.full_name,
      avatarUrl: null,
      academicStatus: computeAcademicStatusFromCount(data.overview.masteredTopics ?? 0),
      globalRating: arenaRes?.profile?.globalRating ?? 1200,
      globalProvisional: arenaRes?.profile?.globalProvisional ?? true,
      globalRank: arenaRes?.profile?.globalRank ?? null,
      totalBattles,
      wins,
      losses: arenaRes?.profile?.losses ?? 0,
      draws: arenaRes?.profile?.draws ?? 0,
      winRate: totalBattles > 0 ? Math.round((wins / totalBattles) * 100) : 0,
      currentWinStreak: arenaRes?.profile?.currentWinStreak ?? 0,
      bestWinStreak: arenaRes?.profile?.bestWinStreak ?? 0,
      avgAccuracy: arenaRes?.profile?.avgAccuracy ?? 0,
      avgResponseTimeMs: arenaRes?.profile?.avgResponseTimeMs ?? 0,
      subjectRankings: [],
      topicRankings: [],
      ratingTrajectory: [],
      achievements: [],
      nextMilestone: null,
      recentBattles: [],
    },
    activeBattlesCount: liveBattles.length,
    activeBattleId: liveBattles[0]?.id ?? null,
    pendingInvitesCount: incomingChallenges.length,
    incomingChallengesCount: incomingChallenges.length,
  };

  const { overview, recentAttempts, recentUnlocks, subjects } = data;
  const comp = arena.profile;

  const continueTarget = resolveContinueLearningTarget(subjects);
  const allMastered =
    overview.totalTopics > 0 && overview.masteredTopics >= overview.totalTopics;
  const { recentAvg, delta: trendDelta } = computeShortTermTrend(recentAttempts);
  const awaitingMastery = Math.max(0, overview.totalTopics - overview.masteredTopics);
  const masteryPct =
    overview.totalTopics > 0
      ? Math.round((overview.masteredTopics / overview.totalTopics) * 100)
      : 0;

  const unreadNotifications = (notifsRes?.notifications ?? []).filter((n) => !n.is_read);
  const openBatches = (batchesRes?.batches ?? []).filter(
    (b) => b.status === "AVAILABLE" || b.status === "IN_PROGRESS" || b.status === "SCHEDULED"
  );

  return (
    <div className="space-y-5">
      <DashboardFocusRefresher />
      <DashboardHeader
        fullName={auth.ctx.profile.full_name}
        streakDays={overview.currentStreakDays}
        academicLevel={comp.academicStatus.level}
        academicTitle={comp.academicStatus.title}
        globalRank={comp.globalRank}
      />

      {/* Incomplete Academic Profile Prompt for Existing Users */}
      <AcademicProfileBanner />

      {/* Compact Stripe-Style Key Metrics Strip */}
      <StatStrip
        items={[
          {
            label: "Mastered Topics",
            value: (
              <>
                {overview.masteredTopics}
                <span className="text-sm font-normal text-muted-foreground">
                  /{overview.totalTopics}
                </span>
              </>
            ),
            detail: `${masteryPct}% complete · ${awaitingMastery} awaiting mastery`,
            tone: "primary",
          },
          {
            label: "Overall Average",
            value: formatPercent(overview.overallAverage),
            detail: `${overview.totalCompletedAttempts} completed attempt${overview.totalCompletedAttempts === 1 ? "" : "s"}`,
            tone: overview.overallAverage >= 90 ? "success" : "default",
          },
          {
            label: "Learning Streak",
            value: `${overview.currentStreakDays}d`,
            detail: `Lv.${comp.academicStatus.level} ${comp.academicStatus.title}`,
            tone: overview.currentStreakDays > 0 ? "warning" : "default",
          },
          {
            label: "Global Standing",
            value: comp.globalRank ? `#${comp.globalRank}` : "Unranked",
            detail: `${comp.globalRating} Elo · ${comp.wins}W/${comp.losses}L`,
          },
        ]}
      />

      {/* Actionable Alerts: Open Quizzes & Unread Notifications */}
      {(unreadNotifications.length > 0 || openBatches.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {openBatches.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-accent/55 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">
                  Upcoming &amp; Open Quizzes
                </p>
                <p className="truncate text-sm font-medium text-foreground">
                  {openBatches.length} active or scheduled quiz{openBatches.length === 1 ? "" : "zes"}
                </p>
              </div>
              <Link
                href="/quizzes"
                className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-[#0b584a]"
              >
                Open Quizzes
              </Link>
            </div>
          )}

          {unreadNotifications.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/75 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-amber-800">
                  {unreadNotifications.length} Unread Notification
                  {unreadNotifications.length === 1 ? "" : "s"}
                </p>
                <p className="truncate text-sm font-medium text-foreground">
                  {unreadNotifications[0]?.title}
                </p>
              </div>
              <Link
                href="/quizzes"
                className="shrink-0 rounded-lg border border-amber-300 bg-card px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
              >
                Review
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Quick Study Entry Strip: Notes · Practice · Assessments */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Link
          href="/notes"
          className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">Study Notes</p>
              <p className="truncate text-xs text-muted-foreground">Key points &amp; reactions</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>

        <Link
          href="/practice"
          className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">Practice</p>
              <p className="truncate text-xs text-muted-foreground">Unscored drill sandbox</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>

        <Link
          href="/study"
          className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
              <BookOpen className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">Study Hub</p>
              <p className="truncate text-xs text-muted-foreground">Subjects &amp; assessments</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>
      </div>

      {/* Main Content Grid: 7/5 Asymmetric Desktop */}
      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <ContinueLearningCard
            target={continueTarget}
            hasSubjects={subjects.length > 0}
            allMastered={allMastered}
          />

          {/* Enrolled Subjects Progress List */}
          {subjects.length > 0 && (
            <section className="space-y-2.5">
              <SectionHeader
                title="Your Subjects"
                description="Mastery progress across enrolled curriculum subjects"
                action={
                  <Link href="/subjects" className="text-xs font-medium text-primary hover:underline">
                    View all →
                  </Link>
                }
              />
              <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {subjects.slice(0, 5).map((subject) => {
                  const total = subject.topics.length;
                  const mastered = subject.topics.filter((t) => t.state === "mastered").length;
                  const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
                  return (
                    <Link
                      key={subject.id}
                      href="/study"
                      className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-secondary/40"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {subject.title}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {mastered}/{total} mastered ({pct}%)
                          </span>
                        </div>
                        <Progress value={pct} />
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <QuestionBankSyncCard />

          <RecentActivityCard
            recentAttempts={recentAttempts}
            recentUnlocks={recentUnlocks}
          />
        </div>

        <div className="min-w-0 grid gap-5 md:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
          <CompetitiveOverviewCard
            profile={comp}
            activeBattleId={arena.activeBattleId}
            activeBattlesCount={arena.activeBattlesCount}
            incomingChallengesCount={arena.incomingChallengesCount}
          />

          <PerformancePreviewCard
            overallAverage={overview.overallAverage}
            recentAvg={recentAvg}
            trendDelta={trendDelta}
            totalCompletedAttempts={overview.totalCompletedAttempts}
          />
        </div>
      </div>
    </div>
  );
}
