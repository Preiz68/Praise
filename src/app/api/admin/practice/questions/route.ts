import { NextResponse } from "next/server";
import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, questionInputSchema } from "@/lib/validation/schemas";

const practiceQuestionSchema = questionInputSchema
  .omit({ questionSetId: true, displayOrder: true })
  .extend({
    practiceQuestionSetId: docIdSchema,
  });

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/practice/questions",
  },
  async ({ request }) => {
    const setId = request.nextUrl.searchParams.get("practiceSetId");
    const db = getAdminDb();

    const snap =
      setId && docIdSchema.safeParse(setId).success
        ? await db
            .collection("practice_questions")
            .where("practice_question_set_id", "==", setId)
            .get()
        : await db.collection("practice_questions").get();

    const questions = mapSnapDocs(snap.docs).sort((a, b) =>
      String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))
    );

    return { questions };
  }
);

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/practice/questions",
    bodySchema: practiceQuestionSchema,
  },
  async ({ auth, body: input }) => {
    if (input.questionType === "mcq") {
      const opts = input.options ?? [];
      if (opts.length < 2) {
        throw Errors.validation("MCQ practice questions require at least 2 options.");
      }
      if (opts.filter((o) => o.isCorrect).length !== 1) {
        throw Errors.validation("MCQ practice questions require exactly 1 correct option.");
      }
    } else if (input.questionType === "short_answer" && !input.shortAnswers) {
      throw Errors.validation("Short-answer practice questions require an expected answer.");
    } else if (input.questionType === "numerical" && !input.numericalAnswer) {
      throw Errors.validation("Numerical practice questions require a numerical answer.");
    }

    const db = getAdminDb();
    const setSnap = await db
      .collection("practice_question_sets")
      .doc(input.practiceQuestionSetId)
      .get();
    if (!setSnap.exists) {
      throw Errors.notFound("Practice question set not found");
    }

    const now = new Date().toISOString();
    const batch = db.batch();

    const pqRef = db.collection("practice_questions").doc();
    const pqData = {
      practice_question_set_id: input.practiceQuestionSetId,
      question_type: input.questionType,
      prompt_markdown: input.promptMarkdown,
      difficulty: input.difficulty,
      status: input.status,
      explanation_private: input.explanationPrivate ?? null,
      created_at: now,
      updated_at: now,
    };
    batch.set(pqRef, pqData);

    if (input.questionType === "mcq" && input.options) {
      for (let i = 0; i < input.options.length; i++) {
        const opt = input.options[i]!;
        const optRef = db.collection("practice_question_options").doc();
        batch.set(optRef, {
          practice_question_id: pqRef.id,
          option_label: opt.label,
          option_text: opt.text,
          display_order: i + 1,
          created_at: now,
        });
        if (opt.isCorrect) {
          batch.set(db.collection("practice_accepted_answers").doc(), {
            practice_question_id: pqRef.id,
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
    } else if (input.questionType === "short_answer" && input.shortAnswers) {
      const allTexts = [input.shortAnswers.expected, ...input.shortAnswers.alternatives];
      for (const txt of allTexts) {
        batch.set(db.collection("practice_accepted_answers").doc(), {
          practice_question_id: pqRef.id,
          correct_option_id: null,
          answer_text: txt,
          case_sensitive: input.shortAnswers.caseSensitive,
          trim_whitespace: input.shortAnswers.trimWhitespace,
          collapse_whitespace: input.shortAnswers.collapseWhitespace,
          numeric_value: null,
          numeric_tolerance: 0,
          tolerance_type: "absolute",
          expected_unit: null,
          unit_required: false,
          created_at: now,
        });
      }
    } else if (input.questionType === "numerical" && input.numericalAnswer) {
      batch.set(db.collection("practice_accepted_answers").doc(), {
        practice_question_id: pqRef.id,
        correct_option_id: null,
        answer_text: null,
        case_sensitive: false,
        trim_whitespace: true,
        collapse_whitespace: true,
        numeric_value: input.numericalAnswer.value,
        numeric_tolerance: input.numericalAnswer.tolerance,
        tolerance_type: input.numericalAnswer.toleranceType,
        expected_unit: input.numericalAnswer.expectedUnit ?? null,
        unit_required: input.numericalAnswer.unitRequired,
        created_at: now,
      });
    }

    if (input.imageIds && input.imageIds.length > 0) {
      for (const imgId of input.imageIds) {
        batch.update(db.collection("question_images").doc(imgId), {
          practice_question_id: pqRef.id,
        });
      }
    }

    await batch.commit();

    await logAdminAudit({
      adminId: auth.userId,
      action: "practice_question.create",
      targetType: "practice_question",
      targetId: pqRef.id,
    });

    return NextResponse.json({ question: { id: pqRef.id, ...pqData } }, { status: 201 });
  }
);
