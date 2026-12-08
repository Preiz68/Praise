import { describe, expect, it } from "vitest";
import { areExpressionsEquivalent } from "@/lib/math/engine/equivalence";
import {
  mapAcceptedAnswerDoc,
  validateSubmittedAnswerWithDetails,
  verifySubmittedAnswer,
} from "@/modules/answer-verification";
import { buildShortAnswerFirestoreRows } from "@/modules/answer-verification/migration";
import { formatStudentInputForPreview } from "@/components/math/StudentMathInput";

describe("Intelligent Mathematical Answer Validation & Equivalence Engine", () => {
  it("passes every required equivalence test case from Specification Section 12", () => {
    const cases: Array<{
      expected: string;
      student: string;
      mode: "numeric" | "symbolic";
      shouldMatch: boolean;
    }> = [
      { expected: "1/2", student: "0.5", mode: "numeric", shouldMatch: true },
      { expected: "1/2", student: "2^-1", mode: "numeric", shouldMatch: true },
      { expected: "1/2", student: "50%", mode: "numeric", shouldMatch: true },
      { expected: "3/4", student: "6/8", mode: "numeric", shouldMatch: true },
      { expected: "0.25", student: "1/4", mode: "numeric", shouldMatch: true },
      { expected: "1/8", student: "2^-3", mode: "numeric", shouldMatch: true },
      { expected: "sqrt(25)", student: "5", mode: "numeric", shouldMatch: true },
      { expected: "sqrt(2)", student: "2^(1/2)", mode: "numeric", shouldMatch: true },
      { expected: "(x+1)^2", student: "x^2+2*x+1", mode: "symbolic", shouldMatch: true },
      { expected: "1/2", student: "0.6", mode: "numeric", shouldMatch: false },
      { expected: "2^-1", student: "2^1", mode: "numeric", shouldMatch: false },
      { expected: "sqrt(25)", student: "-5", mode: "numeric", shouldMatch: false },
      { expected: "1/2", student: "1/3", mode: "numeric", shouldMatch: false },
    ];

    for (const tc of cases) {
      const res = areExpressionsEquivalent(tc.student, tc.expected, { mode: tc.mode });
      expect(res.equivalent, `${tc.expected} vs ${tc.student}`).toBe(tc.shouldMatch);
    }
  });

  it("handles negative exponents, nested fractions, **, brackets, whitespace, and percentages", () => {
    expect(areExpressionsEquivalent("2**(-1)", "1/2", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("2 ^ -1", "0.50", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("1 / (2^3)", "0.125", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("(1/2)/(3/4)", "2/3", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("\\frac{3}{4}", "75%", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("log(100)", "2", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("\\log_2 8", "3", { mode: "numeric" }).equivalent).toBe(true);
    expect(areExpressionsEquivalent("\\sqrt[3]{27}", "3", { mode: "numeric" }).equivalent).toBe(true);
  });

  it("supports exact symbolic algebra equivalence without relying on random floats", () => {
    expect(
      areExpressionsEquivalent("(x+1)(x-1)", "x^2 - 1", { mode: "symbolic" }).equivalent
    ).toBe(true);
    expect(
      areExpressionsEquivalent("2(x+3) + 4x", "6x + 6", { mode: "symbolic" }).equivalent
    ).toBe(true);
    expect(
      areExpressionsEquivalent("(a+b)^2", "a^2 + 2*a*b + b^2", { mode: "symbolic" }).equivalent
    ).toBe(true);
    expect(
      areExpressionsEquivalent("x^2 + 1", "(x+1)^2", { mode: "symbolic" }).equivalent
    ).toBe(false);
    // Variable mismatch rejected
    expect(
      areExpressionsEquivalent("y^2 + 2y + 1", "(x+1)^2", { mode: "symbolic" }).equivalent
    ).toBe(false);
  });

  it("supports multiple accepted answers, explicit numerical tolerance, and SI unit conversions", () => {
    const now = new Date().toISOString();
    const rows = buildShortAnswerFirestoreRows(
      "q-1",
      {
        acceptedAnswers: [
          { expression: "9.81", format: "plain", equivalenceMode: "numeric", tolerance: 0.02, toleranceType: "absolute" },
          { expression: "981/100", format: "plain", equivalenceMode: "numeric", tolerance: 0, toleranceType: "absolute" },
        ],
        requiredUnit: "m/s^2",
        allowMissingUnit: false,
      },
      now
    ).map((r, i) => mapAcceptedAnswerDoc(`r-${i}`, r));

    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "9.8 m/s^2" }, rows)
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "9.8" }, rows)
    ).toBe(false); // missing required unit rejected
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "9.5 m/s^2" }, rows)
    ).toBe(false); // outside tolerance

    // SI unit conversion: 5 m vs 500 cm
    const lengthRows = buildShortAnswerFirestoreRows(
      "q-len",
      {
        acceptedAnswers: [
          { expression: "5", format: "plain", equivalenceMode: "numeric", tolerance: 0, toleranceType: "absolute" },
        ],
        requiredUnit: "m",
        allowMissingUnit: false,
      },
      now
    ).map((r, i) => mapAcceptedAnswerDoc(`len-${i}`, r));

    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "500 cm" }, lengthRows)
    ).toBe(true);
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "500 kg" }, lengthRows)
    ).toBe(false);
  });

  it("safely rejects malformed expressions, division by zero, unsupported functions, and extreme nesting/length", () => {
    const rows = [
      mapAcceptedAnswerDoc("r-1", {
        answer_text: "5",
        equivalence_mode: "numeric",
      }),
    ];

    const badInputs = [
      "1/0",
      "sqrt(-4)",
      "log(0)",
      "((1+2)",
      "foo(5)",
      "9^9^9",
      "process.exit(1)",
      "(".repeat(40) + "1" + ")".repeat(40),
      "1+".repeat(300) + "1",
    ];

    for (const bad of badInputs) {
      const detail = validateSubmittedAnswerWithDetails(
        { questionType: "short_answer", textAnswer: bad },
        rows
      );
      expect(detail.isCorrect, `Input "${bad}" must be safely rejected`).toBe(false);
    }
  });

  it("preserves backward compatibility for legacy single-answer exact rows", () => {
    const legacyRow = mapAcceptedAnswerDoc("legacy-1", {
      answer_text: "Photosynthesis",
      case_sensitive: false,
      trim_whitespace: true,
      collapse_whitespace: true,
    });
    expect(legacyRow.equivalence_mode).toBe("exact");
    expect(
      verifySubmittedAnswer({ questionType: "short_answer", textAnswer: "  photosynthesis " }, [legacyRow])
    ).toBe(true);
  });

  it("formats student keyboard math cleanly for KaTeX preview without mutating raw input", () => {
    expect(formatStudentInputForPreview("2^-1")).toBe("$2^{-1}$");
    expect(formatStudentInputForPreview("sqrt(25)")).toBe("$\\sqrt{25}$");
    expect(formatStudentInputForPreview("1/2")).toBe("$\\frac{1}{2}$");
  });
});
