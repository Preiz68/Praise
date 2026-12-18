"use client";

import type { SubmittedAnswerPayload } from "@/types/domain";
import type { OfflineQuestionRecord } from "@/types/offline";

async function sha256Hex(input: string): Promise<string> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    return "";
  }
  const bytes = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeTextForHash(raw: string, caseSensitive: boolean): string {
  const collapsed = raw.normalize("NFC").trim().replace(/\s+/g, " ");
  return caseSensitive ? collapsed : collapsed.toLowerCase();
}

export interface LocalGradingResult {
  correctCount: number;
  totalQuestions: number;
  scorePercentage: number;
}

export async function gradeSingleQuestionLocally(
  q: OfflineQuestionRecord,
  ans: SubmittedAnswerPayload
): Promise<boolean> {
  const check = q.offlineCheck;
  if (!check || check.digests.length === 0) return false;

  let candidate = "";
  if (ans.questionType === "mcq" && ans.selectedOptionId) {
    candidate = ans.selectedOptionId;
  } else if (ans.questionType === "multiple_select" && ans.selectedOptionIds?.length) {
    candidate = [...new Set(ans.selectedOptionIds)].sort().join(",");
  } else if (ans.questionType === "short_answer" && ans.textAnswer) {
    candidate = normalizeTextForHash(ans.textAnswer, Boolean(check.caseSensitive));
  } else if (ans.questionType === "numerical" && ans.numericValue) {
    candidate = ans.numericValue.trim();
  }

  if (!candidate) return false;

  const hash = await sha256Hex(`${check.salt}:${candidate}`);
  return Boolean(hash && check.digests.includes(hash));
}

/**
 * Computes a provisional offline score using salted SHA-256 answer digests.
 * Official scores, mastery unlocks, and rankings remain strictly server-authoritative.
 */
export async function gradeQuestionsLocally(
  questions: OfflineQuestionRecord[],
  answers: Record<string, SubmittedAnswerPayload>
): Promise<LocalGradingResult> {
  let correctCount = 0;

  for (const q of questions) {
    const ans = answers[q.id];
    if (!ans) continue;
    if (await gradeSingleQuestionLocally(q, ans)) {
      correctCount += 1;
    }
  }

  const totalQuestions = questions.length;
  const scorePercentage =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 10000) / 100 : 0;

  return {
    correctCount,
    totalQuestions,
    scorePercentage,
  };
}
