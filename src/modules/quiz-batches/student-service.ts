import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";
import type {
  MonitoringMode,
  QuizBatchIntegrityPolicy,
  QuizBatchRecord,
} from "./types";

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
