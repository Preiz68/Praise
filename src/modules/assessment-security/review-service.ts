import { getAdminDb } from "@/lib/firebase/admin";
import { Errors } from "@/lib/http/errors";
import type {
  ConcernLevel,
  EvidenceEvaluationResult,
  IntegrityReviewStatus,
  ReviewTriggerDecision,
} from "./evidence-engine";

export interface IntegrityReviewRecord {
  id: string;
  attempt_id: string;
  student_id: string;
  student_name: string;
  subject_id: string;
  subject_title: string;
  topic_id: string;
  topic_title: string;
  score_percentage: number;
  mastery_threshold: number;
  reached_threshold: boolean;
  concern_level: ConcernLevel;
  suspicion_score: number;
  review_status: IntegrityReviewStatus;
  progression_held: boolean;
  trigger_reason: string;
  evidence_summary: {
    summaryText: string;
    independentSources: string[];
    corroboratedMultiSource: boolean;
    observedPatterns: EvidenceEvaluationResult["observedPatterns"];
    monitoringLimitations: string[];
    unavailablePeriodsCount: number;
    totalReliableSignals: number;
  };
  admin_notes: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminNotificationRecord {
  id: string;
  type: "INTEGRITY_REVIEW_REQUIRED";
  attempt_id: string;
  review_case_id: string;
  student_id: string;
  student_name: string;
  subject_id: string;
  subject_title: string;
  topic_id: string;
  topic_title: string;
  score_percentage: number;
  mastery_threshold: number;
  reached_threshold: boolean;
  concern_level: ConcernLevel;
  trigger_reason: string;
  review_status: IntegrityReviewStatus;
  is_read: boolean;
  created_at: string;
  read_at: string | null;
}

/**
 * Stages an IntegrityReviewRecord and idempotent AdminNotification atomically inside
 * the attempt completion transaction when the score-based trigger fires.
 */
export function stageIntegrityReviewInTransaction(params: {
  tx: FirebaseFirestore.Transaction;
  attemptId: string;
  studentId: string;
  studentName: string;
  subjectId: string;
  subjectTitle: string;
  topicId: string;
  topicTitle: string;
  scorePercentage: number;
  masteryThreshold: number;
  evaluation: EvidenceEvaluationResult;
  trigger: ReviewTriggerDecision;
  now: string;
}) {
  const db = getAdminDb();
  const reviewRef = db.collection("assessment_integrity_reviews").doc(params.attemptId);
  const notifRef = db.collection("admin_notifications").doc(`integrity_review__${params.attemptId}`);

  const reviewDoc: IntegrityReviewRecord = {
    id: params.attemptId,
    attempt_id: params.attemptId,
    student_id: params.studentId,
    student_name: params.studentName,
    subject_id: params.subjectId,
    subject_title: params.subjectTitle,
    topic_id: params.topicId,
    topic_title: params.topicTitle,
    score_percentage: params.scorePercentage,
    mastery_threshold: params.masteryThreshold,
    reached_threshold: params.trigger.reachedMasteryThreshold,
    concern_level: params.evaluation.concernLevel,
    suspicion_score: params.evaluation.suspicionScore,
    review_status: "PENDING_INTEGRITY_REVIEW",
    progression_held: params.trigger.shouldHoldProgression,
    trigger_reason: params.trigger.triggerReason ?? "High-concern integrity pattern detected.",
    evidence_summary: {
      summaryText: params.evaluation.summaryText,
      independentSources: params.evaluation.independentSources,
      corroboratedMultiSource: params.evaluation.corroboratedMultiSource,
      observedPatterns: params.evaluation.observedPatterns,
      monitoringLimitations: params.evaluation.monitoringLimitations,
      unavailablePeriodsCount: params.evaluation.unavailablePeriodsCount,
      totalReliableSignals: params.evaluation.totalReliableSignals,
    },
    admin_notes: null,
    resolved_by: null,
    resolved_at: null,
    created_at: params.now,
    updated_at: params.now,
  };

  params.tx.set(reviewRef, reviewDoc);

  if (params.trigger.shouldNotifyAdmin) {
    const notifDoc: AdminNotificationRecord = {
      id: notifRef.id,
      type: "INTEGRITY_REVIEW_REQUIRED",
      attempt_id: params.attemptId,
      review_case_id: params.attemptId,
      student_id: params.studentId,
      student_name: params.studentName,
      subject_id: params.subjectId,
      subject_title: params.subjectTitle,
      topic_id: params.topicId,
      topic_title: params.topicTitle,
      score_percentage: params.scorePercentage,
      mastery_threshold: params.masteryThreshold,
      reached_threshold: params.trigger.reachedMasteryThreshold,
      concern_level: params.evaluation.concernLevel,
      trigger_reason: reviewDoc.trigger_reason,
      review_status: "PENDING_INTEGRITY_REVIEW",
      is_read: false,
      created_at: params.now,
      read_at: null,
    };
    params.tx.set(notifRef, notifDoc);
  }
}

export async function resolveIntegrityReview(params: {
  reviewId: string;
  adminId: string;
  decision: "APPROVED" | "INVALIDATED" | "INCONCLUSIVE";
  notes?: string | null;
}) {
  const db = getAdminDb();

  return db.runTransaction(async (tx) => {
    const reviewRef = db.collection("assessment_integrity_reviews").doc(params.reviewId);
    const reviewSnap = await tx.get(reviewRef);
    if (!reviewSnap.exists) {
      throw Errors.notFound("Integrity review case not found");
    }

    const review = reviewSnap.data() as IntegrityReviewRecord;
    const previousStatus = review.review_status;

    // Idempotent duplicate approval/decision guard
    if (previousStatus === params.decision) {
      return { idempotent: true, review };
    }

    // Prevent silent approval after invalidation
    if (previousStatus === "INVALIDATED" && params.decision === "APPROVED") {
      throw Errors.conflict(
        "An invalidated attempt cannot be approved without an explicit reversal workflow."
      );
    }

    const attemptRef = db.collection("assessment_attempts").doc(review.attempt_id);
    const attemptSnap = await tx.get(attemptRef);
    if (!attemptSnap.exists) {
      throw Errors.notFound("Associated attempt not found", "ATTEMPT_NOT_FOUND");
    }

    const attempt = attemptSnap.data()!;
    const studentId = String(attempt.student_id);
    const subjectId = String(attempt.subject_id);
    const topicId = String(attempt.topic_id);
    const finalScore = Number(attempt.score_percentage ?? review.score_percentage ?? 0);
    const now = new Date().toISOString();

    const notifRef = db
      .collection("admin_notifications")
      .doc(`integrity_review__${review.attempt_id}`);
    const notifSnap = await tx.get(notifRef);

    let unlockedNextTopicId: string | null = null;

    if (params.decision === "APPROVED") {
      const [
        topicSnap,
        priorCompletedSnap,
        subjectTopicsSnap,
        subjectUnlocksSnap,
        subjectTopicProgressSnap,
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
      ]);

      const threshold = Number(topicSnap.data()?.mastery_threshold ?? review.mastery_threshold ?? 90);
      const qualified = finalScore >= threshold;
      const currentTopicOrder = Number(topicSnap.data()?.display_order ?? 1);
      const sortedSubjectTopics = subjectTopicsSnap.docs
        .map((d) => ({ id: d.id, display_order: Number(d.data().display_order ?? 1) }))
        .sort((a, b) => a.display_order - b.display_order);
      const nextTopic = sortedSubjectTopics.find((t) => t.display_order > currentTopicOrder) ?? null;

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

      const validCompletedDocs = priorCompletedSnap.docs.filter(
        (d) =>
          d.id !== review.attempt_id &&
          d.data().integrity_review_status !== "INVALIDATED" &&
          d.data().lifecycle_state !== "INVALIDATED"
      );
      const allScores = [
        ...validCompletedDocs.map((d) => Number(d.data().score_percentage ?? 0)),
        finalScore,
      ];
      const bestScore = Math.max(...allScores);
      const avgScore =
        Math.round((allScores.reduce((sum, s) => sum + s, 0) / allScores.length) * 100) / 100;
      const totalTopicTime =
        validCompletedDocs.reduce(
          (sum, d) => sum + Number(d.data().active_duration_seconds ?? 0),
          0
        ) + Number(attempt.active_duration_seconds ?? 0);

      tx.update(attemptRef, {
        is_qualified: qualified,
        integrity_review_status: "APPROVED",
        progression_held: false,
        reviewed_at: now,
        reviewed_by: params.adminId,
      });

      tx.set(
        db.collection("student_topic_progress").doc(`${studentId}__${topicId}`),
        {
          student_id: studentId,
          subject_id: subjectId,
          topic_id: topicId,
          latest_completed_attempt_id: review.attempt_id,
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
            mastered_by_attempt_id: review.attempt_id,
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
          unlocked_by_attempt_id: review.attempt_id,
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
      masteredMap.set(topicId, { qualified, score: finalScore, time: totalTopicTime });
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
    } else if (params.decision === "INVALIDATED") {
      tx.update(attemptRef, {
        is_qualified: false,
        integrity_review_status: "INVALIDATED",
        lifecycle_state: "INVALIDATED",
        progression_held: false,
        invalidated_reason: params.notes ?? "Invalidated under assessment integrity policy.",
        reviewed_at: now,
        reviewed_by: params.adminId,
      });
    } else {
      tx.update(attemptRef, {
        is_qualified: false,
        integrity_review_status: "INCONCLUSIVE",
        progression_held: true,
        reviewed_at: now,
        reviewed_by: params.adminId,
      });
    }

    const updatedReview: Partial<IntegrityReviewRecord> = {
      review_status: params.decision,
      progression_held: params.decision === "INCONCLUSIVE",
      admin_notes: params.notes ?? review.admin_notes ?? null,
      resolved_by: params.adminId,
      resolved_at: params.decision === "INCONCLUSIVE" ? null : now,
      updated_at: now,
    };
    tx.update(reviewRef, updatedReview);

    if (notifSnap.exists) {
      tx.update(notifRef, {
        review_status: params.decision,
        is_read: params.decision !== "INCONCLUSIVE",
        read_at: params.decision !== "INCONCLUSIVE" ? now : null,
      });
    }

    const auditRef = db.collection("integrity_review_audit_logs").doc();
    tx.set(auditRef, {
      id: auditRef.id,
      review_case_id: params.reviewId,
      attempt_id: review.attempt_id,
      admin_id: params.adminId,
      previous_status: previousStatus,
      new_status: params.decision,
      decision: params.decision,
      notes: params.notes ?? null,
      timestamp: now,
    });

    return {
      idempotent: false,
      unlockedNextTopicId,
      review: { ...review, ...updatedReview },
    };
  });
}
