import { NextResponse } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { getStudentDashboardAnalytics } from "@/modules/performance-analytics/service";

export async function GET() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  const dashboard = await getStudentDashboardAnalytics(auth.ctx.userId);
  return NextResponse.json(dashboard);
}
