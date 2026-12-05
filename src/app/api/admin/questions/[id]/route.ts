import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, questionInputSchema } from "@/lib/validation/schemas";

const updateQuestionSchema = questionInputSchema.partial();

export const PATCH = createProtectedRoute<typeof updateQuestionSchema, { id: string }>(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/questions/[id]",
    bodySchema: updateQuestionSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid question ID");
    }

    const db = getAdminDb();
    const qRef = db.collection("questions").doc(params.id);
    const qSnap = await qRef.get();
    if (!qSnap.exists) {
      throw Errors.notFound("Question not found");
    }

    if (body.options && body.options.filter((o) => o.isCorrect).length !== 1) {
      throw Errors.validation("MCQ questions require exactly 1 correct option.");
    }

    const now = new Date().toISOString();
    const batch = db.batch();

    const updates: Record<string, unknown> = { updated_at: now };
    if (body.promptMarkdown !== undefined) updates.prompt_markdown = body.promptMarkdown;
    if (body.difficulty !== undefined) updates.difficulty = body.difficulty;
    if (body.displayOrder !== undefined) updates.display_order = body.displayOrder;
    if (body.status !== undefined) updates.status = body.status;
    if (body.explanationPrivate !== undefined) {
      updates.explanation_private = body.explanationPrivate;
    }
    batch.update(qRef, updates);

    if (body.options || body.shortAnswers || body.numericalAnswer) {
      const oldAns = await db
        .collection("accepted_answers")
        .where("question_id", "==", params.id)
        .get();
      for (const doc of oldAns.docs) batch.delete(doc.ref);
    }

    if (body.options) {
      const oldOpts = await db
        .collection("question_options")
        .where("question_id", "==", params.id)
        .get();
      for (const doc of oldOpts.docs) batch.delete(doc.ref);

      for (let i = 0; i < body.options.length; i++) {
        const opt = body.options[i]!;
        const optRef = db.collection("question_options").doc();
        batch.set(optRef, {
          question_id: params.id,
          option_label: opt.label,
          option_text: opt.text,
          display_order: i + 1,
          created_at: now,
        });
        if (opt.isCorrect) {
          batch.set(db.collection("accepted_answers").doc(), {
            question_id: params.id,
            correct_option_id: optRef.id,
            answer_text: null,
            case_sensitive: false,
            trim_whitespace: true,
            collapse_whitespace: true,
            numeric_value: null,
            numeric_tolerance: 0,
            tolerance_type: "absolute",
            expected_unit: null,
            unit_required: false,
            created_at: now,
          });
        }
      }
    } else if (body.shortAnswers) {
      const allTexts = [body.shortAnswers.expected, ...body.shortAnswers.alternatives];
      for (const txt of allTexts) {
        batch.set(db.collection("accepted_answers").doc(), {
          question_id: params.id,
          correct_option_id: null,
          answer_text: txt,
          case_sensitive: body.shortAnswers.caseSensitive,
          trim_whitespace: body.shortAnswers.trimWhitespace,
          collapse_whitespace: body.shortAnswers.collapseWhitespace,
          numeric_value: null,
          numeric_tolerance: 0,
          tolerance_type: "absolute",
          expected_unit: null,
          unit_required: false,
          created_at: now,
        });
      }
    } else if (body.numericalAnswer) {
      batch.set(db.collection("accepted_answers").doc(), {
        question_id: params.id,
        correct_option_id: null,
        answer_text: null,
        case_sensitive: false,
        trim_whitespace: true,
        collapse_whitespace: true,
        numeric_value: body.numericalAnswer.value,
        numeric_tolerance: body.numericalAnswer.tolerance,
        tolerance_type: body.numericalAnswer.toleranceType,
        expected_unit: body.numericalAnswer.expectedUnit ?? null,
        unit_required: body.numericalAnswer.unitRequired,
        created_at: now,
      });
    }

    await batch.commit();

    await logAdminAudit({
      adminId: auth.userId,
      action: "question.update",
      targetType: "question",
      targetId: params.id,
      details: { status: body.status },
    });

    return { ok: true };
  }
);

export const DELETE = createProtectedRoute<undefined, { id: string }>(
  {
    auth: "admin",
    routeName: "DELETE /api/admin/questions/[id]",
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid question ID");
    }

    const db = getAdminDb();
    const respSnap = await db
      .collection("assessment_responses")
      .where("question_id", "==", params.id)
      .limit(1)
      .get();

    if (!respSnap.empty) {
      await db
        .collection("questions")
        .doc(params.id)
        .update({ status: "archived", updated_at: new Date().toISOString() });
      await logAdminAudit({
        adminId: auth.userId,
        action: "question.archive",
        targetType: "question",
        targetId: params.id,
      });
      return { archived: true };
    }

    const batch = db.batch();
    batch.delete(db.collection("questions").doc(params.id));
    const [opts, ans] = await Promise.all([
      db.collection("question_options").where("question_id", "==", params.id).get(),
      db.collection("accepted_answers").where("question_id", "==", params.id).get(),
    ]);
    for (const d of opts.docs) batch.delete(d.ref);
    for (const d of ans.docs) batch.delete(d.ref);
    await batch.commit();

    await logAdminAudit({
      adminId: auth.userId,
      action: "question.delete",
      targetType: "question",
      targetId: params.id,
    });

    return { deleted: true };
  }
);
