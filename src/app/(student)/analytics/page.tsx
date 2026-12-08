import React from "react";
import { requireActiveUser } from "@/modules/auth/server";
import { getStudentDashboardAnalytics } from "@/modules/performance-analytics/service";
import { StudentAnalyticsView } from "@/components/student/StudentAnalyticsView";

export const dynamic = "force-dynamic";

export default async function StudentAnalyticsPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const data = await getStudentDashboardAnalytics(auth.ctx.userId);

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
