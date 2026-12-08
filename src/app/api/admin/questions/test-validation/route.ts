import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import {
  mapAcceptedAnswerDoc,
  validateSubmittedAnswerWithDetails,
} from "@/modules/answer-verification";
import { buildShortAnswerFirestoreRows } from "@/modules/answer-verification/migration";
import { questionInputSchema } from "@/lib/validation/schemas";

const testValidationSchema = z.object({
  questionType: z.enum(["short_answer", "numerical"]),
  sampleAnswer: z.string().max(1000),
  sampleUnit: z.string().max(40).optional(),
  shortAnswers: questionInputSchema.shape.shortAnswers,
  numericalAnswer: questionInputSchema.shape.numericalAnswer,
});

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/questions/test-validation",
    bodySchema: testValidationSchema,
  },
  async ({ body }) => {
    const now = new Date().toISOString();

    if (body.questionType === "short_answer" && body.shortAnswers) {
      const rows = buildShortAnswerFirestoreRows("preview", body.shortAnswers, now).map(
        (row, idx) => mapAcceptedAnswerDoc(`rule-${idx + 1}`, row)
      );
      return validateSubmittedAnswerWithDetails(
        { questionType: "short_answer", textAnswer: body.sampleAnswer },
        rows
      );
    }

    if (body.questionType === "numerical" && body.numericalAnswer) {
      const row = mapAcceptedAnswerDoc("rule-1", {
        numeric_value: body.numericalAnswer.value,
        numeric_tolerance: body.numericalAnswer.tolerance,
        tolerance_type: body.numericalAnswer.toleranceType,
        expected_unit: body.numericalAnswer.expectedUnit ?? null,
        unit_required: body.numericalAnswer.unitRequired,
      });
      return validateSubmittedAnswerWithDetails(
        {
          questionType: "numerical",
          numericValue: body.sampleAnswer,
          unit: body.sampleUnit,
        },
        [row]
      );
    }

    return {
      isCorrect: false,
      matchedRuleId: null,
      matchedExpression: null,
      gradingMethod: "none",
      normalizedStudentInput: body.sampleAnswer,
      originalStudentInput: body.sampleAnswer,
      reason: "Incomplete answer configuration.",
    };
  }
);
