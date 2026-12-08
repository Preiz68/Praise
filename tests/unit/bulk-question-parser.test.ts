import { describe, expect, it } from "vitest";
import { parseBulkQuestions } from "@/modules/question-bank/bulk-parser";
import {
  inferCsvColumnMapping,
  mapCsvRowsToDrafts,
  parseCsvMatrix,
} from "@/modules/question-bank/csv-import";

describe("Deterministic Bulk Question Parser", () => {
  it("detects MCQ questions with A./B./C./D. and A)/B)/C)/D) options and extracts answer keys", () => {
    const input = `
1. What is the SI unit of force?
A. Joule
B. Newton
C. Watt
D. Pascal
ANSWER: B

2) Which of the following is a noble gas?
A) Oxygen
B) Nitrogen
C) Neon
D) Hydrogen
ANSWER: C
`;
    const result = parseBulkQuestions(input);
    expect(result.summary.totalDetected).toBe(2);
    expect(result.summary.mcqCount).toBe(2);
    expect(result.summary.missingAnswerCount).toBe(0);

    const q1 = result.questions[0]!;
    expect(q1.questionNumber).toBe("1");
    expect(q1.questionType).toBe("mcq");
    expect(q1.options).toHaveLength(4);
    expect(q1.options.find((o) => o.isCorrect)?.label).toBe("B");

    const q2 = result.questions[1]!;
    expect(q2.questionNumber).toBe("2");
    expect(q2.options.find((o) => o.isCorrect)?.label).toBe("C");
  });

  it("extracts inline options and various numbering formats (QUESTION 1:, Q2.)", () => {
    const input = `
QUESTION 1: What is 2 + 2?
A. 3   B. 4   C. 5   D. 6
ANS: B

Q2. Select the primary color.
A) Green
B) Blue
C) Purple
D) Orange
KEY: B
`;
    const result = parseBulkQuestions(input);
    expect(result.questions).toHaveLength(2);
    expect(result.questions[0]!.options).toHaveLength(4);
    expect(result.questions[0]!.options[1]!.isCorrect).toBe(true);
    expect(result.questions[1]!.questionNumber).toBe("2");
    expect(result.questions[1]!.options[1]!.isCorrect).toBe(true);
  });

  it("detects short-answer / fill-in-the-blank questions with clear blank markers", () => {
    const input = `
1. The chemical symbol for potassium is ______.
ANSWER: K

2. The chemical symbol for sodium is - - -.
ANSWER: Na

3. Water boils at [ANSWER] degrees Celsius at sea level.
ANSWER: 100
`;
    const result = parseBulkQuestions(input);
    expect(result.summary.totalDetected).toBe(3);
    expect(result.summary.shortAnswerCount).toBe(3);
    expect(result.questions[0]!.shortAnswers.expected).toBe("K");
    expect(result.questions[1]!.shortAnswers.expected).toBe("Na");
    expect(result.questions[2]!.shortAnswers.expected).toBe("100");
  });

  it("detects essay / long-answer questions with marks and marking guide", () => {
    const input = `
TYPE: ESSAY
QUESTION: Explain the process of electrolysis.
MARKS: 10
MARKING_GUIDE:
- Explanation of electrolyte.
- Description of electrode reactions.
- Correct explanation of ion movement.
`;
    const result = parseBulkQuestions(input);
    expect(result.summary.totalDetected).toBe(1);
    expect(result.summary.essayCount).toBe(1);

    const q = result.questions[0]!;
    expect(q.questionType).toBe("essay");
    expect(q.marks).toBe(10);
    expect(q.essayConfig.markingGuide).toContain("Explanation of electrolyte.");
    expect(q.essayConfig.requiresManualGrading).toBe(true);
  });

  it("parses mixed-format collections independently in a single paste", () => {
    const input = `
1. What is the SI unit of force?
A. Joule
B. Newton
C. Watt
D. Pascal
ANSWER: B

2. The acceleration due to gravity is approximately ______ m/s^2.
ANSWER: 9.8

TYPE: ESSAY
QUESTION: Explain three differences between ionic and covalent bonding.
MARKS: 6
MARKING_GUIDE:
- Electron transfer vs sharing
- Conductivity
`;
    const result = parseBulkQuestions(input);
    expect(result.summary.totalDetected).toBe(3);
    expect(result.summary.mcqCount).toBe(1);
    expect(result.summary.shortAnswerCount).toBe(1);
    expect(result.summary.essayCount).toBe(1);
  });

  it("enforces ambiguity rule: does NOT treat normal hyphens or math minus signs as blanks and flags uncertain questions for review", () => {
    const input = `
1. Describe the half-life decay of carbon-14 in 5 - 3 steps.
`;
    const result = parseBulkQuestions(input);
    expect(result.summary.totalDetected).toBe(1);
    const q = result.questions[0]!;
    expect(q.needsReview).toBe(true);
    expect(q.status).toBe("needs_review");
    expect(q.missingAnswerKey).toBe(true);
    expect(q.reviewReasons.length).toBeGreaterThan(0);
  });

  it("detects duplicates both within a batch and against existing questions", () => {
    const input = `
1. What is the SI unit of force?
A. Joule
B. Newton
C. Watt
D. Pascal
ANSWER: B

2. What is the SI unit of force?
A. Joule
B. Newton
C. Watt
D. Pascal
ANSWER: B

3. What is the boiling point of water?
A. 50 C
B. 100 C
ANSWER: B
`;
    const result = parseBulkQuestions(input, {
      existingPrompts: ["What is the boiling point of water?"],
    });
    expect(result.summary.duplicateCount).toBe(2);
    expect(result.questions[1]!.isDuplicate).toBe(true);
    expect(result.questions[1]!.duplicateOfIndex).toBe(0);
    expect(result.questions[2]!.isDuplicate).toBe(true);
  });

  it("flags invalid / malformed questions without silently discarding them", () => {
    const input = `
1. Incomplete MCQ with only one option?
A. Only option
ANSWER: Z

2.
`;
    const result = parseBulkQuestions(input);
    expect(result.summary.totalDetected).toBe(2);
    expect(result.summary.errorCount).toBeGreaterThanOrEqual(1);
    expect(result.questions[0]!.parseErrors.length).toBeGreaterThan(0);
  });

  it("handles realistic large batches of 100 and 150 mixed questions efficiently", () => {
    const generateBatch = (count: number) => {
      const blocks: string[] = [];
      for (let i = 1; i <= count; i++) {
        if (i % 5 === 0) {
          blocks.push(
            `${i}. The atomic number of element ${i} placeholder is ______.\nANSWER: ${i}`
          );
        } else {
          blocks.push(
            `${i}. Sample physics question number ${i} about velocity?\nA. Option A${i}\nB. Option B${i}\nC. Option C${i}\nD. Option D${i}\nANSWER: B`
          );
        }
      }
      return blocks.join("\n\n");
    };

    const batch100 = parseBulkQuestions(generateBatch(100));
    expect(batch100.summary.totalDetected).toBe(100);
    expect(batch100.summary.mcqCount).toBe(80);
    expect(batch100.summary.shortAnswerCount).toBe(20);
    expect(batch100.summary.errorCount).toBe(0);

    const start = performance.now();
    const batch150 = parseBulkQuestions(generateBatch(150));
    const elapsedMs = performance.now() - start;

    expect(batch150.summary.totalDetected).toBe(150);
    expect(batch150.summary.mcqCount).toBe(120);
    expect(batch150.summary.shortAnswerCount).toBe(30);
    expect(batch150.summary.errorCount).toBe(0);
    expect(elapsedMs).toBeLessThan(1500);
  });

  it("parses CSV spreadsheets with inferred column mapping", () => {
    const csv = `question,type,option_a,option_b,option_c,option_d,answer,marks,difficulty
"What is 2+2?",mcq,"3","4","5","6","B",2,easy
"Define osmosis.",essay,,,,,"Movement of water across a semipermeable membrane",5,medium`;
    const { headers, rows } = parseCsvMatrix(csv);
    const mapping = inferCsvColumnMapping(headers);
    const drafts = mapCsvRowsToDrafts(headers, rows, mapping, {
      defaultMarks: 1,
      defaultDifficulty: "medium",
      defaultStatus: "draft",
    });

    expect(drafts).toHaveLength(2);
    expect(drafts[0]!.questionType).toBe("mcq");
    expect(drafts[0]!.options.find((o) => o.isCorrect)?.label).toBe("B");
    expect(drafts[0]!.marks).toBe(2);
    expect(drafts[1]!.questionType).toBe("essay");
    expect(drafts[1]!.marks).toBe(5);
  });
});
