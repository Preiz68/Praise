import { describe, it, expect } from "vitest";
import {
  normalizeShortAnswer,
  verifySubmittedAnswer,
  type AcceptedAnswerRecord,
} from "@/modules/answer-verification";

const baseRecord = (overrides: Partial<AcceptedAnswerRecord>): AcceptedAnswerRecord => ({
  id: "00000000-0000-0000-0000-000000000001",
  correct_option_id: null,
  answer_text: null,
  case_sensitive: false,
  trim_whitespace: true,
  collapse_whitespace: true,
  numeric_value: null,
  numeric_tolerance: 0,
  tolerance_type: "absolute",
  expected_unit: null,
  unit_required: false,
  ...overrides,
});

describe("Answer Verification Engine", () => {
  it("verifies MCQ answers accurately", () => {
    const accepted = [baseRecord({ correct_option_id: "opt-b" })];
    expect(
      verifySubmittedAnswer({ questionType: "mcq", selectedOptionId: "opt-b" }, accepted)
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "mcq", selectedOptionId: "opt-a" }, accepted)
    ).toBe(false);
  });

  it("normalizes whitespace and case for short-answer questions", () => {
    const accepted = [
      baseRecord({ answer_text: "Newton's Second Law", case_sensitive: false }),
      baseRecord({ answer_text: "F = ma", case_sensitive: false }),
    ];

    expect(
      verifySubmittedAnswer(
        { questionType: "short_answer", textAnswer: "  newton's   second   law  " },
        accepted
      )
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "f = MA" }, accepted)
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "Ohm's Law" }, accepted)
    ).toBe(false);
  });

  it("enforces case sensitivity when configured", () => {
    const accepted = [baseRecord({ answer_text: "NaCl", case_sensitive: true })];
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "NaCl" }, accepted)
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "nacl" }, accepted)
    ).toBe(false);
  });

  it("verifies numerical answers with absolute and percentage tolerances and units", () => {
    const absAccepted = [
      baseRecord({
        numeric_value: 9.81,
        numeric_tolerance: 0.05,
        tolerance_type: "absolute",
        expected_unit: "m/s^2",
        unit_required: true,
      }),
    ];

    expect(
      verifySubmittedAnswer(
        { questionType: "numerical", numericValue: "9.85", unit: " m/s^2 " },
        absAccepted
      )
    ).toBe(true);
    expect(
      verifySubmittedAnswer(
        { questionType: "numerical", numericValue: "9.90", unit: "m/s^2" },
        absAccepted
      )
    ).toBe(false);
    expect(
      verifySubmittedAnswer(
        { questionType: "numerical", numericValue: "9.81", unit: "km/h" },
        absAccepted
      )
    ).toBe(false);

    const pctAccepted = [
      baseRecord({
        numeric_value: 200,
        numeric_tolerance: 5, // 5% = ±10
        tolerance_type: "percentage",
      }),
    ];
    expect(
      verifySubmittedAnswer({ questionType: "numerical", numericValue: "210" }, pctAccepted)
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "numerical", numericValue: "211" }, pctAccepted)
    ).toBe(false);
  });

  it("normalizes unicode strings safely", () => {
    expect(
      normalizeShortAnswer("  café   au   lait ", {
        caseSensitive: false,
        trimWhitespace: true,
        collapseWhitespace: true,
      })
    ).toBe("café au lait");
  });
});
