import { getAdminDb } from "@/lib/firebase/admin";
import { chunkArray, fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import {
  mapAcceptedAnswerDoc,
  verifySubmittedAnswer,
  type AcceptedAnswerRecord,
} from "@/modules/answer-verification";
import { calculatePercentage } from "@/modules/scoring-engine";
import { sanitizedQuestionOutputSchema } from "@/lib/validation/schemas";
import { DomainError, Errors } from "@/lib/http/errors";
import { shuffleArray, shuffleMcqOptions } from "@/lib/utils/shuffle";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";

export async function fetchSanitizedPracticeQuestions(
  orderedIds: string[],
  attemptId?: string
): Promise<SanitizedQuestionDTO[]> {
  if (orderedIds.length === 0) return [];
  const db = getAdminDb();

  const qMap = await fetchDocsByIds<{
    question_type: string;
    prompt_markdown: string;
    difficulty: string;
  }>(db.collection("practice_questions"), orderedIds);

  const optsMap = new Map<string, SanitizedQuestionDTO["options"]>();
  const imgsMap = new Map<string, SanitizedQuestionDTO["images"]>();
  const unitReq = new Set<string>();

  for (const chunk of chunkArray(orderedIds, 30)) {
    const [optSnaps, imgSnaps, ansSnaps] = await Promise.all([
      db.collection("practice_question_options").where("practice_question_id", "in", chunk).get(),
      db.collection("question_images").where("practice_question_id", "in", chunk).get(),
      db.collection("practice_accepted_answers").where("practice_question_id", "in", chunk).get(),
    ]);

    for (const o of optSnaps.docs) {
      const d = o.data();
      const qid = d.practice_question_id as string;
      const arr = optsMap.get(qid) ?? [];
      arr.push({
        id: o.id,
        option_label: d.option_label as string,
        option_text: d.option_text as string,
        display_order: Number(d.display_order ?? 1),
      });
      optsMap.set(qid, arr);
    }

    for (const img of imgSnaps.docs) {
      const d = img.data();
      const qid = d.practice_question_id as string;
      const arr = imgsMap.get(qid) ?? [];
      arr.push({
        id: img.id,
        public_url: d.public_url as string,
        alt_text: (d.alt_text as string) ?? "",
        width: (d.width as number | null) ?? null,
        height: (d.height as number | null) ?? null,
      });
      imgsMap.set(qid, arr);
    }

    for (const u of ansSnaps.docs) {
      if (u.data().unit_required) {
        unitReq.add(u.data().practice_question_id as string);
      }
    }
  }

  const result: SanitizedQuestionDTO[] = [];
  orderedIds.forEach((id, idx) => {
    const q = qMap.get(id);
    if (!q) return;
    const sortedOpts = (optsMap.get(id) ?? []).sort((a, b) => a.display_order - b.display_order);
    const opts = shuffleMcqOptions(sortedOpts, attemptId ? `${attemptId}:${id}` : undefined);
    result.push(
      sanitizedQuestionOutputSchema.parse({
        id: q.id,
        question_type: q.question_type,
        prompt_markdown: q.prompt_markdown,
        difficulty: q.difficulty,
        display_order: idx + 1,
        options: opts,
        images: imgsMap.get(id) ?? [],
        requires_unit: unitReq.has(id),
      })
    );
  });
  return result;
}

export async function startPracticeAttempt(params: {
  studentId: string;
  subjectId: string;
  topicId?: string | null;
  questionCount: number;
}) {
  const db = getAdminDb();

  let setsSnap;
  if (params.topicId) {
    setsSnap = await db
      .collection("practice_question_sets")
      .where("subject_id", "==", params.subjectId)
      .where("topic_id", "==", params.topicId)
      .where("is_published", "==", true)
      .get();
  } else {
    setsSnap = await db
      .collection("practice_question_sets")
      .where("subject_id", "==", params.subjectId)
      .where("is_published", "==", true)
      .get();
  }

  const setIds = setsSnap.docs.map((s) => s.id);
  if (setIds.length === 0) {
    throw Errors.unprocessable("No published practice sets available for this selection.");
  }

  const ids: string[] = [];
  for (const chunk of chunkArray(setIds, 30)) {
    const qSnap = await db
      .collection("practice_questions")
      .where("practice_question_set_id", "in", chunk)
      .where("status", "==", "published")
      .get();
    for (const doc of qSnap.docs) {
      ids.push(doc.id);
    }
  }

  if (ids.length === 0) {
    throw Errors.unprocessable("No published practice questions available.");
  }

  const shuffledIds = shuffleArray(ids);
  const selectedIds = shuffledIds.slice(0, Math.min(params.questionCount, shuffledIds.length));

  const now = new Date().toISOString();
  const attemptRef = db.collection("practice_attempts").doc();
  await attemptRef.set({
    student_id: params.studentId,
    subject_id: params.subjectId,
    topic_id: params.topicId ?? null,
    practice_question_set_id: setIds[0] ?? null,
    status: "in_progress",
    question_snapshot: selectedIds,
    total_questions: selectedIds.length,
    answered_count: 0,
    correct_count: 0,
    incorrect_count: 0,
    score_percentage: 0,
    started_at: now,
    last_heartbeat_at: now,
    completed_at: null,
    active_duration_seconds: 0,
    created_at: now,
  });

  const questions = await fetchSanitizedPracticeQuestions(selectedIds, attemptRef.id);

  return {
    attemptId: attemptRef.id,
    status: "in_progress",
    totalQuestions: selectedIds.length,
    answeredCount: 0,
    correctCount: 0,
    incorrectCount: 0,
    scorePercentage: 0,
    questions,
  };
}

export async function submitPracticeAnswer(params: {
  studentId: string;
  attemptId: string;
  questionId: string;
  answer: SubmittedAnswerPayload;
  timeSpentSeconds: number;
  idempotencyKey?: string;
}) {
  const db = getAdminDb();

  const ansSnap = await db
    .collection("practice_accepted_answers")
    .where("practice_question_id", "==", params.questionId)
    .get();

  const acceptedRows: AcceptedAnswerRecord[] = ansSnap.docs.map((d) =>
    mapAcceptedAnswerDoc(d.id, d.data())
  );

  const isCorrect = verifySubmittedAnswer(params.answer, acceptedRows);

  return db.runTransaction(async (tx) => {
    const attemptRef = db.collection("practice_attempts").doc(params.attemptId);
    const respRef = db
      .collection("practice_responses")
      .doc(`${params.attemptId}__${params.questionId}`);

    const [attemptSnap, existingRespSnap, allResponsesSnap] = await Promise.all([
      tx.get(attemptRef),
      tx.get(respRef),
      tx.get(
        db.collection("practice_responses").where("practice_attempt_id", "==", params.attemptId)
      ),
    ]);

    if (!attemptSnap.exists || attemptSnap.data()?.student_id !== params.studentId) {
      throw Errors.notFound("Practice attempt not found", "ATTEMPT_NOT_FOUND");
    }

    const attempt = attemptSnap.data()!;
    if (existingRespSnap.exists) {
      return {
        alreadyRecorded: true,
        isCorrect: Boolean(existingRespSnap.data()?.is_correct),
        attemptStatus: attempt.status as string,
        answeredCount: Number(attempt.answered_count ?? 0),
        totalQuestions: Number(attempt.total_questions ?? 0),
        correctCount: Number(attempt.correct_count ?? 0),
        incorrectCount: Number(attempt.incorrect_count ?? 0),
        scorePercentage: Number(attempt.score_percentage ?? 0),
        completed: attempt.status === "completed",
      };
    }

    if (attempt.status !== "in_progress") {
      throw Errors.conflict("This practice session is already completed", "ATTEMPT_NOT_IN_PROGRESS");
    }

    const snapshot = (attempt.question_snapshot as string[]) ?? [];
    if (!snapshot.includes(params.questionId)) {
      throw new DomainError(
        "QUESTION_NOT_IN_ATTEMPT",
        "Question does not belong to this practice session",
        400
      );
    }

    let prevCorrect = 0;
    for (const r of allResponsesSnap.docs) {
      if (r.data().is_correct) prevCorrect++;
    }

    const totalQuestions = Number(attempt.total_questions);
    const answeredCount = allResponsesSnap.size + 1;
    const correctCount = prevCorrect + (isCorrect ? 1 : 0);
    const incorrectCount = answeredCount - correctCount;
    const completed = answeredCount >= totalQuestions;
    const score = completed
      ? calculatePercentage(correctCount, totalQuestions)
      : calculatePercentage(correctCount, answeredCount);
    const now = new Date().toISOString();

    tx.set(respRef, {
      practice_attempt_id: params.attemptId,
      practice_question_id: params.questionId,
      student_id: params.studentId,
      submitted_answer: params.answer,
      is_correct: isCorrect,
      time_spent_seconds: Math.max(0, params.timeSpentSeconds),
      idempotency_key: params.idempotencyKey ?? null,
      answered_at: now,
    });

    tx.update(attemptRef, {
      status: completed ? "completed" : "in_progress",
      answered_count: answeredCount,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      score_percentage: score,
      completed_at: completed ? now : null,
      last_heartbeat_at: now,
    });

    return {
      alreadyRecorded: false,
      isCorrect,
      attemptStatus: completed ? "completed" : "in_progress",
      answeredCount,
      totalQuestions,
      correctCount,
      incorrectCount,
      scorePercentage: score,
      completed,
    };
  });
}

export async function terminatePracticeAttempt(studentId: string, attemptId: string) {
  const db = getAdminDb();
  const attemptRef = db.collection("practice_attempts").doc(attemptId);
  const snap = await attemptRef.get();
  if (!snap.exists || snap.data()?.student_id !== studentId) {
    throw Errors.notFound("Practice session not found", "ATTEMPT_NOT_FOUND");
  }
  if (snap.data()?.status === "in_progress") {
    await attemptRef.update({
      status: "abandoned",
      terminated_at: new Date().toISOString(),
    });
  }
  return { terminated: true };
}
