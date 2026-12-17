import React from "react";
import Link from "next/link";
import {
  Lock,
  CheckCircle2,
  PlayCircle,
  RotateCcw,
  Clock,
  Unlock,
  BookOpen,
  Sparkles,
} from "lucide-react";
import { requireActiveUser } from "@/modules/auth/server";
import { serverApiFetch } from "@/lib/http/server-fetch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils/cn";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import type { StudentTopicSummary, TopicState } from "@/types/domain";

const STATE_BADGE: Record<
  TopicState,
  { label: string; variant: "default" | "secondary" | "success" | "warning" | "outline" }
> = {
  locked: { label: "Locked", variant: "outline" },
  available: { label: "Available", variant: "default" },
  in_progress: { label: "In Progress", variant: "warning" },
  completed: { label: "Completed (< 90%)", variant: "warning" },
  mastered: { label: "Mastered (≥ 90%)", variant: "success" },
};

export default async function StudentSubjectsPage() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const res = await serverApiFetch<{
    subjects: Array<{
      id: string;
      title: string;
      description: string;
      topicsCount: number;
      masteredCount: number;
      unlockedCount: number;
      topics: StudentTopicSummary[];
    }>;
  }>("/api/student/subjects");
  const subjects = (res?.subjects ?? []).map((s) => ({
    ...s,
    totalTopics: s.topicsCount,
    masteredTopics: s.masteredCount,
  }));

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Structured Curriculum
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
            Subjects &amp; Topics
          </h1>
          <p className="text-sm text-muted-foreground">
            Score 90% or higher on your latest completed attempt to qualify and permanently unlock
            the next topic.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/practice">
            <Sparkles className="h-4 w-4 text-primary" />
            Switch to Practice Mode
          </Link>
        </Button>
      </div>

      {subjects.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" />}
          title="No published subjects available"
          description="Your curriculum will appear here once published by an administrator."
        />
      ) : (
        <div className="space-y-6">
          {subjects.map((subject) => {
            const masteryPct =
              subject.totalTopics > 0
                ? Math.round((subject.masteredTopics / subject.totalTopics) * 100)
                : 0;

            return (
              <Card key={subject.id} className="overflow-hidden">
                <CardHeader className="border-b border-border/70 bg-secondary/30">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <CardTitle className="text-xl">{subject.title}</CardTitle>
                      {subject.description && (
                        <CardDescription>{subject.description}</CardDescription>
                      )}
                    </div>
                    <Badge
                      variant={masteryPct === 100 && subject.totalTopics > 0 ? "success" : "secondary"}
                      className="tabular-nums"
                    >
                      {subject.masteredTopics} / {subject.totalTopics} Mastered ({masteryPct}%)
                    </Badge>
                  </div>
                  {subject.totalTopics > 0 && (
                    <div className="pt-2">
                      <Progress
                        value={masteryPct}
                        indicatorClassName={masteryPct === 100 ? "bg-emerald-600" : "bg-primary"}
                      />
                    </div>
                  )}
                </CardHeader>

                <CardContent className="pt-5">
                  {subject.topics.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No published topics yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {subject.topics.map((topic, idx) => {
                        const badge = STATE_BADGE[topic.state];
                        const isLast = idx === subject.topics.length - 1;
                        const isMastered = topic.state === "mastered";
                        const isLocked = topic.state === "locked";

                        return (
                          <div key={topic.id} className="flex gap-3.5">
                            {/* Visual Progression Rail */}
                            <div className="hidden sm:flex flex-col items-center pt-4">
                              <div
                                className={cn(
                                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors",
                                  isMastered
                                    ? "bg-emerald-100 text-emerald-700 ring-4 ring-emerald-50"
                                    : isLocked
                                      ? "bg-secondary text-muted-foreground"
                                      : "bg-accent text-primary ring-4 ring-primary/10"
                                )}
                              >
                                {isMastered ? (
                                  <CheckCircle2 className="h-4 w-4" />
                                ) : isLocked ? (
                                  <Lock className="h-3.5 w-3.5" />
                                ) : (
                                  topic.displayOrder
                                )}
                              </div>
                              {!isLast && (
                                <div
                                  className={cn(
                                    "my-1.5 w-0.5 flex-1 min-h-6",
                                    isMastered ? "bg-emerald-200" : "bg-border"
                                  )}
                                />
                              )}
                            </div>

                            {/* Topic Row Card */}
                            <div
                              className={cn(
                                "min-w-0 flex flex-1 flex-col gap-4 rounded-xl border p-4 transition-all sm:flex-row sm:items-center sm:justify-between",
                                isLocked
                                  ? "border-dashed border-border bg-secondary/25 opacity-80"
                                  : isMastered
                                    ? "border-emerald-200/80 bg-emerald-50/25 hover:border-emerald-300/80"
                                    : "border-border/90 bg-card hover:border-primary/35 hover:shadow-xs"
                              )}
                            >
                              <div className="space-y-1.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                                    Topic {topic.displayOrder}
                                  </span>
                                  <h3 className="text-base font-semibold text-foreground">
                                    {topic.title}
                                  </h3>
                                  <Badge variant={badge.variant}>{badge.label}</Badge>
                                  {topic.permanentlyUnlocked && (
                                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                                      <Unlock className="h-3 w-3" /> Unlocked
                                    </span>
                                  )}
                                </div>

                                {topic.description && (
                                  <p className="text-sm text-muted-foreground">{topic.description}</p>
                                )}

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
                                  <span>
                                    Latest:{" "}
                                    <strong className="font-semibold text-foreground tabular-nums">
                                      {formatPercent(topic.latestScore)}
                                    </strong>
                                  </span>
                                  <span>
                                    Best:{" "}
                                    <strong className="font-semibold text-foreground tabular-nums">
                                      {formatPercent(topic.bestScore)}
                                    </strong>
                                  </span>
                                  <span>
                                    Avg:{" "}
                                    <strong className="font-semibold text-foreground tabular-nums">
                                      {formatPercent(topic.averageScore)}
                                    </strong>
                                  </span>
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <Clock className="h-3 w-3" />
                                    {formatDuration(topic.totalTimeSeconds)}
                                  </span>
                                </div>
                              </div>

                              <div className="w-full shrink-0 sm:w-auto">
                                {isLocked ? (
                                  <Button variant="outline" disabled className="w-full sm:w-auto">
                                    <Lock className="h-4 w-4" />
                                    Need 90% prior
                                  </Button>
                                ) : !topic.hasActiveQuestionSet ? (
                                  <Button variant="outline" disabled className="w-full sm:w-auto">
                                    No Questions Yet
                                  </Button>
                                ) : topic.state === "in_progress" ? (
                                  <Button asChild className="w-full sm:w-auto">
                                    <Link href={`/topics/${topic.id}/assess`}>
                                      <PlayCircle className="h-4 w-4" />
                                      Resume Assessment
                                    </Link>
                                  </Button>
                                ) : topic.completedAttemptsCount > 0 ? (
                                  <Button
                                    variant={topic.latestQualified ? "outline" : "default"}
                                    asChild
                                    className="w-full sm:w-auto"
                                  >
                                    <Link href={`/topics/${topic.id}/assess`}>
                                      {topic.latestQualified ? (
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                      ) : (
                                        <RotateCcw className="h-4 w-4" />
                                      )}
                                      Retake Assessment
                                    </Link>
                                  </Button>
                                ) : (
                                  <Button asChild className="w-full sm:w-auto">
                                    <Link href={`/topics/${topic.id}/assess`}>
                                      <PlayCircle className="h-4 w-4" />
                                      Start Assessment
                                    </Link>
                                  </Button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
