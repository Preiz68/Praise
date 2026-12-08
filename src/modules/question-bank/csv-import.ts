import {
  collectDraftMathReviewReasons,
  type ParsedQuestionDraft,
} from "@/modules/question-bank/bulk-parser";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  normalizeDifficultyValue,
  resolveQuestionTiming,
  type DifficultyTimingsMap,
} from "@/lib/timing/difficulty";
import type { QuestionDifficulty, QuestionType } from "@/types/domain";

export interface CsvColumnMapping {
  questionType?: string;
  prompt: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  optionE?: string;
  correctAnswer?: string;
  alternatives?: string;
  marks?: string;
  difficulty?: string;
  markingGuide?: string;
  explanation?: string;
}

/**
 * RFC 4180-compatible CSV parser for spreadsheet question imports.
 */
export function parseCsvMatrix(csvText: string): { headers: string[]; rows: string[][] } {
  const input = csvText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  if (rows.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = rows[0]!;
  return { headers, rows: rows.slice(1) };
}

export function inferCsvColumnMapping(headers: string[]): CsvColumnMapping {
  const findHeader = (candidates: string[]) =>
    headers.find((h) => candidates.some((c) => h.toLowerCase().includes(c))) ?? "";

  return {
    questionType: findHeader(["type", "question_type"]),
    prompt: findHeader(["question", "prompt", "text", "stem"]) || headers[0] || "",
    optionA: findHeader(["option_a", "option a", "opt_a", "a)"]),
    optionB: findHeader(["option_b", "option b", "opt_b", "b)"]),
    optionC: findHeader(["option_c", "option c", "opt_c", "c)"]),
    optionD: findHeader(["option_d", "option d", "opt_d", "d)"]),
    optionE: findHeader(["option_e", "option e", "opt_e", "e)"]),
    correctAnswer: findHeader(["answer", "correct", "key"]),
    alternatives: findHeader(["alternative", "aliases"]),
    marks: findHeader(["marks", "points", "score"]),
    difficulty: findHeader(["difficulty", "level"]),
    markingGuide: findHeader(["marking_guide", "guide", "rubric"]),
    explanation: findHeader(["explanation", "notes"]),
  };
}

export function mapCsvRowsToDrafts(
  headers: string[],
  rows: string[][],
  mapping: CsvColumnMapping,
  defaults: {
    defaultMarks: number;
    defaultDifficulty: QuestionDifficulty;
    defaultStatus: "draft" | "needs_review" | "published";
    applyDefaultDifficultyWhenMissing?: boolean;
    difficultyTimings?: DifficultyTimingsMap;
  }
): ParsedQuestionDraft[] {
  const idxMap = new Map<string, number>();
  headers.forEach((h, i) => idxMap.set(h, i));

  const getCell = (r: string[], colName?: string): string => {
    if (!colName) return "";
    const idx = idxMap.get(colName);
    return idx !== undefined ? (r[idx] ?? "").trim() : "";
  };

  return rows.map((r, rowIndex) => {
    const promptMarkdown = getCell(r, mapping.prompt);
    const rawType = getCell(r, mapping.questionType).toLowerCase();
    const optTexts = [
      { label: "A", text: getCell(r, mapping.optionA) },
      { label: "B", text: getCell(r, mapping.optionB) },
      { label: "C", text: getCell(r, mapping.optionC) },
      { label: "D", text: getCell(r, mapping.optionD) },
      { label: "E", text: getCell(r, mapping.optionE) },
    ].filter((o) => o.text.length > 0);

    const answerRaw = getCell(r, mapping.correctAnswer);
    const alternativesRaw = getCell(r, mapping.alternatives);
    const marksRaw = Number(getCell(r, mapping.marks));
    const diffRaw = getCell(r, mapping.difficulty).toLowerCase();
    const markingGuide = getCell(r, mapping.markingGuide);
    const explanationPrivate = getCell(r, mapping.explanation);

    let questionType: QuestionType = "short_answer";
    if (rawType.includes("essay") || rawType.includes("long")) {
      questionType = "essay";
    } else if (rawType.includes("num")) {
      questionType = "numerical";
    } else if (rawType.includes("mcq") || rawType.includes("choice") || optTexts.length >= 2) {
      questionType = "mcq";
    }

    const normalizedCsvDiff = normalizeDifficultyValue(diffRaw);
    const missingDifficulty = !normalizedCsvDiff && !defaults.applyDefaultDifficultyWhenMissing;
    const difficulty: QuestionDifficulty = normalizedCsvDiff ?? defaults.defaultDifficulty;
    const difficultySource: ParsedQuestionDraft["difficultySource"] = normalizedCsvDiff
      ? "explicit"
      : defaults.applyDefaultDifficultyWhenMissing
        ? "default_fallback"
        : "missing";
    const marks = Number.isFinite(marksRaw) && marksRaw > 0 ? marksRaw : defaults.defaultMarks;

    const reviewReasons: string[] = [];
    const parseErrors: string[] = [];
    let missingAnswerKey = false;

    const options = optTexts.map((o) => ({
      label: o.label,
      text: o.text,
      isCorrect:
        o.label.toUpperCase() === answerRaw.toUpperCase() ||
        o.text.toLowerCase() === answerRaw.toLowerCase(),
    }));

    if (questionType === "mcq") {
      if (options.length < 2) {
        parseErrors.push("MCQ row has fewer than 2 options.");
      }
      if (options.filter((o) => o.isCorrect).length !== 1) {
        missingAnswerKey = true;
        reviewReasons.push("MCQ row missing valid correct option.");
      }
    } else if (questionType === "short_answer" && !answerRaw) {
      missingAnswerKey = true;
      reviewReasons.push("Short-answer row missing answer.");
    } else if (questionType === "numerical" && (!answerRaw || !Number.isFinite(Number(answerRaw)))) {
      missingAnswerKey = true;
      reviewReasons.push("Numerical row missing valid number.");
    }

    if (promptMarkdown.length < 3) {
      parseErrors.push("Question prompt is empty or too short.");
    }
    if (missingDifficulty) {
      reviewReasons.push("Missing difficulty column value. Assign EASY, MEDIUM, HARD, or VERY_HARD.");
    }

    const resolvedTiming = resolveQuestionTiming({
      difficulty,
      timingsConfig: defaults.difficultyTimings ?? DEFAULT_DIFFICULTY_TIMINGS,
    });

    const shortAlts = alternativesRaw
      ? alternativesRaw.split(/[|;]/).map((s) => s.trim()).filter(Boolean)
      : [];

    reviewReasons.push(
      ...collectDraftMathReviewReasons({
        promptMarkdown,
        options,
        shortExpected: questionType === "short_answer" ? answerRaw : "",
        shortAlternatives: shortAlts,
        markingGuide,
        expectedEssayAnswer: questionType === "essay" ? answerRaw : "",
        explanationPrivate,
      })
    );

    const needsReview = reviewReasons.length > 0 || parseErrors.length > 0;

    return {
      clientId: `csv-${rowIndex + 1}-${Math.random().toString(36).slice(2, 7)}`,
      questionNumber: String(rowIndex + 1),
      questionType,
      promptMarkdown,
      difficulty,
      difficultySource,
      missingDifficulty,
      timeOverrideSeconds: resolvedTiming.timeOverrideSeconds,
      defaultDifficultyDurationSeconds: resolvedTiming.defaultDifficultyDurationSeconds,
      effectiveDurationSeconds: resolvedTiming.effectiveDurationSeconds,
      timingSource: resolvedTiming.timingSource,
      marks,
      status: needsReview ? "needs_review" : defaults.defaultStatus,
      needsReview,
      reviewReasons,
      missingAnswerKey,
      isDuplicate: false,
      duplicateOfIndex: null,
      parseErrors,
      rawBlock: r.join(", "),
      options,
      shortAnswers: {
        expected: questionType === "short_answer" ? answerRaw : "",
        alternatives: alternativesRaw
          ? alternativesRaw.split(/[|;]/).map((s) => s.trim()).filter(Boolean)
          : [],
        caseSensitive: false,
        trimWhitespace: true,
        collapseWhitespace: true,
        maxLength: null,
      },
      numericalAnswer: {
        value: questionType === "numerical" ? answerRaw : "",
        tolerance: 0.01,
        toleranceType: "absolute",
        expectedUnit: "",
        unitRequired: false,
      },
      essayConfig: {
        expectedAnswer: questionType === "essay" ? answerRaw : "",
        markingGuide,
        rubric: "",
        minWords: null,
        maxWords: null,
        requiresManualGrading: true,
      },
      explanationPrivate,
    };
  });
}
