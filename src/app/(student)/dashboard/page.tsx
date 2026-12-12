import React from "react";
import { requireActiveUser } from "@/modules/auth/server";
import { getStudentDashboardAnalytics } from "@/modules/performance-analytics/service";
import { getStudentDashboardArenaSummary } from "@/modules/arena/battle-service";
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

  const [data, arena] = await Promise.all([
    getStudentDashboardAnalytics(auth.ctx.userId),
    getStudentDashboardArenaSummary(auth.ctx.userId),
  ]);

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
