import { Router } from "express";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { shuffleArray, shuffleMcqOptions } from "../../utils/shuffle.js";
import { validateSubmittedAnswerWithDetails } from "../../services/answer-verification.service.js";
import { mapDbAcceptedAnswerToRecord } from "../curriculum/curriculum.service.js";
import type { SubmittedAnswerPayload } from "../../types/domain.js";

export const arenaRouter = Router();
arenaRouter.use(requireActiveUser);

// SSE stream replacing Firestore `onSnapshot(doc("battle_live_states", battleId))`
arenaRouter.get("/battles/:battleId/stream", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const studentId = req.authUser!.id;

  const live = await prisma.battleLiveState.findUnique({ where: { battleId } });
  if (!live || (!live.participantIds.includes(studentId) && req.authUser!.role !== "admin")) {
    throw Errors.forbidden("Not a participant in this battle");
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  let lastUpdated = "";
  const sendSnapshot = async () => {
    const current = await prisma.battleLiveState.findUnique({ where: { battleId } });
    if (!current) return;
    const stamp = current.updatedAt.toISOString();
    if (stamp !== lastUpdated) {
      lastUpdated = stamp;
      res.write(`data: ${JSON.stringify({ battleId, updatedAt: stamp, status: current.status })}\n\n`);
    }
  };

  await sendSnapshot();
  const interval = setInterval(() => {
    void sendSnapshot().catch(() => {});
  }, 1500);

  req.on("close", () => {
    clearInterval(interval);
    res.end();
  });
});

arenaRouter.get("/overview", async (req, res) => {
  const studentId = req.authUser!.id;
  const [profile, activeBattles, recentResults] = await Promise.all([
    prisma.competitiveProfile.findUnique({ where: { studentId } }),
    prisma.battleChallenge.findMany({
      where: {
        status: { in: ["pending_invite", "lobby", "countdown", "active"] },
        OR: [{ participantIds: { has: studentId } }, { invitedIds: { has: studentId } }],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.battleResult.findMany({
      orderBy: { finalizedAt: "desc" },
      take: 10,
    }),
  ]);

  res.json({
    profile: profile ?? {
      studentId,
      globalRating: 1200,
      globalProvisional: true,
      totalBattles: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
      avgAccuracy: 0,
      avgResponseTimeMs: 0,
    },
    activeBattles,
    recentResults,
  });
});

arenaRouter.get("/opponents", async (req, res) => {
  const studentId = req.authUser!.id;
  const students = await prisma.user.findMany({
    where: { role: "student", isActive: true, id: { not: studentId } },
    take: 50,
    include: { competitiveProfile: true },
  });
  res.json({
    opponents: students.map((s) => ({
      id: s.id,
      name: s.name,
      rating: s.competitiveProfile?.globalRating ?? 1200,
      totalBattles: s.competitiveProfile?.totalBattles ?? 0,
    })),
  });
});

arenaRouter.get("/leaderboards", async (req, res) => {
  const scopeKey = String(req.query.scopeKey ?? "global");
  const rows =
    scopeKey === "global"
      ? await prisma.competitiveProfile.findMany({
          orderBy: { globalRating: "desc" },
          take: 50,
          include: { student: { select: { id: true, name: true, image: true } } },
        })
      : [];

  res.json({
    entries: rows.map((r, idx) => ({
      position: idx + 1,
      studentId: r.studentId,
      displayName: r.student.name,
      avatarUrl: r.student.image,
      rating: Math.round(r.globalRating),
      provisional: r.globalProvisional,
      battles: r.totalBattles,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
      winRate: r.totalBattles > 0 ? Math.round((r.wins / r.totalBattles) * 100) : 0,
    })),
  });
});

arenaRouter.get("/profile/:studentId", async (req, res) => {
  const targetId =
    req.params.studentId === "me" ? req.authUser!.id : String(req.params.studentId ?? "");
  const [user, comp, ratings, history, achievements] = await Promise.all([
    prisma.user.findUnique({ where: { id: targetId }, select: { id: true, name: true, image: true } }),
    prisma.competitiveProfile.findUnique({ where: { studentId: targetId } }),
    prisma.competitiveRating.findMany({ where: { studentId: targetId } }),
    prisma.ratingHistory.findMany({
      where: { studentId: targetId, scopeKey: "global" },
      orderBy: { recordedAt: "desc" },
      take: 30,
    }),
    prisma.studentAchievement.findMany({
      where: { studentId: targetId },
      include: { definition: true },
    }),
  ]);
  if (!user) throw Errors.notFound("Student not found");

  res.json({
    studentId: user.id,
    displayName: user.name,
    avatarUrl: user.image,
    globalRating: Math.round(comp?.globalRating ?? 1200),
    globalProvisional: comp?.globalProvisional ?? true,
    totalBattles: comp?.totalBattles ?? 0,
    wins: comp?.wins ?? 0,
    losses: comp?.losses ?? 0,
    draws: comp?.draws ?? 0,
    ratings,
    ratingTrajectory: history.reverse(),
    achievements: achievements.map((a) => ({
      code: a.code,
      title: a.definition.title,
      description: a.definition.description,
      category: a.definition.category,
      tier: a.definition.tier,
      iconName: a.definition.iconName,
      earnedAt: a.earnedAt.toISOString(),
    })),
  });
});

arenaRouter.post("/challenges", async (req, res) => {
  const studentId = req.authUser!.id;
  const { subjectId, topicId, mode, invitedIds, questionCount, durationSeconds } = req.body as {
    subjectId: string;
    topicId: string;
    mode?: "direct" | "open_lobby";
    invitedIds?: string[];
    questionCount?: number;
    durationSeconds?: number;
  };

  const [subject, topic, questions] = await Promise.all([
    prisma.subject.findUnique({ where: { id: subjectId } }),
    prisma.topic.findUnique({ where: { id: topicId } }),
    prisma.question.findMany({
      where: { topicId, status: "published" },
      select: { id: true },
    }),
  ]);
  if (!subject || !topic) throw Errors.notFound("Subject or topic not found");

  const pickedIds = shuffleArray(questions)
    .slice(0, Math.min(questionCount ?? 10, questions.length))
    .map((q) => q.id);

  const battle = await prisma.$transaction(async (tx) => {
    const created = await tx.battleChallenge.create({
      data: {
        mode: mode ?? "open_lobby",
        status: "lobby",
        hostId: studentId,
        subjectId,
        topicId,
        questionCount: pickedIds.length,
        durationSeconds: durationSeconds ?? 300,
        participantIds: [studentId],
        invitedIds: invitedIds ?? [],
        questionIds: pickedIds,
      },
    });

    await tx.battleParticipant.create({
      data: { battleId: created.id, studentId, isHost: true },
    });

    await tx.battleLiveState.create({
      data: {
        battleId: created.id,
        mode: created.mode,
        status: created.status,
        hostId: studentId,
        subjectId,
        subjectTitle: subject.title,
        topicId,
        topicTitle: topic.title,
        questionCount: created.questionCount,
        durationSeconds: created.durationSeconds,
        maxParticipants: created.maxParticipants,
        participantIds: [studentId],
        invitedIds: invitedIds ?? [],
      },
    });

    return created;
  });

  res.status(201).json({ battle });
});

arenaRouter.post("/challenges/:battleId/join", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const studentId = req.authUser!.id;
  const battle = await prisma.battleChallenge.findUnique({ where: { id: battleId } });
  if (!battle) throw Errors.notFound("Battle not found");
  if (battle.participantIds.includes(studentId)) {
    return res.json({ battle });
  }
  if (battle.participantIds.length >= battle.maxParticipants) {
    throw Errors.conflict("Battle lobby is full");
  }

  const nextParticipants = [...battle.participantIds, studentId];
  const updated = await prisma.$transaction(async (tx) => {
    await tx.battleParticipant.create({ data: { battleId, studentId, isHost: false } });
    await tx.battleLiveState.update({
      where: { battleId },
      data: { participantIds: nextParticipants },
    });
    return tx.battleChallenge.update({
      where: { id: battleId },
      data: { participantIds: nextParticipants },
    });
  });
  res.json({ battle: updated });
});

arenaRouter.post("/challenges/:battleId/launch", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const studentId = req.authUser!.id;
  const battle = await prisma.battleChallenge.findUnique({ where: { id: battleId } });
  if (!battle || battle.hostId !== studentId) {
    throw Errors.forbidden("Only the battle host can launch");
  }

  const now = new Date();
  const endsAt = new Date(now.getTime() + battle.durationSeconds * 1000);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.battleLiveState.update({
      where: { battleId },
      data: { status: "active", battleStartsAt: now, battleEndsAt: endsAt },
    });
    return tx.battleChallenge.update({
      where: { id: battleId },
      data: { status: "active", battleStartsAt: now, battleEndsAt: endsAt },
    });
  });
  res.json({ battle: updated });
});

arenaRouter.post("/challenges/:battleId/cancel", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const battle = await prisma.battleChallenge.findUnique({ where: { id: battleId } });
  if (!battle || battle.hostId !== req.authUser!.id) {
    throw Errors.forbidden("Only the host can cancel");
  }
  await prisma.$transaction([
    prisma.battleChallenge.update({ where: { id: battleId }, data: { status: "declined" } }),
    prisma.battleLiveState.update({ where: { battleId }, data: { status: "declined" } }),
  ]);
  res.json({ ok: true });
});

arenaRouter.get("/battles/:battleId", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const studentId = req.authUser!.id;
  const [battle, liveState, submissions, result] = await Promise.all([
    prisma.battleChallenge.findUnique({ where: { id: battleId } }),
    prisma.battleLiveState.findUnique({ where: { battleId } }),
    prisma.battleSubmission.findMany({ where: { battleId, studentId } }),
    prisma.battleResult.findUnique({ where: { battleId } }),
  ]);
  if (!battle || !liveState) throw Errors.notFound("Battle not found");

  const questions =
    battle.status === "active"
      ? await prisma.question.findMany({
          where: { id: { in: battle.questionIds } },
          include: { options: { orderBy: { displayOrder: "asc" } }, images: true },
        })
      : [];

  res.json({
    serverNow: new Date().toISOString(),
    liveState: {
      battle_id: liveState.battleId,
      mode: liveState.mode,
      status: liveState.status,
      host_id: liveState.hostId,
      subject_id: liveState.subjectId,
      subject_title: liveState.subjectTitle,
      topic_id: liveState.topicId,
      topic_title: liveState.topicTitle,
      question_count: liveState.questionCount,
      duration_seconds: liveState.durationSeconds,
      max_participants: liveState.maxParticipants,
      allow_answer_modification: liveState.allowAnswerModification,
      participant_ids: liveState.participantIds,
      invited_ids: liveState.invitedIds,
      countdown_starts_at: liveState.countdownStartsAt?.toISOString() ?? null,
      battle_starts_at: liveState.battleStartsAt?.toISOString() ?? null,
      battle_ends_at: liveState.battleEndsAt?.toISOString() ?? null,
      participants: liveState.participants,
      updated_at: liveState.updatedAt.toISOString(),
    },
    questions: questions.map((q) => ({
      id: q.id,
      question_type: q.questionType,
      prompt_markdown: q.promptMarkdown,
      difficulty: q.difficulty,
      display_order: q.displayOrder,
      marks: q.marks,
      options: shuffleMcqOptions(
        q.options.map((o) => ({
          id: o.id,
          option_label: o.optionLabel,
          option_text: o.optionText,
          display_order: o.displayOrder,
        })),
        `${battleId}:${q.id}`
      ),
      images: q.images.map((i) => ({
        id: i.id,
        public_url: i.publicUrl,
        alt_text: i.altText,
        width: i.width,
        height: i.height,
      })),
    })),
    mySubmittedQuestionIds: submissions.map((s) => s.questionId),
    myCorrectCount: submissions.filter((s) => s.isCorrect).length,
    mySubmittedCount: submissions.length,
    result,
  });
});

arenaRouter.post("/battles/:battleId/submit", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const studentId = req.authUser!.id;
  const { questionId, responseTimeMs, ...payload } = req.body as {
    questionId: string;
    responseTimeMs?: number;
  } & SubmittedAnswerPayload;

  const question = await prisma.question.findUnique({
    where: { id: questionId },
    include: { acceptedAnswers: true },
  });
  if (!question) throw Errors.notFound("Question not found");

  const verification = validateSubmittedAnswerWithDetails(
    payload,
    question.acceptedAnswers.map(mapDbAcceptedAnswerToRecord)
  );

  await prisma.$transaction(async (tx) => {
    await tx.battleSubmission.upsert({
      where: { battleId_studentId_questionId: { battleId, studentId, questionId } },
      update: {
        submittedPayload: payload as object,
        isCorrect: verification.isCorrect,
        responseTimeMs: responseTimeMs ?? 0,
      },
      create: {
        battleId,
        studentId,
        questionId,
        submittedPayload: payload as object,
        isCorrect: verification.isCorrect,
        responseTimeMs: responseTimeMs ?? 0,
      },
    });

    const subs = await tx.battleSubmission.findMany({ where: { battleId, studentId } });
    const correct = subs.filter((s) => s.isCorrect).length;
    await tx.battleParticipant.update({
      where: { battleId_studentId: { battleId, studentId } },
      data: {
        answeredCount: subs.length,
        correctCount: correct,
        incorrectCount: subs.length - correct,
      },
    });
    await tx.battleLiveState.update({
      where: { battleId },
      data: { updatedAt: new Date() },
    });
  });

  res.json({ ok: true, isCorrect: verification.isCorrect });
});

arenaRouter.post("/battles/:battleId/report", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  const { reason, details } = req.body as { reason: string; details?: string };
  const report = await prisma.battleReport.create({
    data: {
      battleId,
      reporterId: req.authUser!.id,
      reason,
      details: details ?? null,
    },
  });
  res.status(201).json({ report });
});

arenaRouter.post("/matchmaking", async (req, res) => {
  const studentId = req.authUser!.id;
  const { subjectId, topicId, questionCount, durationSeconds } = req.body as {
    subjectId: string;
    topicId: string;
    questionCount?: number;
    durationSeconds?: number;
  };
  const comp = await prisma.competitiveProfile.findUnique({ where: { studentId } });
  const entry = await prisma.matchmakingQueue.upsert({
    where: { studentId },
    update: {
      subjectId,
      topicId,
      questionCount: questionCount ?? 10,
      durationSeconds: durationSeconds ?? 300,
      rating: comp?.globalRating ?? 1200,
      queuedAt: new Date(),
    },
    create: {
      studentId,
      subjectId,
      topicId,
      questionCount: questionCount ?? 10,
      durationSeconds: durationSeconds ?? 300,
      rating: comp?.globalRating ?? 1200,
    },
  });
  res.json({ queued: true, entry });
});

arenaRouter.delete("/matchmaking", async (req, res) => {
  await prisma.matchmakingQueue.deleteMany({ where: { studentId: req.authUser!.id } });
  res.json({ queued: false });
});

// Admin Arena Management
export const adminArenaRouter = Router();
adminArenaRouter.use(requireAdmin);

adminArenaRouter.get("/config", async (_req, res) => {
  const setting = await prisma.platformSetting.findUnique({ where: { key: "arena_config" } });
  res.json({ config: setting?.value ?? { battlesEnabled: true, matchmakingEnabled: true } });
});

adminArenaRouter.put("/config", async (req, res) => {
  const setting = await prisma.platformSetting.upsert({
    where: { key: "arena_config" },
    update: { value: req.body as object, updatedBy: req.authUser!.id },
    create: { key: "arena_config", value: req.body as object, updatedBy: req.authUser!.id },
  });
  res.json({ config: setting.value });
});

adminArenaRouter.get("/battles", async (_req, res) => {
  const battles = await prisma.battleChallenge.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ battles });
});

adminArenaRouter.post("/battles/:battleId/moderate", async (req, res) => {
  const battleId = String(req.params.battleId ?? "");
  await prisma.$transaction([
    prisma.battleChallenge.update({
      where: { id: battleId },
      data: { status: "cancelled_by_admin" },
    }),
    prisma.battleLiveState.update({
      where: { battleId },
      data: { status: "cancelled_by_admin" },
    }),
  ]);
  res.json({ ok: true });
});
