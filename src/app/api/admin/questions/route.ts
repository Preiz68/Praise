import { NextResponse } from "next/server";
import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema, questionInputSchema } from "@/lib/validation/schemas";
import { createStructuredQuestion } from "@/modules/question-bank/service";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/questions",
  },
  async ({ request }) => {
    const questionSetId = request.nextUrl.searchParams.get("questionSetId");
    const db = getAdminDb();

    const snap =
      questionSetId && docIdSchema.safeParse(questionSetId).success
        ? await db.collection("questions").where("question_set_id", "==", questionSetId).get()
        : await db.collection("questions").get();

    const questions = mapSnapDocs(snap.docs).sort(
      (a, b) => Number(a.display_order ?? 1) - Number(b.display_order ?? 1)
    );

    return { questions };
  }
);

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/questions",
    bodySchema: questionInputSchema,
  },
  async ({ auth, body }) => {
    const question = await createStructuredQuestion(body);

    await logAdminAudit({
      adminId: auth.userId,
      action: "question.create",
      targetType: "question",
      targetId: question.id,
      details: { questionSetId: body.questionSetId, type: body.questionType },
    });

    return NextResponse.json({ question }, { status: 201 });
  }
);
