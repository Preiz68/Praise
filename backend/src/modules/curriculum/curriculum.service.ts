import crypto from "node:crypto";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import {
  validateSubmittedAnswerWithDetails,
  type AcceptedAnswerRecord,
} from "../../services/answer-verification.service.js";
import { resolveQuestionTiming } from "../../utils/difficulty.js";
import type { QuestionDifficulty, QuestionType, SubmittedAnswerPayload } from "../../types/domain.js";

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export async function logAdminAudit(params: {
  adminId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
}) {
  await prisma.adminAuditLog.create({
    data: {
      adminId: params.adminId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      details: (params.details ?? {}) as object,
    },
  });
}

export async function bumpQuestionSetVersion(setId: string) {
  const existing = await prisma.questionSet.findUnique({ where: { id: setId } });
  if (!existing) return 1;
  const nextVersion = existing.version + 1;
  const checksum = crypto
    .createHash("sha256")
    .update(`${setId}|curriculum|${nextVersion}|${Date.now()}`)
    .digest("hex")
    .slice(0, 16);
  await prisma.questionSet.update({
    where: { id: setId },
    data: { version: nextVersion, contentChecksum: checksum },
  });
  return nextVersion;
}

export interface QuestionCreateInput {
  questionSetId: string;
  questionType: QuestionType;
  promptMarkdown: string;
  difficulty: QuestionDifficulty;
  timeOverrideSeconds?: number | null;
  marks: number;
  displayOrder: number;
  status: "draft" | "needs_review" | "published" | "archived";
  explanationPrivate?: string | null;
  options?: Array<{ label: string; text: string; isCorrect: boolean }>;
  shortAnswers?: {
    expected?: string;
    alternatives: string[];
    acceptedAnswers?: Array<{
      expression: string;
      format: "plain" | "latex";
      equivalenceMode: "exact" | "numeric" | "symbolic";
      tolerance: number;
      toleranceType: "absolute" | "percentage";
    }>;
    allowEquivalentForms: boolean;
    allowEquivalentNotation: boolean;
    caseSensitive: boolean;
    trimWhitespace: boolean;
    collapseWhitespace: boolean;
    maxLength?: number | null;
    requiredUnit?: string | null;
    allowMissingUnit: boolean;
  };
  numericalAnswer?: {
    value: number;
    tolerance: number;
    toleranceType: "absolute" | "percentage";
    expectedUnit?: string | null;
    unitRequired: boolean;
  };
  essayConfig?: {
    expectedAnswer?: string | null;
    markingGuide?: string | null;
    rubric?: string | null;
    minWords?: number | null;
    maxWords?: number | null;
    requiresManualGrading: boolean;
  };
  imageIds?: string[];
}

export async function createQuestionWithChildren(
  input: QuestionCreateInput,
  importBatchId?: string | null
) {
  const qSet = await prisma.questionSet.findUnique({
    where: { id: input.questionSetId },
    include: { topic: true },
  });
  if (!qSet) throw Errors.notFound("Question set not found");

  const timing = resolveQuestionTiming({
    difficulty: input.difficulty,
    timeOverrideSeconds: input.timeOverrideSeconds ?? null,
  });

  const question = await prisma.$transaction(async (tx) => {
    const created = await tx.question.create({
      data: {
        questionSetId: qSet.id,
        subjectId: qSet.topic.subjectId,
        topicId: qSet.topicId,
        questionType: input.questionType,
        promptMarkdown: input.promptMarkdown,
        difficulty: input.difficulty,
        marks: Math.round(input.marks),
        allocatedSeconds: timing.effectiveDurationSeconds,
        timingSource: timing.timingSource,
        displayOrder: input.displayOrder,
        status: input.status,
        explanationPrivate: input.explanationPrivate ?? null,
        requiresUnit: Boolean(
          input.numericalAnswer?.unitRequired || input.shortAnswers?.requiredUnit
        ),
        maxLength: input.shortAnswers?.maxLength ?? null,
        essayConfig: input.essayConfig ? (input.essayConfig as object) : undefined,
        importBatchId: importBatchId ?? null,
      },
    });

    if (input.options?.length) {
      const createdOptions = await Promise.all(
        input.options.map((opt, idx) =>
          tx.questionOption.create({
            data: {
              questionId: created.id,
              optionLabel: opt.label,
              optionText: opt.text,
              displayOrder: idx + 1,
              isCorrect: opt.isCorrect,
            },
          })
        )
      );

      for (const opt of createdOptions.filter((o) => o.isCorrect)) {
        await tx.acceptedAnswer.create({
          data: {
            questionId: created.id,
            answerText: opt.optionText,
            metadata: { correct_option_id: opt.id },
          },
        });
      }
    }

    if (input.shortAnswers) {
      const sa = input.shortAnswers;
      const rules = sa.acceptedAnswers?.length
        ? sa.acceptedAnswers
        : [
            ...(sa.expected ? [{ expression: sa.expected, format: "plain" as const, equivalenceMode: "exact" as const, tolerance: 0, toleranceType: "absolute" as const }] : []),
            ...sa.alternatives.map((alt) => ({
              expression: alt,
              format: "plain" as const,
              equivalenceMode: "exact" as const,
              tolerance: 0,
              toleranceType: "absolute" as const,
            })),
          ];

      for (const rule of rules) {
        await tx.acceptedAnswer.create({
          data: {
            questionId: created.id,
            answerText: rule.expression,
            normalizedText: sa.caseSensitive ? rule.expression.trim() : rule.expression.trim().toLowerCase(),
            caseSensitive: sa.caseSensitive,
            toleranceType: rule.toleranceType,
            toleranceValue: rule.tolerance,
            unit: sa.requiredUnit ?? null,
            metadata: {
              format: rule.format,
              equivalence_mode: rule.equivalenceMode,
              allow_equivalent_forms: sa.allowEquivalentForms,
              allow_missing_unit: sa.allowMissingUnit,
              trim_whitespace: sa.trimWhitespace,
              collapse_whitespace: sa.collapseWhitespace,
              unit_required: Boolean(sa.requiredUnit),
            },
          },
        });
      }
    }

    if (input.numericalAnswer) {
      const na = input.numericalAnswer;
      await tx.acceptedAnswer.create({
        data: {
          questionId: created.id,
          numericValue: String(na.value),
          toleranceType: na.toleranceType,
          toleranceValue: na.tolerance,
          unit: na.expectedUnit ?? null,
          metadata: {
            unit_required: na.unitRequired,
            expected_unit: na.expectedUnit ?? null,
            numeric_tolerance: na.tolerance,
          },
        },
      });
    }

    if (input.imageIds?.length) {
      for (const blobId of input.imageIds) {
        await tx.questionImage.create({
          data: {
            questionId: created.id,
            blobId,
            publicUrl: `/api/images/${blobId}`,
            altText: "Question diagram",
          },
        });
      }
    }

    return created;
  });

  await bumpQuestionSetVersion(qSet.id);
  return question;
}

export function mapDbAcceptedAnswerToRecord(row: {
  id: string;
  answerText: string | null;
  numericValue: string | null;
  toleranceType: "absolute" | "percentage" | null;
  toleranceValue: number | null;
  unit: string | null;
  caseSensitive: boolean;
  metadata: unknown;
}): AcceptedAnswerRecord {
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    correct_option_id: (meta.correct_option_id as string | null) ?? null,
    answer_text: row.answerText,
    case_sensitive: row.caseSensitive,
    trim_whitespace: meta.trim_whitespace !== false,
    collapse_whitespace: meta.collapse_whitespace !== false,
    numeric_value: row.numericValue,
    numeric_tolerance: row.toleranceValue ?? 0,
    tolerance_type: row.toleranceType ?? "absolute",
    expected_unit: row.unit,
    unit_required: Boolean(meta.unit_required),
    format: (meta.format as AcceptedAnswerRecord["format"]) ?? "plain",
    equivalence_mode: (meta.equivalence_mode as AcceptedAnswerRecord["equivalence_mode"]) ?? "exact",
    allow_equivalent_forms: Boolean(meta.allow_equivalent_forms),
    allow_missing_unit: Boolean(meta.allow_missing_unit),
  };
}

export function testQuestionValidation(
  submitted: SubmittedAnswerPayload,
  acceptedRows: readonly AcceptedAnswerRecord[]
) {
  return validateSubmittedAnswerWithDetails(submitted, acceptedRows);
}
