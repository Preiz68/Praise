import type { QuestionDifficulty, QuestionType } from "@/types/domain";
import { validateMathExpressions } from "@/lib/math/latex";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  normalizeDifficultyValue,
  resolveQuestionTiming,
  type DifficultyTimingsMap,
  type QuestionTimingSource,
} from "@/lib/timing/difficulty";

export interface ParsedMcqOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface ParsedQuestionDraft {
  clientId: string;
  questionNumber: string | null;
  questionType: QuestionType;
  promptMarkdown: string;
  difficulty: QuestionDifficulty;
  difficultySource: "explicit" | "default_fallback" | "missing";
  missingDifficulty: boolean;
  timeOverrideSeconds: number | null;
  defaultDifficultyDurationSeconds: number;
  effectiveDurationSeconds: number;
  timingSource: QuestionTimingSource;
  marks: number;
  status: "draft" | "needs_review" | "published";
  needsReview: boolean;
  reviewReasons: string[];
  missingAnswerKey: boolean;
  isDuplicate: boolean;
  duplicateOfIndex: number | null;
  parseErrors: string[];
  rawBlock: string;
  options: ParsedMcqOption[];
  shortAnswers: {
    expected: string;
    alternatives: string[];
    caseSensitive: boolean;
    trimWhitespace: boolean;
    collapseWhitespace: boolean;
    maxLength: number | null;
  };
  numericalAnswer: {
    value: string;
    tolerance: number;
    toleranceType: "absolute" | "percentage";
    expectedUnit: string;
    unitRequired: boolean;
  };
  essayConfig: {
    expectedAnswer: string;
    markingGuide: string;
    rubric: string;
    minWords: number | null;
    maxWords: number | null;
    requiresManualGrading: boolean;
  };
  explanationPrivate: string;
}

export interface BulkParseSummary {
  totalDetected: number;
  mcqCount: number;
  shortAnswerCount: number;
  numericalCount: number;
  essayCount: number;
  needsReviewCount: number;
  missingAnswerCount: number;
  missingDifficultyCount: number;
  totalAllocatedSeconds: number;
  duplicateCount: number;
  errorCount: number;
}

export interface BulkParseResult {
  questions: ParsedQuestionDraft[];
  summary: BulkParseSummary;
}

export interface BulkParseOptions {
  defaultMarks?: number;
  defaultDifficulty?: QuestionDifficulty;
  applyDefaultDifficultyWhenMissing?: boolean;
  difficultyTimings?: DifficultyTimingsMap;
  defaultStatus?: "draft" | "needs_review" | "published";
  existingPrompts?: readonly string[];
}

const QUESTION_START_REGEX =
  /^(?:(?:QUESTION|Question|Q)\s*(\d+)\s*[:.)-]?\s*|(\d{1,4})\s*[.)]\s+)(.*)$/;
const EXPLICIT_TYPE_LINE_REGEX =
  /^(?:TYPE|QUESTION[_\s]?TYPE)\s*:\s*(MCQ|MULTIPLE[_\s]?CHOICE|SHORT[_\s]?ANSWER|FILL[_\s]?IN[_\s]?THE[_\s]?BLANK|NUMERICAL|ESSAY|LONG[_\s]?ANSWER|LONG[_\s]?TEXT)\s*$/i;
const OPTION_LINE_REGEX = /^([A-Ha-h])\s*[.)]\s+(.+)$/;
const INLINE_OPTIONS_SPLIT_REGEX = /\s+(?=[A-Ha-h]\s*[.)]\s+)/;
const ANSWER_LINE_REGEX =
  /^(?:ANSWER|ANS|KEY|CORRECT(?:\s*ANSWER)?)\s*:\s*(.+)$/i;
const MODE_LINE_REGEX = /^MODE\s*:\s*(SINGLE|MULTIPLE)\s*$/i;
const MARKS_LINE_REGEX = /^(?:MARKS|POINTS|SCORE)\s*:\s*(\d+(?:\.\d+)?)\s*$/i;
const DIFFICULTY_LINE_REGEX =
  /^(?:DIFFICULTY|LEVEL)\s*:\s*(easy|medium|hard|very[_\s-]?hard)\s*$/i;
const TIME_OVERRIDE_LINE_REGEX =
  /^(?:TIME[_\s]?OVERRIDE|TIME)\s*:\s*(\d+)\s*(?:s|sec|secs|seconds?)?\s*$/i;
const EXPLANATION_LINE_REGEX = /^(?:EXPLANATION|NOTE|NOTES)\s*:\s*(.*)$/i;
const MARKING_GUIDE_HEADER_REGEX = /^(?:MARKING[_\s]?GUIDE|RUBRIC)\s*:\s*(.*)$/i;
const EXPECTED_ANSWER_HEADER_REGEX = /^(?:EXPECTED[_\s]?ANSWER|MODEL[_\s]?ANSWER)\s*:\s*(.*)$/i;
const QUESTION_FIELD_REGEX = /^QUESTION\s*:\s*(.*)$/i;

// Clear fill-in-the-blank markers: 3+ underscores, [ANSWER], [BLANK], or spaced hyphens "- - -"
const BLANK_MARKER_REGEX = /(?:_{3,}|\[ANSWER\]|\[BLANK\]|(?:\s|^)-\s+-\s+-(?:\s|$|[.,;!?]))/i;
const ESSAY_INLINE_TAG_REGEX = /^(?:\[(?:ESSAY|LONG\s*ANSWER|LONG\s*TEXT)\]|(?:ESSAY|LONG\s*ANSWER)\s*:)\s*/i;

function splitShortAnswerAlternatives(raw: string): string[] {
  const parts: string[] = [];
  let current = "";
  let inDollar = false;
  let inDoubleDollar = false;
  let braceDepth = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === "\\" && i + 1 < raw.length) {
      current += ch + raw[i + 1]!;
      i++;
      continue;
    }
    if (ch === "$" && raw[i + 1] === "$") {
      inDoubleDollar = !inDoubleDollar;
      current += "$$";
      i++;
      continue;
    }
    if (ch === "$" && !inDoubleDollar) {
      inDollar = !inDollar;
      current += ch;
      continue;
    }
    if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;

    const insideMath = inDollar || inDoubleDollar || braceDepth > 0;
    if (!insideMath) {
      if (ch === "|" || ch === ";") {
        if (current.trim()) parts.push(current.trim());
        current = "";
        continue;
      }
      if (ch === "/" && raw[i + 1] === "/") {
        if (current.trim()) parts.push(current.trim());
        current = "";
        i++;
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Validates mathematical notation across all question fields without modifying source LaTeX.
 * Returns human-readable review reasons for any malformed expressions.
 */
export function collectDraftMathReviewReasons(fields: {
  promptMarkdown: string;
  options: readonly { label: string; text: string }[];
  shortExpected?: string;
  shortAlternatives?: readonly string[];
  markingGuide?: string;
  expectedEssayAnswer?: string;
  explanationPrivate?: string;
}): string[] {
  const reasons: string[] = [];
  const check = (label: string, text: string | undefined) => {
    if (!text || !text.trim()) return;
    const res = validateMathExpressions(text);
    if (!res.valid) {
      for (const issue of res.issues) {
        reasons.push(`Malformed math in ${label}: ${issue.message}`);
      }
    }
  };

  check("question prompt", fields.promptMarkdown);
  for (const opt of fields.options) {
    check(`option ${opt.label}`, opt.text);
  }
  check("short answer", fields.shortExpected);
  for (const alt of fields.shortAlternatives ?? []) {
    check("short-answer alternative", alt);
  }
  check("marking guide", fields.markingGuide);
  check("expected model answer", fields.expectedEssayAnswer);
  check("explanation", fields.explanationPrivate);

  return reasons;
}

function normalizeForDuplicateCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();
}

function splitIntoRawBlocks(rawInput: string): string[] {
  const normalized = rawInput.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const blocks: string[] = [];
  let currentLines: string[] = [];
  let sawContentInBlock = false;
  let currentHasOptionsOrAnswer = false;

  const flushBlock = () => {
    const joined = currentLines.join("\n").trim();
    if (joined) {
      blocks.push(joined);
    }
    currentLines = [];
    sawContentInBlock = false;
    currentHasOptionsOrAnswer = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (/^-{3,}$/.test(trimmed)) {
      if (sawContentInBlock) {
        flushBlock();
      }
      continue;
    }

    if (!trimmed) {
      // Blank line: if we already saw an ANSWER line or we have a complete block and next non-empty line starts a new question or type, split
      if (currentHasOptionsOrAnswer) {
        // Look ahead to see if next non-empty line is an option or answer or marking guide continuation
        let nextTrimmed = "";
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j]!.trim()) {
            nextTrimmed = lines[j]!.trim();
            break;
          }
        }
        const isContinuation =
          OPTION_LINE_REGEX.test(nextTrimmed) ||
          ANSWER_LINE_REGEX.test(nextTrimmed) ||
          MARKS_LINE_REGEX.test(nextTrimmed) ||
          DIFFICULTY_LINE_REGEX.test(nextTrimmed) ||
          EXPLANATION_LINE_REGEX.test(nextTrimmed) ||
          MARKING_GUIDE_HEADER_REGEX.test(nextTrimmed) ||
          EXPECTED_ANSWER_HEADER_REGEX.test(nextTrimmed);

        if (!isContinuation && sawContentInBlock) {
          flushBlock();
          continue;
        }
      }
      if (sawContentInBlock) {
        currentLines.push("");
      }
      continue;
    }

    const isExplicitType = EXPLICIT_TYPE_LINE_REGEX.test(trimmed);
    const isNumberedStart = QUESTION_START_REGEX.test(trimmed);
    const isQuestionField = QUESTION_FIELD_REGEX.test(trimmed);

    if (
      sawContentInBlock &&
      (isExplicitType || (isNumberedStart && !isQuestionField))
    ) {
      // Avoid splitting if previous line was TYPE: ... and this line is numbered question or QUESTION:
      const prevNonEmpty = [...currentLines]
        .reverse()
        .find((l) => l.trim().length > 0)
        ?.trim();
      if (
        prevNonEmpty &&
        (EXPLICIT_TYPE_LINE_REGEX.test(prevNonEmpty) || DIFFICULTY_LINE_REGEX.test(prevNonEmpty)) &&
        !isExplicitType
      ) {
        currentLines.push(line);
        sawContentInBlock = true;
        continue;
      }
      flushBlock();
    }

    // If blank line preceded a non-numbered block after an already-complete block
    if (
      sawContentInBlock &&
      currentLines.length > 0 &&
      currentLines[currentLines.length - 1] === "" &&
      !OPTION_LINE_REGEX.test(trimmed) &&
      !ANSWER_LINE_REGEX.test(trimmed) &&
      !MARKS_LINE_REGEX.test(trimmed) &&
      !DIFFICULTY_LINE_REGEX.test(trimmed) &&
      !EXPLANATION_LINE_REGEX.test(trimmed) &&
      !MARKING_GUIDE_HEADER_REGEX.test(trimmed) &&
      !EXPECTED_ANSWER_HEADER_REGEX.test(trimmed) &&
      !QUESTION_FIELD_REGEX.test(trimmed) &&
      !trimmed.startsWith("-") &&
      !trimmed.startsWith("*") &&
      currentHasOptionsOrAnswer
    ) {
      flushBlock();
    }

    if (OPTION_LINE_REGEX.test(trimmed) || ANSWER_LINE_REGEX.test(trimmed)) {
      currentHasOptionsOrAnswer = true;
    }

    currentLines.push(line);
    sawContentInBlock = true;
  }

  flushBlock();
  return blocks;
}

function mapExplicitType(raw: string): QuestionType {
  const upper = raw.toUpperCase().replace(/\s+/g, "_");
  if (upper.includes("MCQ") || upper.includes("MULTIPLE")) return "mcq";
  if (upper.includes("NUMERICAL")) return "numerical";
  if (upper.includes("ESSAY") || upper.includes("LONG")) return "essay";
  return "short_answer";
}

function parseSingleBlock(
  rawBlock: string,
  index: number,
  options: Required<
    Pick<
      BulkParseOptions,
      | "defaultMarks"
      | "defaultDifficulty"
      | "defaultStatus"
      | "applyDefaultDifficultyWhenMissing"
      | "difficultyTimings"
    >
  >
): ParsedQuestionDraft {
  const lines = rawBlock.split("\n");
  let questionNumber: string | null = null;
  let explicitType: QuestionType | null = null;
  let marks = options.defaultMarks;
  let difficulty: QuestionDifficulty = options.defaultDifficulty;
  let sawExplicitDifficulty = false;
  let timeOverrideSeconds: number | null = null;
  let explanationPrivate = "";
  let answerRaw: string | null = null;
  const markingGuideLines: string[] = [];
  const expectedAnswerLines: string[] = [];
  const promptLines: string[] = [];
  const parsedOptions: ParsedMcqOption[] = [];

  type SectionMode = "prompt" | "marking_guide" | "expected_answer" | "explanation";
  let mode: SectionMode = "prompt";

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (mode === "prompt" && promptLines.length > 0 && parsedOptions.length === 0) {
        promptLines.push("");
      } else if (mode === "marking_guide") {
        markingGuideLines.push("");
      } else if (mode === "expected_answer") {
        expectedAnswerLines.push("");
      }
      continue;
    }

    const typeMatch = EXPLICIT_TYPE_LINE_REGEX.exec(trimmed);
    if (typeMatch) {
      explicitType = mapExplicitType(typeMatch[1]!);
      continue;
    }

    const marksMatch = MARKS_LINE_REGEX.exec(trimmed);
    if (marksMatch) {
      const n = Number(marksMatch[1]);
      if (Number.isFinite(n) && n > 0) marks = n;
      mode = "prompt";
      continue;
    }

    const diffMatch = DIFFICULTY_LINE_REGEX.exec(trimmed);
    if (diffMatch) {
      const normalizedDiff = normalizeDifficultyValue(diffMatch[1]);
      if (normalizedDiff) {
        difficulty = normalizedDiff;
        sawExplicitDifficulty = true;
      }
      mode = "prompt";
      continue;
    }

    if (MODE_LINE_REGEX.test(trimmed)) {
      continue;
    }

    const timeMatch = TIME_OVERRIDE_LINE_REGEX.exec(trimmed);
    if (timeMatch) {
      const secs = Number(timeMatch[1]);
      if (Number.isFinite(secs) && secs >= 5 && secs <= 3600) {
        timeOverrideSeconds = Math.round(secs);
      }
      mode = "prompt";
      continue;
    }

    const ansMatch = ANSWER_LINE_REGEX.exec(trimmed);
    if (ansMatch) {
      answerRaw = ansMatch[1]!.trim();
      mode = "prompt";
      continue;
    }

    const expMatch = EXPLANATION_LINE_REGEX.exec(trimmed);
    if (expMatch) {
      explanationPrivate = expMatch[1]!.trim();
      mode = "explanation";
      continue;
    }

    const guideMatch = MARKING_GUIDE_HEADER_REGEX.exec(trimmed);
    if (guideMatch) {
      if (guideMatch[1]?.trim()) {
        markingGuideLines.push(guideMatch[1].trim());
      }
      mode = "marking_guide";
      continue;
    }

    const expectedAnsMatch = EXPECTED_ANSWER_HEADER_REGEX.exec(trimmed);
    if (expectedAnsMatch) {
      if (expectedAnsMatch[1]?.trim()) {
        expectedAnswerLines.push(expectedAnsMatch[1].trim());
      }
      mode = "expected_answer";
      continue;
    }

    const qFieldMatch = QUESTION_FIELD_REGEX.exec(trimmed);
    if (qFieldMatch && promptLines.length === 0) {
      if (qFieldMatch[1]?.trim()) {
        promptLines.push(qFieldMatch[1].trim());
      }
      mode = "prompt";
      continue;
    }

    // Check if line starts with option(s) like "A. Foo" or "A. Foo  B. Bar"
    if (OPTION_LINE_REGEX.test(trimmed)) {
      mode = "prompt";
      const segments = trimmed.split(INLINE_OPTIONS_SPLIT_REGEX);
      for (const seg of segments) {
        const optMatch = OPTION_LINE_REGEX.exec(seg.trim());
        if (optMatch) {
          let optText = optMatch[2]!.trim();
          let isCorrect = false;
          if (/\s*\[CORRECT\]\s*$/i.test(optText)) {
            optText = optText.replace(/\s*\[CORRECT\]\s*$/i, "").trim();
            isCorrect = true;
          } else if (/^\*\s*/.test(optText)) {
            optText = optText.replace(/^\*\s*/, "").trim();
            isCorrect = true;
          } else if (/\s*\*$/.test(optText)) {
            optText = optText.replace(/\s*\*$/, "").trim();
            isCorrect = true;
          }
          parsedOptions.push({
            label: optMatch[1]!.toUpperCase(),
            text: optText,
            isCorrect,
          });
        }
      }
      continue;
    }

    if (mode === "marking_guide") {
      markingGuideLines.push(trimmed);
      continue;
    }
    if (mode === "expected_answer") {
      expectedAnswerLines.push(trimmed);
      continue;
    }
    if (mode === "explanation") {
      explanationPrivate = explanationPrivate
        ? `${explanationPrivate}\n${trimmed}`
        : trimmed;
      continue;
    }

    // Prompt line: check question numbering on first prompt line
    if (promptLines.length === 0) {
      const numMatch = QUESTION_START_REGEX.exec(trimmed);
      if (numMatch) {
        questionNumber = numMatch[1] ?? numMatch[2] ?? null;
        let rest = (numMatch[3] ?? "").trim();
        if (EXPLICIT_TYPE_LINE_REGEX.test(rest)) {
          const typeM = EXPLICIT_TYPE_LINE_REGEX.exec(rest);
          if (typeM) {
            const rawT = typeM[1]!.toUpperCase().replace(/\s+/g, "_");
            if (rawT.includes("MCQ") || rawT.includes("MULTIPLE")) explicitType = "mcq";
            else if (rawT.includes("NUM")) explicitType = "numerical";
            else if (rawT.includes("ESSAY") || rawT.includes("LONG")) explicitType = "essay";
            else explicitType = "short_answer";
          }
          continue;
        }
        if (ESSAY_INLINE_TAG_REGEX.test(rest)) {
          explicitType = "essay";
          rest = rest.replace(ESSAY_INLINE_TAG_REGEX, "").trim();
        }
        if (rest) promptLines.push(rest);
        continue;
      }
      if (ESSAY_INLINE_TAG_REGEX.test(trimmed)) {
        explicitType = "essay";
        const rest = trimmed.replace(ESSAY_INLINE_TAG_REGEX, "").trim();
        if (rest) promptLines.push(rest);
        continue;
      }
    }

    promptLines.push(rawLine.trimEnd());
  }

  const promptMarkdown = promptLines.join("\n").trim();
  const markingGuide = markingGuideLines.join("\n").trim();
  const expectedEssayAnswer = expectedAnswerLines.join("\n").trim();

  // Classification
  const reviewReasons: string[] = [];
  const parseErrors: string[] = [];
  let detectedType: QuestionType;

  if (explicitType) {
    detectedType = explicitType;
  } else if (parsedOptions.length >= 2) {
    detectedType = "mcq";
  } else if (markingGuide.length > 0 || expectedEssayAnswer.length > 0) {
    detectedType = "essay";
  } else if (BLANK_MARKER_REGEX.test(promptMarkdown)) {
    detectedType = "short_answer";
  } else if (parsedOptions.length === 1) {
    detectedType = "mcq";
    reviewReasons.push("Only 1 MCQ option detected; verify options.");
  } else if (answerRaw && answerRaw.length > 0) {
    // Has an explicit ANSWER: line without MCQ options or blank markers -> short_answer, but flag if long
    detectedType = "short_answer";
    if (answerRaw.length > 120) {
      reviewReasons.push("Long answer key detected without TYPE: ESSAY; confirm question type.");
    }
  } else {
    detectedType = "short_answer";
    reviewReasons.push(
      "Uncertain question type: no MCQ options, blank marker, or explicit TYPE label detected."
    );
  }

  // Answer key extraction & validation
  let missingAnswerKey = false;
  let shortExpected = "";
  let shortAlternatives: string[] = [];
  let numericValueStr = "";

  if (detectedType === "mcq") {
    if (parsedOptions.length < 2) {
      parseErrors.push("MCQ requires at least 2 answer options.");
    }
    const alreadyMarked = parsedOptions.filter((o) => o.isCorrect);
    if (answerRaw) {
      const cleanKey = answerRaw.replace(/[.)\s]+$/g, "").trim().toUpperCase();
      // Match single letter label (A-H) or full option text
      const matchedByLabel = parsedOptions.find((o) => o.label === cleanKey);
      const matchedByText = !matchedByLabel
        ? parsedOptions.find((o) => o.text.toLowerCase() === answerRaw!.toLowerCase())
        : undefined;
      const target = matchedByLabel ?? matchedByText;
      if (target) {
        for (const o of parsedOptions) {
          o.isCorrect = o.label === target.label;
        }
      } else {
        missingAnswerKey = true;
        reviewReasons.push(`Answer key "${answerRaw}" does not match any detected option.`);
      }
    } else if (alreadyMarked.length !== 1) {
      missingAnswerKey = true;
      reviewReasons.push("Missing MCQ answer key.");
    }
  } else if (detectedType === "short_answer") {
    if (answerRaw) {
      const parts = splitShortAnswerAlternatives(answerRaw);
      shortExpected = parts[0] ?? "";
      shortAlternatives = parts.slice(1);
    } else {
      missingAnswerKey = true;
      reviewReasons.push("Missing short-answer key.");
    }
  } else if (detectedType === "numerical") {
    if (answerRaw) {
      const numMatch = /^([-+]?\d+(?:\.\d+)?)\s*(.*)$/.exec(answerRaw);
      if (numMatch && Number.isFinite(Number(numMatch[1]))) {
        numericValueStr = numMatch[1]!;
      } else {
        missingAnswerKey = true;
        reviewReasons.push(`Could not parse numerical answer "${answerRaw}".`);
      }
    } else {
      missingAnswerKey = true;
      reviewReasons.push("Missing numerical answer value.");
    }
  } else if (detectedType === "essay") {
    // Essay does not require an auto-graded answer key, though marking guide is recommended
    if (!markingGuide && !expectedEssayAnswer && !answerRaw) {
      reviewReasons.push("Essay question has no marking guide or expected answer.");
    }
  }

  if (promptMarkdown.length < 3) {
    parseErrors.push("Question text is empty or too short.");
  }

  let missingDifficulty = false;
  let difficultySource: ParsedQuestionDraft["difficultySource"] = "explicit";
  if (!sawExplicitDifficulty) {
    if (options.applyDefaultDifficultyWhenMissing) {
      difficultySource = "default_fallback";
    } else {
      missingDifficulty = true;
      difficultySource = "missing";
      reviewReasons.push(
        "Missing DIFFICULTY declaration. Assign EASY, MEDIUM, HARD, or VERY_HARD before publishing."
      );
    }
  }

  const resolvedTiming = resolveQuestionTiming({
    difficulty,
    timeOverrideSeconds,
    timingsConfig: options.difficultyTimings,
  });

  const mathReasons = collectDraftMathReviewReasons({
    promptMarkdown,
    options: parsedOptions,
    shortExpected,
    shortAlternatives,
    markingGuide,
    expectedEssayAnswer,
    explanationPrivate,
  });
  reviewReasons.push(...mathReasons);

  const needsReview = reviewReasons.length > 0 || parseErrors.length > 0;

  return {
    clientId: `parsed-${index + 1}-${Math.random().toString(36).slice(2, 8)}`,
    questionNumber,
    questionType: detectedType,
    promptMarkdown,
    difficulty,
    difficultySource,
    missingDifficulty,
    timeOverrideSeconds: resolvedTiming.timeOverrideSeconds,
    defaultDifficultyDurationSeconds: resolvedTiming.defaultDifficultyDurationSeconds,
    effectiveDurationSeconds: resolvedTiming.effectiveDurationSeconds,
    timingSource: resolvedTiming.timingSource,
    marks,
    status: needsReview ? "needs_review" : options.defaultStatus,
    needsReview,
    reviewReasons,
    missingAnswerKey,
    isDuplicate: false,
    duplicateOfIndex: null,
    parseErrors,
    rawBlock,
    options: parsedOptions,
    shortAnswers: {
      expected: shortExpected,
      alternatives: shortAlternatives,
      caseSensitive: false,
      trimWhitespace: true,
      collapseWhitespace: true,
      maxLength: null,
    },
    numericalAnswer: {
      value: numericValueStr,
      tolerance: 0.01,
      toleranceType: "absolute",
      expectedUnit: "",
      unitRequired: false,
    },
    essayConfig: {
      expectedAnswer: expectedEssayAnswer || (detectedType === "essay" && answerRaw ? answerRaw : ""),
      markingGuide,
      rubric: "",
      minWords: null,
      maxWords: null,
      requiresManualGrading: true,
    },
    explanationPrivate,
  };
}

/**
 * Deterministic bulk question parser.
 * Separates pasted question collections into structured MCQ, Short Answer, Numerical, and Essay drafts
 * without silently guessing ambiguous formatting.
 */
export function parseBulkQuestions(
  rawText: string,
  options: BulkParseOptions = {}
): BulkParseResult {
  const defaultMarks = options.defaultMarks ?? 1;
  const defaultDifficulty = options.defaultDifficulty ?? "medium";
  const defaultStatus = options.defaultStatus ?? "draft";
  const applyDefaultDifficultyWhenMissing = options.applyDefaultDifficultyWhenMissing ?? false;
  const difficultyTimings = options.difficultyTimings ?? DEFAULT_DIFFICULTY_TIMINGS;

  const blocks = splitIntoRawBlocks(rawText);
  const existingSet = new Set(
    (options.existingPrompts ?? []).map(normalizeForDuplicateCheck).filter(Boolean)
  );
  const seenInBatch = new Map<string, number>();

  const questions = blocks.map((block, idx) => {
    const draft = parseSingleBlock(block, idx, {
      defaultMarks,
      defaultDifficulty,
      defaultStatus,
      applyDefaultDifficultyWhenMissing,
      difficultyTimings,
    });

    const norm = normalizeForDuplicateCheck(draft.promptMarkdown);
    if (norm) {
      if (existingSet.has(norm)) {
        draft.isDuplicate = true;
        draft.needsReview = true;
        draft.reviewReasons.push("Matches an existing question in this question set.");
      } else if (seenInBatch.has(norm)) {
        draft.isDuplicate = true;
        draft.duplicateOfIndex = seenInBatch.get(norm)!;
        draft.needsReview = true;
        draft.reviewReasons.push(
          `Duplicate of parsed question #${draft.duplicateOfIndex + 1}.`
        );
      } else {
        seenInBatch.set(norm, idx);
      }
    }

    if (draft.needsReview && draft.status === "published") {
      draft.status = "needs_review";
    }

    return draft;
  });

  const summary: BulkParseSummary = {
    totalDetected: questions.length,
    mcqCount: questions.filter((q) => q.questionType === "mcq").length,
    shortAnswerCount: questions.filter((q) => q.questionType === "short_answer").length,
    numericalCount: questions.filter((q) => q.questionType === "numerical").length,
    essayCount: questions.filter((q) => q.questionType === "essay").length,
    needsReviewCount: questions.filter((q) => q.needsReview).length,
    missingAnswerCount: questions.filter((q) => q.missingAnswerKey).length,
    missingDifficultyCount: questions.filter((q) => q.missingDifficulty).length,
    totalAllocatedSeconds: questions.reduce((acc, q) => acc + q.effectiveDurationSeconds, 0),
    duplicateCount: questions.filter((q) => q.isDuplicate).length,
    errorCount: questions.filter((q) => q.parseErrors.length > 0).length,
  };

  return { questions, summary };
}

export const BULK_IMPORT_TEMPLATES = {
  mcq: `1. What is the SI unit of force?
A. Joule
B. Newton
C. Watt
D. Pascal
ANSWER: B

2. Which of the following is a noble gas?
A. Oxygen
B. Nitrogen
C. Neon
D. Hydrogen
ANSWER: C`,
  short_answer: `1. The chemical symbol for potassium is ______.
ANSWER: K

2. Calculate the value of 5 x 4.
ANSWER: 20

3. The chemical symbol for sodium is - - -.
ANSWER: Na`,
  essay: `TYPE: ESSAY
QUESTION: Explain the process of electrolysis.
MARKS: 10
MARKING_GUIDE:
- Explanation of electrolyte.
- Description of electrode reactions.
- Correct explanation of ion movement.`,
  mixed: `1. What is the SI unit of force?
A. Joule
B. Newton
C. Watt
D. Pascal
ANSWER: B

2. The acceleration due to gravity near Earth's surface is approximately ______ m/s^2.
ANSWER: 9.8

TYPE: ESSAY
QUESTION: Explain three differences between ionic bonding and covalent bonding.
MARKS: 6
MARKING_GUIDE:
- Electron transfer vs electron sharing.
- Melting/boiling points and conductivity.
- State at room temperature or solubility.`,
} as const;
