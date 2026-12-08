import { z } from "zod";
import { docIdSchema, submitAnswerSchema } from "@/lib/validation/schemas";

export const createBattleChallengeSchema = z
  .object({
    mode: z.enum(["direct", "open_lobby"]).default("direct"),
    topicId: docIdSchema,
    invitedIds: z.array(docIdSchema).max(15).default([]),
    maxParticipants: z.number().int().min(2).max(16).optional(),
    questionCount: z.number().int().min(1).max(30).optional(),
    durationSeconds: z.number().int().min(30).max(1800).optional(),
  })
  .refine(
    (data) => data.mode === "open_lobby" || data.invitedIds.length >= 1,
    "Select at least one opponent for a direct challenge, or switch to an Open Lobby."
  );

export const enterMatchmakingSchema = z.object({
  subjectId: docIdSchema.optional().nullable(),
  topicId: docIdSchema.optional().nullable(),
  desiredParticipants: z.number().int().min(2).max(8).default(2),
});

export const submitBattleAnswerSchema = z.object({
  questionId: docIdSchema,
  idempotencyKey: z.string().min(6).max(128).optional(),
  answer: submitAnswerSchema.shape.answer,
});

export const submitBattleReportSchema = z.object({
  category: z.enum(["question_issue", "timer_sync", "unsportsmanlike_abuse", "rating_dispute"]),
  reason: z.string().trim().min(8, "Please describe the issue (at least 8 characters)").max(1000),
});

export const academicLevelTierSchema = z.object({
  level: z.number().int().min(1).max(50),
  title: z.string().trim().min(2).max(60),
  minTopicsMastered: z.number().int().min(0).max(5000),
  maxTopicsMastered: z.number().int().min(0).max(5000).nullable(),
});

export const achievementDefInputSchema = z.object({
  code: docIdSchema,
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().min(4).max(240),
  category: z.enum(["battle", "accuracy", "speed", "academic_status", "subject_mastery"]),
  tier: z.enum(["bronze", "silver", "gold", "platinum"]),
  iconName: z.string().trim().min(2).max(40),
  thresholdValue: z.number().min(0).max(100000),
  secondaryThreshold: z.number().min(0).max(100000).optional(),
  isActive: z.boolean(),
});

export const adminUpdateArenaConfigSchema = z.object({
  arenaConfig: z
    .object({
      battlesEnabled: z.boolean(),
      matchmakingEnabled: z.boolean(),
      openLobbiesEnabled: z.boolean(),
      inviteOnly: z.boolean(),
      maxParticipantsLimit: z.number().int().min(2).max(16),
      defaultQuestionCount: z.number().int().min(1).max(30),
      allowedQuestionCounts: z.array(z.number().int().min(1).max(30)).min(1).max(6),
      defaultDurationSeconds: z.number().int().min(60).max(1800),
      allowedDurationsSeconds: z.array(z.number().int().min(60).max(1800)).min(1).max(6),
      difficultyFilter: z.enum(["all", "easy", "medium", "hard", "very_hard"]),
      allowAnswerModification: z.boolean(),
      initialRating: z.number().int().min(800).max(2000),
      provisionalBattlesCount: z.number().int().min(1).max(20),
      kFactorProvisional: z.number().int().min(8).max(80),
      kFactorStandard: z.number().int().min(8).max(64),
      kFactorVeteran: z.number().int().min(4).max(48),
      maxRatedRematchesPer24h: z.number().int().min(1).max(50),
    })
    .optional(),
  academicLevels: z.array(academicLevelTierSchema).min(2).max(20).optional(),
  achievements: z.array(achievementDefInputSchema).min(1).max(30).optional(),
});

export const adminModerateBattleSchema = z.object({
  action: z.enum(["cancel", "void_and_revert_ratings", "resolve_reports"]),
  reason: z.string().trim().min(5, "Audit reason must be at least 5 characters").max(500),
});
