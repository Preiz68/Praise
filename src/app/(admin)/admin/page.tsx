import React from "react";
import { requireAdmin } from "@/modules/auth/server";
import { getAdminOverviewAnalytics } from "@/modules/performance-analytics/service";
import { AdminOverviewClient } from "@/components/admin/AdminOverviewClient";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return null;

  const data = await getAdminOverviewAnalytics();

  return <AdminOverviewClient initialData={data} />;
}
