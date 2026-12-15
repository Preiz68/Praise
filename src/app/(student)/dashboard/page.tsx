import React from "react";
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

export const dynamic = "force-dynamic";

export default async function StudentDashboardPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const [dashRes, arenaRes] = await Promise.all([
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
        totalBattles?: number;
        wins?: number;
        losses?: number;
        draws?: number;
        currentWinStreak?: number;
        bestWinStreak?: number;
        avgAccuracy?: number;
        avgResponseTimeMs?: number;
      };
      activeBattles?: Array<{ id: string }>;
    }>("/api/arena/overview"),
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
  const arena = {
    profile: {
      studentId: auth.ctx.userId,
      displayName: auth.ctx.profile.full_name,
      avatarUrl: null,
      academicStatus: {
        level: 1,
        title: "Apprentice",
        distinctTopicsMastered: data.overview.masteredTopics ?? 0,
        currentTierMin: 0,
        nextLevel: null,
        progressPercentage: 0,
        remainingTopicsToNextLevel: 1,
      },
      globalRating: arenaRes?.profile?.globalRating ?? 1200,
      globalProvisional: arenaRes?.profile?.globalProvisional ?? true,
      globalRank: null,
      totalBattles: arenaRes?.profile?.totalBattles ?? 0,
      wins: arenaRes?.profile?.wins ?? 0,
      losses: arenaRes?.profile?.losses ?? 0,
      draws: arenaRes?.profile?.draws ?? 0,
      winRate: 0,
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
    activeBattlesCount: arenaRes?.activeBattles?.length ?? 0,
    activeBattleId: arenaRes?.activeBattles?.[0]?.id ?? null,
    pendingInvitesCount: 0,
    incomingChallengesCount: 0,
  };

  const { overview, recentAttempts, recentUnlocks, subjects } = data;
  const comp = arena.profile;

  const continueTarget = resolveContinueLearningTarget(subjects);
  const allMastered =
    overview.totalTopics > 0 && overview.masteredTopics >= overview.totalTopics;
  const currentSubjectTitle =
    continueTarget?.subjectTitle ?? subjects[0]?.title ?? null;
  const { recentAvg, delta: trendDelta } = computeShortTermTrend(recentAttempts);

  return (
    <div className="space-y-3.5 sm:space-y-4 lg:space-y-5">
      <DashboardFocusRefresher />
      <DashboardHeader
        fullName={auth.ctx.profile.full_name}
        streakDays={overview.currentStreakDays}
        academicLevel={comp.academicStatus.level}
        academicTitle={comp.academicStatus.title}
        globalRank={comp.globalRank}
      />

      {/* Responsive 3-Tier Layout: Mobile (1-col), Tablet (2-col), Desktop (7/5 Asymmetric) */}
      <div className="grid gap-3.5 sm:gap-4 md:grid-cols-2 lg:grid-cols-12 lg:gap-5 lg:items-start">
        {/* Left Column on Desktop / Top Full-Width on Mobile & Tablet */}
        <div className="space-y-3.5 sm:space-y-4 md:col-span-2 lg:col-span-7 lg:space-y-5">
          <ContinueLearningCard
            target={continueTarget}
            hasSubjects={subjects.length > 0}
            allMastered={allMastered}
          />

          <QuestionBankSyncCard />

          <div className="hidden lg:block">
            <AcademicOverviewCard
              masteredTopics={overview.masteredTopics}
              totalTopics={overview.totalTopics}
              subjectsCount={overview.subjectsCount}
              currentSubjectTitle={currentSubjectTitle}
              academicStatus={comp.academicStatus}
            />
          </div>

          <div className="hidden lg:block">
            <RecentActivityCard
              recentAttempts={recentAttempts}
              recentUnlocks={recentUnlocks}
            />
          </div>
        </div>

        {/* Right Column on Desktop / Balanced 2-Col Grid on Tablet / Stacked on Mobile */}
        <div className="space-y-3.5 sm:space-y-4 md:col-span-2 lg:col-span-5 lg:space-y-5">
          <div className="grid gap-3.5 sm:gap-4 md:grid-cols-2 lg:grid-cols-1 lg:gap-5">
            <div className="lg:hidden">
              <AcademicOverviewCard
                masteredTopics={overview.masteredTopics}
                totalTopics={overview.totalTopics}
                subjectsCount={overview.subjectsCount}
                currentSubjectTitle={currentSubjectTitle}
                academicStatus={comp.academicStatus}
              />
            </div>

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

            <div className="lg:hidden">
              <RecentActivityCard
                recentAttempts={recentAttempts}
                recentUnlocks={recentUnlocks}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
