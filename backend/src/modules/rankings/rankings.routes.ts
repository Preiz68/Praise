import { Router } from "express";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { prisma } from "../../database/prisma.js";
import { logAdminAudit } from "../curriculum/curriculum.service.js";
import { assertStudentSubjectAccess } from "../departments/departments.service.js";

export const rankingsRouter = Router();
rankingsRouter.use(requireActiveUser);

rankingsRouter.get("/unified", async (req, res) => {
  const period = String(req.query.period ?? "all_time");
  const subjectId = typeof req.query.subjectId === "string" ? req.query.subjectId : undefined;
  const topicId = typeof req.query.topicId === "string" ? req.query.topicId : undefined;

  if (req.authUser?.role === "student" && subjectId) {
    await assertStudentSubjectAccess(req.authUser.id, subjectId);
  }

  const config = (await prisma.rankingConfiguration.findUnique({
    where: { id: "default" },
  })) ?? {
    dailyWeight: 30,
    structuredAssessmentWeight: 30,
    quizBatchWeight: 40,
  };

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const month = today.slice(0, 7);

  const contributions = await prisma.rankingContribution.findMany({
    where: {
      status: "ACTIVE",
      ...(subjectId ? { subjectId } : {}),
      ...(topicId ? { topicId } : {}),
      ...(period === "daily" ? { periodDay: today } : {}),
      ...(period === "monthly" ? { periodMonth: month } : {}),
    },
    include: {
      student: { select: { id: true, name: true, isActive: true } },
    },
  });

  const byStudent = new Map<
    string,
    {
      name: string;
      daily: number[];
      structured: number[];
      quiz: number[];
      count: number;
    }
  >();

  for (const c of contributions) {
    if (!c.student.isActive) continue;
    const entry = byStudent.get(c.studentId) ?? {
      name: c.student.name,
      daily: [],
      structured: [],
      quiz: [],
      count: 0,
    };
    if (c.category === "daily") entry.daily.push(c.normalizedPercentage);
    else if (c.category === "structured_assessment") entry.structured.push(c.normalizedPercentage);
    else if (c.category === "quiz_batch") entry.quiz.push(c.normalizedPercentage);
    entry.count++;
    byStudent.set(c.studentId, entry);
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

  const totalWeight =
    config.dailyWeight + config.structuredAssessmentWeight + config.quizBatchWeight || 100;

  const entries = Array.from(byStudent.entries())
    .map(([studentId, data]) => {
      const dailyScore = Math.round(avg(data.daily) * 100) / 100;
      const structuredAssessmentScore = Math.round(avg(data.structured) * 100) / 100;
      const quizBatchScore = Math.round(avg(data.quiz) * 100) / 100;
      const compositeScore =
        Math.round(
          ((dailyScore * config.dailyWeight +
            structuredAssessmentScore * config.structuredAssessmentWeight +
            quizBatchScore * config.quizBatchWeight) /
            totalWeight) *
            100
        ) / 100;

      return {
        studentId,
        studentName: data.name,
        compositeScore,
        dailyScore,
        structuredAssessmentScore,
        quizBatchScore,
        contributionsCount: data.count,
      };
    })
    .sort((a, b) => b.compositeScore - a.compositeScore)
    .map((e, idx) => ({ rank: idx + 1, ...e }));

  res.json({ entries, config });
});

export const adminRankingConfigRouter = Router();
adminRankingConfigRouter.use(requireAdmin);

adminRankingConfigRouter.get("/", async (_req, res) => {
  const config = (await prisma.rankingConfiguration.findUnique({
    where: { id: "default" },
  })) ?? {
    id: "default",
    dailyWeight: 30,
    structuredAssessmentWeight: 30,
    quizBatchWeight: 40,
    qualifyingAttemptPolicy: "latest",
  };
  res.json({ config });
});

adminRankingConfigRouter.put("/", async (req, res) => {
  const body = req.body as {
    dailyWeight: number;
    structuredAssessmentWeight: number;
    quizBatchWeight: number;
    qualifyingAttemptPolicy?: "latest" | "best" | "first";
  };
  const config = await prisma.rankingConfiguration.upsert({
    where: { id: "default" },
    update: {
      dailyWeight: body.dailyWeight,
      structuredAssessmentWeight: body.structuredAssessmentWeight,
      quizBatchWeight: body.quizBatchWeight,
      qualifyingAttemptPolicy: body.qualifyingAttemptPolicy ?? "latest",
      updatedBy: req.authUser!.id,
    },
    create: {
      id: "default",
      dailyWeight: body.dailyWeight,
      structuredAssessmentWeight: body.structuredAssessmentWeight,
      quizBatchWeight: body.quizBatchWeight,
      qualifyingAttemptPolicy: body.qualifyingAttemptPolicy ?? "latest",
      updatedBy: req.authUser!.id,
    },
  });

  await logAdminAudit({
    adminId: req.authUser!.id,
    action: "UPDATE_RANKING_CONFIG",
    targetType: "ranking_configurations",
    targetId: "default",
  });

  res.json({ config });
});
