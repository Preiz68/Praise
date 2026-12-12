import type {
  QuestionDifficulty,
  QuestionImageDTO,
  QuestionType,
  SanitizedOption,
  SanitizedQuestionDTO,
  SubmittedAnswerPayload,
} from "@/types/domain";

export type OfflineAvailabilityPolicy = "disabled" | "practice_only" | "offline_assessment";
export type QuestionSetKind = "practice" | "curriculum";

export interface OfflineSubjectRecord {
  key: string; // `${userId}::${id}`
  userId: string;
  id: string;
  title: string;
  slug: string;
  subjectCode: string;
  icon: string | null;
  description: string;
  displayOrder: number;
  updatedAt: string;
}

export interface OfflineTopicRecord {
  key: string; // `${userId}::${id}`
  userId: string;
  id: string;
  subjectId: string;
  title: string;
  description: string;
  displayOrder: number;
  masteryThreshold: number;
  permanentlyUnlocked: boolean;
  updatedAt: string;
}

export interface OfflineQuestionSetRecord {
  key: string; // `${userId}::${kind}::${id}`
  userId: string;
  id: string;
  kind: QuestionSetKind;
  subjectId: string;
  topicId: string | null;
  title: string;
  description: string;
  version: number;
  contentChecksum: string;
  questionCount: number;
  estimatedBytes: number;
  offlinePolicy: OfflineAvailabilityPolicy;
  downloadedAt: string;
  updatedAt: string;
  syncStatus: "synced" | "updating" | "withdrawn";
  isWithdrawn: boolean;
}

/**
 * Sanitized question stored in IndexedDB.
 * Strictly NEVER includes accepted answers, correct option IDs, or private explanations.
 */
export interface OfflineQuestionRecord {
  key: string; // `${userId}::${kind}::${id}`
  userId: string;
  id: string;
  setId: string;
  kind: QuestionSetKind;
  subjectId: string;
  topicId: string | null;
  questionType: QuestionType;
  promptMarkdown: string;
  difficulty: QuestionDifficulty;
  marks?: number;
  displayOrder: number;
  options: SanitizedOption[];
  images: QuestionImageDTO[];
  requiresUnit?: boolean;
  maxLength?: number | null;
  allocatedSeconds?: number;
  essayConstraints?: {
    min_words: number | null;
    max_words: number | null;
  };
  offlineCheck?: {
    salt: string;
    digests: string[];
    caseSensitive?: boolean;
  };
  version: number;
  isWithdrawn: boolean;
}

export interface OfflineMediaRecord {
  key: string; // `${userId}::${imageId}`
  userId: string;
  imageId: string;
  setId: string;
  mimeType: string;
  byteSize: number;
  blob: Blob;
  downloadedAt: string;
}

export interface OfflinePracticeSessionRecord {
  key: string; // `${userId}::${sessionId}`
  userId: string;
  sessionId: string;
  subjectId: string;
  topicId: string | null;
  setId: string | null;
  title: string;
  status: "in_progress" | "completed";
  questionIds: string[];
  answers: Record<string, SubmittedAnswerPayload>;
  currentIndex: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  syncStatus: "local_only" | "pending_sync" | "synced" | "sync_error";
  syncError?: string | null;
  provisionalSummary?: {
    correctCount: number;
    totalQuestions: number;
    scorePercentage: number;
  } | null;
  serverSummary?: {
    attemptId: string;
    correctCount: number;
    totalQuestions: number;
    scorePercentage: number;
  } | null;
}

export interface OfflineSyncQueueItem {
  operationId: string;
  userId: string;
  type: "practice_completion" | "offline_assessment_submit";
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  status: "pending" | "syncing" | "failed";
  lastError: string | null;
}

export interface OfflineAssessmentSnapshotRecord {
  key: string; // `${userId}::${attemptId}`
  userId: string;
  attemptId: string;
  topicId: string;
  subjectId: string;
  questionSetId: string;
  assessmentVersion: number;
  questionOrder: string[];
  questions: SanitizedQuestionDTO[];
  answers: Record<string, SubmittedAnswerPayload>;
  integrityEvents: Array<{
    eventType: string;
    clientTimestamp: string;
    details?: Record<string, unknown>;
  }>;
  startedAt: string;
  expiresAt: string | null;
  status: "in_progress" | "completed_offline" | "synced";
  syncError: string | null;
}

export interface OfflineSyncMetaRecord {
  userId: string;
  lastSyncAt: string | null;
  lastManifestCheckAt: string | null;
  lastKnownUpdatesCount: number;
  dismissedUpdateKey: string | null;
}

export interface OfflinePreferenceRecord {
  userId: string;
  selectedSubjectIds: string[] | null;
  autoSyncOnOpen: boolean;
  downloadImagesOnSync: boolean;
}

export interface SyncManifestSetItem {
  id: string;
  kind: QuestionSetKind;
  subjectId: string;
  subjectTitle: string;
  topicId: string | null;
  topicTitle: string | null;
  title: string;
  description: string;
  version: number;
  contentChecksum: string;
  questionCount: number;
  estimatedBytes: number;
  offlinePolicy: OfflineAvailabilityPolicy;
  updatedAt: string;
  isWithdrawn: boolean;
}

export interface SyncManifestResponse {
  generatedAt: string;
  subjects: Array<{
    id: string;
    title: string;
    slug: string;
    subjectCode: string;
    icon: string | null;
    description: string;
    displayOrder: number;
    updatedAt: string;
  }>;
  topics: Array<{
    id: string;
    subjectId: string;
    title: string;
    description: string;
    displayOrder: number;
    masteryThreshold: number;
    permanentlyUnlocked: boolean;
    updatedAt: string;
  }>;
  questionSets: SyncManifestSetItem[];
}
