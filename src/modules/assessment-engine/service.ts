import { randomUUID } from "node:crypto";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  mapAcceptedAnswerDoc,
  validateSubmittedAnswerWithDetails,
  type AcceptedAnswerRecord,
} from "@/modules/answer-verification";
import { fetchSanitizedQuestionsByIds } from "@/modules/question-bank/service";
import { calculatePercentage } from "@/modules/scoring-engine";
import { resolveTopicState } from "@/modules/progression-engine";
import { DomainError, Errors } from "@/lib/http/errors";
import { shuffleArray } from "@/lib/utils/shuffle";
import {
  ASSESSMENT_SECURITY_DOC_ID,
  normalizeAssessmentSecurityConfig,
} from "@/modules/assessment-security/config";
import {
  recordIntegrityEvent,
  type IntegrityEventRecord,
} from "@/modules/assessment-security/integrity-log";
import {
  evaluateIntegrityEvidence,
  evaluateReviewTrigger,
} from "@/modules/assessment-security/evidence-engine";
import { stageIntegrityReviewInTransaction } from "@/modules/assessment-security/review-service";
import {
  assertValidLifecycleTransition,
  resolveLifecycleStateFromAttemptDoc,
  type TerminationReason,
} from "@/modules/assessment-security/state-machine";
import {
  computeTotalAssessmentSeconds,
  DEFAULT_DIFFICULTY_TIMINGS,
  resolveQuestionTiming,
  type DifficultyTimingsMap,
  type ResolvedQuestionTiming,
} from "@/modules/timing-engine";
import type {
  AnswerVerificationResult,
  QuestionDifficulty,
  SubmittedAnswerPayload,
  TopicState,
} from "@/types/domain";

export async function startOrResumeTopicAssessment(
  studentId: string,
  topicId: string,
  questionCount?: number,
  clientSessionId?: string
) {
  const db = getAdminDb();

  const txResult = await db.runTransaction(async (tx) => {
    const profileRef = db.collection("profiles").doc(studentId);
    const topicRef = db.collection("topics").doc(topicId);

    const [profileSnap, topicSnap] = await Promise.all([tx.get(profileRef), tx.get(topicRef)]);

    if (!profileSnap.exists || !profileSnap.data()?.is_active) {
      throw Errors.accountInactive();
    }
    if (!topicSnap.exists || !topicSnap.data()?.is_published) {
      throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
    }

    const studentDisplayName = String(profileSnap.data()?.full_name ?? "Student");
    const topicData = topicSnap.data()!;
    const subjectId = topicData.subject_id as string;
    const subjectRef = db.collection("subjects").doc(subjectId);
    const subjectSnap = await tx.get(subjectRef);
    if (!subjectSnap.exists || !subjectSnap.data()?.is_published) {
      throw Errors.notFound("Subject not found", "SUBJECT_NOT_FOUND");
    }

    // Deterministic per-(student, topic) lock + global active-assessment lock per student
    const compositeKey = `${studentId}__${topicId}`;
    const unlockRef = db.collection("permanent_topic_unlocks").doc(compositeKey);
    const lockRef = db.collection("student_topic_locks").doc(compositeKey);
    const globalLockRef = db.collection("student_active_assessment_locks").doc(studentId);

    const [
      lockSnap,
      globalLockSnap,
      subjectTopicsSnap,
      unlockSnap,
      inProgressSnap,
      allAttemptsSnap,
      setsSnap,
      timingsSettingsSnap,
      securitySettingsSnap,
    ] = await Promise.all([
      tx.get(lockRef),
      tx.get(globalLockRef),
      tx.get(
        db
          .collection("topics")
          .where("subject_id", "==", subjectId)
          .where("is_published", "==", true)
      ),
      tx.get(unlockRef),
      tx.get(
        db
          .collection("assessment_attempts")
          .where("student_id", "==", studentId)
          .where("topic_id", "==", topicId)
          .where("status", "==", "in_progress")
          .limit(1)
      ),
      tx.get(
        db
          .collection("assessment_attempts")
          .where("student_id", "==", studentId)
          .where("topic_id", "==", topicId)
      ),
      tx.get(
        db
          .collection("question_sets")
          .where("topic_id", "==", topicId)
          .where("is_published", "==", true)
          .where("is_active", "==", true)
      ),
      tx.get(db.collection("platform_settings").doc("difficulty_timings")),
      tx.get(db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID)),
    ]);

    const securityConfig = normalizeAssessmentSecurityConfig(
      securitySettingsSnap.exists
        ? (securitySettingsSnap.data()?.value as Record<string, unknown> | undefined)
        : undefined
    );

    const rawTimings = timingsSettingsSnap.exists
      ? (timingsSettingsSnap.data()?.value as Partial<DifficultyTimingsMap> | undefined)
      : undefined;
    const timingsConfig: DifficultyTimingsMap = {
      ...DEFAULT_DIFFICULTY_TIMINGS,
      ...(rawTimings ?? {}),
    };

    const sortedSubjectTopics = subjectTopicsSnap.docs
      .map((d) => ({ id: d.id, display_order: Number(d.data().display_order ?? 1) }))
      .sort((a, b) => a.display_order - b.display_order);

    const isFirstTopic = sortedSubjectTopics[0]?.id === topicId;
    if (!unlockSnap.exists && !isFirstTopic) {
      throw Errors.topicLocked();
    }

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const heartbeatTimeoutMs = securityConfig.heartbeatTimeoutSeconds * 1000;

    // Global single-session lock check across topics (read all candidate attempts before any writes)
    const globalActiveAttemptId = globalLockSnap.exists
      ? (globalLockSnap.data()?.active_attempt_id as string | null | undefined)
      : null;
    const lockedAttemptId = lockSnap.exists
      ? (lockSnap.data()?.active_attempt_id as string | null | undefined)
      : null;

    const [globalAttemptSnap, lockedAttemptSnap] = await Promise.all([
      globalActiveAttemptId && globalActiveAttemptId !== (lockedAttemptId ?? null)
        ? tx.get(db.collection("assessment_attempts").doc(globalActiveAttemptId))
        : Promise.resolve(null),
      lockedAttemptId
        ? tx.get(db.collection("assessment_attempts").doc(lockedAttemptId))
        : Promise.resolve(null),
    ]);

    let expiredGlobalAttempt: {
      ref: FirebaseFirestore.DocumentReference;
      id: string;
      topicId: string;
      sessionId: string | null;
    } | null = null;

    if (
      globalAttemptSnap &&
      globalAttemptSnap.exists &&
      resolveLifecycleStateFromAttemptDoc(globalAttemptSnap.data()) === "ACTIVE"
    ) {
      const gData = globalAttemptSnap.data()!;
      const gLastHb = gData.last_heartbeat_at ? Date.parse(String(gData.last_heartbeat_at)) : nowMs;
      if (nowMs - gLastHb > heartbeatTimeoutMs) {
        expiredGlobalAttempt = {
          ref: globalAttemptSnap.ref,
          id: globalAttemptSnap.id,
          topicId: String(gData.topic_id),
          sessionId: (gData.active_session_id as string | null) ?? null,
        };
      } else if (securityConfig.enforceSingleSessionLock && String(gData.topic_id) !== topicId) {
        await recordIntegrityEvent({
          studentId,
          assessmentId: topicId,
          attemptId: globalAttemptSnap.id,
          sessionId: clientSessionId ?? null,
          eventType: "SESSION_CONFLICT",
          metadata: { activeTopicId: String(gData.topic_id) },
        });
        throw Errors.conflict(
          "You already have an active assessment session in progress. Complete or terminate it before starting another.",
          "ACTIVE_ASSESSMENT_SESSION_EXISTS"
        );
      }
    }

    let existingDoc =
      lockedAttemptSnap &&
      lockedAttemptSnap.exists &&
      lockedAttemptSnap.data()?.status === "in_progress"
        ? lockedAttemptSnap
        : !inProgressSnap.empty
          ? inProgressSnap.docs[0]!
          : null;

    let expiredExistingAttempt: {
      ref: FirebaseFirestore.DocumentReference;
      id: string;
      sessionId: string | null;
    } | null = null;

    // Check if the existing in-progress attempt's heartbeat lease expired
    if (existingDoc) {
      const eData = existingDoc.data()!;
      const lastHbMs = eData.last_heartbeat_at ? Date.parse(String(eData.last_heartbeat_at)) : nowMs;
      if (nowMs - lastHbMs > heartbeatTimeoutMs) {
        expiredExistingAttempt = {
          ref: existingDoc.ref,
          id: existingDoc.id,
          sessionId: (eData.active_session_id as string | null) ?? null,
        };
        existingDoc = null;
      }
    }

    const flushExpiredAttemptWrites = async () => {
      if (expiredGlobalAttempt) {
        tx.update(expiredGlobalAttempt.ref, {
          status: "abandoned",
          lifecycle_state: "ABANDONED",
          termination_reason: "HEARTBEAT_EXPIRED",
          terminated_at: now,
        });
        tx.set(
          db.collection("student_topic_locks").doc(`${studentId}__${expiredGlobalAttempt.topicId}`),
          { active_attempt_id: null, updated_at: now },
          { merge: true }
        );
        await recordIntegrityEvent({
          studentId,
          assessmentId: expiredGlobalAttempt.topicId,
          attemptId: expiredGlobalAttempt.id,
          sessionId: expiredGlobalAttempt.sessionId,
          eventType: "HEARTBEAT_EXPIRED",
          metadata: { reason: "stale_global_lock_expired" },
          tx,
        });
      }
      if (expiredExistingAttempt) {
        tx.update(expiredExistingAttempt.ref, {
          status: "abandoned",
          lifecycle_state: "ABANDONED",
          termination_reason: "HEARTBEAT_EXPIRED",
          terminated_at: now,
        });
        await recordIntegrityEvent({
          studentId,
          assessmentId: topicId,
          attemptId: expiredExistingAttempt.id,
          sessionId: expiredExistingAttempt.sessionId,
          eventType: "HEARTBEAT_EXPIRED",
          metadata: { reason: "attempt_lease_expired" },
          tx,
        });
      }
    };

    if (existingDoc) {
      const existing = existingDoc.data()!;
      const boundSessionId = (existing.active_session_id as string | undefined) ?? randomUUID();

      if (
        securityConfig.enforceSingleSessionLock &&
        clientSessionId &&
        existing.active_session_id &&
        clientSessionId !== existing.active_session_id
      ) {
        await recordIntegrityEvent({
          studentId,
          assessmentId: topicId,
          attemptId: existingDoc.id,
          sessionId: clientSessionId,
          eventType: "SESSION_CONFLICT",
          metadata: { reason: "mismatched_resume_session" },
        });
        throw Errors.conflict(
          "This assessment is already open in another browser session.",
          "SESSION_CONFLICT"
        );
      }

      await flushExpiredAttemptWrites();

      if (!unlockSnap.exists && isFirstTopic) {
        tx.set(unlockRef, {
          student_id: studentId,
          subject_id: subjectId,
          topic_id: topicId,
          unlocked_by_attempt_id: null,
          unlock_source: "initial_topic",
          unlocked_at: now,
        });
      }

      tx.set(
        lockRef,
        {
          student_id: studentId,
          topic_id: topicId,
          active_attempt_id: existingDoc.id,
          updated_at: now,
        },
        { merge: true }
      );
      tx.set(
        globalLockRef,
        {
          student_id: studentId,
          topic_id: topicId,
          active_attempt_id: existingDoc.id,
          active_session_id: boundSessionId,
          updated_at: now,
        },
        { merge: true }
      );
      tx.update(existingDoc.ref, {
        last_heartbeat_at: now,
        active_session_id: boundSessionId,
        lifecycle_state: "ACTIVE",
      });

      return {
        attemptId: existingDoc.id,
        sessionId: boundSessionId,
        studentDisplayName,
        securityConfig,
        resumed: true,
        status: existing.status as string,
        lifecycleState: "ACTIVE" as const,
        attemptNumber: Number(existing.attempt_number),
        questionSnapshot: (existing.question_snapshot as string[]) ?? [],
        questionTimings:
          (existing.question_timings as Record<string, ResolvedQuestionTiming> | undefined) ?? null,
        totalAllocatedSeconds: Number(existing.total_allocated_seconds ?? 0),
        deadlineAt: (existing.deadline_at as string | null) ?? null,
        serverNow: now,
        totalQuestions: Number(existing.total_questions),
        answeredCount: Number(existing.answered_count ?? 0),
        correctCount: Number(existing.correct_count ?? 0),
        incorrectCount: Number(existing.incorrect_count ?? 0),
        scorePercentage: Number(existing.score_percentage ?? 0),
        activeDurationSeconds: Number(existing.active_duration_seconds ?? 0),
        topic: {
          id: topicId,
          title: topicData.title as string,
          subjectId,
          masteryThreshold: Number(topicData.mastery_threshold ?? 90),
          subjectTitle: (subjectSnap.data()?.title as string) ?? "",
        },
      };
    }

    if (setsSnap.empty) {
      throw Errors.unprocessable(
        "No published questions are configured for this topic yet.",
        "NO_ACTIVE_QUESTION_SET"
      );
    }

    // Deterministically pick the most recently updated active published set
    const activeSet = [...setsSnap.docs].sort((a, b) =>
      String(b.data().updated_at ?? b.data().created_at ?? "").localeCompare(
        String(a.data().updated_at ?? a.data().created_at ?? "")
      )
    )[0]!;
    const questionsSnap = await tx.get(
      db
        .collection("questions")
        .where("question_set_id", "==", activeSet.id)
        .where("status", "==", "published")
    );

    if (questionsSnap.empty) {
      throw Errors.unprocessable(
        "No published questions are configured for this topic yet.",
        "NO_PUBLISHED_QUESTIONS"
      );
    }

    let orderedQIds = questionsSnap.docs
      .map((d) => ({
        id: d.id,
        display_order: Number(d.data().display_order ?? 1),
        created_at: String(d.data().created_at ?? ""),
      }))
      .sort((a, b) => a.display_order - b.display_order || a.created_at.localeCompare(b.created_at))
      .map((q) => q.id);

    let maxAttemptNum = 0;
    let hasTerminatedAttempt = false;
    for (const d of allAttemptsSnap.docs) {
      const data = d.data();
      const n = Number(data.attempt_number ?? 0);
      if (n > maxAttemptNum) maxAttemptNum = n;
      const state = resolveLifecycleStateFromAttemptDoc(data);
      if (state === "TERMINATED") hasTerminatedAttempt = true;
    }

    if (hasTerminatedAttempt && !securityConfig.allowRetakeAfterTermination) {
      throw Errors.forbidden(
        "A previous attempt for this topic was terminated. Please contact an administrator to permit a retake.",
        "RETAKE_LOCKED_AFTER_TERMINATION"
      );
    }

    const isRetake = maxAttemptNum >= 1;
    if (
      isRetake ||
      securityConfig.shuffleQuestionsOnAllAttempts ||
      topicData.assessment_config?.shuffle_questions ||
      (typeof questionCount === "number" && questionCount < orderedQIds.length)
    ) {
      orderedQIds = shuffleArray(orderedQIds);
    }
    if (typeof questionCount === "number") {
      orderedQIds = orderedQIds.slice(0, Math.min(questionCount, orderedQIds.length));
    }

    if (!unlockSnap.exists && isFirstTopic) {
      tx.set(unlockRef, {
        student_id: studentId,
        subject_id: subjectId,
        topic_id: topicId,
        unlocked_by_attempt_id: null,
        unlock_source: "initial_topic",
        unlocked_at: now,
      });
    }

    await flushExpiredAttemptWrites();

    const questionDocById = new Map(questionsSnap.docs.map((d) => [d.id, d.data()]));
    const questionTimings: Record<string, ResolvedQuestionTiming> = {};
    for (const qId of orderedQIds) {
      const qData = questionDocById.get(qId);
      questionTimings[qId] = resolveQuestionTiming({
        difficulty: (qData?.difficulty as QuestionDifficulty) ?? "medium",
        timeOverrideSeconds:
          typeof qData?.time_override_seconds === "number"
            ? qData.time_override_seconds
            : null,
        timingsConfig,
      });
    }
    const totalAllocatedSeconds = computeTotalAssessmentSeconds(Object.values(questionTimings));
    const deadlineAt =
      totalAllocatedSeconds > 0
        ? new Date(Date.now() + totalAllocatedSeconds * 1000).toISOString()
        : null;

    const sessionId = randomUUID();
    const newAttemptRef = db.collection("assessment_attempts").doc();
    const newAttemptData = {
      student_id: studentId,
      subject_id: subjectId,
      topic_id: topicId,
      question_set_id: activeSet.id,
      attempt_number: maxAttemptNum + 1,
      status: "in_progress",
      lifecycle_state: "ACTIVE",
      active_session_id: sessionId,
      termination_reason: null,
      terminated_at: null,
      question_snapshot: orderedQIds,
      question_timings: questionTimings,
      difficulty_timings_snapshot: timingsConfig,
      total_allocated_seconds: totalAllocatedSeconds,
      deadline_at: deadlineAt,
      total_questions: orderedQIds.length,
      answered_count: 0,
      correct_count: 0,
      incorrect_count: 0,
      score_percentage: 0,
      is_qualified: false,
      started_at: now,
      last_heartbeat_at: now,
      completed_at: null,
      active_duration_seconds: 0,
      created_at: now,
    };
    tx.set(newAttemptRef, newAttemptData);
    tx.set(
      lockRef,
      {
        student_id: studentId,
        topic_id: topicId,
        active_attempt_id: newAttemptRef.id,
        updated_at: now,
      },
      { merge: true }
    );
    tx.set(
      globalLockRef,
      {
        student_id: studentId,
        topic_id: topicId,
        active_attempt_id: newAttemptRef.id,
        active_session_id: sessionId,
        updated_at: now,
      },
      { merge: true }
    );
    await recordIntegrityEvent({
      studentId,
      assessmentId: topicId,
      attemptId: newAttemptRef.id,
      sessionId,
      eventType: "ASSESSMENT_STARTED",
      metadata: {
        attemptNumber: newAttemptData.attempt_number,
        totalQuestions: orderedQIds.length,
      },
      tx,
    });

    return {
      attemptId: newAttemptRef.id,
      sessionId,
      studentDisplayName,
      securityConfig,
      resumed: false,
      status: "in_progress",
      lifecycleState: "ACTIVE" as const,
      attemptNumber: newAttemptData.attempt_number,
      questionSnapshot: orderedQIds,
      questionTimings,
      totalAllocatedSeconds,
      deadlineAt,
      serverNow: now,
      totalQuestions: orderedQIds.length,
      answeredCount: 0,
      correctCount: 0,
      incorrectCount: 0,
      scorePercentage: 0,
      activeDurationSeconds: 0,
      topic: {
        id: topicId,
        title: topicData.title as string,
        subjectId,
        masteryThreshold: Number(topicData.mastery_threshold ?? 90),
        subjectTitle: (subjectSnap.data()?.title as string) ?? "",
      },
    };
  });

  const [questions, responsesSnap] = await Promise.all([
    fetchSanitizedQuestionsByIds(txResult.questionSnapshot, {
      shuffleOptionsSeedPrefix:
        txResult.securityConfig.shuffleOptionsOnAllAttempts || txResult.attemptNumber > 1
          ? txResult.attemptId
          : undefined,
    }),
    db
      .collection("assessment_responses")
      .where("attempt_id", "==", txResult.attemptId)
      .get(),
  ]);

  const responses = responsesSnap.docs
    .map((d) => ({
      questionId: d.data().question_id as string,
      isCorrect: Boolean(d.data().is_correct),
      answeredAt: String(d.data().answered_at ?? ""),
      changeCount: Number(d.data().change_count ?? 0),
      submittedAnswer: (d.data().submitted_answer as SubmittedAnswerPayload | undefined) ?? null,
    }))
    .sort((a, b) => a.answeredAt.localeCompare(b.answeredAt));

  const questionsWithSnapshotTiming = questions.map((q) => {
    const snapTiming = txResult.questionTimings?.[q.id];
    if (!snapTiming) return q;
    return {
      ...q,
      allocated_seconds: snapTiming.effectiveDurationSeconds,
      timing_source: snapTiming.timingSource,
    };
  });

  return {
    attemptId: txResult.attemptId,
    sessionId: txResult.sessionId,
    studentDisplayName: txResult.studentDisplayName,
    securityConfig: txResult.securityConfig,
    resumed: txResult.resumed,
    status: txResult.status,
    lifecycleState: txResult.lifecycleState,
    attemptNumber: txResult.attemptNumber,
    totalAllocatedSeconds: txResult.totalAllocatedSeconds,
    deadlineAt: txResult.deadlineAt,
    serverNow: txResult.serverNow,
    totalQuestions: txResult.totalQuestions,
    answeredCount: txResult.answeredCount,
    correctCount: txResult.correctCount,
    incorrectCount: txResult.incorrectCount,
    scorePercentage: txResult.scorePercentage,
    activeDurationSeconds: txResult.activeDurationSeconds,
    topic: txResult.topic,
    questions: questionsWithSnapshotTiming,
    responses,
  };
}

export const MAX_ANSWER_CHANGES = 2;

function areSubmittedAnswersEqual(
  existing: unknown,
  incoming: SubmittedAnswerPayload
): boolean {
  if (!existing || typeof existing !== "object") return false;
  const prev = existing as Partial<SubmittedAnswerPayload>;
  if (prev.questionType !== incoming.questionType) return false;
  if (incoming.questionType === "mcq") {
    return (prev.selectedOptionId ?? "") === (incoming.selectedOptionId ?? "");
  }
  if (incoming.questionType === "multiple_select") {
    const prevSet = Array.from(new Set(prev.selectedOptionIds ?? [])).sort();
    const nextSet = Array.from(new Set(incoming.selectedOptionIds ?? [])).sort();
    return (
      prevSet.length === nextSet.length &&
      prevSet.every((id, idx) => id === nextSet[idx])
    );
  }
  if (incoming.questionType === "short_answer") {
    return (prev.textAnswer ?? "") === (incoming.textAnswer ?? "");
  }
  if (incoming.questionType === "numerical") {
    return (
      (prev.numericValue ?? "") === (incoming.numericValue ?? "") &&
      (prev.unit ?? "") === (incoming.unit ?? "")
    );
  }
  if (incoming.questionType === "essay") {
    return (prev.essayText ?? "") === (incoming.essayText ?? "");
  }
  return false;
}

export async function submitAssessmentAnswer(params: {
  studentId: string;
  attemptId: string;
  questionId: string;
  answer: SubmittedAnswerPayload;
  timeSpentSeconds: number;
  idempotencyKey?: string;
  sessionId?: string;
}): Promise<AnswerVerificationResult> {
  const db = getAdminDb();

  // Verify answer server-side against accepted_answers (or quiz_question_snapshots) before entering transaction
  const ansSnap = await db
    .collection("accepted_answers")
    .where("question_id", "==", params.questionId)
    .get();

  let acceptedRows: AcceptedAnswerRecord[] = ansSnap.docs.map((d) =>
    mapAcceptedAnswerDoc(d.id, d.data())
  );

  if (acceptedRows.length === 0) {
    const snapDoc = await db.collection("quiz_question_snapshots").doc(params.questionId).get();
    if (snapDoc.exists) {
      const snapAnswers = snapDoc.data()?.accepted_answers;
      if (Array.isArray(snapAnswers)) {
        acceptedRows = snapAnswers.map((a, idx) =>
          mapAcceptedAnswerDoc(
            typeof a.id === "string" ? a.id : `${params.questionId}-ans-${idx}`,
            a as Record<string, unknown>
          )
        );
      }
    }
  }

  const validationDetail = validateSubmittedAnswerWithDetails(params.answer, acceptedRows);
  const isCorrect = validationDetail.isCorrect;

  return db.runTransaction(async (tx) => {
    const attemptRef = db.collection("assessment_attempts").doc(params.attemptId);
    const responseRef = db
      .collection("assessment_responses")
      .doc(`${params.attemptId}__${params.questionId}`);

    const [attemptSnap, existingRespSnap, existingAttemptResponsesSnap] = await Promise.all([
      tx.get(attemptRef),
      tx.get(responseRef),
      tx.get(
        db.collection("assessment_responses").where("attempt_id", "==", params.attemptId)
      ),
    ]);

    if (!attemptSnap.exists || attemptSnap.data()?.student_id !== params.studentId) {
      throw Errors.notFound("Attempt not found", "ATTEMPT_NOT_FOUND");
    }

    const attempt = attemptSnap.data()!;
    const isUpdatingExisting = existingRespSnap.exists;
    const currentChangeCount = isUpdatingExisting
      ? Number(existingRespSnap.data()!.change_count ?? 0)
      : 0;

    // Idempotent duplicate protection (same idempotencyKey or unchanged answer)
    if (isUpdatingExisting) {
      const existingResp = existingRespSnap.data()!;
      const sameIdempotencyKey =
        Boolean(params.idempotencyKey) && existingResp.idempotency_key === params.idempotencyKey;
      const sameAnswer = areSubmittedAnswersEqual(existingResp.submitted_answer, params.answer);

      if (sameIdempotencyKey || sameAnswer) {
        return {
          alreadyRecorded: true,
          isCorrect: Boolean(existingResp.is_correct),
          attemptStatus: attempt.status,
          answeredCount: Number(attempt.answered_count ?? 0),
          totalQuestions: Number(attempt.total_questions ?? 0),
          correctCount: Number(attempt.correct_count ?? 0),
          incorrectCount: Number(attempt.incorrect_count ?? 0),
          scorePercentage: Number(attempt.score_percentage ?? 0),
          isQualified: Boolean(attempt.is_qualified),
          completed: attempt.status === "completed",
          unlockedNextTopicId: null,
          activeDurationSeconds: Number(attempt.active_duration_seconds ?? 0),
          changeCount: currentChangeCount,
          remainingChanges: Math.max(0, MAX_ANSWER_CHANGES - currentChangeCount),
        };
      }
    }

    const currentState = resolveLifecycleStateFromAttemptDoc(attempt);
    if (currentState !== "ACTIVE" || attempt.status !== "in_progress") {
      throw Errors.conflict(
        `This assessment is already ${currentState.toLowerCase()} and cannot accept answers.`,
        "ATTEMPT_NOT_IN_PROGRESS"
      );
    }

    if (isUpdatingExisting && currentChangeCount >= MAX_ANSWER_CHANGES) {
      throw Errors.conflict(
        `You have reached the maximum of ${MAX_ANSWER_CHANGES} answer changes for this question.`,
        "MAX_ANSWER_CHANGES_REACHED"
      );
    }

    if (
      params.sessionId &&
      attempt.active_session_id &&
      params.sessionId !== attempt.active_session_id
    ) {
      await recordIntegrityEvent({
        studentId: params.studentId,
        assessmentId: String(attempt.topic_id),
        attemptId: params.attemptId,
        sessionId: params.sessionId,
        eventType: "SESSION_CONFLICT",
        metadata: { reason: "mismatched_submit_session" },
        tx,
      });
      throw Errors.conflict(
        "Your session is no longer active. Another session or termination invalidated it.",
        "SESSION_CONFLICT"
      );
    }

    const deadlineAtMs = attempt.deadline_at ? Date.parse(String(attempt.deadline_at)) : null;
    if (deadlineAtMs && Date.now() > deadlineAtMs + 2_000) {
      throw Errors.unprocessable(
        "Assessment time limit has expired. Refresh to view your finalized score."
      );
    }

    const snapTimings =
      (attempt.question_timings as Record<string, ResolvedQuestionTiming> | undefined) ?? {};
    const allocatedSecondsForQuestion =
      snapTimings[params.questionId]?.effectiveDurationSeconds ?? null;

    const snapshotIds = (attempt.question_snapshot as string[]) ?? [];
    if (!snapshotIds.includes(params.questionId)) {
      throw new DomainError(
        "QUESTION_NOT_IN_ATTEMPT",
        "Question does not belong to this attempt",
        400
      );
    }

    const totalQuestions = Number(attempt.total_questions);
    const nextChangeCount = isUpdatingExisting ? currentChangeCount + 1 : 0;
    let prevCorrect = 0;
    for (const r of existingAttemptResponsesSnap.docs) {
      if (isUpdatingExisting && r.data().question_id === params.questionId) continue;
      if (r.data().is_correct) prevCorrect++;
    }

    const answeredCount = isUpdatingExisting
      ? existingAttemptResponsesSnap.size
      : existingAttemptResponsesSnap.size + 1;
    const correctCount = prevCorrect + (isCorrect ? 1 : 0);
    const incorrectCount = answeredCount - correctCount;
    const runningScore = calculatePercentage(correctCount, answeredCount);
    const finalScore = calculatePercentage(correctCount, totalQuestions);
    const completedNow =
      attempt.attempt_kind !== "quiz_batch" && answeredCount >= totalQuestions;
    const now = new Date().toISOString();

    if (!completedNow) {
      // Incomplete attempt: update running score ONLY; NEVER mutate progression or unlocks
      tx.set(responseRef, {
        attempt_id: params.attemptId,
        question_id: params.questionId,
        student_id: params.studentId,
        submitted_answer: params.answer,
        original_input: validationDetail.originalStudentInput,
        normalized_input: validationDetail.normalizedStudentInput,
        grading_method: validationDetail.gradingMethod,
        is_correct: isCorrect,
        change_count: nextChangeCount,
        allocated_seconds: allocatedSecondsForQuestion,
        time_spent_seconds: Math.max(0, params.timeSpentSeconds),
        idempotency_key: params.idempotencyKey ?? null,
        answered_at: now,
      });

      tx.update(attemptRef, {
        answered_count: answeredCount,
        correct_count: correctCount,
        incorrect_count: incorrectCount,
        score_percentage: runningScore,
        last_heartbeat_at: now,
      });

      return {
        alreadyRecorded: false,
        isCorrect,
        attemptStatus: "in_progress",
        answeredCount,
        totalQuestions,
        correctCount,
        incorrectCount,
        scorePercentage: runningScore,
        isQualified: false,
        completed: false,
        unlockedNextTopicId: null,
        activeDurationSeconds: Number(attempt.active_duration_seconds ?? 0),
        changeCount: nextChangeCount,
        remainingChanges: Math.max(0, MAX_ANSWER_CHANGES - nextChangeCount),
      };
    }

    // Final question submitted: read everything needed before writing completion + progression
    const subjectId = attempt.subject_id as string;
    const topicId = attempt.topic_id as string;
    const topicRef = db.collection("topics").doc(topicId);
    const topicProgressRef = db
      .collection("student_topic_progress")
      .doc(`${params.studentId}__${topicId}`);
    const subjectProgressRef = db
      .collection("student_subject_progress")
      .doc(`${params.studentId}__${subjectId}`);

    const [
      topicSnap,
      priorCompletedSnap,
      subjectTopicsSnap,
      subjectUnlocksSnap,
      subjectTopicProgressSnap,
      integrityEventsSnap,
      securitySnap,
      profileSnap,
      subjectSnap,
    ] = await Promise.all([
      tx.get(topicRef),
      tx.get(
        db
          .collection("assessment_attempts")
          .where("student_id", "==", params.studentId)
          .where("topic_id", "==", topicId)
          .where("status", "==", "completed")
      ),
      tx.get(
        db
          .collection("topics")
          .where("subject_id", "==", subjectId)
          .where("is_published", "==", true)
      ),
      tx.get(
        db
          .collection("permanent_topic_unlocks")
          .where("student_id", "==", params.studentId)
          .where("subject_id", "==", subjectId)
      ),
      tx.get(
        db
          .collection("student_topic_progress")
          .where("student_id", "==", params.studentId)
          .where("subject_id", "==", subjectId)
      ),
      tx.get(
        db
          .collection("assessment_integrity_events")
          .where("attempt_id", "==", params.attemptId)
      ),
      tx.get(db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID)),
      tx.get(db.collection("profiles").doc(params.studentId)),
      tx.get(db.collection("subjects").doc(subjectId)),
    ]);

    const threshold = Number(topicSnap.data()?.mastery_threshold ?? 90);
    const securityCfg = normalizeAssessmentSecurityConfig(
      securitySnap.exists
        ? (securitySnap.data()?.value as Record<string, unknown> | undefined)
        : undefined
    );
    const evaluation = evaluateIntegrityEvidence(
      integrityEventsSnap.docs.map((d) => d.data() as IntegrityEventRecord),
      securityCfg
    );
    const trigger = evaluateReviewTrigger({
      evaluation,
      scorePercentage: finalScore,
      masteryThreshold: threshold,
      config: securityCfg,
    });
    const holdProgression = trigger.shouldCreateReview && trigger.shouldHoldProgression;
    const qualified = !holdProgression && finalScore >= threshold;

    const currentTopicOrder = Number(topicSnap.data()?.display_order ?? 1);
    const sortedSubjectTopics = subjectTopicsSnap.docs
      .map((d) => ({ id: d.id, display_order: Number(d.data().display_order ?? 1) }))
      .sort((a, b) => a.display_order - b.display_order);

    const nextTopic = sortedSubjectTopics.find((t) => t.display_order > currentTopicOrder) ?? null;

    let unlockedNextTopicId: string | null = null;
    let nextTopicUnlockRef: FirebaseFirestore.DocumentReference | null = null;
    let nextTopicAlreadyUnlocked = false;

    if (qualified && nextTopic) {
      nextTopicUnlockRef = db
        .collection("permanent_topic_unlocks")
        .doc(`${params.studentId}__${nextTopic.id}`);
      const nextUnlockSnap = await tx.get(nextTopicUnlockRef);
      nextTopicAlreadyUnlocked = nextUnlockSnap.exists;
      unlockedNextTopicId = nextTopic.id;
    }

    // Compute historical aggregates across all completed attempts including this one
    const allScores = [
      ...priorCompletedSnap.docs.map((d) => Number(d.data().score_percentage ?? 0)),
      finalScore,
    ];
    const bestScore = Math.max(...allScores);
    const avgScore =
      Math.round((allScores.reduce((sum, s) => sum + s, 0) / allScores.length) * 100) / 100;
    const totalTopicTime =
      priorCompletedSnap.docs.reduce(
        (sum, d) => sum + Number(d.data().active_duration_seconds ?? 0),
        0
      ) + Number(attempt.active_duration_seconds ?? 0);

    // Perform atomic writes
    tx.set(responseRef, {
      attempt_id: params.attemptId,
      question_id: params.questionId,
      student_id: params.studentId,
      submitted_answer: params.answer,
      original_input: validationDetail.originalStudentInput,
      normalized_input: validationDetail.normalizedStudentInput,
      grading_method: validationDetail.gradingMethod,
      is_correct: isCorrect,
      change_count: nextChangeCount,
      allocated_seconds: allocatedSecondsForQuestion,
      time_spent_seconds: Math.max(0, params.timeSpentSeconds),
      idempotency_key: params.idempotencyKey ?? null,
      answered_at: now,
    });

    tx.update(attemptRef, {
      status: "completed",
      lifecycle_state: "SUBMITTED",
      answered_count: answeredCount,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      score_percentage: finalScore,
      is_qualified: qualified,
      progression_held: holdProgression,
      integrity_review_status: trigger.shouldCreateReview ? "PENDING_INTEGRITY_REVIEW" : null,
      integrity_concern_level: evaluation.concernLevel,
      completed_at: now,
      last_heartbeat_at: now,
    });

    if (trigger.shouldCreateReview) {
      stageIntegrityReviewInTransaction({
        tx,
        attemptId: params.attemptId,
        studentId: params.studentId,
        studentName: String(profileSnap.data()?.full_name ?? params.studentId),
        subjectId,
        subjectTitle: String(subjectSnap.data()?.title ?? subjectId),
        topicId,
        topicTitle: String(topicSnap.data()?.title ?? topicId),
        scorePercentage: finalScore,
        masteryThreshold: threshold,
        evaluation,
        trigger,
        now,
      });
    }

    const lockRef = db
      .collection("student_topic_locks")
      .doc(`${params.studentId}__${topicId}`);
    tx.set(
      lockRef,
      {
        student_id: params.studentId,
        topic_id: topicId,
        active_attempt_id: null,
        updated_at: now,
      },
      { merge: true }
    );
    tx.set(
      db.collection("student_active_assessment_locks").doc(params.studentId),
      {
        student_id: params.studentId,
        active_attempt_id: null,
        active_session_id: null,
        updated_at: now,
      },
      { merge: true }
    );
    await recordIntegrityEvent({
      studentId: params.studentId,
      assessmentId: topicId,
      attemptId: params.attemptId,
      sessionId: (attempt.active_session_id as string | null) ?? null,
      eventType: "ASSESSMENT_SUBMITTED",
      metadata: { scorePercentage: finalScore, isQualified: qualified },
      tx,
    });

    // RULE A: Latest completed attempt determines latest_qualified
    tx.set(
      topicProgressRef,
      {
        student_id: params.studentId,
        subject_id: subjectId,
        topic_id: topicId,
        latest_completed_attempt_id: params.attemptId,
        latest_score: finalScore,
        latest_qualified: qualified,
        best_score: bestScore,
        average_score: avgScore,
        completed_attempts_count: allScores.length,
        total_time_seconds: totalTopicTime,
        last_activity_at: now,
        updated_at: now,
      },
      { merge: true }
    );

    // Academic Status Pillar: Permanently record distinct topic mastery (idempotent per topic)
    if (qualified) {
      const masteryRef = db
        .collection("permanent_topic_masteries")
        .doc(`${params.studentId}__${topicId}`);
      tx.set(
        masteryRef,
        {
          student_id: params.studentId,
          subject_id: subjectId,
          topic_id: topicId,
          mastered_by_attempt_id: params.attemptId,
          updated_at: now,
        },
        { merge: true }
      );
    }

    // RULE C: Permanent unlock for next topic when qualified (never revokes prior unlocks)
    if (qualified && nextTopic && nextTopicUnlockRef && !nextTopicAlreadyUnlocked) {
      tx.set(nextTopicUnlockRef, {
        student_id: params.studentId,
        subject_id: subjectId,
        topic_id: nextTopic.id,
        unlocked_by_attempt_id: params.attemptId,
        unlock_source: "mastery_earned",
        unlocked_at: now,
      });
    }

    // Refresh subject progress summary
    const masteredMap = new Map<string, { qualified: boolean; score: number; time: number }>();
    for (const d of subjectTopicProgressSnap.docs) {
      const data = d.data();
      masteredMap.set(data.topic_id as string, {
        qualified: Boolean(data.latest_qualified),
        score: Number(data.latest_score ?? 0),
        time: Number(data.total_time_seconds ?? 0),
      });
    }
    masteredMap.set(topicId, {
      qualified,
      score: finalScore,
      time: totalTopicTime,
    });

    const unlockedTopicIdSet = new Set(
      subjectUnlocksSnap.docs.map((d) => String(d.data().topic_id))
    );
    if (qualified && nextTopic) {
      unlockedTopicIdSet.add(nextTopic.id);
    }
    const unlockedCount = sortedSubjectTopics.filter(
      (t, idx) => idx === 0 || unlockedTopicIdSet.has(t.id)
    ).length;
    const masteredCount = Array.from(masteredMap.values()).filter((v) => v.qualified).length;
    const topicScores = Array.from(masteredMap.values()).map((v) => v.score);
    const subjectLatestAvg =
      topicScores.length > 0
        ? Math.round((topicScores.reduce((s, n) => s + n, 0) / topicScores.length) * 100) / 100
        : null;
    const subjectTime = Array.from(masteredMap.values()).reduce((s, v) => s + v.time, 0);

    tx.set(
      subjectProgressRef,
      {
        student_id: params.studentId,
        subject_id: subjectId,
        total_topics_count: sortedSubjectTopics.length,
        unlocked_topics_count: unlockedCount,
        mastered_topics_count: masteredCount,
        latest_average_score: subjectLatestAvg,
        total_time_seconds: subjectTime,
        updated_at: now,
      },
      { merge: true }
    );

    return {
      alreadyRecorded: false,
      isCorrect,
      attemptStatus: "completed",
      answeredCount,
      totalQuestions,
      correctCount,
      incorrectCount,
      scorePercentage: finalScore,
      isQualified: qualified,
      completed: true,
      unlockedNextTopicId,
      activeDurationSeconds: Number(attempt.active_duration_seconds ?? 0),
      changeCount: nextChangeCount,
      remainingChanges: Math.max(0, MAX_ANSWER_CHANGES - nextChangeCount),
      pendingIntegrityReview: holdProgression,
    };
  });
}

export async function getAttemptSummaryForStudent(studentId: string, attemptId: string) {
  const db = getAdminDb();
  const attemptSnap = await db.collection("assessment_attempts").doc(attemptId).get();
  if (!attemptSnap.exists || attemptSnap.data()?.student_id !== studentId) {
    return null;
  }

  const attempt = attemptSnap.data()!;
  const snapshotIds = (attempt.question_snapshot as string[]) ?? [];

  const [questions, responsesSnap, topicSnap, subjectSnap] = await Promise.all([
    attempt.status === "in_progress" ? fetchSanitizedQuestionsByIds(snapshotIds) : Promise.resolve([]),
    db.collection("assessment_responses").where("attempt_id", "==", attemptId).get(),
    db.collection("topics").doc(attempt.topic_id as string).get(),
    db.collection("subjects").doc(attempt.subject_id as string).get(),
  ]);

  let nextTopic: { id: string; title: string; isUnlocked: boolean } | null = null;
  if (topicSnap.exists) {
    const currOrder = Number(topicSnap.data()?.display_order ?? 1);
    const subjectTopicsSnap = await db
      .collection("topics")
      .where("subject_id", "==", attempt.subject_id)
      .where("is_published", "==", true)
      .get();

    const nextDoc = subjectTopicsSnap.docs
      .filter((d) => Number(d.data().display_order ?? 0) > currOrder)
      .sort((a, b) => Number(a.data().display_order) - Number(b.data().display_order))[0];

    if (nextDoc) {
      const unlockSnap = await db
        .collection("permanent_topic_unlocks")
        .doc(`${studentId}__${nextDoc.id}`)
        .get();
      nextTopic = {
        id: nextDoc.id,
        title: nextDoc.data().title as string,
        isUnlocked: unlockSnap.exists,
      };
    }
  }

  return {
    attemptId: attemptSnap.id,
    subjectId: attempt.subject_id as string,
    topicId: attempt.topic_id as string,
    attemptNumber: Number(attempt.attempt_number),
    status: attempt.status as string,
    totalQuestions: Number(attempt.total_questions),
    answeredCount: Number(attempt.answered_count ?? 0),
    correctCount: Number(attempt.correct_count ?? 0),
    incorrectCount: Number(attempt.incorrect_count ?? 0),
    scorePercentage: Number(attempt.score_percentage ?? 0),
    isQualified: Boolean(attempt.is_qualified),
    startedAt: attempt.started_at as string,
    completedAt: (attempt.completed_at as string | null) ?? null,
    activeDurationSeconds: Number(attempt.active_duration_seconds ?? 0),
    topic: topicSnap.exists
      ? {
          id: topicSnap.id,
          title: topicSnap.data()!.title as string,
          masteryThreshold: Number(topicSnap.data()!.mastery_threshold ?? 90),
          subjectTitle: (subjectSnap.data()?.title as string) ?? "",
        }
      : null,
    nextTopic,
    questions,
    responses: responsesSnap.docs
      .map((r) => ({
        questionId: r.data().question_id as string,
        isCorrect: Boolean(r.data().is_correct),
        answeredAt: String(r.data().answered_at ?? ""),
      }))
      .sort((a, b) => a.answeredAt.localeCompare(b.answeredAt)),
  };
}

export interface StudentTopicSummary {
  id: string;
  subjectId: string;
  title: string;
  description: string;
  displayOrder: number;
  masteryThreshold: number;
  state: TopicState;
  permanentlyUnlocked: boolean;
  hasActiveQuestionSet: boolean;
  latestScore: number | null;
  latestQualified: boolean;
  bestScore: number | null;
  averageScore: number | null;
  completedAttemptsCount: number;
  totalTimeSeconds: number;
}

export async function getStudentCurriculumWithProgress(studentId: string) {
  const db = getAdminDb();

  const [subjectsSnap, topicsSnap, setsSnap, unlocksSnap, progressSnap, inProgressSnap] =
    await Promise.all([
      db.collection("subjects").where("is_published", "==", true).get(),
      db.collection("topics").where("is_published", "==", true).get(),
      db
        .collection("question_sets")
        .where("is_published", "==", true)
        .where("is_active", "==", true)
        .get(),
      db.collection("permanent_topic_unlocks").where("student_id", "==", studentId).get(),
      db.collection("student_topic_progress").where("student_id", "==", studentId).get(),
      db
        .collection("assessment_attempts")
        .where("student_id", "==", studentId)
        .where("status", "==", "in_progress")
        .get(),
    ]);

  const activeSetTopicIds = new Set(setsSnap.docs.map((s) => s.data().topic_id as string));
  const unlockSet = new Set(unlocksSnap.docs.map((u) => u.data().topic_id as string));
  const inProgressTopicIds = new Set(inProgressSnap.docs.map((a) => a.data().topic_id as string));
  const progressByTopic = new Map(
    progressSnap.docs.map((p) => [p.data().topic_id as string, p.data()])
  );

  const topicsBySubjectRaw = new Map<
    string,
    { id: string; data: FirebaseFirestore.DocumentData }[]
  >();

  for (const t of topicsSnap.docs) {
    const sid = t.data().subject_id as string;
    const arr = topicsBySubjectRaw.get(sid) ?? [];
    arr.push({ id: t.id, data: t.data() });
    topicsBySubjectRaw.set(sid, arr);
  }

  const subjects = subjectsSnap.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .sort((a, b) => Number(a.data.display_order ?? 1) - Number(b.data.display_order ?? 1));

  return subjects.map((s) => {
    const rawTopics = (topicsBySubjectRaw.get(s.id) ?? []).sort(
      (a, b) => Number(a.data.display_order ?? 1) - Number(b.data.display_order ?? 1)
    );

    const topics: StudentTopicSummary[] = rawTopics.map((t, index) => {
      const isFirst = index === 0;
      const hasUnlock = unlockSet.has(t.id);
      const prog = progressByTopic.get(t.id);
      const latestScore =
        prog?.latest_score !== null && prog?.latest_score !== undefined
          ? Number(prog.latest_score)
          : null;
      const latestQualified = Boolean(prog?.latest_qualified ?? false);

      const state = resolveTopicState({
        isFirstTopicInSubject: isFirst,
        hasPermanentUnlock: hasUnlock,
        hasInProgressAttempt: inProgressTopicIds.has(t.id),
        latestCompletedScore: latestScore,
        latestQualified,
      });

      return {
        id: t.id,
        subjectId: s.id,
        title: t.data.title as string,
        description: (t.data.description as string) ?? "",
        displayOrder: Number(t.data.display_order ?? 1),
        masteryThreshold: Number(t.data.mastery_threshold ?? 90),
        state,
        permanentlyUnlocked: isFirst || hasUnlock,
        hasActiveQuestionSet: activeSetTopicIds.has(t.id),
        latestScore,
        latestQualified,
        bestScore:
          prog?.best_score !== null && prog?.best_score !== undefined
            ? Number(prog.best_score)
            : null,
        averageScore:
          prog?.average_score !== null && prog?.average_score !== undefined
            ? Number(prog.average_score)
            : null,
        completedAttemptsCount: Number(prog?.completed_attempts_count ?? 0),
        totalTimeSeconds: Number(prog?.total_time_seconds ?? 0),
      };
    });

    const masteredCount = topics.filter((t) => t.latestQualified).length;
    const unlockedCount = topics.filter((t) => t.permanentlyUnlocked).length;

    return {
      id: s.id,
      title: s.data.title as string,
      slug: s.data.slug as string,
      description: (s.data.description as string) ?? "",
      displayOrder: Number(s.data.display_order ?? 1),
      totalTopics: topics.length,
      unlockedTopics: unlockedCount,
      masteredTopics: masteredCount,
      topics,
    };
  });
}

/**
 * Automatically finalizes an active assessment attempt when its server-side deadline expires.
 * Idempotent: returns existing completion result if already completed.
 */
export async function expireAssessmentAttempt(
  studentId: string,
  attemptId: string,
  allowEarlyFinish = false
): Promise<AnswerVerificationResult> {
  const db = getAdminDb();

  return db.runTransaction(async (tx) => {
    const attemptRef = db.collection("assessment_attempts").doc(attemptId);
    const [attemptSnap, responsesSnap] = await Promise.all([
      tx.get(attemptRef),
      tx.get(db.collection("assessment_responses").where("attempt_id", "==", attemptId)),
    ]);

    if (!attemptSnap.exists || attemptSnap.data()?.student_id !== studentId) {
      throw Errors.notFound("Attempt not found", "ATTEMPT_NOT_FOUND");
    }

    const attempt = attemptSnap.data()!;
    if (attempt.status === "completed") {
      return {
        alreadyRecorded: true,
        isCorrect: false,
        attemptStatus: "completed",
        answeredCount: Number(attempt.answered_count ?? 0),
        totalQuestions: Number(attempt.total_questions ?? 0),
        correctCount: Number(attempt.correct_count ?? 0),
        incorrectCount: Number(attempt.incorrect_count ?? 0),
        scorePercentage: Number(attempt.score_percentage ?? 0),
        isQualified: Boolean(attempt.is_qualified),
        completed: true,
        unlockedNextTopicId: null,
        activeDurationSeconds: Number(attempt.active_duration_seconds ?? 0),
        pendingIntegrityReview: Boolean(attempt.progression_held),
      };
    }

    const deadlineMs = attempt.deadline_at ? Date.parse(String(attempt.deadline_at)) : null;
    if (!allowEarlyFinish && deadlineMs && Date.now() + 1_000 < deadlineMs) {
      throw Errors.unprocessable("Assessment deadline has not expired yet.");
    }

    const totalQuestions = Math.max(1, Number(attempt.total_questions ?? 1));
    let correctCount = 0;
    for (const r of responsesSnap.docs) {
      if (r.data().is_correct) correctCount++;
    }
    const answeredCount = responsesSnap.size;
    const incorrectCount = answeredCount - correctCount;
    const finalScore = calculatePercentage(correctCount, totalQuestions);
    const subjectId = attempt.subject_id as string;
    const topicId = attempt.topic_id as string;
    const now = new Date().toISOString();

    const [
      topicSnap,
      priorCompletedSnap,
      subjectTopicsSnap,
      subjectUnlocksSnap,
      subjectTopicProgressSnap,
      integrityEventsSnap,
      securitySnap,
      profileSnap,
      subjectSnap,
    ] = await Promise.all([
      tx.get(db.collection("topics").doc(topicId)),
      tx.get(
        db
          .collection("assessment_attempts")
          .where("student_id", "==", studentId)
          .where("topic_id", "==", topicId)
          .where("status", "==", "completed")
      ),
      tx.get(
        db
          .collection("topics")
          .where("subject_id", "==", subjectId)
          .where("is_published", "==", true)
      ),
      tx.get(
        db
          .collection("permanent_topic_unlocks")
          .where("student_id", "==", studentId)
          .where("subject_id", "==", subjectId)
      ),
      tx.get(
        db
          .collection("student_topic_progress")
          .where("student_id", "==", studentId)
          .where("subject_id", "==", subjectId)
      ),
      tx.get(
        db
          .collection("assessment_integrity_events")
          .where("attempt_id", "==", attemptId)
      ),
      tx.get(db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID)),
      tx.get(db.collection("profiles").doc(studentId)),
      tx.get(db.collection("subjects").doc(subjectId)),
    ]);

    const threshold = Number(topicSnap.data()?.mastery_threshold ?? 90);
    const securityCfg = normalizeAssessmentSecurityConfig(
      securitySnap.exists
        ? (securitySnap.data()?.value as Record<string, unknown> | undefined)
        : undefined
    );
    const evaluation = evaluateIntegrityEvidence(
      integrityEventsSnap.docs.map((d) => d.data() as IntegrityEventRecord),
      securityCfg
    );
    const trigger = evaluateReviewTrigger({
      evaluation,
      scorePercentage: finalScore,
      masteryThreshold: threshold,
      config: securityCfg,
    });
    const holdProgression = trigger.shouldCreateReview && trigger.shouldHoldProgression;
    const qualified = !holdProgression && finalScore >= threshold;
    const currentTopicOrder = Number(topicSnap.data()?.display_order ?? 1);
    const sortedSubjectTopics = subjectTopicsSnap.docs
      .map((d) => ({ id: d.id, display_order: Number(d.data().display_order ?? 1) }))
      .sort((a, b) => a.display_order - b.display_order);
    const nextTopic = sortedSubjectTopics.find((t) => t.display_order > currentTopicOrder) ?? null;

    let unlockedNextTopicId: string | null = null;
    let nextTopicUnlockRef: FirebaseFirestore.DocumentReference | null = null;
    let nextTopicAlreadyUnlocked = false;
    if (qualified && nextTopic) {
      nextTopicUnlockRef = db
        .collection("permanent_topic_unlocks")
        .doc(`${studentId}__${nextTopic.id}`);
      const nextUnlockSnap = await tx.get(nextTopicUnlockRef);
      nextTopicAlreadyUnlocked = nextUnlockSnap.exists;
      unlockedNextTopicId = nextTopic.id;
    }

    const allScores = [
      ...priorCompletedSnap.docs.map((d) => Number(d.data().score_percentage ?? 0)),
      finalScore,
    ];
    const bestScore = Math.max(...allScores);
    const avgScore =
      Math.round((allScores.reduce((sum, s) => sum + s, 0) / allScores.length) * 100) / 100;
    const totalTopicTime =
      priorCompletedSnap.docs.reduce(
        (sum, d) => sum + Number(d.data().active_duration_seconds ?? 0),
        0
      ) + Number(attempt.active_duration_seconds ?? 0);

    const nextLifecycle = allowEarlyFinish ? "SUBMITTED" : "EXPIRED";
    tx.update(attemptRef, {
      status: "completed",
      lifecycle_state: nextLifecycle,
      answered_count: answeredCount,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      score_percentage: finalScore,
      is_qualified: qualified,
      progression_held: holdProgression,
      integrity_review_status: trigger.shouldCreateReview ? "PENDING_INTEGRITY_REVIEW" : null,
      integrity_concern_level: evaluation.concernLevel,
      expired_by_deadline: !allowEarlyFinish,
      completed_at: now,
      last_heartbeat_at: now,
    });

    if (trigger.shouldCreateReview) {
      stageIntegrityReviewInTransaction({
        tx,
        attemptId,
        studentId,
        studentName: String(profileSnap.data()?.full_name ?? studentId),
        subjectId,
        subjectTitle: String(subjectSnap.data()?.title ?? subjectId),
        topicId,
        topicTitle: String(topicSnap.data()?.title ?? topicId),
        scorePercentage: finalScore,
        masteryThreshold: threshold,
        evaluation,
        trigger,
        now,
      });
    }

    tx.set(
      db.collection("student_topic_locks").doc(`${studentId}__${topicId}`),
      {
        student_id: studentId,
        topic_id: topicId,
        active_attempt_id: null,
        updated_at: now,
      },
      { merge: true }
    );
    tx.set(
      db.collection("student_active_assessment_locks").doc(studentId),
      {
        student_id: studentId,
        active_attempt_id: null,
        active_session_id: null,
        updated_at: now,
      },
      { merge: true }
    );
    await recordIntegrityEvent({
      studentId,
      assessmentId: topicId,
      attemptId,
      sessionId: (attempt.active_session_id as string | null) ?? null,
      eventType: allowEarlyFinish ? "ASSESSMENT_SUBMITTED" : "ASSESSMENT_EXPIRED",
      metadata: { scorePercentage: finalScore, isQualified: qualified, earlyFinish: allowEarlyFinish },
      tx,
    });

    tx.set(
      db.collection("student_topic_progress").doc(`${studentId}__${topicId}`),
      {
        student_id: studentId,
        subject_id: subjectId,
        topic_id: topicId,
        latest_completed_attempt_id: attemptId,
        latest_score: finalScore,
        latest_qualified: qualified,
        best_score: bestScore,
        average_score: avgScore,
        completed_attempts_count: allScores.length,
        total_time_seconds: totalTopicTime,
        last_activity_at: now,
        updated_at: now,
      },
      { merge: true }
    );

    if (qualified) {
      tx.set(
        db.collection("permanent_topic_masteries").doc(`${studentId}__${topicId}`),
        {
          student_id: studentId,
          subject_id: subjectId,
          topic_id: topicId,
          mastered_by_attempt_id: attemptId,
          updated_at: now,
        },
        { merge: true }
      );
    }

    if (qualified && nextTopic && nextTopicUnlockRef && !nextTopicAlreadyUnlocked) {
      tx.set(nextTopicUnlockRef, {
        student_id: studentId,
        subject_id: subjectId,
        topic_id: nextTopic.id,
        unlocked_by_attempt_id: attemptId,
        unlock_source: "mastery_earned",
        unlocked_at: now,
      });
    }

    const masteredMap = new Map<string, { qualified: boolean; score: number; time: number }>();
    for (const d of subjectTopicProgressSnap.docs) {
      const data = d.data();
      masteredMap.set(data.topic_id as string, {
        qualified: Boolean(data.latest_qualified),
        score: Number(data.latest_score ?? 0),
        time: Number(data.total_time_seconds ?? 0),
      });
    }
    masteredMap.set(topicId, {
      qualified,
      score: finalScore,
      time: totalTopicTime,
    });
    const unlockedTopicIdSet = new Set(
      subjectUnlocksSnap.docs.map((d) => String(d.data().topic_id))
    );
    if (qualified && nextTopic) unlockedTopicIdSet.add(nextTopic.id);
    const unlockedCount = sortedSubjectTopics.filter(
      (t, idx) => idx === 0 || unlockedTopicIdSet.has(t.id)
    ).length;
    const masteredCount = Array.from(masteredMap.values()).filter((v) => v.qualified).length;
    const topicScores = Array.from(masteredMap.values()).map((v) => v.score);
    const subjectLatestAvg =
      topicScores.length > 0
        ? Math.round((topicScores.reduce((s, n) => s + n, 0) / topicScores.length) * 100) / 100
        : null;
    const subjectTime = Array.from(masteredMap.values()).reduce((s, v) => s + v.time, 0);

    tx.set(
      db.collection("student_subject_progress").doc(`${studentId}__${subjectId}`),
      {
        student_id: studentId,
        subject_id: subjectId,
        total_topics_count: sortedSubjectTopics.length,
        unlocked_topics_count: unlockedCount,
        mastered_topics_count: masteredCount,
        latest_average_score: subjectLatestAvg,
        total_time_seconds: subjectTime,
        updated_at: now,
      },
      { merge: true }
    );

    return {
      alreadyRecorded: false,
      isCorrect: false,
      attemptStatus: "completed",
      answeredCount,
      totalQuestions,
      correctCount,
      incorrectCount,
      scorePercentage: finalScore,
      isQualified: qualified,
      completed: true,
      unlockedNextTopicId,
      activeDurationSeconds: Number(attempt.active_duration_seconds ?? 0),
      pendingIntegrityReview: holdProgression,
    };
  });
}

/**
 * Checks whether the student already has an in-progress attempt for this topic.
 * If so, resumes and returns it; otherwise returns topic metadata & available question count
 * so the UI can let the student choose their question count (30-100) before starting.
 */
export async function getAssessmentEntryState(
  studentId: string,
  topicId: string,
  clientSessionId?: string
) {
  const db = getAdminDb();
  const [topicSnap, inProgressSnap, lockSnap, setsSnap, securitySnap, allTopicAttemptsSnap] =
    await Promise.all([
      db.collection("topics").doc(topicId).get(),
      db
        .collection("assessment_attempts")
        .where("student_id", "==", studentId)
        .where("topic_id", "==", topicId)
        .where("status", "==", "in_progress")
        .limit(1)
        .get(),
      db.collection("student_topic_locks").doc(`${studentId}__${topicId}`).get(),
      db
        .collection("question_sets")
        .where("topic_id", "==", topicId)
        .where("is_published", "==", true)
        .where("is_active", "==", true)
        .get(),
      db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID).get(),
      db
        .collection("assessment_attempts")
        .where("student_id", "==", studentId)
        .where("topic_id", "==", topicId)
        .get(),
    ]);

  if (!topicSnap.exists || !topicSnap.data()?.is_published) {
    throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
  }

  const securityConfig = normalizeAssessmentSecurityConfig(
    securitySnap.exists
      ? (securitySnap.data()?.value as Record<string, unknown> | undefined)
      : undefined
  );

  const lockedAttemptId = lockSnap.exists
    ? (lockSnap.data()?.active_attempt_id as string | null | undefined)
    : null;
  let hasActive = !inProgressSnap.empty;
  if (!hasActive && lockedAttemptId) {
    const lockedSnap = await db.collection("assessment_attempts").doc(lockedAttemptId).get();
    hasActive = lockedSnap.exists && lockedSnap.data()?.status === "in_progress";
  }

  if (hasActive) {
    const activeSession = await startOrResumeTopicAssessment(
      studentId,
      topicId,
      undefined,
      clientSessionId
    );
    return { activeSession, topicInfo: null };
  }

  const hasTerminatedAttempt = allTopicAttemptsSnap.docs.some(
    (d) => resolveLifecycleStateFromAttemptDoc(d.data()) === "TERMINATED"
  );
  const retakeBlocked = hasTerminatedAttempt && !securityConfig.allowRetakeAfterTermination;

  const topicData = topicSnap.data()!;
  const subjectId = String(topicData.subject_id);
  const subjectSnap = await db.collection("subjects").doc(subjectId).get();
  if (!subjectSnap.exists || !subjectSnap.data()?.is_published) {
    throw Errors.notFound("Subject not found", "SUBJECT_NOT_FOUND");
  }

  let availableQuestionsCount = 0;
  if (!setsSnap.empty) {
    const activeSet = [...setsSnap.docs].sort((a, b) =>
      String(b.data().updated_at ?? b.data().created_at ?? "").localeCompare(
        String(a.data().updated_at ?? a.data().created_at ?? "")
      )
    )[0]!;
    const qSnap = await db
      .collection("questions")
      .where("question_set_id", "==", activeSet.id)
      .where("status", "==", "published")
      .get();
    availableQuestionsCount = qSnap.size;
  }

  return {
    activeSession: null,
    topicInfo: {
      id: topicId,
      title: String(topicData.title ?? "Topic"),
      subjectId,
      subjectTitle: String(subjectSnap.data()?.title ?? ""),
      masteryThreshold: Number(topicData.mastery_threshold ?? 90),
      availableQuestionsCount,
      securityConfig,
      retakeBlocked,
    },
  };
}

/**
 * Terminates an in-progress assessment attempt atomically without recording it as completed
 * so it never appears in student history or qualifies for 90% mastery.
 */
export async function terminateAssessmentAttempt(
  studentId: string,
  attemptId: string,
  reason: TerminationReason = "USER_EXIT",
  sessionId?: string
) {
  const db = getAdminDb();

  return db.runTransaction(async (tx) => {
    const attemptRef = db.collection("assessment_attempts").doc(attemptId);
    const attemptSnap = await tx.get(attemptRef);

    if (!attemptSnap.exists || attemptSnap.data()?.student_id !== studentId) {
      throw Errors.notFound("Attempt not found", "ATTEMPT_NOT_FOUND");
    }

    const attempt = attemptSnap.data()!;
    const currentState = resolveLifecycleStateFromAttemptDoc(attempt);
    if (currentState !== "ACTIVE" || attempt.status !== "in_progress") {
      return {
        terminated: currentState === "TERMINATED" || currentState === "ABANDONED",
        alreadyTerminal: true,
        lifecycleState: currentState,
        terminationReason: (attempt.termination_reason as string | null) ?? null,
      };
    }

    if (sessionId && attempt.active_session_id && sessionId !== attempt.active_session_id) {
      await recordIntegrityEvent({
        studentId,
        assessmentId: String(attempt.topic_id),
        attemptId,
        sessionId,
        eventType: "SESSION_CONFLICT",
        metadata: { reason: "mismatched_terminate_session" },
        tx,
      });
      throw Errors.conflict("Session mismatch on termination request.", "SESSION_CONFLICT");
    }

    assertValidLifecycleTransition(currentState, "TERMINATED");

    const topicId = String(attempt.topic_id);
    const lockRef = db.collection("student_topic_locks").doc(`${studentId}__${topicId}`);
    const globalLockRef = db.collection("student_active_assessment_locks").doc(studentId);
    const [lockSnap, globalLockSnap] = await Promise.all([tx.get(lockRef), tx.get(globalLockRef)]);
    const now = new Date().toISOString();

    tx.update(attemptRef, {
      status: "terminated",
      lifecycle_state: "TERMINATED",
      termination_reason: reason,
      terminated_at: now,
      last_heartbeat_at: now,
    });

    if (lockSnap.exists && lockSnap.data()?.active_attempt_id === attemptId) {
      tx.update(lockRef, {
        active_attempt_id: null,
        updated_at: now,
      });
    }
    if (globalLockSnap.exists && globalLockSnap.data()?.active_attempt_id === attemptId) {
      tx.update(globalLockRef, {
        active_attempt_id: null,
        active_session_id: null,
        updated_at: now,
      });
    }

    if (reason === "APP_OR_TAB_EXIT" || reason === "FULLSCREEN_EXIT") {
      await recordIntegrityEvent({
        studentId,
        assessmentId: topicId,
        attemptId,
        sessionId: (attempt.active_session_id as string | null) ?? null,
        eventType: reason,
        metadata: { terminationTriggered: true },
        tx,
      });
    }

    await recordIntegrityEvent({
      studentId,
      assessmentId: topicId,
      attemptId,
      sessionId: (attempt.active_session_id as string | null) ?? null,
      eventType: "ASSESSMENT_TERMINATED",
      metadata: { reason },
      tx,
    });

    return {
      terminated: true,
      alreadyTerminal: false,
      lifecycleState: "TERMINATED" as const,
      terminationReason: reason,
    };
  });
}
