import React from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { AcademicStatusSummary } from "@/types/arena";

interface AcademicOverviewCardProps {
  masteredTopics: number;
  totalTopics: number;
  subjectsCount: number;
  currentSubjectTitle: string | null;
  academicStatus: AcademicStatusSummary;
}

export function AcademicOverviewCard({
  masteredTopics,
  totalTopics,
  subjectsCount,
  currentSubjectTitle,
  academicStatus,
}: AcademicOverviewCardProps) {
  const overallPct =
    totalTopics > 0 ? Math.round((masteredTopics / totalTopics) * 100) : 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          Academic Overview
        </CardTitle>
        <Link href="/subjects" className="text-xs font-medium text-primary hover:underline">
          Curriculum →
        </Link>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-secondary/45 p-3 text-center sm:text-left">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Mastered</p>
            <p className="text-base font-bold tabular-nums text-foreground sm:text-lg">
              {masteredTopics}
              <span className="text-xs font-normal text-muted-foreground">/{totalTopics}</span>
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Progress</p>
            <p className="text-base font-bold tabular-nums text-foreground sm:text-lg">
              {overallPct}%
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Active Subject</p>
            <p className="truncate text-sm font-semibold text-foreground pt-0.5">
              {currentSubjectTitle ?? `${subjectsCount} active`}
            </p>
          </div>
        </div>

        {/* Compact Level Progress */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-foreground">
              Lv.{academicStatus.level} {academicStatus.title}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {academicStatus.nextLevel
                ? `${academicStatus.remainingTopicsToNextLevel} to Lv.${academicStatus.nextLevel.level}`
                : "Max tier"}
            </span>
          </div>
          <Progress value={academicStatus.progressPercentage} />
        </div>
      </CardContent>
    </Card>
  );
}
