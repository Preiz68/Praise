import { NextResponse } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { getStudentCurriculumWithProgress } from "@/modules/assessment-engine/service";

export async function GET() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  const subjects = await getStudentCurriculumWithProgress(auth.ctx.userId);
  return NextResponse.json({ subjects });
}
