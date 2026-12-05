import { getAdminDb } from "@/lib/firebase/admin";
import { chunkArray, fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import {
  questionInputSchema,
  sanitizedQuestionOutputSchema,
} from "@/lib/validation/schemas";
import { Errors } from "@/lib/http/errors";
import type { SanitizedQuestionDTO } from "@/types/domain";
import type { z } from "zod";

export type QuestionInput = z.infer<typeof questionInputSchema>;

/**
 * Fetches questions for a student session from Firestore and strips all answer keys
 * and private explanations via strict Zod DTO projection.
 */
export async function fetchSanitizedQuestionsByIds(
  orderedQuestionIds: string[]
): Promise<SanitizedQuestionDTO[]> {
  if (orderedQuestionIds.length === 0) return [];

  const db = getAdminDb();
  const questionMap = await fetchDocsByIds<{
    question_type: string;
    prompt_markdown: string;
    difficulty: string;
    display_order: number;
  }>(db.collection("questions"), orderedQuestionIds);

  const chunks = chunkArray(orderedQuestionIds, 30);

  const optionsByQ = new Map<string, SanitizedQuestionDTO["options"]>();
  const imagesByQ = new Map<string, SanitizedQuestionDTO["images"]>();
  const unitRequiredByQ = new Map<string, boolean>();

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
    }
  }

  const ordered: SanitizedQuestionDTO[] = [];
  for (const id of orderedQuestionIds) {
    const q = questionMap.get(id);
    if (!q) continue;

    const opts = (optionsByQ.get(id) ?? []).sort((a, b) => a.display_order - b.display_order);

    const dto = sanitizedQuestionOutputSchema.parse({
      id: q.id,
      question_type: q.question_type,
      prompt_markdown: q.prompt_markdown,
      difficulty: q.difficulty,
      display_order: Number(q.display_order ?? 1),
      options: opts,
      images: imagesByQ.get(id) ?? [],
      requires_unit: unitRequiredByQ.get(id) ?? false,
    });
    ordered.push(dto);
  }

  return ordered;
}

/**
 * Creates a structured question along with options, answer keys, and attached images
 * atomically in a Firestore WriteBatch.
 */
export async function createStructuredQuestion(input: QuestionInput) {
  if (input.questionType === "mcq") {
    const opts = input.options ?? [];
    if (opts.length < 2) {
      throw Errors.validation("MCQ questions require at least 2 options.");
    }
    const correctCount = opts.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      throw Errors.validation("MCQ questions require exactly 1 correct option.");
    }
  } else if (input.questionType === "short_answer" && !input.shortAnswers) {
    throw Errors.validation("Short-answer questions require an expected answer.");
  } else if (input.questionType === "numerical" && !input.numericalAnswer) {
    throw Errors.validation("Numerical questions require a numerical answer configuration.");
  }

  const db = getAdminDb();
  const now = new Date().toISOString();
  const batch = db.batch();

  const qRef = db.collection("questions").doc();
  const questionDoc = {
    question_set_id: input.questionSetId,
    question_type: input.questionType,
    prompt_markdown: input.promptMarkdown,
    difficulty: input.difficulty,
    display_order: input.displayOrder,
    status: input.status,
    explanation_private: input.explanationPrivate ?? null,
    metadata: {},
    created_at: now,
    updated_at: now,
  };
  batch.set(qRef, questionDoc);

  if (input.questionType === "mcq" && input.options) {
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
    const allTexts = [input.shortAnswers.expected, ...input.shortAnswers.alternatives];
    for (const txt of allTexts) {
      const ansRef = db.collection("accepted_answers").doc();
      batch.set(ansRef, {
        question_id: qRef.id,
        correct_option_id: null,
        answer_text: txt,
        case_sensitive: input.shortAnswers.caseSensitive,
        trim_whitespace: input.shortAnswers.trimWhitespace,
        collapse_whitespace: input.shortAnswers.collapseWhitespace,
        numeric_value: null,
        numeric_tolerance: 0,
        tolerance_type: "absolute",
        expected_unit: null,
        unit_required: false,
        created_at: now,
      });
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

  await batch.commit();
  return { id: qRef.id, ...questionDoc };
}
