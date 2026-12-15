import { Decimal } from "decimal.js";
import { areExpressionsEquivalent } from "../utils/math/equivalence.js";
import {
  computeUnitConversionRatio,
  normalizeMathExpressionInput,
  splitExpressionAndUnit,
} from "../utils/math/normalizer.js";
import type {
  AnswerFormat,
  AnswerValidationDetail,
  EquivalenceMode,
} from "../utils/math/types.js";
import type { SubmittedAnswerPayload, ToleranceType } from "../types/domain.js";

export interface AcceptedAnswerRecord {
  id: string;
  correct_option_id: string | null;
  answer_text: string | null;
  case_sensitive: boolean;
  trim_whitespace: boolean;
  collapse_whitespace: boolean;
  numeric_value: string | number | null;
  numeric_tolerance: string | number | null;
  tolerance_type: ToleranceType;
  expected_unit: string | null;
  unit_required: boolean;
  format?: AnswerFormat;
  equivalence_mode?: EquivalenceMode;
  allow_equivalent_forms?: boolean;
  allow_missing_unit?: boolean;
}

export function normalizeShortAnswer(
  raw: string,
  options: {
    caseSensitive: boolean;
    trimWhitespace: boolean;
    collapseWhitespace: boolean;
  }
): string {
  let value = raw.normalize("NFC");
  if (options.trimWhitespace) {
    value = value.trim();
  }
  if (options.collapseWhitespace) {
    value = value.replace(/\s+/g, " ");
  }
  if (!options.caseSensitive) {
    value = value.toLowerCase();
  }
  return value;
}

function normalizeUnit(raw: string | null | undefined): string {
  return (raw ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function mapAcceptedAnswerDoc(
  id: string,
  data: Record<string, unknown>
): AcceptedAnswerRecord {
  return {
    id,
    correct_option_id: (data.correct_option_id as string | null) ?? null,
    answer_text: (data.answer_text as string | null) ?? null,
    case_sensitive: Boolean(data.case_sensitive),
    trim_whitespace: data.trim_whitespace !== false,
    collapse_whitespace: data.collapse_whitespace !== false,
    numeric_value: (data.numeric_value as number | string | null) ?? null,
    numeric_tolerance: (data.numeric_tolerance as number | string | null) ?? 0,
    tolerance_type: (data.tolerance_type as ToleranceType) ?? "absolute",
    expected_unit: (data.expected_unit as string | null) ?? null,
    unit_required: Boolean(data.unit_required),
    format: (data.format as AnswerFormat | undefined) ?? "plain",
    equivalence_mode: (data.equivalence_mode as EquivalenceMode | undefined) ?? "exact",
    allow_equivalent_forms: Boolean(data.allow_equivalent_forms),
    allow_missing_unit: Boolean(data.allow_missing_unit),
  };
}

/**
 * Validates a submitted answer against private accepted_answers rules and returns
 * detailed audit metadata (for server storage & admin testing ONLY; never expose rules to students).
 */
export function validateSubmittedAnswerWithDetails(
  submitted: SubmittedAnswerPayload,
  acceptedRows: readonly AcceptedAnswerRecord[]
): AnswerValidationDetail {
  if (acceptedRows.length === 0) {
    return {
      isCorrect: false,
      matchedRuleId: null,
      matchedExpression: null,
      gradingMethod: "none",
      normalizedStudentInput: "",
      originalStudentInput: "",
      reason: "No accepted answers configured",
    };
  }

  if (submitted.questionType === "mcq") {
    const sel = submitted.selectedOptionId ?? "";
    const matched = acceptedRows.find(
      (row) => row.correct_option_id !== null && row.correct_option_id === sel
    );
    return {
      isCorrect: Boolean(matched),
      matchedRuleId: matched?.id ?? null,
      matchedExpression: matched?.correct_option_id ?? null,
      gradingMethod: "mcq",
      normalizedStudentInput: sel,
      originalStudentInput: sel,
      reason: matched ? "Selected option matches answer key" : "Selected option incorrect",
    };
  }

  if (submitted.questionType === "multiple_select") {
    const expectedIds = Array.from(
      new Set(
        acceptedRows
          .map((r) => r.correct_option_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      )
    ).sort();
    const selectedIds = Array.from(
      new Set(
        (submitted.selectedOptionIds ?? []).filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      )
    ).sort();

    const isCorrect =
      expectedIds.length > 0 &&
      selectedIds.length === expectedIds.length &&
      expectedIds.every((id, idx) => id === selectedIds[idx]);

    return {
      isCorrect,
      matchedRuleId: isCorrect ? (acceptedRows[0]?.id ?? null) : null,
      matchedExpression: expectedIds.join(","),
      gradingMethod: "multiple_select",
      normalizedStudentInput: selectedIds.join(","),
      originalStudentInput: selectedIds.join(","),
      reason: isCorrect
        ? "Selected options match all required answer keys"
        : "Selected options do not match all required answer keys",
    };
  }

  if (submitted.questionType === "short_answer") {
    const rawText = submitted.textAnswer ?? "";
    if (!rawText.trim()) {
      return {
        isCorrect: false,
        matchedRuleId: null,
        matchedExpression: null,
        gradingMethod: "exact",
        normalizedStudentInput: "",
        originalStudentInput: rawText,
        reason: "Empty answer",
      };
    }

    let safeNorm = rawText.trim();
    try {
      safeNorm = normalizeMathExpressionInput(rawText) || rawText.trim();
    } catch {
      safeNorm = rawText.trim();
    }

    for (const row of acceptedRows) {
      if (row.answer_text === null) continue;

      const mode: EquivalenceMode =
        row.equivalence_mode ?? (row.allow_equivalent_forms ? "symbolic" : "exact");

      if (mode === "exact") {
        const opts = {
          caseSensitive: row.case_sensitive,
          trimWhitespace: row.trim_whitespace,
          collapseWhitespace: row.collapse_whitespace,
        };
        const normSubmitted = normalizeShortAnswer(rawText, opts);
        const normExpected = normalizeShortAnswer(row.answer_text, opts);
        if (normSubmitted === normExpected) {
          return {
            isCorrect: true,
            matchedRuleId: row.id,
            matchedExpression: row.answer_text,
            gradingMethod: "exact",
            normalizedStudentInput: normSubmitted,
            originalStudentInput: rawText,
            reason: "Exact normalized text match",
          };
        }
        continue;
      }

      // Numeric or Symbolic equivalence checking (with optional unit conversion & verification)
      let studentExpr = rawText;
      let expectedExpr = row.answer_text;
      let unitFactor = 1;

      if (row.unit_required && row.expected_unit) {
        const stuSplit = splitExpressionAndUnit(rawText);
        const expSplit = splitExpressionAndUnit(row.answer_text);
        const expectedUnit = expSplit.unitPart ?? row.expected_unit;

        if (!stuSplit.unitPart) {
          if (!row.allow_missing_unit) {
            continue;
          }
          studentExpr = stuSplit.expressionPart;
          expectedExpr = expSplit.expressionPart;
        } else {
          const ratio = computeUnitConversionRatio(stuSplit.unitPart, expectedUnit);
          if (ratio === null) {
            continue;
          }
          unitFactor = ratio;
          studentExpr = stuSplit.expressionPart;
          expectedExpr = expSplit.expressionPart;
        }
      }

      const eqCheck = areExpressionsEquivalent(studentExpr, expectedExpr, {
        mode,
        tolerance: Number(row.numeric_tolerance ?? 0),
        toleranceType: row.tolerance_type ?? "absolute",
        unitConversionFactor: unitFactor,
      });

      if (eqCheck.equivalent) {
        return {
          isCorrect: true,
          matchedRuleId: row.id,
          matchedExpression: row.answer_text,
          gradingMethod: mode,
          normalizedStudentInput: eqCheck.normalizedStudent,
          originalStudentInput: rawText,
          reason: eqCheck.reason,
        };
      }
    }

    return {
      isCorrect: false,
      matchedRuleId: null,
      matchedExpression: null,
      gradingMethod: acceptedRows[0]?.equivalence_mode ?? "exact",
      normalizedStudentInput: safeNorm,
      originalStudentInput: rawText,
      reason: "Did not match any accepted answer",
    };
  }

  if (submitted.questionType === "numerical") {
    const rawNum = submitted.numericValue ?? "";
    if (!rawNum.trim()) {
      return {
        isCorrect: false,
        matchedRuleId: null,
        matchedExpression: null,
        gradingMethod: "numerical",
        normalizedStudentInput: "",
        originalStudentInput: rawNum,
        reason: "Empty numerical value",
      };
    }

    let actual: Decimal;
    try {
      actual = new Decimal(rawNum.trim());
    } catch {
      return {
        isCorrect: false,
        matchedRuleId: null,
        matchedExpression: null,
        gradingMethod: "numerical",
        normalizedStudentInput: rawNum.trim(),
        originalStudentInput: rawNum,
        reason: "Invalid numerical value",
      };
    }
    if (!actual.isFinite()) {
      return {
        isCorrect: false,
        matchedRuleId: null,
        matchedExpression: null,
        gradingMethod: "numerical",
        normalizedStudentInput: rawNum.trim(),
        originalStudentInput: rawNum,
        reason: "Non-finite numerical value",
      };
    }

    for (const row of acceptedRows) {
      if (row.numeric_value === null || row.numeric_value === undefined) continue;

      let unitFactor = 1;
      if (row.unit_required) {
        const expectedUnit = normalizeUnit(row.expected_unit);
        const submittedUnit = normalizeUnit(submitted.unit);
        if (!expectedUnit) continue;
        if (!submittedUnit) {
          if (!row.allow_missing_unit) continue;
        } else {
          const ratio = computeUnitConversionRatio(submittedUnit, expectedUnit);
          if (ratio === null) continue;
          unitFactor = ratio;
        }
      }

      const scaledActual = actual.times(unitFactor);
      const expected = new Decimal(row.numeric_value);
      const tolerance = new Decimal(row.numeric_tolerance ?? 0);
      const diff = scaledActual.minus(expected).abs();

      const matched =
        row.tolerance_type === "percentage"
          ? diff.lte(expected.abs().times(tolerance.div(100)))
          : diff.lte(tolerance);

      if (matched) {
        return {
          isCorrect: true,
          matchedRuleId: row.id,
          matchedExpression: String(row.numeric_value),
          gradingMethod: "numerical",
          normalizedStudentInput: scaledActual.toString(),
          originalStudentInput: submitted.unit ? `${rawNum} ${submitted.unit}` : rawNum,
          reason: "Within numerical tolerance",
        };
      }
    }

    return {
      isCorrect: false,
      matchedRuleId: null,
      matchedExpression: null,
      gradingMethod: "numerical",
      normalizedStudentInput: actual.toString(),
      originalStudentInput: rawNum,
      reason: "Outside numerical tolerance",
    };
  }

  return {
    isCorrect: false,
    matchedRuleId: null,
    matchedExpression: null,
    gradingMethod: "none",
    normalizedStudentInput: "",
    originalStudentInput: submitted.essayText ?? "",
    reason: "Manual grading required",
  };
}

/**
 * Pure server-side answer verification against stored accepted_answers rows.
 * Never exposes answer keys in return value.
 */
export function verifySubmittedAnswer(
  submitted: SubmittedAnswerPayload,
  acceptedRows: readonly AcceptedAnswerRecord[]
): boolean {
  return validateSubmittedAnswerWithDetails(submitted, acceptedRows).isCorrect;
}
