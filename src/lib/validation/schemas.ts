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
  subjectCode: z.string().trim().max(32).optional().default(""),
  icon: z.string().trim().max(32).optional().nullable(),
  description: z.string().trim().max(1000).default(""),
  displayOrder: z.number().int().positive().default(1),
  isPublished: z.boolean().default(false),
  isArchived: z.boolean().default(false),
});

export const topicInputSchema = z.object({
  subjectId: uuidSchema,
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(2000).default(""),
  displayOrder: z.number().int().positive(),
  isPublished: z.boolean().default(false),
  isArchived: z.boolean().default(false),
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
  isPublished: z.boolean().default(true),
});

export const mcqOptionInputSchema = z.object({
  label: z.string().trim().min(1).max(10),
  text: z.string().trim().min(1).max(2000),
  isCorrect: z.boolean(),
});

export const questionInputSchema = z.object({
  questionSetId: uuidSchema,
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
    .refine(
      (val) =>
        Boolean(val.expected?.trim()) ||
        Boolean(val.acceptedAnswers && val.acceptedAnswers.length > 0),
      "At least one accepted answer is required."
    )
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
  imageIds: z.array(uuidSchema).optional(),
});

export const bulkImportQuestionsSchema = z.object({
  questionSetId: uuidSchema,
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  sourceType: z.enum(["paste", "file", "csv", "manual"]).default("paste"),
  questions: z.array(questionInputSchema.omit({ questionSetId: true })).min(1).max(250),
});

export const startAssessmentSchema = z.object({
  topicId: uuidSchema,
  questionCount: z.number().int().min(30).max(100).optional(),
  sessionId: uuidSchema.optional(),
});

export const terminateAssessmentSchema = z.object({
  reason: z
    .enum(["APP_OR_TAB_EXIT", "FULLSCREEN_EXIT", "USER_EXIT", "NAVIGATION_EXIT"])
    .default("USER_EXIT"),
  sessionId: uuidSchema.optional(),
});

export const integrityEventSchema = z.object({
  assessmentId: uuidSchema,
  sessionId: uuidSchema.optional(),
  eventType: z.enum([
    "NAVIGATION_ATTEMPT",
    "CONNECTION_LOST",
    "CONNECTION_RESTORED",
    "DISPLAY_CAPTURE_DETECTED",
    "FULLSCREEN_EXIT",
    "SUSTAINED_HEAD_DEVIATION",
    "REPEATED_HEAD_TURNS",
    "SUSTAINED_GAZE_DEVIATION",
    "REPEATED_GAZE_DEVIATION",
    "FACE_ABSENCE",
    "MULTIPLE_FACES_PRESENT",
    "CAMERA_OBSTRUCTION",
    "CAMERA_INTERRUPTED",
    "POOR_LIGHTING",
    "SUSTAINED_SPEECH_ACTIVITY",
    "REPEATED_SPEECH_ACTIVITY",
    "POSSIBLE_MULTIPLE_VOICES",
    "MICROPHONE_INTERRUPTED",
    "MONITORING_UNAVAILABLE",
    "MONITORING_CONSENT_RECORDED",
  ]),
  source: z.enum(["camera", "audio", "browser", "system"]).optional(),
  startTimestamp: z.string().max(64).optional(),
  endTimestamp: z.string().max(64).optional(),
  durationMs: z.number().int().min(0).max(3_600_000).optional(),
  frequency: z.number().int().min(1).max(1000).optional(),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  reliability: z.enum(["reliable", "degraded", "unavailable"]).optional(),
  isRepeated: z.boolean().optional(),
  conditions: z.string().max(300).optional().nullable(),
  dedupeKey: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_:-]+$/).optional(),
  metadata: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
});

export const submittedAnswerSchema = z.discriminatedUnion("questionType", [
  z.object({
    questionType: z.literal("mcq"),
    selectedOptionId: uuidSchema,
  }),
  z.object({
    questionType: z.literal("multiple_select"),
    selectedOptionIds: z.array(uuidSchema).min(1, "Select at least one option"),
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
  z.object({
    questionType: z.literal("essay"),
    essayText: z.string().trim().min(1, "Please enter a response").max(20000),
  }),
]);

export const submitAnswerSchema = z.object({
  questionId: uuidSchema,
  idempotencyKey: z.string().min(8).max(128).optional(),
  sessionId: uuidSchema.optional(),
  timeSpentSeconds: z.number().int().min(0).max(3600).default(0),
  answer: submittedAnswerSchema,
});

export const heartbeatSchema = z.object({
  subjectId: uuidSchema.optional().nullable(),
  topicId: uuidSchema.optional().nullable(),
  attemptId: uuidSchema.optional().nullable(),
  practiceAttemptId: uuidSchema.optional().nullable(),
  sessionId: uuidSchema.optional().nullable(),
});

export const startPracticeSchema = z.object({
  subjectId: uuidSchema,
  topicId: uuidSchema.optional().nullable(),
  questionCount: z.number().int().min(30).max(100).default(30),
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
  question_type: z.enum(["mcq", "short_answer", "numerical", "essay"]),
  prompt_markdown: z.string(),
  difficulty: z.enum(["easy", "medium", "hard", "very_hard"]),
  display_order: z.number().int(),
  marks: z.number().optional(),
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
  max_length: z.number().nullable().optional(),
  allocated_seconds: z.number().int().positive().optional(),
  timing_source: z.enum(["default_difficulty", "admin_difficulty", "time_override"]).optional(),
  essay_constraints: z
    .object({
      min_words: z.number().nullable(),
      max_words: z.number().nullable(),
    })
    .optional(),
});
