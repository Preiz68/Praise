import { describe, expect, it } from "vitest";
import {
  parseMathSegments,
  renderMathToSafeHtmlSegments,
  validateMathExpressions,
} from "@/lib/math/latex";
import { insertLatexSnippet, EQUATION_CATEGORIES } from "@/components/math/EquationEditor";
import { parseBulkQuestions } from "@/modules/question-bank/bulk-parser";
import { verifySubmittedAnswer } from "@/modules/answer-verification";

describe("Deterministic Mathematical Notation & KaTeX Rendering", () => {
  it("parses and renders all required bare LaTeX & deterministic math expressions", () => {
    const expressions = [
      "2^3",
      "3^{x+1}",
      "x^2+5x+6",
      "\\frac{a+b}{c}",
      "\\sqrt{x}",
      "\\log_2 8",
      "\\sqrt[3]{27}",
      "\\sum_{i=1}^{n} i^2",
      "\\int_{0}^{1} x^2\\,dx",
      "\\alpha + \\beta \\leq \\gamma",
      "2H_2 + O_2 \\rightarrow 2H_2O",
    ];

    for (const expr of expressions) {
      const segments = parseMathSegments(`Evaluate ${expr} carefully.`);
      expect(segments.some((s) => s.type === "inline" && s.content === expr)).toBe(true);

      const rendered = renderMathToSafeHtmlSegments(expr);
      expect(rendered).toHaveLength(1);
      expect(rendered[0]?.type).toBe("math");
      if (rendered[0]?.type === "math") {
        expect(rendered[0].error).toBe(false);
        expect(rendered[0].html).toContain("katex");
      }
    }
  });

  it("supports explicit inline ($...$, \\(...\\)) and display ($$...$$, \\[...\\]) delimiters", () => {
    const input = String.raw`Inline $x^2 + 1$ and \(2^3\) plus block $$\frac{a+b}{c}$$ and \[\sqrt[3]{27}\]`;
    const segs = parseMathSegments(input);
    const mathSegs = segs.filter((s) => s.type !== "text");
    expect(mathSegs).toEqual([
      { type: "inline", content: "x^2 + 1" },
      { type: "inline", content: "2^3" },
      { type: "block", content: "\\frac{a+b}{c}" },
      { type: "block", content: "\\sqrt[3]{27}" },
    ]);
  });

  it("does not misclassify ordinary snake_case words or URLs as math", () => {
    const input = "Check https://praevail.app/short_answer and snake_case_label in text.";
    const segs = parseMathSegments(input);
    expect(segs).toEqual([{ type: "text", content: input }]);
  });

  it("enforces KaTeX security (trust: false) and never produces executable HTML", () => {
    const malicious = String.raw`$\href{javascript:alert(1)}{click}$ and <script>alert(1)</script>`;
    const rendered = renderMathToSafeHtmlSegments(malicious);
    const mathHtml = rendered
      .filter((r): r is Extract<typeof r, { type: "math" }> => r.type === "math")
      .map((r) => r.html)
      .join("");
    expect(mathHtml).not.toContain("<a ");
    expect(mathHtml).not.toContain("href=");
    expect(mathHtml).not.toContain("<script>");
  });

  it("detects malformed mathematical expressions without altering source notation", () => {
    expect(validateMathExpressions(String.raw`\frac{a+b}{c`).valid).toBe(false);
    expect(validateMathExpressions("3^{x+1").valid).toBe(false);
    expect(validateMathExpressions("Solve $x^2 + 5").valid).toBe(false);
    expect(validateMathExpressions(String.raw`\[x + 1`).valid).toBe(false);
    expect(validateMathExpressions(String.raw`Evaluate \frac{a+b}{c} and 2^3`).valid).toBe(true);
  });
});

describe("Equation Editor Snippet Insertion", () => {
  it("inserts fraction, superscript, and square root snippets with $...$ wrapping when needed", () => {
    const frac = EQUATION_CATEGORIES[0]!.snippets.find((s) => s.id === "frac")!;
    const res1 = insertLatexSnippet("Solve ", 6, 6, frac);
    expect(res1.nextValue).toBe(String.raw`Solve $\frac{a}{b}$`);

    // Attaching superscript directly to a base token like "2"
    const sup = EQUATION_CATEGORIES[0]!.snippets.find((s) => s.id === "sup")!;
    const res2 = insertLatexSnippet("2", 1, 1, sup);
    expect(res2.nextValue).toBe("2^{2}");

    // Inside existing $...$ delimiters, does not double-wrap
    const sqrt = EQUATION_CATEGORIES[0]!.snippets.find((s) => s.id === "sqrt")!;
    const res3 = insertLatexSnippet("$x + $", 5, 5, sqrt);
    expect(res3.nextValue).toBe(String.raw`$x + \sqrt{x}$`);
  });
});

describe("Bulk Importer Mathematical Preservation & Malformed Flagging", () => {
  it("preserves LaTeX syntax verbatim across MCQ, short answer, numerical, and essay imports", () => {
    const raw = [
      "DIFFICULTY: EASY",
      "1. Simplify \\frac{a+b}{c} when a=2^3 and b=\\sqrt[3]{27}.",
      "A) \\frac{11}{c}",
      "B) 3^{x+1}",
      "C) x^2+5x+6",
      "D) \\log_2 8",
      "ANSWER: A",
      "",
      "2. TYPE: SHORT_ANSWER",
      "Solve $|x| = 5$ for $x$ (positive or negative).",
      "ANSWER: $x = 5$ | $x = -5$",
      "",
      "3. TYPE: NUMERICAL",
      "Compute $2^3 + \\log_2 8$.",
      "ANSWER: 11",
      "",
      "4. TYPE: ESSAY",
      "Derive the quadratic formula for $ax^2 + bx + c = 0$.",
      "MARKING_GUIDE: Complete the square to obtain $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$.",
    ].join("\n");

    const parsed = parseBulkQuestions(raw);
    expect(parsed.questions).toHaveLength(4);

    const [q1, q2, q3, q4] = parsed.questions;
    expect(q1?.promptMarkdown).toContain(String.raw`\frac{a+b}{c}`);
    expect(q1?.promptMarkdown).toContain("2^3");
    expect(q1?.promptMarkdown).toContain(String.raw`\sqrt[3]{27}`);
    expect(q1?.options[1]?.text).toBe("3^{x+1}");
    expect(q1?.needsReview).toBe(false);

    // Must NOT split inside $|x| = 5$
    expect(q2?.shortAnswers.expected).toBe("$x = 5$");
    expect(q2?.shortAnswers.alternatives).toEqual(["$x = -5$"]);

    expect(q3?.questionType).toBe("numerical");
    expect(q3?.numericalAnswer.value).toBe("11");

    expect(q4?.questionType).toBe("essay");
    expect(q4?.essayConfig.markingGuide).toContain(String.raw`\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`);
  });

  it("flags malformed mathematical expressions during bulk import without silently altering source", () => {
    const raw = [
      "1. Simplify \\frac{a+b}{c and 3^{x+1.",
      "A) 1",
      "B) 2",
      "ANSWER: A",
    ].join("\n");

    const parsed = parseBulkQuestions(raw);
    expect(parsed.questions).toHaveLength(1);
    const q = parsed.questions[0]!;
    // Source preserved verbatim
    expect(q.promptMarkdown).toContain(String.raw`\frac{a+b}{c and 3^{x+1.`);
    expect(q.needsReview).toBe(true);
    expect(q.status).toBe("needs_review");
    expect(q.reviewReasons.some((r) => r.includes("Malformed math"))).toBe(true);
  });

  it("keeps numerical tolerance grading decoupled from mathematical prompt rendering", () => {
    const ok = verifySubmittedAnswer(
      { questionType: "numerical", numericValue: "10.995" },
      [
        {
          id: "ans-1",
          correct_option_id: null,
          answer_text: null,
          case_sensitive: false,
          trim_whitespace: true,
          collapse_whitespace: true,
          numeric_value: 11,
          numeric_tolerance: 0.01,
          tolerance_type: "absolute",
          expected_unit: null,
          unit_required: false,
        },
      ]
    );
    expect(ok).toBe(true);
  });
});
