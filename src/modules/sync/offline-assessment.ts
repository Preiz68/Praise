import { getAdminDb } from "@/lib/firebase/admin";
import { chunkArray } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import { shuffleArray } from "@/lib/utils/shuffle";
import { fetchSanitizedQuestionsByIds } from "@/modules/question-bank/service";
import { getAssessmentSecurityConfig } from "@/modules/assessment-security/config";
import {
  mapAcceptedAnswerDoc,
  verifySubmittedAnswer,
  type AcceptedAnswerRecord,
} from "@/modules/answer-verification";
import { calculatePercentage } from "@/modules/scoring-engine";
import { getDifficultyTimingsConfig } from "@/modules/timing-engine";
import type { QuestionDifficulty, SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";

/**
 * NOTE ON SECURITY MODEL:
 * Client-side clocks and local device records are NOT fully trustworthy.
 * Offline formal assessment attempts are strictly flagged `pending_integrity_review: true`
 * and NEVER grant permanent topic unlocks, mastery progression, or ranking updates
 * until reviewed and approved on the server.
 */

export async function prepareOfflineAssessmentSnapshot(params: {
  studentId: string;
  topicId: string;
}): Promise<{
  attemptId: string;
  topicId: string;
  subjectId: string;
  questionSetId: string;
  assessmentVersion: number;
  questionOrder: string[];
  questions: SanitizedQuestionDTO[];
  startedAt: string;
  expiresAt: string | null;
}> {
  const db = getAdminDb();

  const [topicSnap, securityConfig, setsSnap] = await Promise.all([
    db.collection("topics").doc(params.topicId).get(),
    getAssessmentSecurityConfig(),
    db
      .collection("question_sets")
      .where("topic_id", "==", params.topicId)
      .where("is_active", "==", true)
      .where("is_published", "==", true)
      .limit(1)
      .get(),
  ]);

  if (!topicSnap.exists || !topicSnap.data()?.is_published) {
    throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
  }

  // Monitored official quizzes with compulsory camera/mic require live connectivity by default
  if (securityConfig.requireCameraPermission || securityConfig.requireMicrophonePermission) {
    throw Errors.forbidden(
      "This assessment requires compulsory camera/microphone monitoring and must be taken online."
    );
  }

  if (setsSnap.empty) {
    throw Errors.notFound("No active question set found for this topic.", "NOT_FOUND");
  }

  const setDoc = setsSnap.docs[0]!;
  const setData = setDoc.data();
  if (setData.offline_policy !== "offline_assessment") {
    throw Errors.forbidden(
      "Offline formal assessment is disabled for this question set. Please take this exam online."
    );
  }

  const subjectId = String(topicSnap.data()?.subject_id ?? "");
  const displayOrder = Number(topicSnap.data()?.display_order ?? 1);
  if (displayOrder > 1) {
    const unlockSnap = await db
      .collection("permanent_topic_unlocks")
      .doc(`${params.studentId}__${params.topicId}`)
      .get();
    if (!unlockSnap.exists) {
      throw Errors.forbidden("You must unlock this topic before starting its assessment.");
    }
  }

  const qSnaps = await db
    .collection("questions")
    .where("question_set_id", "==", setDoc.id)
    .where("status", "==", "published")
    .get();

  if (qSnaps.empty) {
    throw Errors.notFound("No published questions available.", "NO_PUBLISHED_QUESTIONS");
  }

  const sortedIds = qSnaps.docs
    .sort((a, b) => Number(a.data().display_order ?? 0) - Number(b.data().display_order ?? 0))
    .map((d) => d.id);

  const attemptRef = db.collection("assessment_attempts").doc();
  const questionOrder = shuffleArray(sortedIds, attemptRef.id);
  const questions = await fetchSanitizedQuestionsByIds(questionOrder, {
    shuffleOptionsSeedPrefix: attemptRef.id,
  });

  const timingsConfig = await getDifficultyTimingsConfig();
  const totalSeconds = questions.reduce(
    (sum, q) => sum + (q.allocated_seconds ?? timingsConfig[q.difficulty as QuestionDifficulty] ?? 60),
    0
  );

  const now = new Date();
  const startedAt = now.toISOString();
  const expiresAt =
    totalSeconds > 0 ? new Date(now.getTime() + totalSeconds * 1000).toISOString() : null;
  const assessmentVersion = Number(setData.version ?? 1);

  await attemptRef.set({
    student_id: params.studentId,
    subject_id: subjectId,
    topic_id: params.topicId,
    question_set_id: setDoc.id,
    assessment_version: assessmentVersion,
    mode: "offline_snapshot",
    question_order: questionOrder,
    status: "in_progress",
    total_questions: questions.length,
    answered_count: 0,
    correct_count: 0,
    incorrect_count: 0,
    score_percentage: 0,
    is_qualified: false,
    pending_integrity_review: true,
    started_at: startedAt,
    expires_at: expiresAt,
    completed_at: null,
    active_duration_seconds: 0,
    created_at: startedAt,
  });

  return {
    attemptId: attemptRef.id,
    topicId: params.topicId,
    subjectId,
    questionSetId: setDoc.id,
    assessmentVersion,
    questionOrder,
    questions,
    startedAt,
    expiresAt,
  };
}

export async function submitOfflineAssessmentSnapshot(params: {
  studentId: string;
  operationId: string;
  attemptId: string;
  answers: Record<string, SubmittedAnswerPayload>;
  integrityEvents: Array<{
    eventType: string;
    clientTimestamp: string;
    details?: Record<string, unknown>;
  }>;
  completedAt: string;
}): Promise<{
  alreadyProcessed: boolean;
  attemptId: string;
  scorePercentage: number;
  pendingIntegrityReview: true;
}> {
  const db = getAdminDb();
  const opRef = db.collection("sync_operations").doc(`${params.studentId}__${params.operationId}`);
  const existingOp = await opRef.get();
  if (existingOp.exists) {
    return {
      alreadyProcessed: true,
      attemptId: params.attemptId,
      scorePercentage: Number(existingOp.data()?.score_percentage ?? 0),
      pendingIntegrityReview: true,
    };
  }

  const attemptRef = db.collection("assessment_attempts").doc(params.attemptId);
  const attemptSnap = await attemptRef.get();
  if (!attemptSnap.exists) {
    throw Errors.notFound("Assessment attempt not found.", "ATTEMPT_NOT_FOUND");
  }

  const attemptData = attemptSnap.data()!;
  if (attemptData.student_id !== params.studentId) {
    throw Errors.forbidden("You do not own this assessment attempt.");
  }
  if (attemptData.mode !== "offline_snapshot") {
    throw Errors.forbidden("This attempt was not issued for offline submission.");
  }
  if (attemptData.status === "completed") {
    return {
      alreadyProcessed: true,
      attemptId: params.attemptId,
      scorePercentage: Number(attemptData.score_percentage ?? 0),
      pendingIntegrityReview: true,
    };
  }

  const questionOrder = Array.isArray(attemptData.question_order)
    ? (attemptData.question_order as string[])
    : Object.keys(params.answers);

  const answerKeyMap = new Map<string, AcceptedAnswerRecord[]>();
  for (const chunk of chunkArray(questionOrder, 30)) {
    const snap = await db
      .collection("accepted_answers")
      .where("question_id", "in", chunk)
      .get();
    for (const d of snap.docs) {
      const qid = String(d.data().question_id ?? "");
      const list = answerKeyMap.get(qid) ?? [];
      list.push(mapAcceptedAnswerDoc(d.id, d.data()));
      answerKeyMap.set(qid, list);
    }
  }

  let correctCount = 0;
  let answeredCount = 0;
  const graded: Array<{ questionId: string; isCorrect: boolean; payload: SubmittedAnswerPayload }> =
    [];

  for (const qId of questionOrder) {
    const payload = params.answers[qId];
    if (!payload) continue;
    answeredCount += 1;
    const keys = answerKeyMap.get(qId) ?? [];
    const isCorrect = keys.length > 0 ? verifySubmittedAnswer(payload, keys) : false;
    if (isCorrect) correctCount += 1;
    graded.push({ questionId: qId, isCorrect, payload });
  }

  const totalQuestions = questionOrder.length;
  const incorrectCount = Math.max(0, totalQuestions - correctCount);
  const scorePercentage = calculatePercentage(correctCount, totalQuestions);
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const txOp = await tx.get(opRef);
    if (txOp.exists) return;

    // Hold progression & ranking: mark pending_integrity_review: true and is_qualified: false
    // until an administrator reviews and approves the offline attempt.
    tx.update(attemptRef, {
      status: "completed",
      answered_count: answeredCount,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      score_percentage: scorePercentage,
      is_qualified: false,
      pending_integrity_review: true,
      integrity_review_status: "pending",
      completed_at: params.completedAt,
      synced_at: now,
    });

    for (const item of graded) {
      const respRef = db
        .collection("assessment_responses")
        .doc(`${params.attemptId}__${item.questionId}`);
      tx.set(respRef, {
        attempt_id: params.attemptId,
        student_id: params.studentId,
        question_id: item.questionId,
        submitted_payload: item.payload,
        is_correct: item.isCorrect,
        answered_at: params.completedAt,
      });
    }

    const reviewRef = db.collection("assessment_integrity_reviews").doc(params.attemptId);
    tx.set(reviewRef, {
      attempt_id: params.attemptId,
      student_id: params.studentId,
      topic_id: attemptData.topic_id,
      subject_id: attemptData.subject_id,
      status: "pending",
      reason: "offline_assessment_submission",
      client_integrity_events: params.integrityEvents.slice(0, 100),
      score_percentage: scorePercentage,
      created_at: now,
    });

    tx.set(opRef, {
      student_id: params.studentId,
      operation_id: params.operationId,
      type: "offline_assessment_submit",
      attempt_id: params.attemptId,
      score_percentage: scorePercentage,
      processed_at: now,
    });
  });

  return {
    alreadyProcessed: false,
    attemptId: params.attemptId,
    scorePercentage,
    pendingIntegrityReview: true,
  };
}
