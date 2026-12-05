import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { bulkImportQuestionsSchema } from "@/lib/validation/schemas";
import { createStructuredQuestion } from "@/modules/question-bank/service";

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

  const createdIds: string[] = [];
  const errors: { index: number; error: string }[] = [];

  for (let i = 0; i < parsed.data.questions.length; i++) {
    const q = parsed.data.questions[i]!;
    try {
      const created = await createStructuredQuestion({
        ...q,
        questionSetId: parsed.data.questionSetId,
        displayOrder: q.displayOrder ?? i + 1,
      });
      createdIds.push(created.id);
    } catch (err) {
      errors.push({
        index: i,
        error: err instanceof Error ? err.message : "Failed to import item",
      });
    }
  }

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "questions.bulk_import",
    targetType: "question_set",
    targetId: parsed.data.questionSetId,
    details: { importedCount: createdIds.length, failedCount: errors.length },
  });

  return NextResponse.json(
    {
      importedCount: createdIds.length,
      failedCount: errors.length,
      errors,
    },
    { status: errors.length === parsed.data.questions.length ? 400 : 201 }
  );
}
