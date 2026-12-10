import { NextResponse, type NextRequest } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { docIdSchema, terminateAssessmentSchema } from "@/lib/validation/schemas";
import { errorToNextResponse, Errors } from "@/lib/http/handler";
import { terminateAssessmentAttempt } from "@/modules/assessment-engine/service";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const auth = await requireActiveUser();
    if (auth.errorResponse) return auth.errorResponse;

    const { attemptId } = await context.params;
    if (!docIdSchema.safeParse(attemptId).success) {
      throw Errors.validation("Invalid attempt ID");
    }

    let rawBody: unknown = {};
    try {
      const text = await request.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      rawBody = {};
    }

    const parsed = terminateAssessmentSchema.safeParse(rawBody);
    const reason = parsed.success ? parsed.data.reason : "USER_EXIT";
    const sessionId = parsed.success ? parsed.data.sessionId : undefined;

    const result = await terminateAssessmentAttempt(auth.ctx.userId, attemptId, reason, sessionId);
    return NextResponse.json(result);
  } catch (err) {
    return errorToNextResponse(err, "POST /api/assessments/[attemptId]/terminate");
  }
}
