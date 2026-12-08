import { getAdminDb } from "@/lib/firebase/admin";
import type { AcceptedAnswerConfigItem } from "@/lib/math/engine/types";

export interface ShortAnswerPayloadInput {
  expected?: string;
  alternatives?: string[];
  acceptedAnswers?: AcceptedAnswerConfigItem[];
  allowEquivalentForms?: boolean;
  allowEquivalentNotation?: boolean;
  caseSensitive?: boolean;
  trimWhitespace?: boolean;
  collapseWhitespace?: boolean;
  maxLength?: number | null;
  requiredUnit?: string | null;
  allowMissingUnit?: boolean;
}

/**
 * Expands either the new rich `acceptedAnswers[]` array or legacy `expected` + `alternatives[]`
 * into uniform `accepted_answers` Firestore documents.
 */
export function buildShortAnswerFirestoreRows(
  questionId: string,
  shortAnswers: ShortAnswerPayloadInput,
  nowIso: string
): Record<string, unknown>[] {
  const defaultMode = shortAnswers.allowEquivalentForms ? "symbolic" : "exact";
  const items: AcceptedAnswerConfigItem[] =
    shortAnswers.acceptedAnswers && shortAnswers.acceptedAnswers.length > 0
      ? shortAnswers.acceptedAnswers
      : [
          ...(shortAnswers.expected ? [shortAnswers.expected] : []),
          ...(shortAnswers.alternatives ?? []),
        ].map((expr) => ({
          expression: expr,
          format: "plain" as const,
          equivalenceMode: defaultMode,
          tolerance: 0,
          toleranceType: "absolute" as const,
        }));

  return items
    .map((item) => ({ ...item, expression: item.expression.trim() }))
    .filter((item) => item.expression.length > 0)
    .map((item) => ({
      question_id: questionId,
      correct_option_id: null,
      answer_text: item.expression,
      format: item.format ?? "plain",
      equivalence_mode: item.equivalenceMode ?? defaultMode,
      allow_equivalent_forms:
        (item.equivalenceMode ?? defaultMode) !== "exact" ||
        Boolean(shortAnswers.allowEquivalentForms),
      allow_equivalent_notation: shortAnswers.allowEquivalentNotation ?? true,
      case_sensitive: shortAnswers.caseSensitive ?? false,
      trim_whitespace: shortAnswers.trimWhitespace ?? true,
      collapse_whitespace: shortAnswers.collapseWhitespace ?? true,
      max_length: shortAnswers.maxLength ?? null,
      numeric_value: null,
      numeric_tolerance: item.tolerance ?? 0,
      tolerance_type: item.toleranceType ?? "absolute",
      expected_unit: shortAnswers.requiredUnit?.trim() || null,
      unit_required: Boolean(shortAnswers.requiredUnit?.trim()),
      allow_missing_unit: Boolean(shortAnswers.allowMissingUnit),
      created_at: nowIso,
    }));
}

/**
 * Idempotent backward-compatible migration for legacy single-answer `accepted_answers` rows.
 * Never modifies historical `assessment_responses` or `assessment_attempts`.
 */
export async function migrateLegacyAcceptedAnswers(): Promise<{
  scanned: number;
  migrated: number;
}> {
  const db = getAdminDb();
  const snap = await db.collection("accepted_answers").get();
  let migrated = 0;
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.answer_text !== null && d.answer_text !== undefined && !d.equivalence_mode) {
      batch.set(
        doc.ref,
        {
          format: d.format ?? "plain",
          equivalence_mode: "exact",
          allow_equivalent_forms: false,
          migrated_at: new Date().toISOString(),
        },
        { merge: true }
      );
      migrated++;
      ops++;
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
  }

  if (ops > 0) {
    await batch.commit();
  }

  return { scanned: snap.size, migrated };
}
