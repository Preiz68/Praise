import { z } from "zod";

export const docIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid identifier");

/** @deprecated Prefer `docIdSchema` for Firestore/platform identifiers */
export const uuidSchema = docIdSchema;

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters").max(100),
  email: z.string().trim().email("Valid email is required").max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
});

export const subjectInputSchema = z.object({
  title: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).default(""),
  displayOrder: z.number().int().positive().default(1),
  isPublished: z.boolean().default(false),
});

export const topicInputSchema = z.object({
  subjectId: uuidSchema,
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(2000).default(""),
  displayOrder: z.number().int().positive(),
  isPublished: z.boolean().default(false),
  masteryThreshold: z.number().min(0).max(100).default(90),
  shuffleQuestions: z.boolean().default(false),
});

export const reorderTopicsSchema = z.object({
  subjectId: uuidSchema,
  orderedTopicIds: z.array(uuidSchema).min(1),
});

export const questionSetInputSchema = z.object({
  topicId: uuidSchema,
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).default(""),
  isActive: z.boolean().default(true),
  isPublished: z.boolean().default(false),
});

export const mcqOptionInputSchema = z.object({
  label: z.string().trim().min(1).max(10),
  text: z.string().trim().min(1).max(2000),
  isCorrect: z.boolean(),
});

export const questionInputSchema = z.object({
  questionSetId: uuidSchema,
  questionType: z.enum(["mcq", "short_answer", "numerical"]),
  promptMarkdown: z.string().trim().min(3).max(10000),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  displayOrder: z.number().int().positive().default(1),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  explanationPrivate: z.string().max(5000).optional().nullable(),
  options: z.array(mcqOptionInputSchema).optional(),
  shortAnswers: z
    .object({
      expected: z.string().trim().min(1).max(500),
      alternatives: z.array(z.string().trim().min(1).max(500)).default([]),
      caseSensitive: z.boolean().default(false),
      trimWhitespace: z.boolean().default(true),
      collapseWhitespace: z.boolean().default(true),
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
  imageIds: z.array(uuidSchema).optional(),
});

export const bulkImportQuestionsSchema = z.object({
  questionSetId: uuidSchema,
  questions: z.array(questionInputSchema.omit({ questionSetId: true })).min(1).max(200),
});

export const startAssessmentSchema = z.object({
  topicId: uuidSchema,
});

export const submitAnswerSchema = z.object({
  questionId: uuidSchema,
  idempotencyKey: z.string().min(8).max(128).optional(),
  timeSpentSeconds: z.number().int().min(0).max(3600).default(0),
  answer: z.discriminatedUnion("questionType", [
    z.object({
      questionType: z.literal("mcq"),
      selectedOptionId: uuidSchema,
    }),
    z.object({
      questionType: z.literal("short_answer"),
      textAnswer: z.string().trim().min(1, "Please enter an answer").max(1000),
    }),
    z.object({
      questionType: z.literal("numerical"),
      numericValue: z
        .string()
        .trim()
        .min(1, "Please enter a number")
        .refine((val) => !Number.isNaN(Number(val)) && Number.isFinite(Number(val)), {
          message: "Must be a valid finite number",
        }),
      unit: z.string().trim().max(40).optional(),
    }),
  ]),
});

export const heartbeatSchema = z.object({
  subjectId: uuidSchema.optional().nullable(),
  topicId: uuidSchema.optional().nullable(),
  attemptId: uuidSchema.optional().nullable(),
  practiceAttemptId: uuidSchema.optional().nullable(),
});

export const startPracticeSchema = z.object({
  subjectId: uuidSchema,
  topicId: uuidSchema.optional().nullable(),
  questionCount: z.number().int().min(1).max(30).default(10),
});

export const adminUnlockOverrideSchema = z.object({
  studentId: uuidSchema,
  subjectId: uuidSchema,
  topicId: uuidSchema,
  action: z.enum(["grant", "revoke"]),
  reason: z.string().trim().min(5, "Audit reason required").max(500),
});

export const adminToggleStudentSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().min(3).max(500).optional(),
});

/**
 * Strict student-safe output DTO schema (guarantees answer keys never pass serialization).
 */
export const sanitizedQuestionOutputSchema = z.object({
  id: uuidSchema,
  question_type: z.enum(["mcq", "short_answer", "numerical"]),
  prompt_markdown: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  display_order: z.number().int(),
  options: z.array(
    z.object({
      id: uuidSchema,
      option_label: z.string(),
      option_text: z.string(),
      display_order: z.number().int(),
    })
  ),
  images: z.array(
    z.object({
      id: uuidSchema,
      public_url: z
        .string()
        .min(1)
        .refine(
          (val) => val.startsWith("/api/images/") || val.startsWith("https://"),
          "Invalid image URL"
        ),
      alt_text: z.string(),
      width: z.number().nullable(),
      height: z.number().nullable(),
    })
  ),
  requires_unit: z.boolean().optional(),
});
