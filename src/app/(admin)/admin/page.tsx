import React from "react";
import { requireAdmin } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import { AdminOverviewClient } from "@/components/admin/AdminOverviewClient";
import type { AdminOverviewDTO } from "@/hooks/queries/useAdminQueries";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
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

  return <AdminOverviewClient initialData={data} />;
}
