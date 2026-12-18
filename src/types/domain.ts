export type UserRole = "student" | "admin";
export type QuestionType = "mcq" | "multiple_select" | "short_answer" | "numerical" | "essay";
export type QuestionDifficulty = "easy" | "medium" | "hard" | "very_hard";
export type QuestionStatus = "draft" | "needs_review" | "published" | "archived";
export type ToleranceType = "absolute" | "percentage";
export type AttemptStatus = "in_progress" | "completed" | "abandoned";
export type TopicState = "locked" | "available" | "in_progress" | "completed" | "mastered";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  avatar_url: string | null;
  last_active_at: string | null;
  department_id?: string | null;
  department_code?: string | null;
  department_name?: string | null;
  registered_subject_ids?: string[];
  onboarding_completed?: boolean;
  created_at: string;
  updated_at: string;
}

export interface SanitizedOption {
  id: string;
  option_label: string;
  option_text: string;
  display_order: number;
}

export interface QuestionImageDTO {
  id: string;
  public_url: string;
  alt_text: string;
  width: number | null;
  height: number | null;
}

/**
 * Student-facing sanitized question DTO.
 * Strictly NEVER includes accepted answers, correct option IDs, or private explanations.
 */
export interface SanitizedQuestionDTO {
  id: string;
  question_type: QuestionType;
  prompt_markdown: string;
  difficulty: QuestionDifficulty;
  display_order: number;
  marks?: number;
  options: SanitizedOption[];
  images: QuestionImageDTO[];
  requires_unit?: boolean;
  max_length?: number | null;
  allocated_seconds?: number;
  timing_source?: "default_difficulty" | "admin_difficulty" | "time_override";
  essay_constraints?: {
    min_words: number | null;
    max_words: number | null;
  };
  offline_check?: {
    salt: string;
    digests: string[];
    case_sensitive?: boolean;
  };
}

export interface SubmittedAnswerPayload {
  questionType: QuestionType;
  selectedOptionId?: string;
  selectedOptionIds?: string[];
  textAnswer?: string;
  numericValue?: string;
  unit?: string;
  essayText?: string;
}

export interface AnswerVerificationResult {
  alreadyRecorded: boolean;
  isCorrect: boolean;
  attemptStatus: AttemptStatus;
  answeredCount: number;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  scorePercentage: number;
  isQualified: boolean;
  completed: boolean;
  unlockedNextTopicId: string | null;
  activeDurationSeconds: number;
  changeCount?: number;
  remainingChanges?: number;
  pendingIntegrityReview?: boolean;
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
