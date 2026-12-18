import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { shuffleArray } from "../../utils/shuffle.js";
import { calculatePercentage, computeScoreSummary } from "../../services/scoring.service.js";
import { isLatestAttemptQualified } from "../../services/progression.service.js";
import { validateSubmittedAnswerWithDetails } from "../../services/answer-verification.service.js";
import { mapDbAcceptedAnswerToRecord } from "../curriculum/curriculum.service.js";
import { resolveQuestionTiming } from "../../utils/difficulty.js";
import { assertStudentSubjectAccess } from "../departments/departments.service.js";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "../../types/domain.js";

function sanitizeQuestionForStudent(
  q: {
    id: string;
    questionType: string;
    promptMarkdown: string;
    difficulty: string;
    displayOrder: number;
    marks: number;
    allocatedSeconds: number | null;
    timingSource: string | null;
    requiresUnit: boolean;
    maxLength: number | null;
    essayConfig: unknown;
    options: Array<{ id: string; optionLabel: string; optionText: string; displayOrder: number }>;
    images: Array<{ id: string; publicUrl: string; altText: string; width: number | null; height: number | null }>;
  },
  optionOrderIds?: string[]
): SanitizedQuestionDTO {
  const orderedFromIds = optionOrderIds?.length
    ? optionOrderIds
        .map((oid) => q.options.find((o) => o.id === oid))
        .filter((o): o is NonNullable<typeof o> => Boolean(o))
    : [];
  const seenOptionIds = new Set(orderedFromIds.map((o) => o.id));
  const orderedOptions = [
    ...orderedFromIds,
    ...q.options.filter((o) => !seenOptionIds.has(o.id)),
  ];

  const essay = (q.essayConfig ?? null) as {
    min_words?: number | null;
    max_words?: number | null;
  } | null;

  return {
    id: q.id,
    question_type: q.questionType as SanitizedQuestionDTO["question_type"],
    prompt_markdown: q.promptMarkdown,
    difficulty: q.difficulty as SanitizedQuestionDTO["difficulty"],
    display_order: q.displayOrder,
    marks: q.marks,
    allocated_seconds: q.allocatedSeconds ?? 60,
    timing_source: (q.timingSource as SanitizedQuestionDTO["timing_source"]) ?? "default_difficulty",
    requires_unit: q.requiresUnit,
    max_length: q.maxLength,
    options: orderedOptions.map((o, idx) => ({
      id: o.id,
      option_label: idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1),
      option_text: o.optionText,
      display_order: idx + 1,
    })),
    images: q.images.map((img) => ({
      id: img.id,
      public_url: img.publicUrl,
      alt_text: img.altText,
      width: img.width,
      height: img.height,
    })),
    ...(essay
      ? {
          essay_constraints: {
            min_words: essay.min_words ?? null,
            max_words: essay.max_words ?? null,
          },
        }
      : {}),
  };
}

export async function getTopicAssessmentEntry(params: {
  studentId: string;
  topicId: string;
}) {
  const { studentId, topicId } = params;
  const topic = await prisma.topic.findUnique({
    where: { id: topicId },
    include: { subject: true },
  });
  if (!topic || !topic.isPublished || topic.isArchived) {
    throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
  }

  await assertStudentSubjectAccess(studentId, topic.subjectId);

  const firstTopic = await prisma.topic.findFirst({
    where: { subjectId: topic.subjectId, isPublished: true, isArchived: false },
    orderBy: { displayOrder: "asc" },
    select: { id: true },
  });
  if (firstTopic?.id !== topic.id) {
    const unlock = await prisma.permanentTopicUnlock.findUnique({
      where: { studentId_topicId: { studentId, topicId } },
    });
    if (!unlock) {
      throw Errors.topicLocked();
    }
  }

  const [existingAttempt, activeSet, secSetting] = await Promise.all([
    prisma.assessmentAttempt.findFirst({
      where: { studentId, topicId, status: "in_progress" },
      orderBy: { startedAt: "desc" },
    }),
    prisma.questionSet.findFirst({
      where: { topicId, isActive: true, isPublished: true, isArchived: false },
      include: { _count: { select: { questions: { where: { status: "published" } } } } },
    }),
    prisma.platformSetting.findUnique({ where: { key: "assessment_security" } }),
  ]);

  const securityConfig = (secSetting?.value as Record<string, unknown> | undefined) ?? undefined;

  if (existingAttempt) {
    const activeSession = await getAssessmentAttemptPayload(existingAttempt.id, studentId, true);
    return { activeSession, topicInfo: null };
  }

  if (!activeSet) {
    throw Errors.notFound("No active question set for this topic", "NO_ACTIVE_QUESTION_SET");
  }

  return {
    activeSession: null,
    topicInfo: {
      id: topic.id,
      title: topic.title,
      subjectId: topic.subjectId,
      subjectTitle: topic.subject.title,
      masteryThreshold: topic.masteryThreshold,
      availableQuestionsCount: activeSet._count.questions,
      securityConfig,
      retakeBlocked: false,
    },
  };
}

export async function startTopicAssessment(params: {
  studentId: string;
  topicId: string;
  questionCount?: number;
  sessionId?: string;
}) {
  const { studentId, topicId, questionCount, sessionId } = params;

  const topic = await prisma.topic.findUnique({
    where: { id: topicId },
    include: { subject: true },
  });
  if (!topic || !topic.isPublished || topic.isArchived) {
    throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
  }

  await assertStudentSubjectAccess(studentId, topic.subjectId);

  // Verify topic unlock (first topic in subject or permanent unlock)
  const firstTopic = await prisma.topic.findFirst({
    where: { subjectId: topic.subjectId, isPublished: true, isArchived: false },
    orderBy: { displayOrder: "asc" },
    select: { id: true },
  });
  const isFirst = firstTopic?.id === topic.id;
  if (!isFirst) {
    const unlock = await prisma.permanentTopicUnlock.findUnique({
      where: { studentId_topicId: { studentId, topicId } },
    });
    if (!unlock) {
      throw Errors.topicLocked();
    }
  }

  // Resume existing in-progress attempt if present
  const existing = await prisma.assessmentAttempt.findFirst({
    where: { studentId, topicId, status: "in_progress" },
    orderBy: { startedAt: "desc" },
  });

  if (existing) {
    return getAssessmentAttemptPayload(existing.id, studentId, true);
  }

  const activeSet = await prisma.questionSet.findFirst({
    where: { topicId, isActive: true, isPublished: true, isArchived: false },
  });
  if (!activeSet) {
    throw Errors.notFound("No active question set for this topic", "NO_ACTIVE_QUESTION_SET");
  }

  const publishedQuestions = await prisma.question.findMany({
    where: { questionSetId: activeSet.id, status: "published" },
    orderBy: { displayOrder: "asc" },
    include: {
      options: { orderBy: { displayOrder: "asc" } },
      images: true,
    },
  });

  if (publishedQuestions.length === 0) {
    throw Errors.notFound("No published questions in this set", "NO_PUBLISHED_QUESTIONS");
  }

  const selected = questionCount
    ? shuffleArray(publishedQuestions).slice(0, Math.min(questionCount, publishedQuestions.length))
    : shuffleArray(publishedQuestions);

  const questionOrder = selected.map((q) => q.id);
  const optionOrders: Record<string, string[]> = {};
  let totalSeconds = 0;
  let totalMarks = 0;

  for (const q of selected) {
    optionOrders[q.id] = shuffleArray(q.options).map((o) => o.id);
    const timing = resolveQuestionTiming({
      difficulty: q.difficulty,
      timeOverrideSeconds: q.allocatedSeconds,
    });
    totalSeconds += timing.effectiveDurationSeconds;
    totalMarks += q.marks;
  }

  const now = new Date();
  const serverDeadlineAt = new Date(now.getTime() + totalSeconds * 1000);
  const priorCount = await prisma.assessmentAttempt.count({
    where: { studentId, topicId },
  });

  const attempt = await prisma.$transaction(async (tx) => {
    const created = await tx.assessmentAttempt.create({
      data: {
        studentId,
        subjectId: topic.subjectId,
        topicId,
        questionSetId: activeSet.id,
        attemptKind: "topic_assessment",
        attemptNumber: priorCount + 1,
        status: "in_progress",
        lifecycleState: "ACTIVE",
        activeSessionId: sessionId ?? null,
        lastHeartbeatAt: now,
        totalQuestions: selected.length,
        totalMarks,
        questionOrder,
        optionOrders,
        serverDeadlineAt,
        startedAt: now,
      },
    });

    await tx.studentActiveAssessmentLock.upsert({
      where: { studentId },
      update: { attemptId: created.id, sessionToken: sessionId ?? null, lastHeartbeat: now },
      create: { studentId, attemptId: created.id, sessionToken: sessionId ?? null, lastHeartbeat: now },
    });

    await tx.studentTopicLock.upsert({
      where: { studentId_topicId: { studentId, topicId } },
      update: { activeAttemptId: created.id },
      create: { studentId, topicId, activeAttemptId: created.id },
    });

    return created;
  });

  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: { name: true },
  });
  const secSetting = await prisma.platformSetting.findUnique({
    where: { key: "assessment_security" },
  });

  return {
    attemptId: attempt.id,
    sessionId: attempt.activeSessionId ?? undefined,
    studentDisplayName: student?.name ?? "Student",
    securityConfig: (secSetting?.value as Record<string, unknown> | undefined) ?? undefined,
    resumed: false,
    status: attempt.status,
    lifecycleState: attempt.lifecycleState ?? "ACTIVE",
    attemptNumber: attempt.attemptNumber,
    totalAllocatedSeconds: totalSeconds,
    deadlineAt: attempt.serverDeadlineAt?.toISOString() ?? null,
    serverNow: now.toISOString(),
    totalQuestions: attempt.totalQuestions,
    answeredCount: 0,
    correctCount: 0,
    incorrectCount: 0,
    scorePercentage: 0,
    activeDurationSeconds: 0,
    topic: {
      id: topic.id,
      title: topic.title,
      subjectId: topic.subjectId,
      masteryThreshold: topic.masteryThreshold,
      subjectTitle: topic.subject.title,
    },
    questions: selected.map((q) => sanitizeQuestionForStudent(q, optionOrders[q.id])),
    responses: [],
  };
}

export async function getAssessmentAttemptPayload(
  attemptId: string,
  studentId: string,
  resumed = false
) {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      responses: true,
      topic: { include: { subject: true } },
      student: { select: { name: true } },
    },
  });
  if (!attempt || attempt.studentId !== studentId) {
    throw Errors.notFound("Assessment attempt not found", "ATTEMPT_NOT_FOUND");
  }

  const [questions, secSetting] = await Promise.all([
    prisma.question.findMany({
      where: { id: { in: attempt.questionOrder } },
      include: {
        options: { orderBy: { displayOrder: "asc" } },
        images: true,
      },
    }),
    prisma.platformSetting.findUnique({ where: { key: "assessment_security" } }),
  ]);
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const optionOrders = (attempt.optionOrders ?? {}) as Record<string, string[]>;

  const orderedQuestions = attempt.questionOrder
    .map((qid) => qMap.get(qid))
    .filter((q): q is NonNullable<typeof q> => Boolean(q))
    .map((q) => sanitizeQuestionForStudent(q, optionOrders[q.id]));

  return {
    attemptId: attempt.id,
    sessionId: attempt.activeSessionId ?? undefined,
    studentDisplayName: attempt.student.name,
    securityConfig: (secSetting?.value as Record<string, unknown> | undefined) ?? undefined,
    resumed,
    status: attempt.status,
    lifecycleState: attempt.lifecycleState ?? undefined,
    attemptNumber: attempt.attemptNumber,
    deadlineAt: attempt.serverDeadlineAt?.toISOString() ?? null,
    serverNow: new Date().toISOString(),
    totalQuestions: attempt.totalQuestions,
    answeredCount: attempt.answeredCount,
    correctCount: attempt.correctCount,
    incorrectCount: attempt.incorrectCount,
    scorePercentage: attempt.scorePercentage,
    activeDurationSeconds: attempt.activeDurationSeconds,
    topic: {
      id: attempt.topic.id,
      title: attempt.topic.title,
      subjectId: attempt.topic.subjectId,
      masteryThreshold: attempt.topic.masteryThreshold,
      subjectTitle: attempt.topic.subject.title,
    },
    questions: orderedQuestions,
    responses: attempt.responses.map((r) => ({
      questionId: r.questionId,
      isCorrect: r.isCorrect,
      answeredAt: r.answeredAt.toISOString(),
      changeCount: r.changeCount,
      submittedAnswer: r.submittedPayload as unknown as SubmittedAnswerPayload,
    })),
  };
}

export async function submitAssessmentAnswer(params: {
  attemptId: string;
  studentId: string;
  questionId: string;
  payload: SubmittedAnswerPayload;
  activeDurationSeconds?: number;
}) {
  const { attemptId, studentId, questionId, payload, activeDurationSeconds } = params;

  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.studentId !== studentId) {
    throw Errors.notFound("Assessment attempt not found", "ATTEMPT_NOT_FOUND");
  }
  if (attempt.status !== "in_progress") {
    throw Errors.conflict("Assessment is no longer in progress", "ATTEMPT_NOT_IN_PROGRESS");
  }
  if (!attempt.questionOrder.includes(questionId)) {
    throw Errors.validation("Question does not belong to this attempt");
  }

  const question = await prisma.question.findUnique({
    where: { id: questionId },
    include: { acceptedAnswers: true },
  });
  if (!question) throw Errors.notFound("Question not found");

  const acceptedRecords = question.acceptedAnswers.map(mapDbAcceptedAnswerToRecord);
  const verification = validateSubmittedAnswerWithDetails(payload, acceptedRecords);
  const earnedMarks = verification.isCorrect ? question.marks : 0;

  const result = await prisma.$transaction(async (tx) => {
    const existingResp = await tx.assessmentResponse.findUnique({
      where: { attemptId_questionId: { attemptId, questionId } },
    });

    const resp = await tx.assessmentResponse.upsert({
      where: { attemptId_questionId: { attemptId, questionId } },
      update: {
        submittedPayload: payload as object,
        isCorrect: verification.isCorrect,
        earnedMarks,
        maxMarks: question.marks,
        changeCount: { increment: 1 },
        answeredAt: new Date(),
      },
      create: {
        attemptId,
        studentId,
        questionId,
        submittedPayload: payload as object,
        isCorrect: verification.isCorrect,
        earnedMarks,
        maxMarks: question.marks,
        changeCount: 0,
      },
    });

    const responses = await tx.assessmentResponse.findMany({ where: { attemptId } });
    const correctCount = responses.filter((r) => r.isCorrect).length;
    const summary = computeScoreSummary(correctCount, responses.length, attempt.totalQuestions);

    const updatedAttempt = await tx.assessmentAttempt.update({
      where: { id: attemptId },
      data: {
        answeredCount: summary.answeredCount,
        correctCount: summary.correctCount,
        incorrectCount: summary.incorrectCount,
        earnedMarks: responses.reduce((s, r) => s + r.earnedMarks, 0),
        scorePercentage: summary.finalPercentage,
        lastHeartbeatAt: new Date(),
        ...(activeDurationSeconds !== undefined ? { activeDurationSeconds } : {}),
      },
    });

    return {
      alreadyRecorded: Boolean(existingResp) && false,
      isCorrect: verification.isCorrect,
      attemptStatus: updatedAttempt.status,
      answeredCount: updatedAttempt.answeredCount,
      totalQuestions: updatedAttempt.totalQuestions,
      correctCount: updatedAttempt.correctCount,
      incorrectCount: updatedAttempt.incorrectCount,
      scorePercentage: updatedAttempt.scorePercentage,
      isQualified: updatedAttempt.isQualified,
      completed: false,
      unlockedNextTopicId: null,
      activeDurationSeconds: updatedAttempt.activeDurationSeconds,
      changeCount: resp.changeCount,
      remainingChanges: Math.max(0, 2 - resp.changeCount),
    };
  });

  return result;
}

export async function finishAssessmentAttempt(params: {
  attemptId: string;
  studentId: string;
  activeDurationSeconds?: number;
}) {
  const { attemptId, studentId, activeDurationSeconds } = params;

  return prisma.$transaction(async (tx) => {
    const attempt = await tx.assessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        topic: true,
        subject: true,
        responses: true,
        integrityEvents: true,
      },
    });
    if (!attempt || attempt.studentId !== studentId) {
      throw Errors.notFound("Assessment attempt not found", "ATTEMPT_NOT_FOUND");
    }

    // Idempotent return if already completed
    if (attempt.status === "completed") {
      return {
        alreadyCompleted: true,
        attemptId: attempt.id,
        scorePercentage: attempt.scorePercentage,
        isQualified: attempt.isQualified,
        correctCount: attempt.correctCount,
        totalQuestions: attempt.totalQuestions,
        integrityStatus: attempt.integrityStatus,
        unlockedNextTopicId: null,
      };
    }

    if (attempt.status !== "in_progress") {
      throw Errors.conflict("Assessment cannot be finalized in its current state", "ATTEMPT_NOT_IN_PROGRESS");
    }

    const now = new Date();
    const correctCount = attempt.responses.filter((r) => r.isCorrect).length;
    const earnedMarks = attempt.responses.reduce((s, r) => s + r.earnedMarks, 0);
    const scorePercentage =
      attempt.totalMarks > 0
        ? Math.round((earnedMarks / attempt.totalMarks) * 10000) / 100
        : calculatePercentage(correctCount, attempt.totalQuestions);

    const threshold = attempt.topic.masteryThreshold ?? 90;
    const qualified = isLatestAttemptQualified(
      { status: "completed", score_percentage: scorePercentage },
      threshold
    );

    // Check if integrity events warrant holding progression for admin review
    const highEvents = attempt.integrityEvents.filter(
      (e) => e.confidence === "HIGH" || e.eventType === "MULTIPLE_FACES"
    );
    const shouldHoldForReview =
      highEvents.length >= 3 && scorePercentage >= threshold - 5;

    const integrityStatus = shouldHoldForReview ? "PENDING_INTEGRITY_REVIEW" : "CLEAR";

    await tx.assessmentAttempt.update({
      where: { id: attemptId },
      data: {
        status: "completed",
        lifecycleState: "SUBMITTED",
        integrityStatus,
        answeredCount: attempt.responses.length,
        correctCount,
        incorrectCount: Math.max(0, attempt.responses.length - correctCount),
        earnedMarks,
        scorePercentage,
        isQualified: shouldHoldForReview ? false : qualified,
        submittedAt: now,
        completedAt: now,
        ...(activeDurationSeconds !== undefined ? { activeDurationSeconds } : {}),
      },
    });

    await tx.studentActiveAssessmentLock.deleteMany({ where: { studentId } });
    await tx.studentTopicLock.updateMany({
      where: { studentId, topicId: attempt.topicId },
      data: { activeAttemptId: null },
    });

    let unlockedNextTopicId: string | null = null;

    if (shouldHoldForReview) {
      const student = await tx.user.findUnique({ where: { id: studentId }, select: { name: true } });
      const reviewCase = await tx.assessmentIntegrityReview.upsert({
        where: { attemptId },
        update: {},
        create: {
          attemptId,
          studentId,
          studentName: student?.name ?? "Student",
          subjectId: attempt.subjectId,
          subjectTitle: attempt.subject.title,
          topicId: attempt.topicId,
          topicTitle: attempt.topic.title,
          scorePercentage,
          masteryThreshold: threshold,
          reachedThreshold: qualified,
          concernLevel: "HIGH",
          suspicionScore: Math.min(100, highEvents.length * 20),
          reviewStatus: "PENDING_INTEGRITY_REVIEW",
          progressionHeld: true,
          triggerReason: "Repeated high-confidence integrity events near mastery threshold",
          evidenceSummary: { eventCount: attempt.integrityEvents.length },
        },
      });

      await tx.adminNotification.create({
        data: {
          type: "INTEGRITY_REVIEW_REQUIRED",
          attemptId,
          reviewCaseId: reviewCase.id,
          studentId,
          studentName: student?.name ?? "Student",
          subjectId: attempt.subjectId,
          subjectTitle: attempt.subject.title,
          topicId: attempt.topicId,
          topicTitle: attempt.topic.title,
          scorePercentage,
          masteryThreshold: threshold,
          reachedThreshold: qualified,
          concernLevel: "HIGH",
          triggerReason: reviewCase.triggerReason,
          reviewStatus: "PENDING_INTEGRITY_REVIEW",
        },
      });
    } else {
      // Update StudentTopicProgress
      const existingProgress = await tx.studentTopicProgress.findUnique({
        where: { studentId_topicId: { studentId, topicId: attempt.topicId } },
      });
      const prevCount = existingProgress?.completedAttemptsCount ?? 0;
      const newCount = prevCount + 1;
      const prevAvg = existingProgress?.averageScore ?? 0;
      const newAvg = Math.round(((prevAvg * prevCount + scorePercentage) / newCount) * 100) / 100;
      const bestScore = Math.max(existingProgress?.bestScore ?? 0, scorePercentage);

      await tx.studentTopicProgress.upsert({
        where: { studentId_topicId: { studentId, topicId: attempt.topicId } },
        update: {
          latestScore: scorePercentage,
          latestQualified: qualified,
          bestScore,
          averageScore: newAvg,
          completedAttemptsCount: newCount,
          lastAttemptId: attemptId,
        },
        create: {
          studentId,
          subjectId: attempt.subjectId,
          topicId: attempt.topicId,
          latestScore: scorePercentage,
          latestQualified: qualified,
          bestScore,
          averageScore: scorePercentage,
          completedAttemptsCount: 1,
          lastAttemptId: attemptId,
        },
      });

      // 90% Progression Rule: permanent unlock of next topic
      if (qualified) {
        await tx.permanentTopicMastery.upsert({
          where: { studentId_topicId: { studentId, topicId: attempt.topicId } },
          update: { masteredByAttemptId: attemptId, masteredScore: scorePercentage },
          create: {
            studentId,
            subjectId: attempt.subjectId,
            topicId: attempt.topicId,
            masteredByAttemptId: attemptId,
            masteredScore: scorePercentage,
          },
        });

        const nextTopic = await tx.topic.findFirst({
          where: {
            subjectId: attempt.subjectId,
            isPublished: true,
            isArchived: false,
            displayOrder: { gt: attempt.topic.displayOrder },
          },
          orderBy: { displayOrder: "asc" },
          select: { id: true },
        });

        if (nextTopic) {
          await tx.permanentTopicUnlock.upsert({
            where: { studentId_topicId: { studentId, topicId: nextTopic.id } },
            update: {},
            create: {
              studentId,
              subjectId: attempt.subjectId,
              topicId: nextTopic.id,
              unlockedByAttemptId: attemptId,
              unlockSource: "assessment_mastery",
            },
          });
          unlockedNextTopicId = nextTopic.id;
        }
      }

      // Record ranking contribution
      const dayKey = now.toISOString().slice(0, 10);
      const monthKey = now.toISOString().slice(0, 7);
      await tx.rankingContribution.create({
        data: {
          studentId,
          category: "structured_assessment",
          sourceId: attemptId,
          groupKey: attempt.topicId,
          subjectId: attempt.subjectId,
          topicId: attempt.topicId,
          normalizedPercentage: scorePercentage,
          periodDay: dayKey,
          periodWeek: dayKey,
          periodMonth: monthKey,
          status: "ACTIVE",
          occurredAt: now,
        },
      });
    }

    return {
      alreadyCompleted: false,
      attemptId: attempt.id,
      scorePercentage,
      isQualified: shouldHoldForReview ? false : qualified,
      correctCount,
      totalQuestions: attempt.totalQuestions,
      integrityStatus,
      pendingIntegrityReview: shouldHoldForReview,
      unlockedNextTopicId,
    };
  });
}

export async function terminateOrExpireAttempt(params: {
  attemptId: string;
  studentId: string;
  lifecycleState: "TERMINATED" | "EXPIRED";
  reason: string;
}) {
  const { attemptId, studentId, lifecycleState, reason } = params;
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.assessmentAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.studentId !== studentId) {
      throw Errors.notFound("Attempt not found", "ATTEMPT_NOT_FOUND");
    }
    if (attempt.status !== "in_progress") {
      return { ok: true, alreadyTerminal: true, lifecycleState: attempt.lifecycleState };
    }

    const now = new Date();
    await tx.assessmentAttempt.update({
      where: { id: attemptId },
      data: {
        status: "abandoned",
        lifecycleState,
        terminationReason: reason,
        terminatedAt: now,
      },
    });
    await tx.studentActiveAssessmentLock.deleteMany({ where: { studentId } });
    await tx.studentTopicLock.updateMany({
      where: { studentId, topicId: attempt.topicId },
      data: { activeAttemptId: null },
    });
    return { ok: true, alreadyTerminal: false, lifecycleState };
  });
}
