import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { bulkImportQuestionsSchema } from "@/lib/validation/schemas";
import { bulkImportStructuredQuestions } from "@/modules/question-bank/service";
import { DomainError } from "@/lib/http/errors";

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bulkImportQuestionsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  try {
    const result = await bulkImportStructuredQuestions({
      adminId: auth.ctx.userId,
      questionSetId: parsed.data.questionSetId,
      questions: parsed.data.questions,
      idempotencyKey: parsed.data.idempotencyKey,
      sourceType: parsed.data.sourceType,
    });

    if (!result.duplicateSubmission) {
      await logAdminAudit({
        adminId: auth.ctx.userId,
        action: "questions.bulk_import",
        targetType: "question_set",
        targetId: parsed.data.questionSetId,
        details: {
          batchId: result.batchId,
          importedCount: result.importedCount,
          failedCount: result.failedCount,
          sourceType: parsed.data.sourceType,
        },
      });
    }

    return NextResponse.json(result, {
      status: result.importedCount === 0 && result.failedCount > 0 ? 400 : 201,
    });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Bulk import failed" }, { status: 500 });
  }
}
