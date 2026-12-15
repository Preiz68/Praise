import React from "react";
import { requireActiveUser } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import { StudentAnalyticsView } from "@/components/student/StudentAnalyticsView";

export const dynamic = "force-dynamic";

export default async function StudentAnalyticsPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const data = (await serverApiFetch<
    Parameters<typeof StudentAnalyticsView>[0]["data"]
  >("/api/student/dashboard")) ?? {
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
    trends: { dailyScores: [], weeklyAverages: [], monthlyAverages: [] },
    subjects: [],
  };

  return (
    <StudentAnalyticsView
      data={{
        overview: data.overview,
        trends: data.trends,
        subjects: data.subjects,
      }}
    />
  );
}
