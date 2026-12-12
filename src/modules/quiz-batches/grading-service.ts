import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import { calculatePercentage } from "@/modules/scoring-engine";
import {
  evaluateIntegrityEvidence,
  evaluateReviewTrigger,
} from "@/modules/assessment-security/evidence-engine";
import { listAttemptIntegrityEvents } from "@/modules/assessment-security/integrity-log";
import { stageIntegrityReviewInTransaction } from "@/modules/assessment-security/review-service";
import {
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  type AssessmentSecurityConfig,
} from "@/modules/assessment-security/types";
import { recordRankingContribution } from "@/modules/ranking/service";
import type {
  QuizBatchRecord,
  QuizBatchVersionRecord,
  QuizQuestionSnapshotRecord,
} from "./types";

export interface FinalizeQuizBatchResult {
  attemptId: string;
  batchId: string;
  status: "completed" | "abandoned";
  terminalState: "SUBMITTED" | "EXPIRED" | "TERMINATED";
  integrityStatus: "NOT_REVIEWED" | "PENDING_INTEGRITY_REVIEW" | "APPROVED";
  manualGradingStatus: "NOT_REQUIRED" | "PENDING" | "GRADED";
  earnedMarks: number;
  totalMarks: number;
  scorePercentage: number;
  isQualified: boolean;
  resultReleased: boolean;
  reviewRequired: boolean;
  studentMessage: string;
}

export async function finalizeQuizBatchAttempt(params: {
  studentId: string;
  attemptId: string;
  mode: "submit" | "expire" | "terminate";
  reason?: string;
}): Promise<FinalizeQuizBatchResult> {
  const db = getAdminDb();
  const attemptRef = db.collection("assessment_attempts").doc(params.attemptId);
  const initialSnap = await attemptRef.get();
  if (!initialSnap.exists || initialSnap.data()?.student_id !== params.studentId) {
    throw Errors.notFound("Attempt not found.", "ATTEMPT_NOT_FOUND");
  }

  const initialData = initialSnap.data()!;
  if (initialData.attempt_kind !== "quiz_batch" || !initialData.quiz_batch_id) {
    throw Errors.validation("Attempt is not a quiz batch attempt.");
  }

  const batchId = String(initialData.quiz_batch_id);
  const versionId = String(initialData.quiz_version_id ?? "");

  // Idempotent return if already finalized
  if (initialData.status !== "in_progress") {
    const existingIntegrity = String(initialData.integrity_status ?? "NOT_REVIEWED");
    const reviewRequired = existingIntegrity === "PENDING_INTEGRITY_REVIEW";
    return {
      attemptId: params.attemptId,
      batchId,
      status: initialData.status === "abandoned" ? "abandoned" : "completed",
      terminalState: (initialData.terminal_state as FinalizeQuizBatchResult["terminalState"]) ?? "SUBMITTED",
      integrityStatus: (existingIntegrity as FinalizeQuizBatchResult["integrityStatus"]) ?? "NOT_REVIEWED",
      manualGradingStatus:
        (initialData.manual_grading_status as FinalizeQuizBatchResult["manualGradingStatus"]) ??
        "NOT_REQUIRED",
      earnedMarks: Number(initialData.earned_marks ?? 0),
      totalMarks: Number(initialData.total_marks ?? 0),
      scorePercentage: Number(initialData.score_percentage ?? 0),
      isQualified: Boolean(initialData.is_qualified),
      resultReleased: !reviewRequired,
      reviewRequired,
      studentMessage: reviewRequired
        ? "Your assessment has been submitted successfully. Your result is currently undergoing an integrity review. Your official score and ranking status will be updated after the review is completed."
        : "Your assessment has been submitted successfully.",
    };
  }

  const [batchSnap, versionSnap, profileSnap, events, respSnap] = await Promise.all([
    db.collection("quiz_batches").doc(batchId).get(),
    db.collection("quiz_batch_versions").doc(versionId).get(),
    db.collection("profiles").doc(params.studentId).get(),
    listAttemptIntegrityEvents(params.attemptId),
    db.collection("assessment_responses").where("attempt_id", "==", params.attemptId).get(),
  ]);

  if (!batchSnap.exists || !versionSnap.exists) {
    throw Errors.notFound("Quiz batch or version not found.");
  }

  const batch = { ...(batchSnap.data() as QuizBatchRecord), id: batchSnap.id };
  const version = { ...(versionSnap.data() as QuizBatchVersionRecord), id: versionSnap.id };
  const studentName = String(profileSnap.data()?.full_name ?? "Student");

  const snapshotMap = await fetchDocsByIds(
    db.collection("quiz_question_snapshots"),
    version.question_snapshot_ids
  );

  // Compute marks-weighted score
  const responseByQ = new Map(respSnap.docs.map((d) => [String(d.data().question_id ?? ""), d.data()]));
  let totalMarks = 0;
  let earnedMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let hasManualEssay = false;

  for (const snapId of version.question_snapshot_ids) {
    const snap = snapshotMap.get(snapId) as QuizQuestionSnapshotRecord | undefined;
    if (!snap) continue;
    const qMarks = Number(snap.marks ?? 1);
    totalMarks += qMarks;

    const resp = responseByQ.get(snapId);
    if (!resp) continue;

    if (snap.question_type === "essay" && snap.essay_config?.requires_manual_grading !== false) {
      hasManualEssay = true;
      earnedMarks += Number(resp.awarded_marks ?? 0);
    } else if (resp.is_correct) {
      earnedMarks += qMarks;
      correctCount++;
    } else {
      incorrectCount++;
    }
  }

  const scorePercentage =
    totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 10000) / 100 : 0;
  const isQualified = scorePercentage >= batch.qualifying_threshold;

  // Evaluate integrity evidence using batch policy
  const securityConfig: AssessmentSecurityConfig = {
    ...DEFAULT_ASSESSMENT_SECURITY_CONFIG,
    requireFullscreen: batch.integrity_policy.requireFullscreen,
    strictExitTermination: batch.integrity_policy.terminateOnExit,
    terminateOnFullscreenExit: batch.integrity_policy.terminateOnFullscreenExit,
    masteryReviewMarginPercent: batch.integrity_policy.reviewBandMarginPercent,
    highConcernAlwaysReview: batch.integrity_policy.highConcernAlwaysReview,
    evidenceRetentionDays: batch.integrity_policy.evidenceRetentionDays,
    cameraMonitoringEnabled: batch.monitoring_mode !== "DISABLED",
    audioMonitoringEnabled: batch.monitoring_mode === "CAMERA_AND_MICROPHONE_REQUIRED",
    requireCameraPermission: batch.monitoring_mode !== "DISABLED",
    requireMicrophonePermission: batch.monitoring_mode === "CAMERA_AND_MICROPHONE_REQUIRED",
  };

  const evaluation = evaluateIntegrityEvidence(events, securityConfig);
  const trigger = evaluateReviewTrigger({
    scorePercentage,
    masteryThreshold: batch.qualifying_threshold,
    evaluation,
    config: securityConfig,
  });

  const requireReview =
    trigger.shouldCreateReview ||
    batch.result_release_policy === "after_review" ||
    params.mode === "terminate";

  const integrityStatus: FinalizeQuizBatchResult["integrityStatus"] = requireReview
    ? "PENDING_INTEGRITY_REVIEW"
    : "APPROVED";

  const manualGradingStatus: FinalizeQuizBatchResult["manualGradingStatus"] = hasManualEssay
    ? "PENDING"
    : "NOT_REQUIRED";

  const terminalState: FinalizeQuizBatchResult["terminalState"] =
    params.mode === "terminate"
      ? "TERMINATED"
      : params.mode === "expire"
        ? "EXPIRED"
        : "SUBMITTED";

  const finalStatus: "completed" | "abandoned" =
    params.mode === "terminate" ? "abandoned" : "completed";

  const now = new Date().toISOString();
  const eligRef = db.collection("quiz_eligible_students").doc(`${batchId}__${params.studentId}`);

  await db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(attemptRef);
    if (!freshSnap.exists || freshSnap.data()?.status !== "in_progress") {
      return;
    }

    const startedMs = Date.parse(String(freshSnap.data()?.started_at ?? now));
    const activeDurationSeconds = Math.max(
      0,
      Math.round((Date.parse(now) - (Number.isFinite(startedMs) ? startedMs : Date.parse(now))) / 1000)
    );

    tx.update(attemptRef, {
      status: finalStatus,
      terminal_state: terminalState,
      integrity_status: integrityStatus,
      manual_grading_status: manualGradingStatus,
      earned_marks: earnedMarks,
      total_marks: totalMarks,
      answered_count: responseByQ.size,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      score_percentage: scorePercentage,
      is_qualified: isQualified,
      active_duration_seconds: activeDurationSeconds,
      submitted_at: now,
      completed_at: now,
      termination_reason: params.reason ?? null,
      updated_at: now,
    });

    tx.update(eligRef, {
      latest_status: finalStatus,
      updated_at: now,
    });

    if (requireReview) {
      stageIntegrityReviewInTransaction({
        tx,
        attemptId: params.attemptId,
        studentId: params.studentId,
        studentName,
        subjectId: version.subject_ids[0] ?? "",
        subjectTitle: batch.title,
        topicId: `batch__${batchId}`,
        topicTitle: version.combination_label,
        scorePercentage,
        masteryThreshold: batch.qualifying_threshold,
        evaluation,
        trigger: {
          ...trigger,
          shouldCreateReview: true,
          shouldNotifyAdmin: true,
          triggerReason:
            trigger.triggerReason ??
            (params.mode === "terminate"
              ? `Attempt terminated (${params.reason ?? "policy violation"}).`
              : "Batch configured for mandatory post-submission review."),
        },
        now,
      });
    }
  });

  if (!requireReview && batch.contributes_to_ranking && finalStatus === "completed") {
    await recordRankingContribution({
      studentId: params.studentId,
      category: "quiz_batch",
      sourceId: params.attemptId,
      groupKey: batchId,
      subjectId: version.subject_ids[0] ?? null,
      normalizedPercentage: scorePercentage,
      occurredAt: now,
    }).catch(() => {});
  }

  return {
    attemptId: params.attemptId,
    batchId,
    status: finalStatus,
    terminalState,
    integrityStatus,
    manualGradingStatus,
    earnedMarks,
    totalMarks,
    scorePercentage,
    isQualified,
    resultReleased: !requireReview,
    reviewRequired: requireReview,
    studentMessage: requireReview
      ? "Your assessment has been submitted successfully. Your result is currently undergoing an integrity review. Your official score and ranking status will be updated after the review is completed."
      : "Your assessment has been submitted successfully.",
  };
}

export async function gradeBatchEssayResponse(params: {
  batchId: string;
  attemptId: string;
  questionId: string;
  awardedMarks: number;
  feedback?: string;
  adminId: string;
}): Promise<{ earnedMarks: number; totalMarks: number; scorePercentage: number; manualGradingStatus: string }> {
  const db = getAdminDb();
  const attemptRef = db.collection("assessment_attempts").doc(params.attemptId);
  const respRef = db.collection("assessment_responses").doc(`${params.attemptId}__${params.questionId}`);
  const snapRef = db.collection("quiz_question_snapshots").doc(params.questionId);

  const [attemptSnap, respSnap, qSnap] = await Promise.all([
    attemptRef.get(),
    respRef.get(),
    snapRef.get(),
  ]);

  if (!attemptSnap.exists || attemptSnap.data()?.quiz_batch_id !== params.batchId) {
    throw Errors.notFound("Attempt not found for this quiz batch.");
  }
  if (!respSnap.exists) {
    throw Errors.notFound("Student response not found.");
  }
  if (!qSnap.exists) {
    throw Errors.notFound("Question snapshot not found.");
  }

  const maxMarks = Number(qSnap.data()?.marks ?? 1);
  if (params.awardedMarks < 0 || params.awardedMarks > maxMarks) {
    throw Errors.validation(`Awarded marks must be between 0 and ${maxMarks}.`);
  }

  const now = new Date().toISOString();
  await respRef.update({
    awarded_marks: params.awardedMarks,
    is_correct: params.awardedMarks >= maxMarks * 0.5,
    manually_graded_by: params.adminId,
    manually_graded_at: now,
    grader_feedback: params.feedback ?? null,
  });

  // Recompute attempt totals
  const versionId = String(attemptSnap.data()?.quiz_version_id ?? "");
  const [versionSnap, allRespSnap] = await Promise.all([
    db.collection("quiz_batch_versions").doc(versionId).get(),
    db.collection("assessment_responses").where("attempt_id", "==", params.attemptId).get(),
  ]);

  const version = versionSnap.data() as QuizBatchVersionRecord;
  const snapshotMap = await fetchDocsByIds(
    db.collection("quiz_question_snapshots"),
    version.question_snapshot_ids
  );
  const respByQ = new Map(allRespSnap.docs.map((d) => [String(d.data().question_id ?? ""), d.data()]));

  let totalMarks = 0;
  let earnedMarks = 0;
  let pendingEssays = 0;

  for (const sid of version.question_snapshot_ids) {
    const q = snapshotMap.get(sid) as QuizQuestionSnapshotRecord | undefined;
    if (!q) continue;
    const qMarks = Number(q.marks ?? 1);
    totalMarks += qMarks;
    const r = respByQ.get(sid);
    if (!r) continue;
    if (q.question_type === "essay" && q.essay_config?.requires_manual_grading !== false) {
      if (typeof r.awarded_marks !== "number") {
        pendingEssays++;
      } else {
        earnedMarks += r.awarded_marks;
      }
    } else if (r.is_correct) {
      earnedMarks += qMarks;
    }
  }

  const scorePercentage =
    totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 10000) / 100 : 0;
  const manualGradingStatus = pendingEssays === 0 ? "GRADED" : "PENDING";

  await attemptRef.update({
    earned_marks: earnedMarks,
    total_marks: totalMarks,
    score_percentage: scorePercentage,
    manual_grading_status: manualGradingStatus,
    updated_at: now,
  });

  return { earnedMarks, totalMarks, scorePercentage, manualGradingStatus };
}

export interface QuizBatchResultRow {
  studentId: string;
  studentName: string;
  studentEmail: string;
  combinationLabel: string;
  attemptId: string | null;
  attemptStatus: string;
  integrityStatus: string;
  scorePercentage: number | null;
  earnedMarks: number | null;
  totalMarks: number;
  submittedAt: string | null;
}

export async function getQuizBatchResults(batchId: string) {
  const db = getAdminDb();
  const [batchSnap, eligSnap, versionsSnap, attemptsSnap] = await Promise.all([
    db.collection("quiz_batches").doc(batchId).get(),
    db.collection("quiz_eligible_students").where("batch_id", "==", batchId).get(),
    db.collection("quiz_batch_versions").where("batch_id", "==", batchId).get(),
    db.collection("assessment_attempts").where("quiz_batch_id", "==", batchId).get(),
  ]);

  if (!batchSnap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }

  const batch = { ...(batchSnap.data() as QuizBatchRecord), id: batchSnap.id };
  const versionsById = new Map(
    versionsSnap.docs.map((d) => [d.id, { ...(d.data() as QuizBatchVersionRecord), id: d.id }])
  );
  const attemptsById = new Map(attemptsSnap.docs.map((d) => [d.id, d.data()]));

  const studentIds = eligSnap.docs.map((d) => String(d.data().student_id ?? "")).filter(Boolean);
  const profileMap =
    studentIds.length > 0
      ? await fetchDocsByIds(db.collection("profiles"), studentIds)
      : new Map();

  let started = 0;
  let submitted = 0;
  let completed = 0;
  let missed = 0;
  let pendingReviews = 0;
  let approved = 0;
  let invalidated = 0;
  const scores: number[] = [];

  const rows: QuizBatchResultRow[] = [];

  for (const doc of eligSnap.docs) {
    const elig = doc.data();
    const studentId = String(elig.student_id ?? "");
    const version = versionsById.get(String(elig.version_id ?? ""));
    const profile = profileMap.get(studentId);
    const attemptId = typeof elig.latest_attempt_id === "string" ? elig.latest_attempt_id : null;
    const attempt = attemptId ? attemptsById.get(attemptId) : undefined;

    if (attempt) {
      started++;
      if (attempt.status === "completed") {
        submitted++;
        completed++;
        scores.push(Number(attempt.score_percentage ?? 0));
      } else if (attempt.status === "abandoned") {
        submitted++;
      }
      if (attempt.integrity_status === "PENDING_INTEGRITY_REVIEW") pendingReviews++;
      if (attempt.integrity_status === "APPROVED") approved++;
      if (attempt.integrity_status === "INVALIDATED") invalidated++;
    } else if (batch.status === "CLOSED" || Date.now() > Date.parse(batch.closes_at)) {
      missed++;
    }

    rows.push({
      studentId,
      studentName: String(profile?.full_name ?? "Student"),
      studentEmail: String(profile?.email ?? ""),
      combinationLabel: version?.combination_label ?? "",
      attemptId,
      attemptStatus: attempt ? String(attempt.status ?? "in_progress") : "NOT_STARTED",
      integrityStatus: attempt ? String(attempt.integrity_status ?? "NOT_REVIEWED") : "NOT_REVIEWED",
      scorePercentage: attempt && attempt.status !== "in_progress" ? Number(attempt.score_percentage ?? 0) : null,
      earnedMarks: attempt && attempt.status !== "in_progress" ? Number(attempt.earned_marks ?? 0) : null,
      totalMarks: version?.total_marks ?? 0,
      submittedAt: typeof attempt?.submitted_at === "string" ? attempt.submitted_at : null,
    });
  }

  const totalEligible = eligSnap.size;
  const averageScore =
    scores.length > 0
      ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100
      : 0;
  const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
  const lowestScore = scores.length > 0 ? Math.min(...scores) : 0;
  const participationRate = totalEligible > 0 ? calculatePercentage(started, totalEligible) : 0;

  return {
    batch,
    summary: {
      totalEligible,
      started,
      submitted,
      completed,
      missed,
      pendingReviews,
      approved,
      invalidated,
      averageScore,
      highestScore,
      lowestScore,
      participationRate,
    },
    rows,
  };
}

export async function exportQuizBatchResultsCsv(batchId: string): Promise<string> {
  const { rows } = await getQuizBatchResults(batchId);
  const escape = (val: string | number | null) => {
    const s = val === null || val === undefined ? "" : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };

  const header = [
    "Student ID",
    "Student Name",
    "Email",
    "Subject Combination",
    "Attempt Status",
    "Integrity Status",
    "Score (%)",
    "Earned Marks",
    "Total Marks",
    "Submitted At",
  ].join(",");

  const lines = rows.map((r) =>
    [
      escape(r.studentId),
      escape(r.studentName),
      escape(r.studentEmail),
      escape(r.combinationLabel),
      escape(r.attemptStatus),
      escape(r.integrityStatus),
      escape(r.scorePercentage),
      escape(r.earnedMarks),
      escape(r.totalMarks),
      escape(r.submittedAt),
    ].join(",")
  );

  return [header, ...lines].join("\n");
}
