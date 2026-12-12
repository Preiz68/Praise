"use client";

import React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  Mic,
  Clock,
  Calendar,
  ArrowRight,
  Trophy,
  FileCheck,
  ShieldAlert,
  Layers,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Alert } from "@/components/ui/alert";
import type {
  StudentQuizBatchCardDTO,
  StudentQuizCardStatus,
} from "@/modules/quiz-batches/student-service";

const STATUS_BADGE: Record<
  StudentQuizCardStatus,
  { label: string; variant: "secondary" | "success" | "warning" | "destructive" }
> = {
  UPCOMING: { label: "Upcoming", variant: "secondary" },
  AVAILABLE: { label: "Available", variant: "success" },
  IN_PROGRESS: { label: "In Progress", variant: "warning" },
  UNDER_REVIEW: { label: "Under Review", variant: "warning" },
  COMPLETED: { label: "Completed", variant: "secondary" },
  MISSED: { label: "Missed", variant: "destructive" },
};

export default function StudentQuizzesPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["student", "quiz-batches"],
    queryFn: () => apiFetch<{ batches: StudentQuizBatchCardDTO[] }>("/api/student/quiz-batches"),
  });

  const notifsQuery = useQuery({
    queryKey: ["student", "notifications"],
    queryFn: () =>
      apiFetch<{
        notifications: Array<{
          id: string;
          title: string;
          message: string;
          type: string;
          is_read: boolean;
        }>;
      }>("/api/student/notifications"),
  });

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) =>
      apiFetch("/api/student/notifications", {
        method: "PATCH",
        body: JSON.stringify({ notificationId }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["student", "notifications"] }),
  });

  const unreadNotifs = (notifsQuery.data?.notifications ?? []).filter((n) => !n.is_read);
  const batches = data?.batches ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Centralized Assessments
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Quizzes &amp; Challenges
          </h1>
          <p className="text-sm text-muted-foreground">
            Quizzes and official examinations tailored to your registered subject combination.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/profile">Update Subject Combination</Link>
        </Button>
      </div>

      {unreadNotifs.map((n) => (
        <Alert
          key={n.id}
          variant={
            n.type === "INTEGRITY_APPROVED"
              ? "success"
              : n.type === "INTEGRITY_INVALIDATED"
                ? "destructive"
                : "warning"
          }
          className="flex items-start justify-between gap-4"
        >
          <div>
            <p className="font-semibold text-sm">{n.title}</p>
            <p className="text-xs mt-0.5">{n.message}</p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => markReadMutation.mutate(n.id)}
          >
            Dismiss
          </Button>
        </Alert>
      ))}

      {isError && (
        <Alert variant="destructive">
          {error instanceof Error ? error.message : "Could not load your quiz batches."}
        </Alert>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : batches.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="No eligible quizzes available"
          description="Either no quiz batches are currently published, or your registered subject combination does not match any active batch. Check your profile subjects if needed."
          action={
            <Button variant="outline" asChild>
              <Link href="/profile">Review Registered Subjects</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {batches.map((quiz) => {
            const badge = STATUS_BADGE[quiz.status];
            const canStartOrResume =
              quiz.status === "AVAILABLE" || quiz.status === "IN_PROGRESS";

            return (
              <Card key={quiz.batchId} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                        <Badge variant="outline">
                          {quiz.category === "official_exam"
                            ? "Official Examination"
                            : "Normal Quiz"}
                        </Badge>
                        {quiz.contributesToRanking && (
                          <Badge variant="secondary" className="gap-1">
                            <Trophy className="h-3 w-3 text-primary" />
                            Ranked
                          </Badge>
                        )}
                      </div>
                      <CardTitle className="text-lg pt-1">{quiz.title}</CardTitle>
                    </div>
                  </div>
                  <CardDescription className="line-clamp-2">
                    {quiz.combinationLabel}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <FileCheck className="h-3.5 w-3.5 text-primary" />
                      {quiz.totalQuestions} questions ({quiz.totalMarks} marks)
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-primary" />
                      {Math.round(quiz.durationSeconds / 60)} minutes
                    </span>
                    <span className="col-span-2 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-primary" />
                      {new Date(quiz.opensAt).toLocaleDateString()} –{" "}
                      {new Date(quiz.closesAt).toLocaleDateString()}
                    </span>
                  </div>

                  {quiz.monitoringMode !== "DISABLED" && (
                    <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                      <Camera className="h-3.5 w-3.5 shrink-0" />
                      {quiz.monitoringMode === "CAMERA_AND_MICROPHONE_REQUIRED" && (
                        <Mic className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {quiz.monitoringMode === "CAMERA_AND_MICROPHONE_REQUIRED"
                          ? "Camera and microphone required"
                          : "Camera monitoring required"}
                      </span>
                    </div>
                  )}

                  {quiz.status === "UNDER_REVIEW" && (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>
                        Submitted and awaiting administrator integrity review.
                      </span>
                    </div>
                  )}

                  {quiz.status === "COMPLETED" && quiz.latestScorePercentage !== null && (
                    <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">Official Score</span>
                      <span className="font-bold text-foreground tabular-nums">
                        {quiz.latestScorePercentage}%
                      </span>
                    </div>
                  )}

                  {canStartOrResume && (
                    <Button className="w-full" asChild>
                      <Link href={`/quizzes/${quiz.batchId}/take`}>
                        {quiz.status === "IN_PROGRESS" ? "Resume Quiz" : "Start Quiz"}
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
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
