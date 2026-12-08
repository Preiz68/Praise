import type { StudentTopicSummary } from "@/types/domain";

export interface DashboardSubjectSummary {
  id: string;
  title: string;
  totalTopics: number;
  unlockedTopics: number;
  masteredTopics: number;
  topics: StudentTopicSummary[];
}

export interface ContinueLearningTarget {
  subjectId: string;
  subjectTitle: string;
  topicId: string;
  topicTitle: string;
  topicOrder: number;
  subjectTotalTopics: number;
  subjectMasteredTopics: number;
  state: StudentTopicSummary["state"];
  latestScore: number | null;
  masteryThreshold: number;
  statusLabel: string;
  actionLabel: string;
}

export function resolveContinueLearningTarget(
  subjects: DashboardSubjectSummary[]
): ContinueLearningTarget | null {
  const candidates: { subject: DashboardSubjectSummary; topic: StudentTopicSummary; priority: number }[] = [];

  for (const subject of subjects) {
    for (const topic of subject.topics) {
      if (!topic.permanentlyUnlocked || !topic.hasActiveQuestionSet) continue;

      if (topic.state === "in_progress") {
        candidates.push({ subject, topic, priority: 1 });
      } else if (topic.state === "completed") {
        candidates.push({ subject, topic, priority: 2 });
      } else if (topic.state === "available") {
        candidates.push({ subject, topic, priority: 3 });
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.priority - b.priority);
  const chosen = candidates[0]!;
  const { subject, topic } = chosen;

  const statusLabel =
    topic.state === "in_progress"
      ? "In Progress"
      : topic.state === "completed"
        ? `Latest ${topic.latestScore !== null ? `${Math.round(topic.latestScore)}%` : "—"} · Needs ${topic.masteryThreshold}%`
        : "Unlocked & Ready";

  const actionLabel =
    topic.state === "in_progress"
      ? "Resume Learning"
      : topic.state === "completed"
        ? "Retake to Qualify"
        : "Continue Learning";

  return {
    subjectId: subject.id,
    subjectTitle: subject.title,
    topicId: topic.id,
    topicTitle: topic.title,
    topicOrder: topic.displayOrder,
    subjectTotalTopics: subject.totalTopics,
    subjectMasteredTopics: subject.masteredTopics,
    state: topic.state,
    latestScore: topic.latestScore,
    masteryThreshold: topic.masteryThreshold,
    statusLabel,
    actionLabel,
  };
}

export function computeShortTermTrend(
  recentAttempts: { scorePercentage: number }[]
): { recentAvg: number | null; delta: number | null } {
  if (recentAttempts.length === 0) {
    return { recentAvg: null, delta: null };
  }

  const latestSlice = recentAttempts.slice(0, 3);
  const recentAvg =
    Math.round(
      (latestSlice.reduce((sum, a) => sum + a.scorePercentage, 0) / latestSlice.length) * 10
    ) / 10;

  if (recentAttempts.length < 4) {
    return { recentAvg, delta: null };
  }

  const priorSlice = recentAttempts.slice(3, 6);
  const priorAvg =
    priorSlice.reduce((sum, a) => sum + a.scorePercentage, 0) / priorSlice.length;
  const delta = Math.round((recentAvg - priorAvg) * 10) / 10;

  return { recentAvg, delta };
}

export function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}
