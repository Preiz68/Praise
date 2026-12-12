import type { QuestionDifficulty, QuestionType } from "@/types/domain";

export type QuizBatchCategory = "normal_quiz" | "official_exam";

export type QuizBatchStatus =
  | "DRAFT"
  | "SCHEDULED"
  | "AVAILABLE"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CLOSED"
  | "CANCELLED"
  | "ARCHIVED";

export type MonitoringMode =
  | "DISABLED"
  | "CAMERA_REQUIRED"
  | "CAMERA_AND_MICROPHONE_REQUIRED";

export type ResultReleasePolicy = "immediate" | "after_review";
export type QualifyingAttemptPolicy = "latest" | "best" | "first";
export type IntegritySensitivity = "relaxed" | "standard" | "strict";

export interface SubjectAllocationConfig {
  subjectId: string;
  questionCount: number;
  marksPerQuestion: number;
  subjectWeight: number;
  selectionMode: "auto" | "manual";
  manualQuestionIds?: string[];
  difficultyDistribution?: Partial<Record<QuestionDifficulty, number>>;
  questionTypeDistribution?: Partial<Record<QuestionType, number>>;
}

export interface QuizBatchIntegrityPolicy {
  requireFullscreen: boolean;
  terminateOnExit: boolean;
  terminateOnFullscreenExit: boolean;
  allowRetakeAfterInvalidation: boolean;
  reviewBandMarginPercent: number;
  highConcernAlwaysReview: boolean;
  evidenceRetentionDays: number;
  sensitivity: IntegritySensitivity;
}

export interface QuizBatchRecord {
  id: string;
  title: string;
  description: string;
  instructions: string;
  category: QuizBatchCategory;
  status: QuizBatchStatus;
  subject_ids: string[];
  subject_allocations: SubjectAllocationConfig[];
  duration_seconds: number;
  opens_at: string;
  closes_at: string;
  max_attempts: number;
  is_compulsory: boolean;
  result_release_policy: ResultReleasePolicy;
  allow_answer_review: boolean;
  contributes_to_ranking: boolean;
  unlocks_topics: boolean;
  qualifying_threshold: number;
  qualifying_attempt_policy: QualifyingAttemptPolicy;
  monitoring_mode: MonitoringMode;
  integrity_policy: QuizBatchIntegrityPolicy;
  created_by: string;
  published_at: string | null;
  published_version_count: number;
  eligible_student_count: number;
  created_at: string;
  updated_at: string;
}

export interface QuizBatchVersionRecord {
  id: string;
  batch_id: string;
  combination_key: string;
  combination_label: string;
  subject_ids: string[];
  subject_titles: string[];
  question_snapshot_ids: string[];
  total_questions: number;
  total_marks: number;
  eligible_student_count: number;
  frozen_at: string;
}

export interface QuizQuestionSnapshotRecord {
  id: string;
  batch_id: string;
  version_id: string;
  source_question_id: string;
  subject_id: string;
  question_type: QuestionType;
  prompt_markdown: string;
  difficulty: QuestionDifficulty;
  marks: number;
  allocated_seconds: number;
  display_order: number;
  options: Array<{
    id: string;
    option_label: string;
    option_text: string;
    display_order: number;
    is_correct: boolean;
  }>;
  accepted_answers: Array<Record<string, unknown>>;
  essay_config: {
    expected_answer: string | null;
    marking_guide: string | null;
    rubric: string | null;
    min_words: number | null;
    max_words: number | null;
    requires_manual_grading: boolean;
  } | null;
  requires_unit: boolean;
  max_length: number | null;
  image_ids: string[];
  frozen_at: string;
}

export interface CombinationPreviewDTO {
  combinationKey: string;
  combinationLabel: string;
  subjectIds: string[];
  subjectTitles: string[];
  studentCount: number;
  totalQuestions: number;
  totalMarks: number;
  validationIssues: string[];
  isValid: boolean;
}
