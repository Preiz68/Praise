import React from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, CheckCircle2, PlayCircle, Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { ContinueLearningTarget } from "./dashboard-helpers";

interface ContinueLearningCardProps {
  target: ContinueLearningTarget | null;
  hasSubjects: boolean;
  allMastered: boolean;
}

export function ContinueLearningCard({
  target,
  hasSubjects,
  allMastered,
}: ContinueLearningCardProps) {
  if (!target) {
    return (
      <Card className="border-primary/25 bg-gradient-to-br from-card to-accent/25">
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {allMastered ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <BookOpen className="h-4 w-4 text-primary" />
              )}
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
                {allMastered ? "Curriculum Mastered" : "Next Study Step"}
              </p>
            </div>
            <h2 className="text-base font-bold text-foreground sm:text-lg">
              {allMastered
                ? "All published topics mastered!"
                : hasSubjects
                  ? "Select an available subject to continue"
                  : "No published subjects available yet"}
            </h2>
            <p className="text-xs text-muted-foreground sm:text-sm">
              {allMastered
                ? "Keep your edge sharp in Practice Mode or challenge peers in the Academic Arena."
                : hasSubjects
                  ? "Browse your subjects to pick up an unlocked topic assessment."
                  : "Your subjects will appear here once published by an instructor."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {allMastered ? (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/practice">
                    <Sparkles className="h-3.5 w-3.5" />
                    Practice
                  </Link>
                </Button>
                <Button size="sm" asChild>
                  <Link href="/arena">
                    Academic Arena
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </>
            ) : (
              <Button size="sm" asChild>
                <Link href="/subjects">
                  Browse Subjects
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  const subjectPct =
    target.subjectTotalTopics > 0
      ? Math.round((target.subjectMasteredTopics / target.subjectTotalTopics) * 100)
      : 0;

  return (
    <Card className="border-primary/30 bg-card shadow-[var(--shadow-surface)]">
      <CardContent className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">
                <PlayCircle className="h-3.5 w-3.5" />
                Continue Learning
              </span>
              <Badge
                variant={target.state === "in_progress" ? "warning" : "secondary"}
                className="text-[11px]"
              >
                {target.statusLabel}
              </Badge>
            </div>
            <h2 className="truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">
              {target.topicTitle}
            </h2>
            <p className="text-xs text-muted-foreground sm:text-sm">
              {target.subjectTitle} · Topic {target.topicOrder} of {target.subjectTotalTopics}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button asChild className="w-full sm:w-auto">
              <Link href={`/topics/${target.topicId}/assess`}>
                {target.actionLabel}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-border/60">
          <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
            <span>
              {target.subjectTitle} mastery: {target.subjectMasteredTopics}/
              {target.subjectTotalTopics} topics
            </span>
            <Link
              href="/subjects"
              className="font-medium text-primary hover:underline"
            >
              All Subjects →
            </Link>
          </div>
          <Progress value={subjectPct} />
        </div>
      </CardContent>
    </Card>
  );
}
