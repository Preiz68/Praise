-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('student', 'admin');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('mcq', 'multiple_select', 'short_answer', 'numerical', 'essay');

-- CreateEnum
CREATE TYPE "QuestionDifficulty" AS ENUM ('easy', 'medium', 'hard', 'very_hard');

-- CreateEnum
CREATE TYPE "QuestionStatus" AS ENUM ('draft', 'needs_review', 'published', 'archived');

-- CreateEnum
CREATE TYPE "ToleranceType" AS ENUM ('absolute', 'percentage');

-- CreateEnum
CREATE TYPE "OfflineAvailabilityPolicy" AS ENUM ('disabled', 'practice_only', 'offline_assessment');

-- CreateEnum
CREATE TYPE "AttemptKind" AS ENUM ('topic_assessment', 'quiz_batch');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('in_progress', 'completed', 'abandoned');

-- CreateEnum
CREATE TYPE "ConcernLevel" AS ENUM ('NORMAL', 'LOW', 'MODERATE', 'HIGH', 'VERY_HIGH', 'INSUFFICIENT_EVIDENCE');

-- CreateEnum
CREATE TYPE "IntegrityReviewStatus" AS ENUM ('PENDING_INTEGRITY_REVIEW', 'APPROVED', 'INVALIDATED', 'INCONCLUSIVE');

-- CreateEnum
CREATE TYPE "QuizBatchCategory" AS ENUM ('normal_quiz', 'official_exam');

-- CreateEnum
CREATE TYPE "QuizBatchStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'AVAILABLE', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MonitoringMode" AS ENUM ('DISABLED', 'CAMERA_REQUIRED', 'CAMERA_AND_MICROPHONE_REQUIRED');

-- CreateEnum
CREATE TYPE "ResultReleasePolicy" AS ENUM ('immediate', 'after_review');

-- CreateEnum
CREATE TYPE "QualifyingAttemptPolicy" AS ENUM ('latest', 'best', 'first');

-- CreateEnum
CREATE TYPE "RankingContributionCategory" AS ENUM ('daily', 'structured_assessment', 'quiz_batch');

-- CreateEnum
CREATE TYPE "RankingContributionStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "BattleMode" AS ENUM ('direct', 'open_lobby', 'matchmaking');

-- CreateEnum
CREATE TYPE "BattleStatus" AS ENUM ('pending_invite', 'lobby', 'countdown', 'active', 'completed', 'declined', 'expired_void', 'cancelled_by_admin');

-- CreateEnum
CREATE TYPE "RatingScopeType" AS ENUM ('global', 'subject', 'topic');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'student',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3),

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "userId" TEXT NOT NULL,
    "registeredSubjectIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subjectCombinationKey" TEXT,
    "subjectCombinationLabel" TEXT,
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_sessions" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "activityDate" TEXT NOT NULL,
    "activeDurationSeconds" INTEGER NOT NULL DEFAULT 0,
    "lastHeartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activity_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "subjectCode" TEXT,
    "icon" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topics" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "masteryThreshold" INTEGER NOT NULL DEFAULT 90,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_sets" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "isWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "contentChecksum" TEXT NOT NULL DEFAULT '',
    "offlinePolicy" "OfflineAvailabilityPolicy" NOT NULL DEFAULT 'practice_only',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "question_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT,
    "topicId" TEXT,
    "questionSetId" TEXT,
    "adminId" TEXT,
    "sourceFormat" TEXT NOT NULL DEFAULT 'csv',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "summary" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" TEXT NOT NULL,
    "questionSetId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "questionType" "QuestionType" NOT NULL,
    "promptMarkdown" TEXT NOT NULL,
    "difficulty" "QuestionDifficulty" NOT NULL DEFAULT 'medium',
    "marks" INTEGER NOT NULL DEFAULT 1,
    "allocatedSeconds" INTEGER,
    "timingSource" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "status" "QuestionStatus" NOT NULL DEFAULT 'draft',
    "explanationPrivate" TEXT,
    "requiresUnit" BOOLEAN NOT NULL DEFAULT false,
    "maxLength" INTEGER,
    "essayConfig" JSONB,
    "importBatchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_options" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "optionLabel" TEXT NOT NULL,
    "optionText" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "question_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accepted_answers" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "answerText" TEXT,
    "normalizedText" TEXT,
    "numericValue" TEXT,
    "toleranceType" "ToleranceType",
    "toleranceValue" DOUBLE PRECISION,
    "unit" TEXT,
    "caseSensitive" BOOLEAN NOT NULL DEFAULT false,
    "mathCanonical" TEXT,
    "metadata" JSONB,

    CONSTRAINT "accepted_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_images" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "blobId" TEXT,
    "publicUrl" TEXT NOT NULL,
    "altText" TEXT NOT NULL DEFAULT '',
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "question_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_image_blobs" (
    "id" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT 'image/png',
    "dataBase64" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "question_image_blobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_question_sets" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "contentChecksum" TEXT NOT NULL DEFAULT '',
    "offlinePolicy" "OfflineAvailabilityPolicy" NOT NULL DEFAULT 'practice_only',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "practice_question_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_questions" (
    "id" TEXT NOT NULL,
    "practiceQuestionSetId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT,
    "questionType" "QuestionType" NOT NULL,
    "promptMarkdown" TEXT NOT NULL,
    "difficulty" "QuestionDifficulty" NOT NULL DEFAULT 'medium',
    "marks" INTEGER NOT NULL DEFAULT 1,
    "allocatedSeconds" INTEGER,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "status" "QuestionStatus" NOT NULL DEFAULT 'published',
    "explanationPrivate" TEXT,
    "requiresUnit" BOOLEAN NOT NULL DEFAULT false,
    "maxLength" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "practice_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_question_options" (
    "id" TEXT NOT NULL,
    "practiceQuestionId" TEXT NOT NULL,
    "optionLabel" TEXT NOT NULL,
    "optionText" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "practice_question_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_accepted_answers" (
    "id" TEXT NOT NULL,
    "practiceQuestionId" TEXT NOT NULL,
    "answerText" TEXT,
    "normalizedText" TEXT,
    "numericValue" TEXT,
    "toleranceType" "ToleranceType",
    "toleranceValue" DOUBLE PRECISION,
    "unit" TEXT,
    "caseSensitive" BOOLEAN NOT NULL DEFAULT false,
    "mathCanonical" TEXT,
    "metadata" JSONB,

    CONSTRAINT "practice_accepted_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_attempts" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT,
    "practiceQuestionSetId" TEXT,
    "status" "AttemptStatus" NOT NULL DEFAULT 'in_progress',
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "answeredCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "scorePercentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "questionOrder" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "optionOrders" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "activeDurationSeconds" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practice_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_responses" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "practiceQuestionId" TEXT NOT NULL,
    "submittedPayload" JSONB NOT NULL,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practice_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_attempts" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "questionSetId" TEXT NOT NULL,
    "attemptKind" "AttemptKind" NOT NULL DEFAULT 'topic_assessment',
    "quizBatchId" TEXT,
    "quizVersionId" TEXT,
    "combinationKey" TEXT,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "status" "AttemptStatus" NOT NULL DEFAULT 'in_progress',
    "lifecycleState" TEXT,
    "terminalState" TEXT,
    "terminationReason" TEXT,
    "terminatedAt" TIMESTAMP(3),
    "activeSessionId" TEXT,
    "lastHeartbeatAt" TIMESTAMP(3),
    "integrityStatus" TEXT,
    "manualGradingStatus" TEXT,
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "totalMarks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "earnedMarks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "answeredCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "scorePercentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isQualified" BOOLEAN NOT NULL DEFAULT false,
    "questionOrder" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "optionOrders" JSONB NOT NULL DEFAULT '{}',
    "serverDeadlineAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "activeDurationSeconds" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_responses" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "submittedPayload" JSONB NOT NULL,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "earnedMarks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxMarks" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "changeCount" INTEGER NOT NULL DEFAULT 0,
    "manualGradeNotes" TEXT,
    "gradedBy" TEXT,
    "gradedAt" TIMESTAMP(3),
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessment_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_topic_progress" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "latestScore" DOUBLE PRECISION,
    "latestQualified" BOOLEAN NOT NULL DEFAULT false,
    "bestScore" DOUBLE PRECISION,
    "averageScore" DOUBLE PRECISION,
    "completedAttemptsCount" INTEGER NOT NULL DEFAULT 0,
    "totalTimeSeconds" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_topic_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_subject_progress" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "masteredTopicsCount" INTEGER NOT NULL DEFAULT 0,
    "totalTopicsCount" INTEGER NOT NULL DEFAULT 0,
    "averageScore" DOUBLE PRECISION,
    "totalTimeSeconds" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_subject_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permanent_topic_unlocks" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "unlockedByAttemptId" TEXT,
    "unlockSource" TEXT NOT NULL DEFAULT 'assessment_mastery',
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permanent_topic_unlocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permanent_topic_masteries" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "masteredByAttemptId" TEXT,
    "masteredScore" DOUBLE PRECISION,
    "masteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permanent_topic_masteries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_topic_locks" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "activeAttemptId" TEXT,
    "reason" TEXT,
    "lockedBy" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_topic_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_active_assessment_locks" (
    "studentId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "sessionToken" TEXT,
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastHeartbeat" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_active_assessment_locks_pkey" PRIMARY KEY ("studentId")
);

-- CreateTable
CREATE TABLE "quiz_batches" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "instructions" TEXT NOT NULL DEFAULT '',
    "category" "QuizBatchCategory" NOT NULL DEFAULT 'normal_quiz',
    "status" "QuizBatchStatus" NOT NULL DEFAULT 'DRAFT',
    "subjectIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subjectAllocations" JSONB NOT NULL DEFAULT '[]',
    "durationSeconds" INTEGER NOT NULL DEFAULT 1800,
    "opensAt" TIMESTAMP(3) NOT NULL,
    "closesAt" TIMESTAMP(3) NOT NULL,
    "maxAttempts" INTEGER NOT NULL DEFAULT 1,
    "isCompulsory" BOOLEAN NOT NULL DEFAULT false,
    "resultReleasePolicy" "ResultReleasePolicy" NOT NULL DEFAULT 'immediate',
    "allowAnswerReview" BOOLEAN NOT NULL DEFAULT true,
    "contributesToRanking" BOOLEAN NOT NULL DEFAULT true,
    "unlocksTopics" BOOLEAN NOT NULL DEFAULT false,
    "qualifyingThreshold" INTEGER NOT NULL DEFAULT 90,
    "qualifyingAttemptPolicy" "QualifyingAttemptPolicy" NOT NULL DEFAULT 'latest',
    "monitoringMode" "MonitoringMode" NOT NULL DEFAULT 'DISABLED',
    "integrityPolicy" JSONB NOT NULL DEFAULT '{}',
    "createdBy" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "publishedVersionCount" INTEGER NOT NULL DEFAULT 0,
    "eligibleStudentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quiz_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_batch_versions" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "combinationKey" TEXT NOT NULL,
    "combinationLabel" TEXT NOT NULL,
    "subjectIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subjectTitles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "questionSnapshotIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "totalMarks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "eligibleStudentCount" INTEGER NOT NULL DEFAULT 0,
    "frozenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_batch_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_question_snapshots" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "sourceQuestionId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "questionType" "QuestionType" NOT NULL,
    "promptMarkdown" TEXT NOT NULL,
    "difficulty" "QuestionDifficulty" NOT NULL,
    "marks" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "allocatedSeconds" INTEGER NOT NULL DEFAULT 60,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "options" JSONB NOT NULL DEFAULT '[]',
    "acceptedAnswers" JSONB NOT NULL DEFAULT '[]',
    "essayConfig" JSONB,
    "requiresUnit" BOOLEAN NOT NULL DEFAULT false,
    "maxLength" INTEGER,
    "imageIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "frozenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_question_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_eligible_students" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "combinationKey" TEXT NOT NULL,
    "versionId" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_eligible_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ranking_configurations" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "dailyWeight" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "structuredAssessmentWeight" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "quizBatchWeight" DOUBLE PRECISION NOT NULL DEFAULT 40,
    "qualifyingAttemptPolicy" "QualifyingAttemptPolicy" NOT NULL DEFAULT 'latest',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ranking_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ranking_contributions" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "category" "RankingContributionCategory" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "groupKey" TEXT NOT NULL,
    "subjectId" TEXT,
    "topicId" TEXT,
    "normalizedPercentage" DOUBLE PRECISION NOT NULL,
    "periodDay" TEXT NOT NULL,
    "periodWeek" TEXT NOT NULL,
    "periodMonth" TEXT NOT NULL,
    "status" "RankingContributionStatus" NOT NULL DEFAULT 'ACTIVE',
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ranking_contributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaderboard_snapshots" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "entries" JSONB NOT NULL DEFAULT '[]',
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leaderboard_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_notifications" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_monitoring_sessions" (
    "attemptId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "cameraEnabled" BOOLEAN NOT NULL DEFAULT false,
    "microphoneEnabled" BOOLEAN NOT NULL DEFAULT false,
    "permissionState" JSONB NOT NULL DEFAULT '{}',
    "limitations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessment_monitoring_sessions_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE "assessment_integrity_events" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "details" JSONB NOT NULL DEFAULT '{}',
    "dedupeKey" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_integrity_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_integrity_reviews" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectTitle" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "topicTitle" TEXT NOT NULL,
    "scorePercentage" DOUBLE PRECISION NOT NULL,
    "masteryThreshold" DOUBLE PRECISION NOT NULL,
    "reachedThreshold" BOOLEAN NOT NULL,
    "concernLevel" "ConcernLevel" NOT NULL,
    "suspicionScore" DOUBLE PRECISION NOT NULL,
    "reviewStatus" "IntegrityReviewStatus" NOT NULL DEFAULT 'PENDING_INTEGRITY_REVIEW',
    "progressionHeld" BOOLEAN NOT NULL DEFAULT true,
    "triggerReason" TEXT NOT NULL,
    "evidenceSummary" JSONB NOT NULL DEFAULT '{}',
    "adminNotes" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessment_integrity_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_notifications" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INTEGRITY_REVIEW_REQUIRED',
    "attemptId" TEXT NOT NULL,
    "reviewCaseId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectTitle" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "topicTitle" TEXT NOT NULL,
    "scorePercentage" DOUBLE PRECISION NOT NULL,
    "masteryThreshold" DOUBLE PRECISION NOT NULL,
    "reachedThreshold" BOOLEAN NOT NULL,
    "concernLevel" "ConcernLevel" NOT NULL,
    "triggerReason" TEXT NOT NULL,
    "reviewStatus" "IntegrityReviewStatus" NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrity_review_audit_logs" (
    "id" TEXT NOT NULL,
    "reviewCaseId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousStatus" "IntegrityReviewStatus",
    "newStatus" "IntegrityReviewStatus" NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integrity_review_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitive_profiles" (
    "studentId" TEXT NOT NULL,
    "globalRating" DOUBLE PRECISION NOT NULL DEFAULT 1200,
    "globalProvisional" BOOLEAN NOT NULL DEFAULT true,
    "totalBattles" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "currentWinStreak" INTEGER NOT NULL DEFAULT 0,
    "bestWinStreak" INTEGER NOT NULL DEFAULT 0,
    "avgAccuracy" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "avgResponseTimeMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "competitive_profiles_pkey" PRIMARY KEY ("studentId")
);

-- CreateTable
CREATE TABLE "competitive_ratings" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "scopeType" "RatingScopeType" NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "subjectId" TEXT,
    "topicId" TEXT,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 1200,
    "provisional" BOOLEAN NOT NULL DEFAULT true,
    "battles" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "avgAccuracy" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "competitive_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitive_period_stats" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "periodScopeKey" TEXT NOT NULL,
    "periodRating" DOUBLE PRECISION NOT NULL DEFAULT 1200,
    "battles" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "competitive_period_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matchmaking_queue" (
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "questionCount" INTEGER NOT NULL DEFAULT 10,
    "durationSeconds" INTEGER NOT NULL DEFAULT 300,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 1200,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matchmaking_queue_pkey" PRIMARY KEY ("studentId")
);

-- CreateTable
CREATE TABLE "battle_challenges" (
    "id" TEXT NOT NULL,
    "mode" "BattleMode" NOT NULL,
    "status" "BattleStatus" NOT NULL DEFAULT 'lobby',
    "hostId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "questionCount" INTEGER NOT NULL DEFAULT 10,
    "durationSeconds" INTEGER NOT NULL DEFAULT 300,
    "maxParticipants" INTEGER NOT NULL DEFAULT 2,
    "allowAnswerModification" BOOLEAN NOT NULL DEFAULT false,
    "participantIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "invitedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "questionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "optionOrders" JSONB NOT NULL DEFAULT '{}',
    "countdownStartsAt" TIMESTAMP(3),
    "battleStartsAt" TIMESTAMP(3),
    "battleEndsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "battle_live_states" (
    "battleId" TEXT NOT NULL,
    "mode" "BattleMode" NOT NULL,
    "status" "BattleStatus" NOT NULL,
    "hostId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectTitle" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "topicTitle" TEXT NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "maxParticipants" INTEGER NOT NULL,
    "allowAnswerModification" BOOLEAN NOT NULL DEFAULT false,
    "participantIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "invitedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "countdownStartsAt" TIMESTAMP(3),
    "battleStartsAt" TIMESTAMP(3),
    "battleEndsAt" TIMESTAMP(3),
    "participants" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_live_states_pkey" PRIMARY KEY ("battleId")
);

-- CreateTable
CREATE TABLE "battle_participants" (
    "id" TEXT NOT NULL,
    "battleId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "isHost" BOOLEAN NOT NULL DEFAULT false,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "battle_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "battle_submissions" (
    "id" TEXT NOT NULL,
    "battleId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "submittedPayload" JSONB NOT NULL,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "responseTimeMs" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "battle_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "battle_results" (
    "battleId" TEXT NOT NULL,
    "mode" "BattleMode" NOT NULL,
    "status" "BattleStatus" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectTitle" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "topicTitle" TEXT NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "participantCount" INTEGER NOT NULL,
    "winnerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isDraw" BOOLEAN NOT NULL DEFAULT false,
    "winReason" TEXT NOT NULL,
    "standings" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3),
    "finalizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidReason" TEXT,

    CONSTRAINT "battle_results_pkey" PRIMARY KEY ("battleId")
);

-- CreateTable
CREATE TABLE "battle_pair_daily_counts" (
    "id" TEXT NOT NULL,
    "pairKey" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "ratedCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_pair_daily_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "battle_reports" (
    "id" TEXT NOT NULL,
    "battleId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "battle_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rating_history" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "battleId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL DEFAULT 'global',
    "rating" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rating_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "achievement_definitions" (
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "iconName" TEXT NOT NULL,
    "thresholdValue" DOUBLE PRECISION NOT NULL,
    "secondaryThreshold" DOUBLE PRECISION,
    "subjectSlug" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "achievement_definitions_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "student_achievements" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_achievements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_operations" (
    "operationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_operations_pkey" PRIMARY KEY ("operationId")
);

-- CreateTable
CREATE TABLE "student_sync_acknowledgments" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "ackedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_sync_acknowledgments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_isActive_idx" ON "users"("role", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "accounts_userId_idx" ON "accounts"("userId");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE INDEX "user_profiles_subjectCombinationKey_idx" ON "user_profiles"("subjectCombinationKey");

-- CreateIndex
CREATE INDEX "admin_audit_logs_adminId_createdAt_idx" ON "admin_audit_logs"("adminId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_targetType_targetId_idx" ON "admin_audit_logs"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "activity_sessions_studentId_activityDate_idx" ON "activity_sessions"("studentId", "activityDate" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "subjects_slug_key" ON "subjects"("slug");

-- CreateIndex
CREATE INDEX "subjects_isPublished_displayOrder_idx" ON "subjects"("isPublished", "displayOrder");

-- CreateIndex
CREATE INDEX "topics_subjectId_displayOrder_idx" ON "topics"("subjectId", "displayOrder");

-- CreateIndex
CREATE INDEX "topics_subjectId_isPublished_displayOrder_idx" ON "topics"("subjectId", "isPublished", "displayOrder");

-- CreateIndex
CREATE INDEX "question_sets_topicId_isActive_isPublished_idx" ON "question_sets"("topicId", "isActive", "isPublished");

-- CreateIndex
CREATE INDEX "import_batches_createdAt_idx" ON "import_batches"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "questions_questionSetId_status_displayOrder_idx" ON "questions"("questionSetId", "status", "displayOrder");

-- CreateIndex
CREATE INDEX "questions_subjectId_topicId_status_idx" ON "questions"("subjectId", "topicId", "status");

-- CreateIndex
CREATE INDEX "question_options_questionId_displayOrder_idx" ON "question_options"("questionId", "displayOrder");

-- CreateIndex
CREATE INDEX "accepted_answers_questionId_idx" ON "accepted_answers"("questionId");

-- CreateIndex
CREATE INDEX "question_images_questionId_idx" ON "question_images"("questionId");

-- CreateIndex
CREATE INDEX "practice_question_sets_subjectId_isPublished_idx" ON "practice_question_sets"("subjectId", "isPublished");

-- CreateIndex
CREATE INDEX "practice_questions_practiceQuestionSetId_status_displayOrde_idx" ON "practice_questions"("practiceQuestionSetId", "status", "displayOrder");

-- CreateIndex
CREATE INDEX "practice_question_options_practiceQuestionId_displayOrder_idx" ON "practice_question_options"("practiceQuestionId", "displayOrder");

-- CreateIndex
CREATE INDEX "practice_accepted_answers_practiceQuestionId_idx" ON "practice_accepted_answers"("practiceQuestionId");

-- CreateIndex
CREATE INDEX "practice_attempts_studentId_startedAt_idx" ON "practice_attempts"("studentId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "practice_responses_studentId_practiceQuestionId_idx" ON "practice_responses"("studentId", "practiceQuestionId");

-- CreateIndex
CREATE UNIQUE INDEX "practice_responses_attemptId_practiceQuestionId_key" ON "practice_responses"("attemptId", "practiceQuestionId");

-- CreateIndex
CREATE INDEX "assessment_attempts_studentId_topicId_status_idx" ON "assessment_attempts"("studentId", "topicId", "status");

-- CreateIndex
CREATE INDEX "assessment_attempts_studentId_status_completedAt_idx" ON "assessment_attempts"("studentId", "status", "completedAt" DESC);

-- CreateIndex
CREATE INDEX "assessment_attempts_status_completedAt_idx" ON "assessment_attempts"("status", "completedAt" DESC);

-- CreateIndex
CREATE INDEX "assessment_attempts_quizBatchId_studentId_idx" ON "assessment_attempts"("quizBatchId", "studentId");

-- CreateIndex
CREATE INDEX "assessment_responses_studentId_questionId_idx" ON "assessment_responses"("studentId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_responses_attemptId_questionId_key" ON "assessment_responses"("attemptId", "questionId");

-- CreateIndex
CREATE INDEX "student_topic_progress_studentId_subjectId_idx" ON "student_topic_progress"("studentId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "student_topic_progress_studentId_topicId_key" ON "student_topic_progress"("studentId", "topicId");

-- CreateIndex
CREATE UNIQUE INDEX "student_subject_progress_studentId_subjectId_key" ON "student_subject_progress"("studentId", "subjectId");

-- CreateIndex
CREATE INDEX "permanent_topic_unlocks_studentId_subjectId_idx" ON "permanent_topic_unlocks"("studentId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "permanent_topic_unlocks_studentId_topicId_key" ON "permanent_topic_unlocks"("studentId", "topicId");

-- CreateIndex
CREATE INDEX "permanent_topic_masteries_studentId_subjectId_idx" ON "permanent_topic_masteries"("studentId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "permanent_topic_masteries_studentId_topicId_key" ON "permanent_topic_masteries"("studentId", "topicId");

-- CreateIndex
CREATE UNIQUE INDEX "student_topic_locks_studentId_topicId_key" ON "student_topic_locks"("studentId", "topicId");

-- CreateIndex
CREATE INDEX "quiz_batches_status_opensAt_closesAt_idx" ON "quiz_batches"("status", "opensAt", "closesAt");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_batch_versions_batchId_combinationKey_key" ON "quiz_batch_versions"("batchId", "combinationKey");

-- CreateIndex
CREATE INDEX "quiz_question_snapshots_versionId_displayOrder_idx" ON "quiz_question_snapshots"("versionId", "displayOrder");

-- CreateIndex
CREATE INDEX "quiz_eligible_students_studentId_idx" ON "quiz_eligible_students"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_eligible_students_batchId_studentId_key" ON "quiz_eligible_students"("batchId", "studentId");

-- CreateIndex
CREATE INDEX "ranking_contributions_studentId_status_category_idx" ON "ranking_contributions"("studentId", "status", "category");

-- CreateIndex
CREATE INDEX "ranking_contributions_periodDay_status_idx" ON "ranking_contributions"("periodDay", "status");

-- CreateIndex
CREATE INDEX "ranking_contributions_periodWeek_status_idx" ON "ranking_contributions"("periodWeek", "status");

-- CreateIndex
CREATE INDEX "ranking_contributions_periodMonth_status_idx" ON "ranking_contributions"("periodMonth", "status");

-- CreateIndex
CREATE INDEX "leaderboard_snapshots_scopeKey_period_computedAt_idx" ON "leaderboard_snapshots"("scopeKey", "period", "computedAt" DESC);

-- CreateIndex
CREATE INDEX "student_notifications_studentId_isRead_createdAt_idx" ON "student_notifications"("studentId", "isRead", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "assessment_monitoring_sessions_studentId_idx" ON "assessment_monitoring_sessions"("studentId");

-- CreateIndex
CREATE INDEX "assessment_integrity_events_attemptId_occurredAt_idx" ON "assessment_integrity_events"("attemptId", "occurredAt");

-- CreateIndex
CREATE INDEX "assessment_integrity_events_studentId_occurredAt_idx" ON "assessment_integrity_events"("studentId", "occurredAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "assessment_integrity_reviews_attemptId_key" ON "assessment_integrity_reviews"("attemptId");

-- CreateIndex
CREATE INDEX "assessment_integrity_reviews_reviewStatus_createdAt_idx" ON "assessment_integrity_reviews"("reviewStatus", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "assessment_integrity_reviews_studentId_idx" ON "assessment_integrity_reviews"("studentId");

-- CreateIndex
CREATE INDEX "admin_notifications_isRead_createdAt_idx" ON "admin_notifications"("isRead", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "integrity_review_audit_logs_reviewCaseId_createdAt_idx" ON "integrity_review_audit_logs"("reviewCaseId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "competitive_profiles_globalRating_idx" ON "competitive_profiles"("globalRating" DESC);

-- CreateIndex
CREATE INDEX "competitive_ratings_scopeKey_rating_idx" ON "competitive_ratings"("scopeKey", "rating" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "competitive_ratings_studentId_scopeKey_key" ON "competitive_ratings"("studentId", "scopeKey");

-- CreateIndex
CREATE INDEX "competitive_period_stats_periodScopeKey_periodRating_idx" ON "competitive_period_stats"("periodScopeKey", "periodRating" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "competitive_period_stats_studentId_periodScopeKey_key" ON "competitive_period_stats"("studentId", "periodScopeKey");

-- CreateIndex
CREATE INDEX "matchmaking_queue_subjectId_topicId_queuedAt_idx" ON "matchmaking_queue"("subjectId", "topicId", "queuedAt");

-- CreateIndex
CREATE INDEX "battle_challenges_status_createdAt_idx" ON "battle_challenges"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "battle_participants_studentId_idx" ON "battle_participants"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "battle_participants_battleId_studentId_key" ON "battle_participants"("battleId", "studentId");

-- CreateIndex
CREATE INDEX "battle_submissions_battleId_studentId_idx" ON "battle_submissions"("battleId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "battle_submissions_battleId_studentId_questionId_key" ON "battle_submissions"("battleId", "studentId", "questionId");

-- CreateIndex
CREATE INDEX "battle_results_finalizedAt_idx" ON "battle_results"("finalizedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "battle_pair_daily_counts_pairKey_dayKey_key" ON "battle_pair_daily_counts"("pairKey", "dayKey");

-- CreateIndex
CREATE INDEX "battle_reports_status_createdAt_idx" ON "battle_reports"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "rating_history_studentId_scopeKey_recordedAt_idx" ON "rating_history"("studentId", "scopeKey", "recordedAt" DESC);

-- CreateIndex
CREATE INDEX "student_achievements_studentId_idx" ON "student_achievements"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "student_achievements_studentId_code_key" ON "student_achievements"("studentId", "code");

-- CreateIndex
CREATE INDEX "sync_operations_userId_createdAt_idx" ON "sync_operations"("userId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "student_sync_acknowledgments_studentId_setId_kind_key" ON "student_sync_acknowledgments"("studentId", "setId", "kind");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_sessions" ADD CONSTRAINT "activity_sessions_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topics" ADD CONSTRAINT "topics_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_sets" ADD CONSTRAINT "question_sets_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_questionSetId_fkey" FOREIGN KEY ("questionSetId") REFERENCES "question_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "import_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_options" ADD CONSTRAINT "question_options_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accepted_answers" ADD CONSTRAINT "accepted_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_images" ADD CONSTRAINT "question_images_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_question_sets" ADD CONSTRAINT "practice_question_sets_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_question_sets" ADD CONSTRAINT "practice_question_sets_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_questions" ADD CONSTRAINT "practice_questions_practiceQuestionSetId_fkey" FOREIGN KEY ("practiceQuestionSetId") REFERENCES "practice_question_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_questions" ADD CONSTRAINT "practice_questions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_questions" ADD CONSTRAINT "practice_questions_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_question_options" ADD CONSTRAINT "practice_question_options_practiceQuestionId_fkey" FOREIGN KEY ("practiceQuestionId") REFERENCES "practice_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_accepted_answers" ADD CONSTRAINT "practice_accepted_answers_practiceQuestionId_fkey" FOREIGN KEY ("practiceQuestionId") REFERENCES "practice_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_practiceQuestionSetId_fkey" FOREIGN KEY ("practiceQuestionSetId") REFERENCES "practice_question_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_responses" ADD CONSTRAINT "practice_responses_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "practice_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_questionSetId_fkey" FOREIGN KEY ("questionSetId") REFERENCES "question_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_quizBatchId_fkey" FOREIGN KEY ("quizBatchId") REFERENCES "quiz_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_responses" ADD CONSTRAINT "assessment_responses_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_topic_progress" ADD CONSTRAINT "student_topic_progress_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_topic_progress" ADD CONSTRAINT "student_topic_progress_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_topic_progress" ADD CONSTRAINT "student_topic_progress_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_subject_progress" ADD CONSTRAINT "student_subject_progress_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_subject_progress" ADD CONSTRAINT "student_subject_progress_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permanent_topic_unlocks" ADD CONSTRAINT "permanent_topic_unlocks_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permanent_topic_unlocks" ADD CONSTRAINT "permanent_topic_unlocks_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permanent_topic_unlocks" ADD CONSTRAINT "permanent_topic_unlocks_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permanent_topic_masteries" ADD CONSTRAINT "permanent_topic_masteries_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permanent_topic_masteries" ADD CONSTRAINT "permanent_topic_masteries_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permanent_topic_masteries" ADD CONSTRAINT "permanent_topic_masteries_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_topic_locks" ADD CONSTRAINT "student_topic_locks_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_topic_locks" ADD CONSTRAINT "student_topic_locks_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_active_assessment_locks" ADD CONSTRAINT "student_active_assessment_locks_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_batch_versions" ADD CONSTRAINT "quiz_batch_versions_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "quiz_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_question_snapshots" ADD CONSTRAINT "quiz_question_snapshots_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "quiz_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_question_snapshots" ADD CONSTRAINT "quiz_question_snapshots_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "quiz_batch_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_eligible_students" ADD CONSTRAINT "quiz_eligible_students_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "quiz_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_eligible_students" ADD CONSTRAINT "quiz_eligible_students_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_contributions" ADD CONSTRAINT "ranking_contributions_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_notifications" ADD CONSTRAINT "student_notifications_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_monitoring_sessions" ADD CONSTRAINT "assessment_monitoring_sessions_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_integrity_events" ADD CONSTRAINT "assessment_integrity_events_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_integrity_reviews" ADD CONSTRAINT "assessment_integrity_reviews_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_integrity_reviews" ADD CONSTRAINT "assessment_integrity_reviews_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_integrity_reviews" ADD CONSTRAINT "assessment_integrity_reviews_resolvedBy_fkey" FOREIGN KEY ("resolvedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_notifications" ADD CONSTRAINT "admin_notifications_reviewCaseId_fkey" FOREIGN KEY ("reviewCaseId") REFERENCES "assessment_integrity_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrity_review_audit_logs" ADD CONSTRAINT "integrity_review_audit_logs_reviewCaseId_fkey" FOREIGN KEY ("reviewCaseId") REFERENCES "assessment_integrity_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitive_profiles" ADD CONSTRAINT "competitive_profiles_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitive_ratings" ADD CONSTRAINT "competitive_ratings_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitive_ratings" ADD CONSTRAINT "competitive_ratings_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitive_period_stats" ADD CONSTRAINT "competitive_period_stats_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matchmaking_queue" ADD CONSTRAINT "matchmaking_queue_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_challenges" ADD CONSTRAINT "battle_challenges_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_challenges" ADD CONSTRAINT "battle_challenges_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_live_states" ADD CONSTRAINT "battle_live_states_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "battle_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_participants" ADD CONSTRAINT "battle_participants_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "battle_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_participants" ADD CONSTRAINT "battle_participants_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_submissions" ADD CONSTRAINT "battle_submissions_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "battle_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_submissions" ADD CONSTRAINT "battle_submissions_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_results" ADD CONSTRAINT "battle_results_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "battle_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_reports" ADD CONSTRAINT "battle_reports_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "battle_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "battle_reports" ADD CONSTRAINT "battle_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rating_history" ADD CONSTRAINT "rating_history_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_achievements" ADD CONSTRAINT "student_achievements_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_achievements" ADD CONSTRAINT "student_achievements_code_fkey" FOREIGN KEY ("code") REFERENCES "achievement_definitions"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_sync_acknowledgments" ADD CONSTRAINT "student_sync_acknowledgments_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
