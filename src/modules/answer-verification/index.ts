import Decimal from "decimal.js";
import type { SubmittedAnswerPayload, ToleranceType } from "@/types/domain";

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

/**
 * Pure server-side answer verification against stored accepted_answers rows.
 * Never exposes answer keys in return value.
 */
export function verifySubmittedAnswer(
  submitted: SubmittedAnswerPayload,
  acceptedRows: readonly AcceptedAnswerRecord[]
): boolean {
  if (acceptedRows.length === 0) {
    return false;
  }

  if (submitted.questionType === "mcq") {
    if (!submitted.selectedOptionId) return false;
    return acceptedRows.some(
      (row) => row.correct_option_id !== null && row.correct_option_id === submitted.selectedOptionId
    );
  }

  if (submitted.questionType === "short_answer") {
    const rawText = submitted.textAnswer ?? "";
    if (!rawText.trim()) return false;

    return acceptedRows.some((row) => {
      if (row.answer_text === null) return false;
      const opts = {
        caseSensitive: row.case_sensitive,
        trimWhitespace: row.trim_whitespace,
        collapseWhitespace: row.collapse_whitespace,
      };
      return normalizeShortAnswer(rawText, opts) === normalizeShortAnswer(row.answer_text, opts);
    });
  }

  if (submitted.questionType === "numerical") {
    if (!submitted.numericValue || submitted.numericValue.trim() === "") return false;

    let actual: Decimal;
    try {
      actual = new Decimal(submitted.numericValue.trim());
    } catch {
      return false;
    }
    if (!actual.isFinite()) return false;

    return acceptedRows.some((row) => {
      if (row.numeric_value === null || row.numeric_value === undefined) return false;

      if (row.unit_required) {
        const expectedUnit = normalizeUnit(row.expected_unit);
        const submittedUnit = normalizeUnit(submitted.unit);
        if (!expectedUnit || submittedUnit !== expectedUnit) {
          return false;
        }
      }

      const expected = new Decimal(row.numeric_value);
      const tolerance = new Decimal(row.numeric_tolerance ?? 0);
      const diff = actual.minus(expected).abs();

      if (row.tolerance_type === "percentage") {
        const allowed = expected.abs().times(tolerance.div(100));
        return diff.lte(allowed);
      }

      return diff.lte(tolerance);
    });
  }

  if (submitted.questionType === "essay") {
    // Long-answer / essay questions MUST NEVER be auto-graded via string comparison.
    return false;
  }

  return false;
}
