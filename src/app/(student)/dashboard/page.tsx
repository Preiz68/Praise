import React from "react";
import Link from "next/link";
import { requireActiveUser } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import { DashboardHeader } from "@/components/student/dashboard/DashboardHeader";
import { ContinueLearningCard } from "@/components/student/dashboard/ContinueLearningCard";
import { AcademicOverviewCard } from "@/components/student/dashboard/AcademicOverviewCard";
import { CompetitiveOverviewCard } from "@/components/student/dashboard/CompetitiveOverviewCard";
import { PerformancePreviewCard } from "@/components/student/dashboard/PerformancePreviewCard";
import { RecentActivityCard } from "@/components/student/dashboard/RecentActivityCard";
import { DashboardFocusRefresher } from "@/components/student/dashboard/DashboardFocusRefresher";
import { QuestionBankSyncCard } from "@/components/student/dashboard/QuestionBankSyncCard";
import {
  computeShortTermTrend,
  resolveContinueLearningTarget,
} from "@/components/student/dashboard/dashboard-helpers";
import { computeAcademicStatusFromCount } from "@/modules/arena/academic-status";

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
  const currentSubjectTitle =
    continueTarget?.subjectTitle ?? subjects[0]?.title ?? null;
  const { recentAvg, delta: trendDelta } = computeShortTermTrend(recentAttempts);

  const unreadNotifications = (notifsRes?.notifications ?? []).filter((n) => !n.is_read);
  const openBatches = (batchesRes?.batches ?? []).filter(
    (b) => b.status === "AVAILABLE" || b.status === "IN_PROGRESS" || b.status === "SCHEDULED"
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      <DashboardFocusRefresher />
      <DashboardHeader
        fullName={auth.ctx.profile.full_name}
        streakDays={overview.currentStreakDays}
        academicLevel={comp.academicStatus.level}
        academicTitle={comp.academicStatus.title}
        globalRank={comp.globalRank}
      />

      {/* Actionable Alerts: Unread Notifications & Open Quizzes */}
      {(unreadNotifications.length > 0 || openBatches.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {openBatches.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-accent/55 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-primary">
                  Centralized Quizzes
                </p>
                <p className="truncate text-sm font-medium text-foreground">
                  {openBatches.length} active or upcoming quiz{openBatches.length === 1 ? "" : "zes"}
                </p>
              </div>
              <Link
                href="/quizzes"
                className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Open Quizzes
              </Link>
            </div>
          )}

          {unreadNotifications.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/90 bg-amber-50/75 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-amber-800">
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

      {/* Responsive Layout: Mobile (1-col), Tablet (2-col), Desktop (7/5 Asymmetric) */}
      <div className="grid gap-4 lg:grid-cols-12 lg:gap-5 lg:items-start">
        <div className="min-w-0 space-y-4 lg:col-span-7 lg:space-y-5">
          <ContinueLearningCard
            target={continueTarget}
            hasSubjects={subjects.length > 0}
            allMastered={allMastered}
          />

          <AcademicOverviewCard
            masteredTopics={overview.masteredTopics}
            totalTopics={overview.totalTopics}
            subjectsCount={overview.subjectsCount}
            currentSubjectTitle={currentSubjectTitle}
            academicStatus={comp.academicStatus}
          />

          <QuestionBankSyncCard />

          <RecentActivityCard
            recentAttempts={recentAttempts}
            recentUnlocks={recentUnlocks}
          />
        </div>

        <div className="min-w-0 grid gap-4 md:grid-cols-2 lg:col-span-5 lg:grid-cols-1 lg:space-y-0 lg:gap-5">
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
