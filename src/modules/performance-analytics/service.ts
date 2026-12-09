import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds, mapQueryDocs } from "@/lib/firebase/firestore-helpers";
import { getStudentCurriculumWithProgress } from "@/modules/assessment-engine/service";
import { cleanupOrphanedUserData } from "@/modules/users/cleanup";
import type { FirestoreAttemptDoc, FirestoreUnlockDoc } from "@/types/firestore";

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

export async function getStudentDashboardAnalytics(studentId: string) {
  const db = getAdminDb();

  const [subjects, attemptsSnap, unlocksSnap, activitySnap] = await Promise.all([
    getStudentCurriculumWithProgress(studentId),
    db
      .collection("assessment_attempts")
      .where("student_id", "==", studentId)
      .where("status", "==", "completed")
      .get(),
    db.collection("permanent_topic_unlocks").where("student_id", "==", studentId).get(),
    db.collection("activity_sessions").where("student_id", "==", studentId).get(),
  ]);

  const completedAttempts = mapQueryDocs<FirestoreAttemptDoc>(attemptsSnap)
    .sort((a, b) => String(b.completed_at ?? "").localeCompare(String(a.completed_at ?? "")))
    .slice(0, 200);

  const subjectIds = completedAttempts.map((a) => String(a.subject_id));
  const topicIds = completedAttempts.map((a) => String(a.topic_id));
  const unlockTopicIds = unlocksSnap.docs.map((u) => String(u.data().topic_id));
  const unlockSubjectIds = unlocksSnap.docs.map((u) => String(u.data().subject_id));

  const [subjectMap, topicMap] = await Promise.all([
    fetchDocsByIds<{ title: string }>(db.collection("subjects"), [
      ...subjectIds,
      ...unlockSubjectIds,
    ]),
    fetchDocsByIds<{ title: string }>(db.collection("topics"), [
      ...topicIds,
      ...unlockTopicIds,
    ]),
  ]);

  const totalQuestionsAttempted = completedAttempts.reduce(
    (sum, a) => sum + Number(a.total_questions ?? 0),
    0
  );
  const totalCorrect = completedAttempts.reduce((sum, a) => sum + Number(a.correct_count ?? 0), 0);
  const totalIncorrect = completedAttempts.reduce(
    (sum, a) => sum + Number(a.incorrect_count ?? 0),
    0
  );
  const overallAverage =
    completedAttempts.length > 0
      ? Math.round(
          (completedAttempts.reduce((sum, a) => sum + Number(a.score_percentage ?? 0), 0) /
            completedAttempts.length) *
            100
        ) / 100
      : null;

  const activityDocs = activitySnap.docs.map((d) => d.data());
  const totalStudySeconds = activityDocs.reduce(
    (sum, s) => sum + Number(s.active_seconds ?? 0),
    0
  );

  const activityDates = [
    ...activityDocs
      .filter((s) => Number(s.active_seconds ?? 0) > 0)
      .map((s) => String(s.activity_date)),
    ...completedAttempts
      .filter((a) => Boolean(a.completed_at))
      .map((a) => String(a.completed_at).slice(0, 10)),
  ];
  const currentStreakDays = computeStreakDays(activityDates);

  const dailyMap = new Map<string, { scores: number[]; count: number }>();
  const weeklyMap = new Map<string, { scores: number[]; count: number }>();
  const monthlyMap = new Map<string, { scores: number[]; count: number }>();

  for (const a of completedAttempts) {
    if (!a.completed_at) continue;
    const day = String(a.completed_at).slice(0, 10);
    const week = getWeekStartIso(day);
    const month = day.slice(0, 7);
    const score = Number(a.score_percentage ?? 0);

    const d = dailyMap.get(day) ?? { scores: [], count: 0 };
    d.scores.push(score);
    d.count++;
    dailyMap.set(day, d);

    const w = weeklyMap.get(week) ?? { scores: [], count: 0 };
    w.scores.push(score);
    w.count++;
    weeklyMap.set(week, w);

    const m = monthlyMap.get(month) ?? { scores: [], count: 0 };
    m.scores.push(score);
    m.count++;
    monthlyMap.set(month, m);
  }

  const avgOf = (nums: number[]) =>
    Math.round((nums.reduce((s, n) => s + n, 0) / nums.length) * 100) / 100;

  const dailyScores = Array.from(dailyMap.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-14)
    .map(([date, val]) => ({ date, averageScore: avgOf(val.scores), attempts: val.count }));

  const weeklyAverages = Array.from(weeklyMap.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-8)
    .map(([weekStart, val]) => ({ weekStart, averageScore: avgOf(val.scores), attempts: val.count }));

  const monthlyAverages = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-6)
    .map(([month, val]) => ({ month, averageScore: avgOf(val.scores), attempts: val.count }));

  const totalTopics = subjects.reduce((sum, s) => sum + s.totalTopics, 0);
  const masteredTopics = subjects.reduce((sum, s) => sum + s.masteredTopics, 0);
  const completedTopics = subjects.reduce(
    (sum, s) => sum + s.topics.filter((t) => t.completedAttemptsCount > 0).length,
    0
  );

  const recentUnlocks = mapQueryDocs<FirestoreUnlockDoc>(unlocksSnap)
    .sort((a, b) => String(b.unlocked_at ?? "").localeCompare(String(a.unlocked_at ?? "")))
    .slice(0, 10)
    .map((u) => ({
      id: u.id,
      topicTitle: topicMap.get(String(u.topic_id))?.title ?? "",
      subjectTitle: subjectMap.get(String(u.subject_id))?.title ?? "",
      unlockSource: String(u.unlock_source ?? ""),
      unlockedAt: String(u.unlocked_at ?? ""),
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
      subjectTitle: subjectMap.get(String(a.subject_id))?.title ?? "",
      topicTitle: topicMap.get(String(a.topic_id))?.title ?? "",
      attemptNumber: Number(a.attempt_number ?? 1),
      scorePercentage: Number(a.score_percentage ?? 0),
      isQualified: Boolean(a.is_qualified),
      correctCount: Number(a.correct_count ?? 0),
      totalQuestions: Number(a.total_questions ?? 0),
      durationSeconds: Number(a.active_duration_seconds ?? 0),
      completedAt: String(a.completed_at ?? ""),
    })),
    recentUnlocks,
    subjects,
  };
}

export async function getAdminOverviewAnalytics() {
  const db = getAdminDb();

  const [
    allProfilesSnap,
    subjectsSnap,
    topicsSnap,
    questionsSnap,
    attemptsSnap,
    topicProgressSnap,
    unlocksSnap,
  ] = await Promise.all([
    db.collection("profiles").get(),
    db.collection("subjects").get(),
    db.collection("topics").get(),
    db.collection("questions").get(),
    db.collection("assessment_attempts").where("status", "==", "completed").get(),
    db.collection("student_topic_progress").get(),
    db.collection("permanent_topic_unlocks").get(),
  ]);

  const existingProfileIds = new Set(allProfilesSnap.docs.map((d) => d.id));
  const students = allProfilesSnap.docs
    .filter((d) => d.data().role === "student")
    .map((d) => ({
      id: d.id,
      full_name: String(d.data().full_name ?? ""),
      email: String(d.data().email ?? ""),
      is_active: Boolean(d.data().is_active),
      last_active_at: (d.data().last_active_at as string | null) ?? null,
    }));

  const studentMap = new Map(students.map((s) => [s.id, s]));

  // Detect any orphaned attempts, progress, or unlocks belonging to deleted users
  const hasOrphans =
    attemptsSnap.docs.some((d) => !existingProfileIds.has(String(d.data().student_id ?? ""))) ||
    topicProgressSnap.docs.some((d) => !existingProfileIds.has(String(d.data().student_id ?? ""))) ||
    unlocksSnap.docs.some((d) => !existingProfileIds.has(String(d.data().student_id ?? "")));

  await cleanupOrphanedUserData({
    force: hasOrphans,
    existingProfileIds,
  }).catch(() => {});

  const subjectMap = new Map(
    subjectsSnap.docs.map((s) => [s.id, { title: String(s.data().title ?? "") }])
  );
  const topicMap = new Map(
    topicsSnap.docs.map((t) => [
      t.id,
      {
        title: String(t.data().title ?? ""),
        subjectTitle: subjectMap.get(String(t.data().subject_id))?.title ?? "",
      },
    ])
  );

  const activeStudentsCount = students.filter((s) => s.is_active).length;
  const sevenDaysAgo = Date.now() - 7 * 86_400_000;
  const inactiveRecently = students.filter(
    (s) => s.is_active && (!s.last_active_at || new Date(s.last_active_at).getTime() < sevenDaysAgo)
  );

  const completedAttempts = mapQueryDocs<FirestoreAttemptDoc>(attemptsSnap)
    .filter((a) => studentMap.has(String(a.student_id ?? "")))
    .sort((a, b) => String(b.completed_at ?? "").localeCompare(String(a.completed_at ?? "")));

  const overallPerformance =
    completedAttempts.length > 0
      ? Math.round(
          (completedAttempts.reduce((sum, a) => sum + Number(a.score_percentage ?? 0), 0) /
            completedAttempts.length) *
            100
        ) / 100
      : null;

  const topicAgg = new Map<
    string,
    { title: string; subjectTitle: string; scores: number[]; qualifiedCount: number }
  >();
  for (const doc of topicProgressSnap.docs) {
    const row = doc.data();
    if (!studentMap.has(String(row.student_id ?? ""))) continue;
    if (row.latest_score === null || row.latest_score === undefined) continue;
    const tid = String(row.topic_id);
    const tInfo = topicMap.get(tid);
    const entry = topicAgg.get(tid) ?? {
      title: tInfo?.title ?? "Topic",
      subjectTitle: tInfo?.subjectTitle ?? "",
      scores: [],
      qualifiedCount: 0,
    };
    entry.scores.push(Number(row.latest_score));
    if (row.latest_qualified) entry.qualifiedCount++;
    topicAgg.set(tid, entry);
  }

  const strugglingTopics = Array.from(topicAgg.entries())
    .map(([topicId, val]) => ({
      topicId,
      title: val.title,
      subjectTitle: val.subjectTitle,
      studentCount: val.scores.length,
      averageLatestScore:
        Math.round((val.scores.reduce((s, n) => s + n, 0) / val.scores.length) * 100) / 100,
      passRate: Math.round((val.qualifiedCount / val.scores.length) * 100),
    }))
    .sort((a, b) => a.averageLatestScore - b.averageLatestScore)
    .slice(0, 8);

  const recentAttempts = completedAttempts.slice(0, 20).map((a) => ({
    id: a.id,
    score_percentage: Number(a.score_percentage ?? 0),
    is_qualified: Boolean(a.is_qualified),
    active_duration_seconds: Number(a.active_duration_seconds ?? 0),
    profiles: studentMap.get(String(a.student_id)) ?? null,
    topics: topicMap.get(String(a.topic_id)) ?? null,
  }));

  const recentUnlocks = mapQueryDocs<FirestoreUnlockDoc>(unlocksSnap)
    .filter((u) => studentMap.has(String(u.student_id ?? "")))
    .sort((a, b) => String(b.unlocked_at ?? "").localeCompare(String(a.unlocked_at ?? "")))
    .slice(0, 25)
    .map((u) => ({
      id: u.id,
      unlock_source: String(u.unlock_source ?? ""),
      unlocked_at: String(u.unlocked_at ?? ""),
      profiles: studentMap.get(String(u.student_id)) ?? null,
      topics: topicMap.get(String(u.topic_id)) ?? null,
    }));

  return {
    kpis: {
      totalStudents: students.length,
      activeStudents: activeStudentsCount,
      totalSubjects: subjectsSnap.size,
      totalTopics: topicsSnap.size,
      totalQuestions: questionsSnap.size,
      totalCompletedAttempts: completedAttempts.length,
      overallPerformance,
    },
    strugglingTopics,
    inactiveStudents: inactiveRecently.slice(0, 15),
    recentAttempts,
    recentUnlocks,
  };
}
