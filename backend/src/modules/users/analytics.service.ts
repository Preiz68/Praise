import { prisma } from "../../database/prisma.js";
import { isLatestAttemptQualified, resolveTopicState } from "../../services/progression.service.js";
import { getAuthorizedStudentSubjectIds } from "../departments/departments.service.js";

function computeStreakDays(dates: string[]): number {
  if (dates.length === 0) return 0;
  const uniqueDays = Array.from(new Set(dates)).sort((a, b) => (a > b ? -1 : 1));
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const yesterday = new Date(today.getTime() - 86_400_000).toISOString().slice(0, 10);

  if (uniqueDays[0] !== todayStr && uniqueDays[0] !== yesterday) {
    return 0;
  }

  let streak = 0;
  let expected = new Date(`${uniqueDays[0]}T00:00:00Z`).getTime();

  for (const dayStr of uniqueDays) {
    const ts = new Date(`${dayStr}T00:00:00Z`).getTime();
    if (ts === expected) {
      streak++;
      expected -= 86_400_000;
    } else if (ts < expected) {
      break;
    }
  }
  return streak;
}

function getWeekStartIso(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

export async function getStudentCurriculumWithProgress(studentId: string) {
  const access = await getAuthorizedStudentSubjectIds(studentId);
  if (access.subjectIds.length === 0) {
    return [];
  }

  const [subjects, topics, activeSets, progressRows, unlockRows, inProgressRows] =
    await Promise.all([
      prisma.subject.findMany({
        where: { id: { in: access.subjectIds }, isPublished: true, isArchived: false },
        orderBy: { displayOrder: "asc" },
      }),
      prisma.topic.findMany({
        where: { subjectId: { in: access.subjectIds }, isPublished: true, isArchived: false },
        orderBy: { displayOrder: "asc" },
      }),
      prisma.questionSet.findMany({
        where: { isActive: true, isPublished: true, isArchived: false },
        select: { topicId: true },
      }),
      prisma.studentTopicProgress.findMany({
        where: { studentId },
      }),
      prisma.permanentTopicUnlock.findMany({
        where: { studentId },
      }),
      prisma.assessmentAttempt.findMany({
        where: { studentId, status: "in_progress" },
        select: { topicId: true },
      }),
    ]);

  const activeSetTopicIds = new Set(activeSets.map((s) => s.topicId));
  const progressMap = new Map(progressRows.map((p) => [p.topicId, p]));
  const unlockSet = new Set(unlockRows.map((u) => u.topicId));
  const inProgressSet = new Set(inProgressRows.map((a) => a.topicId));

  return subjects.map((subject) => {
    const subjectTopics = topics.filter((t) => t.subjectId === subject.id);
    const topicSummaries = subjectTopics.map((topic, idx) => {
      const progress = progressMap.get(topic.id);
      const isFirst = idx === 0;
      const permanentlyUnlocked = isFirst || unlockSet.has(topic.id);
      const latestScore = progress?.latestScore ?? null;
      const latestQualified =
        latestScore !== null
          ? isLatestAttemptQualified(
              { status: "completed", score_percentage: latestScore },
              topic.masteryThreshold
            )
          : false;

      const state = resolveTopicState({
        isFirstTopicInSubject: isFirst,
        hasPermanentUnlock: unlockSet.has(topic.id),
        hasInProgressAttempt: inProgressSet.has(topic.id),
        latestCompletedScore: latestScore,
        latestQualified,
      });

      return {
        id: topic.id,
        subjectId: subject.id,
        title: topic.title,
        description: topic.description,
        displayOrder: topic.displayOrder,
        masteryThreshold: topic.masteryThreshold,
        state,
        permanentlyUnlocked,
        hasActiveQuestionSet: activeSetTopicIds.has(topic.id),
        latestScore,
        latestQualified,
        bestScore: progress?.bestScore ?? null,
        averageScore: progress?.averageScore ?? null,
        completedAttemptsCount: progress?.completedAttemptsCount ?? 0,
        totalTimeSeconds: progress?.totalTimeSeconds ?? 0,
      };
    });

    const masteredCount = topicSummaries.filter((t) => t.latestQualified).length;
    const unlockedCount = topicSummaries.filter((t) => t.permanentlyUnlocked).length;

    return {
      id: subject.id,
      title: subject.title,
      slug: subject.slug,
      subjectCode: subject.subjectCode,
      icon: subject.icon,
      description: subject.description,
      displayOrder: subject.displayOrder,
      topicsCount: topicSummaries.length,
      masteredCount,
      unlockedCount,
      topics: topicSummaries,
    };
  });
}

export async function getStudentDashboardAnalytics(studentId: string) {
  const [subjects, completedAttempts, unlocks, activitySessions] = await Promise.all([
    getStudentCurriculumWithProgress(studentId),
    prisma.assessmentAttempt.findMany({
      where: { studentId, status: "completed" },
      orderBy: { completedAt: "desc" },
      take: 200,
      include: {
        subject: { select: { title: true } },
        topic: { select: { title: true } },
      },
    }),
    prisma.permanentTopicUnlock.findMany({
      where: { studentId },
      include: {
        subject: { select: { title: true } },
        topic: { select: { title: true } },
      },
      orderBy: { unlockedAt: "desc" },
    }),
    prisma.activitySession.findMany({
      where: { studentId },
      orderBy: { activityDate: "desc" },
    }),
  ]);

  const totalQuestionsAttempted = completedAttempts.reduce((s, a) => s + a.totalQuestions, 0);
  const totalCorrect = completedAttempts.reduce((s, a) => s + a.correctCount, 0);
  const totalIncorrect = completedAttempts.reduce((s, a) => s + a.incorrectCount, 0);
  const overallAverage =
    completedAttempts.length > 0
      ? Math.round(
          (completedAttempts.reduce((s, a) => s + a.scorePercentage, 0) /
            completedAttempts.length) *
            100
        ) / 100
      : 0;

  const totalStudySeconds = activitySessions.reduce(
    (s, a) => s + a.activeDurationSeconds,
    0
  );
  const activeDates = activitySessions
    .filter((a) => a.activeDurationSeconds > 0)
    .map((a) => a.activityDate);
  const currentStreakDays = computeStreakDays(activeDates);

  const allTopics = subjects.flatMap((s) => s.topics);
  const totalTopics = allTopics.length;
  const completedTopics = allTopics.filter((t) => t.completedAttemptsCount > 0).length;
  const masteredTopics = allTopics.filter((t) => t.latestQualified).length;

  const dailyScores = completedAttempts
    .slice(0, 30)
    .reverse()
    .map((a) => ({
      date: (a.completedAt ?? a.createdAt).toISOString().slice(0, 10),
      score: a.scorePercentage,
      topic: a.topic.title,
    }));

  const weekMap = new Map<string, number[]>();
  const monthMap = new Map<string, number[]>();
  for (const a of completedAttempts) {
    const dStr = (a.completedAt ?? a.createdAt).toISOString().slice(0, 10);
    const wKey = getWeekStartIso(dStr);
    const mKey = dStr.slice(0, 7);
    weekMap.set(wKey, [...(weekMap.get(wKey) ?? []), a.scorePercentage]);
    monthMap.set(mKey, [...(monthMap.get(mKey) ?? []), a.scorePercentage]);
  }

  const weeklyAverages = Array.from(weekMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, scores]) => ({
      week,
      average: Math.round((scores.reduce((s, v) => s + v, 0) / scores.length) * 100) / 100,
    }));

  const monthlyAverages = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, scores]) => ({
      month,
      average: Math.round((scores.reduce((s, v) => s + v, 0) / scores.length) * 100) / 100,
    }));

  return {
    overview: {
      totalQuestionsAttempted,
      totalCorrect,
      totalIncorrect,
      overallAverage,
      totalCompletedAttempts: completedAttempts.length,
      subjectsCount: subjects.length,
      totalTopics,
      completedTopics,
      masteredTopics,
      currentStreakDays,
      totalStudySeconds,
    },
    trends: {
      dailyScores,
      weeklyAverages,
      monthlyAverages,
    },
    recentAttempts: completedAttempts.slice(0, 8).map((a) => ({
      id: a.id,
      subjectTitle: a.subject.title,
      topicTitle: a.topic.title,
      attemptNumber: a.attemptNumber,
      scorePercentage: a.scorePercentage,
      isQualified: a.isQualified,
      correctCount: a.correctCount,
      totalQuestions: a.totalQuestions,
      durationSeconds: a.activeDurationSeconds,
      completedAt: (a.completedAt ?? a.createdAt).toISOString(),
    })),
    recentUnlocks: unlocks.slice(0, 10).map((u) => ({
      id: u.id,
      topicTitle: u.topic.title,
      subjectTitle: u.subject.title,
      unlockSource: u.unlockSource,
      unlockedAt: u.unlockedAt.toISOString(),
    })),
    subjects,
  };
}

export async function getStudentHistory(studentId: string) {
  const [assessments, practice] = await Promise.all([
    prisma.assessmentAttempt.findMany({
      where: { studentId },
      orderBy: { startedAt: "desc" },
      take: 100,
      include: {
        subject: { select: { title: true } },
        topic: { select: { title: true } },
      },
    }),
    prisma.practiceAttempt.findMany({
      where: { studentId },
      orderBy: { startedAt: "desc" },
      take: 100,
      include: {
        subject: { select: { title: true } },
        topic: { select: { title: true } },
      },
    }),
  ]);

  return {
    assessments: assessments.map((a) => ({
      id: a.id,
      subject_id: a.subjectId,
      subject_title: a.subject.title,
      topic_id: a.topicId,
      topic_title: a.topic.title,
      attempt_kind: a.attemptKind,
      status: a.status,
      integrity_status: a.integrityStatus,
      total_questions: a.totalQuestions,
      correct_count: a.correctCount,
      incorrect_count: a.incorrectCount,
      score_percentage: a.scorePercentage,
      is_qualified: a.isQualified,
      active_duration_seconds: a.activeDurationSeconds,
      started_at: a.startedAt.toISOString(),
      completed_at: a.completedAt?.toISOString() ?? null,
    })),
    practice: practice.map((p) => ({
      id: p.id,
      subject_id: p.subjectId,
      subject_title: p.subject.title,
      topic_id: p.topicId,
      topic_title: p.topic?.title ?? null,
      status: p.status,
      total_questions: p.totalQuestions,
      correct_count: p.correctCount,
      incorrect_count: p.incorrectCount,
      score_percentage: p.scorePercentage,
      active_duration_seconds: p.activeDurationSeconds,
      started_at: p.startedAt.toISOString(),
      completed_at: p.completedAt?.toISOString() ?? null,
    })),
  };
}
