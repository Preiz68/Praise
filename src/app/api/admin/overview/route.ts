import { NextResponse } from "next/server";
import { requireAdmin } from "@/modules/auth/server";
import { getAdminOverviewAnalytics } from "@/modules/performance-analytics/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const overview = await getAdminOverviewAnalytics();
  return NextResponse.json(overview, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}
