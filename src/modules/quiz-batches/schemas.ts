import { z } from "zod";

export const subjectAllocationSchema = z.object({
  subjectId: z.string().trim().min(1).max(128),
  questionCount: z.number().int().min(1).max(200),
  marksPerQuestion: z.number().min(0.5).max(1000).default(1),
  subjectWeight: z.number().min(0.1).max(100).default(1),
  selectionMode: z.enum(["auto", "manual"]).default("auto"),
  manualQuestionIds: z.array(z.string().trim().min(1)).optional(),
  difficultyDistribution: z
    .object({
      easy: z.number().int().min(0).optional(),
      medium: z.number().int().min(0).optional(),
      hard: z.number().int().min(0).optional(),
      very_hard: z.number().int().min(0).optional(),
    })
    .optional(),
  questionTypeDistribution: z
    .object({
      mcq: z.number().int().min(0).optional(),
      multiple_select: z.number().int().min(0).optional(),
      short_answer: z.number().int().min(0).optional(),
      numerical: z.number().int().min(0).optional(),
      essay: z.number().int().min(0).optional(),
    })
    .optional(),
});

export const quizBatchIntegrityPolicySchema = z.object({
  requireFullscreen: z.boolean().default(false),
  terminateOnExit: z.boolean().default(true),
  terminateOnFullscreenExit: z.boolean().default(false),
  allowRetakeAfterInvalidation: z.boolean().default(true),
  reviewBandMarginPercent: z.number().min(0).max(50).default(5),
  highConcernAlwaysReview: z.boolean().default(true),
  evidenceRetentionDays: z.number().int().min(7).max(730).default(90),
  sensitivity: z.enum(["relaxed", "standard", "strict"]).default("standard"),
});

export const createQuizBatchSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).default(""),
  instructions: z.string().trim().max(5000).default(""),
  category: z.enum(["normal_quiz", "official_exam"]).default("normal_quiz"),
  subjectIds: z.array(z.string().trim().min(1).max(128)).min(1).max(25),
  subjectAllocations: z.array(subjectAllocationSchema).min(1).max(25),
  durationSeconds: z.number().int().min(60).max(28800),
  opensAt: z.string().trim().min(10).max(64),
  closesAt: z.string().trim().min(10).max(64),
  maxAttempts: z.number().int().min(1).max(20).default(1),
  isCompulsory: z.boolean().default(false),
  resultReleasePolicy: z.enum(["immediate", "after_review"]).default("immediate"),
  allowAnswerReview: z.boolean().default(true),
  contributesToRanking: z.boolean().default(true),
  unlocksTopics: z.boolean().default(false),
  qualifyingThreshold: z.number().min(0).max(100).default(90),
  qualifyingAttemptPolicy: z.enum(["latest", "best", "first"]).default("latest"),
  monitoringMode: z
    .enum(["DISABLED", "CAMERA_REQUIRED", "CAMERA_AND_MICROPHONE_REQUIRED"])
    .default("DISABLED"),
  integrityPolicy: quizBatchIntegrityPolicySchema.default({
    requireFullscreen: false,
    terminateOnExit: true,
    terminateOnFullscreenExit: false,
    allowRetakeAfterInvalidation: true,
    reviewBandMarginPercent: 5,
    highConcernAlwaysReview: true,
    evidenceRetentionDays: 90,
    sensitivity: "standard",
  }),
});

export const updateQuizBatchDraftSchema = createQuizBatchSchema.partial();

export const quizBatchLifecycleSchema = z.object({
  action: z.enum(["open", "close", "cancel", "archive"]),
  reason: z.string().trim().max(500).optional(),
});
