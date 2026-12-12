import crypto from "node:crypto";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";
import type {
  MonitoringMode,
  QuizBatchIntegrityPolicy,
  QuizBatchRecord,
  QuizBatchVersionRecord,
  QuizQuestionSnapshotRecord,
} from "./types";

function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export type StudentQuizCardStatus =
  | "UPCOMING"
  | "AVAILABLE"
  | "IN_PROGRESS"
  | "UNDER_REVIEW"
  | "COMPLETED"
  | "MISSED";

export interface StudentQuizBatchCardDTO {
  batchId: string;
  title: string;
  description: string;
  category: QuizBatchRecord["category"];
  combinationLabel: string;
  totalQuestions: number;
  totalMarks: number;
  durationSeconds: number;
  opensAt: string;
  closesAt: string;
  maxAttempts: number;
  attemptsUsed: number;
  retakeGranted: boolean;
  contributesToRanking: boolean;
  monitoringMode: MonitoringMode;
  status: StudentQuizCardStatus;
  latestAttemptId: string | null;
  latestScorePercentage: number | null;
  integrityStatus: string | null;
}

export async function listStudentQuizBatches(
  studentId: string
): Promise<StudentQuizBatchCardDTO[]> {
  const db = getAdminDb();
  const eligSnap = await db
    .collection("quiz_eligible_students")
    .where("student_id", "==", studentId)
    .get();

  if (eligSnap.empty) return [];

  const batchIds = Array.from(
    new Set(eligSnap.docs.map((d) => String(d.data().batch_id ?? "")).filter(Boolean))
  );
  const versionIds = Array.from(
    new Set(eligSnap.docs.map((d) => String(d.data().version_id ?? "")).filter(Boolean))
  );
  const attemptIds = Array.from(
    new Set(
      eligSnap.docs
        .map((d) => d.data().latest_attempt_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );

  const [batchDocs, versionDocs, attemptDocs] = await Promise.all([
    fetchDocsByIds(db.collection("quiz_batches"), batchIds),
    fetchDocsByIds(db.collection("quiz_batch_versions"), versionIds),
    attemptIds.length > 0
      ? fetchDocsByIds(db.collection("assessment_attempts"), attemptIds)
      : Promise.resolve(new Map()),
  ]);

  const nowMs = Date.now();
  const cards: StudentQuizBatchCardDTO[] = [];

  for (const doc of eligSnap.docs) {
    const elig = doc.data();
    const batchId = String(elig.batch_id ?? "");
    const versionId = String(elig.version_id ?? "");
    const batch = batchDocs.get(batchId) as QuizBatchRecord | undefined;
    const version = versionDocs.get(versionId) as QuizBatchVersionRecord | undefined;

    if (!batch || !version) continue;
    if (batch.status === "DRAFT" || batch.status === "CANCELLED" || batch.status === "ARCHIVED") {
      continue;
    }

    const latestAttemptId =
      typeof elig.latest_attempt_id === "string" ? elig.latest_attempt_id : null;
    const latestAttempt = latestAttemptId ? attemptDocs.get(latestAttemptId) : undefined;
    const integrityStatus =
      typeof latestAttempt?.integrity_status === "string"
        ? latestAttempt.integrity_status
        : null;

    const opensMs = Date.parse(batch.opens_at);
    const closesMs = Date.parse(batch.closes_at);
    const attemptsUsed = Number(elig.attempts_used ?? 0);
    const retakeGranted = Boolean(elig.retake_granted);

    let status: StudentQuizCardStatus = "AVAILABLE";
    if (latestAttempt?.status === "in_progress") {
      status = "IN_PROGRESS";
    } else if (
      integrityStatus === "PENDING_INTEGRITY_REVIEW" ||
      integrityStatus === "INCONCLUSIVE"
    ) {
      status = "UNDER_REVIEW";
    } else if (batch.status === "SCHEDULED" || nowMs < opensMs) {
      status = "UPCOMING";
    } else if (attemptsUsed > 0 && attemptsUsed >= batch.max_attempts && !retakeGranted) {
      status = "COMPLETED";
    } else if (batch.status === "CLOSED" || batch.status === "COMPLETED" || nowMs > closesMs) {
      status = attemptsUsed > 0 ? "COMPLETED" : "MISSED";
    } else {
      status = "AVAILABLE";
    }

    const canRevealScore =
      latestAttempt?.status === "completed" &&
      integrityStatus !== "PENDING_INTEGRITY_REVIEW" &&
      integrityStatus !== "INCONCLUSIVE" &&
      (batch.result_release_policy === "immediate" || integrityStatus === "APPROVED");

    cards.push({
      batchId,
      title: batch.title,
      description: batch.description,
      category: batch.category,
      combinationLabel: version.combination_label,
      totalQuestions: version.total_questions,
      totalMarks: version.total_marks,
      durationSeconds: batch.duration_seconds,
      opensAt: batch.opens_at,
      closesAt: batch.closes_at,
      maxAttempts: batch.max_attempts,
      attemptsUsed,
      retakeGranted,
      contributesToRanking: batch.contributes_to_ranking,
      monitoringMode: batch.monitoring_mode,
      status,
      latestAttemptId,
      latestScorePercentage: canRevealScore
        ? Number(latestAttempt?.score_percentage ?? 0)
        : null,
      integrityStatus,
    });
  }

  return cards.sort((a, b) => Date.parse(a.opensAt) - Date.parse(b.opensAt));
}

export interface QuizBatchSessionDTO {
  attemptId: string;
  sessionId: string;
  resumed: boolean;
  status: string;
  batch: {
    id: string;
    title: string;
    category: QuizBatchRecord["category"];
    instructions: string;
    combinationLabel: string;
    durationSeconds: number;
    monitoringMode: MonitoringMode;
    integrityPolicy: QuizBatchIntegrityPolicy;
    allowAnswerReview: boolean;
  };
  studentDisplayName: string;
  serverNow: string;
  deadlineAt: string;
  totalQuestions: number;
  totalMarks: number;
  answeredCount: number;
  scorePercentage: number;
  integrityStatus: string;
  questions: SanitizedQuestionDTO[];
  responses: Array<{
    questionId: string;
    answeredAt: string;
    changeCount: number;
    submittedAnswer: SubmittedAnswerPayload | null;
  }>;
}

export async function startOrResumeQuizBatchAttempt(params: {
  studentId: string;
  batchId: string;
  sessionId?: string;
  monitoringConsent?: boolean;
  cameraVerified?: boolean;
  micVerified?: boolean;
}): Promise<QuizBatchSessionDTO> {
  const db = getAdminDb();
  const eligRef = db
    .collection("quiz_eligible_students")
    .doc(`${params.batchId}__${params.studentId}`);
  const batchRef = db.collection("quiz_batches").doc(params.batchId);
  const profileRef = db.collection("profiles").doc(params.studentId);

  const [eligSnap, batchSnap, profileSnap] = await Promise.all([
    eligRef.get(),
    batchRef.get(),
    profileRef.get(),
  ]);

  if (!batchSnap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }
  const batch = { ...(batchSnap.data() as QuizBatchRecord), id: batchSnap.id };

  if (!eligSnap.exists) {
    throw Errors.forbidden(
      "This quiz batch is unavailable for your registered subject combination."
    );
  }
  const elig = eligSnap.data()!;
  const versionId = String(elig.version_id ?? "");
  const versionSnap = await db.collection("quiz_batch_versions").doc(versionId).get();
  if (!versionSnap.exists) {
    throw Errors.notFound("Quiz batch version not found.");
  }
  const version = { ...(versionSnap.data() as QuizBatchVersionRecord), id: versionSnap.id };

  // Verify student's current subject combination still matches the version (if registered)
  const profileData = profileSnap.data() ?? {};
  const studentDisplayName = String(profileData.full_name ?? "Student");

  const nowMs = Date.now();
  const opensMs = Date.parse(batch.opens_at);
  const closesMs = Date.parse(batch.closes_at);

  if (batch.status === "CANCELLED" || batch.status === "ARCHIVED" || batch.status === "DRAFT") {
    throw Errors.forbidden("This quiz batch is not open.");
  }

  // Enforce mandatory camera & microphone checks for monitored batches
  const isResumingExisting =
    typeof elig.latest_attempt_id === "string" && elig.latest_status === "in_progress";

  if (!isResumingExisting) {
    if (batch.status === "SCHEDULED" || nowMs < opensMs) {
      throw Errors.forbidden("This quiz batch has not opened yet.");
    }
    if (batch.status === "CLOSED" || batch.status === "COMPLETED" || nowMs > closesMs) {
      throw Errors.forbidden("This quiz batch has already closed.");
    }
    if (batch.monitoring_mode === "CAMERA_REQUIRED") {
      if (!params.monitoringConsent || !params.cameraVerified) {
        throw Errors.forbidden(
          "Camera permission and pre-assessment camera check are required before starting this quiz."
        );
      }
    } else if (batch.monitoring_mode === "CAMERA_AND_MICROPHONE_REQUIRED") {
      if (!params.monitoringConsent || !params.cameraVerified || !params.micVerified) {
        throw Errors.forbidden(
          "Camera and microphone permissions and pre-assessment checks are required before starting this quiz."
        );
      }
    }
  }

  const snapshotIds = version.question_snapshot_ids;
  if (snapshotIds.length === 0) {
    throw Errors.conflict("Quiz batch version has no questions.");
  }

  const sessionId = params.sessionId ?? crypto.randomUUID();
  const nowIso = new Date(nowMs).toISOString();

  const txResult = await db.runTransaction(async (tx) => {
    const freshEligSnap = await tx.get(eligRef);
    const freshElig = freshEligSnap.data()!;
    const latestAttemptId =
      typeof freshElig.latest_attempt_id === "string" ? freshElig.latest_attempt_id : null;

    if (latestAttemptId) {
      const existingAttemptRef = db.collection("assessment_attempts").doc(latestAttemptId);
      const existingAttemptSnap = await tx.get(existingAttemptRef);
      if (existingAttemptSnap.exists) {
        const existing = existingAttemptSnap.data()!;
        if (existing.status === "in_progress") {
          const deadlineMs = existing.server_deadline_at
            ? Date.parse(String(existing.server_deadline_at))
            : closesMs;
          if (nowMs <= deadlineMs) {
            tx.update(existingAttemptRef, {
              active_session_id: sessionId,
              updated_at: nowIso,
            });
            return {
              attemptId: existingAttemptSnap.id,
              resumed: true,
              attemptData: existing,
            };
          }
        }
      }
    }

    const attemptsUsed = Number(freshElig.attempts_used ?? 0);
    const retakeGranted = Boolean(freshElig.retake_granted);
    if (attemptsUsed >= batch.max_attempts && !retakeGranted) {
      throw Errors.forbidden(
        "Maximum number of attempts reached for this quiz batch."
      );
    }

    // Load snapshots to build per-attempt shuffled option orders
    const snapRefs = snapshotIds.map((id) => db.collection("quiz_question_snapshots").doc(id));
    const snapDocs = await Promise.all(snapRefs.map((r) => tx.get(r)));
    const optionOrders: Record<string, string[]> = {};
    for (const sDoc of snapDocs) {
      if (!sDoc.exists) continue;
      const sData = sDoc.data() as QuizQuestionSnapshotRecord;
      if (Array.isArray(sData.options) && sData.options.length > 0) {
        optionOrders[sDoc.id] = shuffleArray(sData.options.map((o) => o.id));
      }
    }

    const questionOrder = shuffleArray(snapshotIds);
    const effectiveDeadlineMs = Math.min(nowMs + batch.duration_seconds * 1000, closesMs);
    const serverDeadlineAt = new Date(effectiveDeadlineMs).toISOString();

    const newAttemptRef = db.collection("assessment_attempts").doc();
    const attemptNumber = attemptsUsed + 1;
    const newAttempt = {
      id: newAttemptRef.id,
      student_id: params.studentId,
      subject_id: version.subject_ids[0] ?? "",
      topic_id: `batch__${batch.id}`,
      question_set_id: version.id,
      attempt_kind: "quiz_batch",
      quiz_batch_id: batch.id,
      quiz_version_id: version.id,
      combination_key: version.combination_key,
      attempt_number: attemptNumber,
      status: "in_progress",
      terminal_state: "ACTIVE",
      integrity_status: "NOT_REVIEWED",
      manual_grading_status: "NOT_REQUIRED",
      total_questions: version.total_questions,
      total_marks: version.total_marks,
      earned_marks: 0,
      answered_count: 0,
      correct_count: 0,
      incorrect_count: 0,
      score_percentage: 0,
      is_qualified: false,
      question_order: questionOrder,
      question_snapshot: questionOrder,
      option_orders: optionOrders,
      active_session_id: sessionId,
      deadline_at: serverDeadlineAt,
      server_deadline_at: serverDeadlineAt,
      started_at: nowIso,
      submitted_at: null,
      completed_at: null,
      active_duration_seconds: 0,
      created_at: nowIso,
      updated_at: nowIso,
    };

    tx.set(newAttemptRef, newAttempt);
    tx.update(eligRef, {
      attempts_used: attemptNumber,
      retake_granted: false,
      latest_attempt_id: newAttemptRef.id,
      latest_status: "in_progress",
      updated_at: nowIso,
    });

    return {
      attemptId: newAttemptRef.id,
      resumed: false,
      attemptData: newAttempt,
    };
  });

  // Load snapshots & existing responses outside transaction to assemble sanitized DTO
  const questionOrder = Array.isArray(txResult.attemptData.question_order)
    ? (txResult.attemptData.question_order as string[])
    : snapshotIds;
  const optionOrders = (txResult.attemptData.option_orders ?? {}) as Record<string, string[]>;

  const [snapshotMap, respSnap] = await Promise.all([
    fetchDocsByIds(db.collection("quiz_question_snapshots"), questionOrder),
    db
      .collection("assessment_responses")
      .where("attempt_id", "==", txResult.attemptId)
      .get(),
  ]);

  const sanitizedQuestions: SanitizedQuestionDTO[] = [];
  for (let i = 0; i < questionOrder.length; i++) {
    const qId = questionOrder[i]!;
    const raw = snapshotMap.get(qId) as QuizQuestionSnapshotRecord | undefined;
    if (!raw) continue;

    const orderedOptIds = optionOrders[qId];
    const optMap = new Map((raw.options ?? []).map((o) => [o.id, o]));
    const orderedOptions = orderedOptIds
      ? orderedOptIds
          .map((oid) => optMap.get(oid))
          .filter((o): o is NonNullable<typeof o> => Boolean(o))
      : raw.options ?? [];

    const labels = ["A", "B", "C", "D", "E", "F", "G", "H"];
    sanitizedQuestions.push({
      id: raw.id,
      question_type: raw.question_type,
      prompt_markdown: raw.prompt_markdown,
      difficulty: raw.difficulty,
      display_order: i + 1,
      marks: raw.marks,
      allocated_seconds: raw.allocated_seconds,
      requires_unit: raw.requires_unit,
      max_length: raw.max_length,
      essay_constraints: raw.essay_config
        ? {
            min_words: raw.essay_config.min_words,
            max_words: raw.essay_config.max_words,
          }
        : undefined,
      images: [],
      options: orderedOptions.map((o, idx) => ({
        id: o.id,
        option_label: labels[idx] ?? o.option_label,
        option_text: o.option_text,
        display_order: idx + 1,
      })),
    });
  }

  const responses = respSnap.docs.map((d) => {
    const r = d.data();
    return {
      questionId: String(r.question_id ?? ""),
      answeredAt: String(r.answered_at ?? ""),
      changeCount: Number(r.change_count ?? 0),
      submittedAnswer: (r.submitted_answer as SubmittedAnswerPayload | null) ?? null,
    };
  });

  return {
    attemptId: txResult.attemptId,
    sessionId,
    resumed: txResult.resumed,
    status: String(txResult.attemptData.status ?? "in_progress"),
    batch: {
      id: batch.id,
      title: batch.title,
      category: batch.category,
      instructions: batch.instructions,
      combinationLabel: version.combination_label,
      durationSeconds: batch.duration_seconds,
      monitoringMode: batch.monitoring_mode,
      integrityPolicy: batch.integrity_policy,
      allowAnswerReview: batch.allow_answer_review,
    },
    studentDisplayName,
    serverNow: nowIso,
    deadlineAt: String(txResult.attemptData.server_deadline_at ?? batch.closes_at),
    totalQuestions: version.total_questions,
    totalMarks: version.total_marks,
    answeredCount: Number(txResult.attemptData.answered_count ?? 0),
    scorePercentage: Number(txResult.attemptData.score_percentage ?? 0),
    integrityStatus: String(txResult.attemptData.integrity_status ?? "NOT_REVIEWED"),
    questions: sanitizedQuestions,
    responses,
  };
}
