import type {
  ConcernLevel,
  EvidenceEvaluationResult,
  IntegrityReviewStatus,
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
