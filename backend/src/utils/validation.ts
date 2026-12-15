import { z } from "zod";

export const docIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid identifier");

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
});

export const subjectCombinationSchema = z.object({
  subjectIds: z.array(docIdSchema).min(1).max(20),
});

export const heartbeatSchema = z.object({
  subjectId: docIdSchema.optional(),
  topicId: docIdSchema.optional(),
  attemptId: docIdSchema.optional(),
  practiceAttemptId: docIdSchema.optional(),
  sessionId: docIdSchema.optional(),
});

export const subjectInputSchema = z.object({
  title: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).optional(),
  subjectCode: z.string().trim().max(32).optional().default(""),
  icon: z.string().trim().max(32).optional().nullable(),
  description: z.string().trim().max(1000).default(""),
  displayOrder: z.number().int().positive().default(1),
  isPublished: z.boolean().default(false),
  isArchived: z.boolean().default(false),
});

export const topicInputSchema = z.object({
  subjectId: docIdSchema,
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(2000).default(""),
  displayOrder: z.number().int().positive(),
  isPublished: z.boolean().default(false),
  isArchived: z.boolean().default(false),
  masteryThreshold: z.number().min(0).max(100).default(90),
  shuffleQuestions: z.boolean().default(false),
});

export const reorderTopicsSchema = z.object({
  subjectId: docIdSchema,
  orderedTopicIds: z.array(docIdSchema).min(1),
});

export const questionSetInputSchema = z.object({
  topicId: docIdSchema,
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).default(""),
  isActive: z.boolean().default(true),
  isPublished: z.boolean().default(true),
});

export const mcqOptionInputSchema = z.object({
  label: z.string().trim().min(1).max(10),
  text: z.string().trim().min(1).max(2000),
  isCorrect: z.boolean(),
});

export const questionInputSchema = z.object({
  questionSetId: docIdSchema,
  questionType: z.enum(["mcq", "multiple_select", "short_answer", "numerical", "essay"]),
  promptMarkdown: z.string().trim().min(3).max(10000),
  difficulty: z.enum(["easy", "medium", "hard", "very_hard"]).default("medium"),
  timeOverrideSeconds: z.number().int().min(5).max(3600).optional().nullable(),
  marks: z.number().min(0.5).max(1000).default(1),
  displayOrder: z.number().int().positive().default(1),
  status: z.enum(["draft", "needs_review", "published", "archived"]).default("draft"),
  explanationPrivate: z.string().max(5000).optional().nullable(),
  options: z.array(mcqOptionInputSchema).optional(),
  shortAnswers: z
    .object({
      expected: z.string().trim().min(1).max(500).optional(),
      alternatives: z.array(z.string().trim().min(1).max(500)).default([]),
      acceptedAnswers: z
        .array(
          z.object({
            expression: z.string().trim().min(1).max(500),
            format: z.enum(["plain", "latex"]).default("plain"),
            equivalenceMode: z.enum(["exact", "numeric", "symbolic"]).default("exact"),
            tolerance: z.number().min(0).max(1e9).default(0),
            toleranceType: z.enum(["absolute", "percentage"]).default("absolute"),
          })
        )
        .max(100)
        .optional(),
      allowEquivalentForms: z.boolean().default(false),
      allowEquivalentNotation: z.boolean().default(true),
      caseSensitive: z.boolean().default(false),
      trimWhitespace: z.boolean().default(true),
      collapseWhitespace: z.boolean().default(true),
      maxLength: z.number().int().positive().max(2000).optional().nullable(),
      requiredUnit: z.string().trim().max(40).optional().nullable(),
      allowMissingUnit: z.boolean().default(false),
    })
    .optional(),
  numericalAnswer: z
    .object({
      value: z.number().finite(),
      tolerance: z.number().min(0).default(0),
      toleranceType: z.enum(["absolute", "percentage"]).default("absolute"),
      expectedUnit: z.string().trim().max(40).optional().nullable(),
      unitRequired: z.boolean().default(false),
    })
    .optional(),
  essayConfig: z
    .object({
      expectedAnswer: z.string().trim().max(10000).optional().nullable(),
      markingGuide: z.string().trim().max(10000).optional().nullable(),
      rubric: z.string().trim().max(5000).optional().nullable(),
      minWords: z.number().int().min(0).max(5000).optional().nullable(),
      maxWords: z.number().int().positive().max(20000).optional().nullable(),
      requiresManualGrading: z.boolean().default(true),
    })
    .optional(),
  imageIds: z.array(docIdSchema).optional(),
});

export const bulkImportQuestionsSchema = z.object({
  questionSetId: docIdSchema,
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  sourceType: z.enum(["paste", "file", "csv", "manual"]).default("paste"),
  questions: z.array(questionInputSchema.omit({ questionSetId: true })).min(1).max(250),
});

export const startAssessmentSchema = z.object({
  topicId: docIdSchema,
  questionCount: z.number().int().min(1).max(100).optional(),
  sessionId: docIdSchema.optional(),
});

export const answerFieldsSchema = z.object({
  questionType: z.enum(["mcq", "multiple_select", "short_answer", "numerical", "essay"]),
  selectedOptionId: z.string().optional(),
  selectedOptionIds: z.array(z.string()).optional(),
  textAnswer: z.string().max(2000).optional(),
  numericValue: z.string().max(128).optional(),
  unit: z.string().max(40).optional(),
  essayText: z.string().max(30000).optional(),
});

export const submitAnswerPayloadSchema = z.union([
  z.object({
    questionId: docIdSchema,
    idempotencyKey: z.string().max(128).optional(),
    sessionId: docIdSchema.optional(),
    timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
    activeDurationSeconds: z.number().int().min(0).max(86400).optional(),
    answer: answerFieldsSchema,
  }),
  answerFieldsSchema.extend({
    questionId: docIdSchema,
    activeDurationSeconds: z.number().int().min(0).max(86400).optional(),
  }),
]);

export const terminateAssessmentSchema = z.object({
  reason: z
    .enum([
      "APP_OR_TAB_EXIT",
      "FULLSCREEN_EXIT",
      "USER_EXIT",
      "NAVIGATION_EXIT",
      "HEARTBEAT_EXPIRED",
      "SESSION_CONFLICT",
    ])
    .default("USER_EXIT"),
  details: z.record(z.string(), z.unknown()).optional(),
});
