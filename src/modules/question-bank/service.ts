import { getAdminDb } from "@/lib/firebase/admin";
import { chunkArray, fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import {
  questionInputSchema,
  sanitizedQuestionOutputSchema,
} from "@/lib/validation/schemas";
import { Errors } from "@/lib/http/errors";
import { shuffleMcqOptions } from "@/lib/utils/shuffle";
import { buildShortAnswerFirestoreRows } from "@/modules/answer-verification/migration";
import {
  getDifficultyTimingsConfig,
  resolveQuestionTiming,
} from "@/modules/timing-engine";
import type { QuestionDifficulty, SanitizedQuestionDTO } from "@/types/domain";
import type { z } from "zod";

export type QuestionInput = z.input<typeof questionInputSchema>;

/**
 * Fetches questions for a student session from Firestore and strips all answer keys
 * and private explanations via strict Zod DTO projection.
 */
export async function fetchSanitizedQuestionsByIds(
  orderedQuestionIds: string[],
  options?: { shuffleOptionsSeedPrefix?: string }
): Promise<SanitizedQuestionDTO[]> {
  if (orderedQuestionIds.length === 0) return [];

  const db = getAdminDb();
  const [questionMap, timingsConfig] = await Promise.all([
    fetchDocsByIds<{
      question_type: string;
      prompt_markdown: string;
      difficulty: string;
      time_override_seconds?: number | null;
      display_order: number;
      marks?: number;
      essay_config?: {
        min_words?: number | null;
        max_words?: number | null;
      } | null;
    }>(db.collection("questions"), orderedQuestionIds),
    getDifficultyTimingsConfig(),
  ]);

  const chunks = chunkArray(orderedQuestionIds, 30);

  const optionsByQ = new Map<string, SanitizedQuestionDTO["options"]>();
  const imagesByQ = new Map<string, SanitizedQuestionDTO["images"]>();
  const unitRequiredByQ = new Map<string, boolean>();
  const maxLengthByQ = new Map<string, number | null>();

  for (const chunk of chunks) {
    const [optSnaps, imgSnaps, ansSnaps] = await Promise.all([
      db.collection("question_options").where("question_id", "in", chunk).get(),
      db.collection("question_images").where("question_id", "in", chunk).get(),
      db.collection("accepted_answers").where("question_id", "in", chunk).get(),
    ]);

    for (const doc of optSnaps.docs) {
      const d = doc.data();
      const qId = d.question_id as string;
      const list = optionsByQ.get(qId) ?? [];
      list.push({
        id: doc.id,
        option_label: d.option_label as string,
        option_text: d.option_text as string,
        display_order: Number(d.display_order ?? 1),
      });
      optionsByQ.set(qId, list);
    }

    for (const doc of imgSnaps.docs) {
      const d = doc.data();
      const qId = d.question_id as string;
      const list = imagesByQ.get(qId) ?? [];
      list.push({
        id: doc.id,
        public_url: d.public_url as string,
        alt_text: (d.alt_text as string) ?? "",
        width: (d.width as number | null) ?? null,
        height: (d.height as number | null) ?? null,
      });
      imagesByQ.set(qId, list);
    }

    for (const doc of ansSnaps.docs) {
      const d = doc.data();
      if (d.unit_required) {
        unitRequiredByQ.set(d.question_id as string, true);
      }
      if (typeof d.max_length === "number" && d.max_length > 0) {
        maxLengthByQ.set(d.question_id as string, d.max_length);
      }
    }
  }

  const ordered: SanitizedQuestionDTO[] = [];
  for (const id of orderedQuestionIds) {
    const q = questionMap.get(id);
    if (!q) continue;

    const sortedOpts = (optionsByQ.get(id) ?? []).sort((a, b) => a.display_order - b.display_order);
    const opts = options?.shuffleOptionsSeedPrefix
      ? shuffleMcqOptions(sortedOpts, `${options.shuffleOptionsSeedPrefix}:${id}`)
      : sortedOpts;
    const resolvedTiming = resolveQuestionTiming({
      difficulty: (q.difficulty as QuestionDifficulty) ?? "medium",
      timeOverrideSeconds: q.time_override_seconds ?? null,
      timingsConfig,
    });

    const dto = sanitizedQuestionOutputSchema.parse({
      id: q.id,
      question_type: q.question_type,
      prompt_markdown: q.prompt_markdown,
      difficulty: q.difficulty,
      display_order: Number(q.display_order ?? 1),
      marks: typeof q.marks === "number" ? q.marks : 1,
      options: opts,
      images: imagesByQ.get(id) ?? [],
      requires_unit: unitRequiredByQ.get(id) ?? false,
      max_length: maxLengthByQ.get(id) ?? null,
      allocated_seconds: resolvedTiming.effectiveDurationSeconds,
      timing_source: resolvedTiming.timingSource,
      essay_constraints:
        q.question_type === "essay"
          ? {
              min_words: q.essay_config?.min_words ?? null,
              max_words: q.essay_config?.max_words ?? null,
            }
          : undefined,
    });
    ordered.push(dto);
  }

  return ordered;
}

export interface QuestionCreateExtras {
  subjectId?: string | null;
  topicId?: string | null;
  importBatchId?: string | null;
}

function validateQuestionInput(input: QuestionInput) {
  if (input.questionType === "mcq") {
    const opts = input.options ?? [];
    if (opts.length < 2) {
      throw Errors.validation("MCQ questions require at least 2 options.");
    }
    const correctCount = opts.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      throw Errors.validation("MCQ questions require exactly 1 correct option.");
    }
  } else if (input.questionType === "multiple_select") {
    const opts = input.options ?? [];
    if (opts.length < 2) {
      throw Errors.validation("Multiple-select questions require at least 2 options.");
    }
    const correctCount = opts.filter((o) => o.isCorrect).length;
    if (correctCount < 1) {
      throw Errors.validation("Multiple-select questions require at least 1 correct option.");
    }
  } else if (input.questionType === "short_answer" && !input.shortAnswers) {
    throw Errors.validation("Short-answer questions require an expected answer.");
  } else if (input.questionType === "numerical" && !input.numericalAnswer) {
    throw Errors.validation("Numerical questions require a numerical answer configuration.");
  } else if (input.questionType === "essay") {
    // Essay questions default to manual grading and require at least marks > 0
    if (typeof input.marks === "number" && input.marks <= 0) {
      throw Errors.validation("Essay questions require positive maximum marks.");
    }
  }
}

function stageStructuredQuestionInBatch(
  db: ReturnType<typeof getAdminDb>,
  batch: FirebaseFirestore.WriteBatch,
  input: QuestionInput,
  now: string,
  extras?: QuestionCreateExtras
) {
  const qRef = db.collection("questions").doc();
  const questionDoc = {
    question_set_id: input.questionSetId,
    subject_id: extras?.subjectId ?? null,
    topic_id: extras?.topicId ?? null,
    import_batch_id: extras?.importBatchId ?? null,
    question_type: input.questionType,
    prompt_markdown: input.promptMarkdown,
    difficulty: input.difficulty,
    time_override_seconds:
      typeof input.timeOverrideSeconds === "number" && input.timeOverrideSeconds > 0
        ? input.timeOverrideSeconds
        : null,
    marks: input.marks ?? 1,
    display_order: input.displayOrder,
    status: input.status,
    explanation_private: input.explanationPrivate ?? null,
    essay_config:
      input.questionType === "essay"
        ? {
            expected_answer: input.essayConfig?.expectedAnswer ?? null,
            marking_guide: input.essayConfig?.markingGuide ?? null,
            rubric: input.essayConfig?.rubric ?? null,
            min_words: input.essayConfig?.minWords ?? null,
            max_words: input.essayConfig?.maxWords ?? null,
            requires_manual_grading: input.essayConfig?.requiresManualGrading ?? true,
          }
        : null,
    metadata: {},
    created_at: now,
    updated_at: now,
  };
  batch.set(qRef, questionDoc);

  if ((input.questionType === "mcq" || input.questionType === "multiple_select") && input.options) {
    for (let i = 0; i < input.options.length; i++) {
      const opt = input.options[i]!;
      const optRef = db.collection("question_options").doc();
      batch.set(optRef, {
        question_id: qRef.id,
        option_label: opt.label,
        option_text: opt.text,
        display_order: i + 1,
        created_at: now,
      });

      if (opt.isCorrect) {
        const ansRef = db.collection("accepted_answers").doc();
        batch.set(ansRef, {
          question_id: qRef.id,
          correct_option_id: optRef.id,
          answer_text: null,
          case_sensitive: false,
          trim_whitespace: true,
          collapse_whitespace: true,
          numeric_value: null,
          numeric_tolerance: 0,
          tolerance_type: "absolute",
          expected_unit: null,
          unit_required: false,
          created_at: now,
        });
      }
    }
  } else if (input.questionType === "short_answer" && input.shortAnswers) {
    const rows = buildShortAnswerFirestoreRows(qRef.id, input.shortAnswers, now);
    for (const row of rows) {
      batch.set(db.collection("accepted_answers").doc(), row);
    }
  } else if (input.questionType === "numerical" && input.numericalAnswer) {
    const ansRef = db.collection("accepted_answers").doc();
    batch.set(ansRef, {
      question_id: qRef.id,
      correct_option_id: null,
      answer_text: null,
      case_sensitive: false,
      trim_whitespace: true,
      collapse_whitespace: true,
      numeric_value: input.numericalAnswer.value,
      numeric_tolerance: input.numericalAnswer.tolerance,
      tolerance_type: input.numericalAnswer.toleranceType,
      expected_unit: input.numericalAnswer.expectedUnit ?? null,
      unit_required: input.numericalAnswer.unitRequired,
      created_at: now,
    });
  }

  if (input.imageIds && input.imageIds.length > 0) {
    for (const imgId of input.imageIds) {
      batch.update(db.collection("question_images").doc(imgId), {
        question_id: qRef.id,
      });
    }
  }

  return { id: qRef.id, ...questionDoc };
}

/**
 * Creates a structured question along with options, answer keys, and attached images
 * atomically in a Firestore WriteBatch.
 */
export async function createStructuredQuestion(
  input: QuestionInput,
  extras?: QuestionCreateExtras
) {
  validateQuestionInput(input);

  const db = getAdminDb();
  const now = new Date().toISOString();
  const batch = db.batch();

  let resolvedSubjectId = extras?.subjectId ?? null;
  let resolvedTopicId = extras?.topicId ?? null;
  if (!resolvedTopicId || !resolvedSubjectId) {
    const setSnap = await db.collection("question_sets").doc(input.questionSetId).get();
    if (setSnap.exists) {
      resolvedTopicId = resolvedTopicId ?? (setSnap.data()?.topic_id as string | null) ?? null;
      if (resolvedTopicId && !resolvedSubjectId) {
        const topicSnap = await db.collection("topics").doc(resolvedTopicId).get();
        if (topicSnap.exists) {
          resolvedSubjectId = (topicSnap.data()?.subject_id as string | null) ?? null;
        }
      }
    }
  }

  const created = stageStructuredQuestionInBatch(db, batch, input, now, {
    subjectId: resolvedSubjectId,
    topicId: resolvedTopicId,
    importBatchId: extras?.importBatchId ?? null,
  });

  await batch.commit();
  return created;
}

export interface BulkImportResult {
  batchId: string;
  duplicateSubmission: boolean;
  totalParsed: number;
  importedCount: number;
  failedCount: number;
  createdIds: string[];
  errors: { index: number; error: string }[];
}

/**
 * Bulk-imports up to 250 questions with server-side validation, idempotency protection,
 * chunked atomic Firestore WriteBatches (<= 400 writes per batch), and import_batches audit record.
 */
export async function bulkImportStructuredQuestions(params: {
  adminId: string;
  questionSetId: string;
  questions: Omit<QuestionInput, "questionSetId">[];
  idempotencyKey?: string;
  sourceType?: "paste" | "file" | "csv" | "manual";
}): Promise<BulkImportResult> {
  const db = getAdminDb();

  // Prevent accidental duplicate submission via idempotency key
  if (params.idempotencyKey) {
    const existingBatchSnap = await db
      .collection("import_batches")
      .where("idempotency_key", "==", params.idempotencyKey)
      .where("admin_id", "==", params.adminId)
      .limit(1)
      .get();

    if (!existingBatchSnap.empty) {
      const doc = existingBatchSnap.docs[0]!;
      const data = doc.data();
      return {
        batchId: doc.id,
        duplicateSubmission: true,
        totalParsed: Number(data.total_parsed ?? 0),
        importedCount: Number(data.imported_count ?? 0),
        failedCount: Number(data.failed_count ?? 0),
        createdIds: (data.question_ids as string[]) ?? [],
        errors: (data.errors as { index: number; error: string }[]) ?? [],
      };
    }
  }

  const setSnap = await db.collection("question_sets").doc(params.questionSetId).get();
  if (!setSnap.exists) {
    throw Errors.notFound("Target question set not found");
  }

  const topicId = (setSnap.data()?.topic_id as string | null) ?? null;
  let subjectId: string | null = null;
  if (topicId) {
    const topicSnap = await db.collection("topics").doc(topicId).get();
    if (topicSnap.exists) {
      subjectId = (topicSnap.data()?.subject_id as string | null) ?? null;
    }
  }

  const batchDocRef = db.collection("import_batches").doc();
  const now = new Date().toISOString();

  const validItems: QuestionInput[] = [];
  const errors: { index: number; error: string }[] = [];

  for (let i = 0; i < params.questions.length; i++) {
    const item: QuestionInput = {
      ...params.questions[i]!,
      questionSetId: params.questionSetId,
      displayOrder: params.questions[i]!.displayOrder ?? i + 1,
    };
    try {
      validateQuestionInput(item);
      validItems.push(item);
    } catch (err) {
      errors.push({
        index: i,
        error: err instanceof Error ? err.message : "Validation failed",
      });
    }
  }

  // Firestore WriteBatch limit is 500 operations; each question uses ~1-8 ops, so chunk at 40 questions per batch.
  const createdIds: string[] = [];
  const questionChunks = chunkArray(validItems, 40);

  for (const chunk of questionChunks) {
    const writeBatch = db.batch();
    for (const item of chunk) {
      const staged = stageStructuredQuestionInBatch(db, writeBatch, item, now, {
        subjectId,
        topicId,
        importBatchId: batchDocRef.id,
      });
      createdIds.push(staged.id);
    }
    await writeBatch.commit();
  }

  const batchStatus =
    errors.length === 0
      ? "completed"
      : createdIds.length === 0
        ? "failed"
        : "partial";

  await batchDocRef.set({
    admin_id: params.adminId,
    subject_id: subjectId,
    topic_id: topicId,
    question_set_id: params.questionSetId,
    status: batchStatus,
    source_type: params.sourceType ?? "paste",
    total_parsed: params.questions.length,
    imported_count: createdIds.length,
    failed_count: errors.length,
    errors,
    question_ids: createdIds,
    idempotency_key: params.idempotencyKey ?? null,
    created_at: now,
  });

  return {
    batchId: batchDocRef.id,
    duplicateSubmission: false,
    totalParsed: params.questions.length,
    importedCount: createdIds.length,
    failedCount: errors.length,
    createdIds,
    errors,
  };
}
