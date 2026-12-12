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
    const check = q.offlineCheck;
    if (!ans || !check || check.digests.length === 0) continue;

    let candidate = "";
    if (ans.questionType === "mcq" && ans.selectedOptionId) {
      candidate = ans.selectedOptionId;
    } else if (ans.questionType === "short_answer" && ans.textAnswer) {
      candidate = normalizeTextForHash(ans.textAnswer, Boolean(check.caseSensitive));
    } else if (ans.questionType === "numerical" && ans.numericValue) {
      candidate = ans.numericValue.trim();
    }

    if (!candidate) continue;

    const hash = await sha256Hex(`${check.salt}:${candidate}`);
    if (hash && check.digests.includes(hash)) {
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
