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
