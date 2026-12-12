"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Loader2, Save } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils/cn";

interface SubjectOption {
  id: string;
  title: string;
  subjectCode: string | null;
}

interface SubjectsResponse {
  combination: {
    studentId: string;
    registeredSubjectIds: string[];
    combinationKey: string | null;
    combinationLabel: string | null;
    subjects: SubjectOption[];
  };
  availableSubjects: SubjectOption[];
}

export function SubjectCombinationCard() {
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["profile", "subjects"],
    queryFn: () => apiFetch<SubjectsResponse>("/api/profile/subjects"),
  });

  useEffect(() => {
    if (data?.combination?.registeredSubjectIds) {
      setSelectedIds(data.combination.registeredSubjectIds);
    }
  }, [data?.combination?.registeredSubjectIds]);

  const saveMutation = useMutation({
    mutationFn: (subjectIds: string[]) =>
      apiFetch<{ combination: SubjectsResponse["combination"] }>("/api/profile/subjects", {
        method: "PATCH",
        body: JSON.stringify({ subjectIds }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile", "subjects"] });
      setFeedback({ type: "success", text: "Subject combination saved." });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Could not save subject combination.",
      });
    },
  });

  function toggleSubject(id: string) {
    setFeedback(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  const available = data?.availableSubjects ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            Registered Subject Combination
          </CardTitle>
          {selectedIds.length > 0 && (
            <Badge variant="secondary">{selectedIds.length} selected</Badge>
          )}
        </div>
        <CardDescription>
          Your registered subjects determine which centralized quiz batches and examinations you are
          eligible to take.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError && (
          <Alert variant="destructive">
            {error instanceof Error ? error.message : "Failed to load subjects."}
          </Alert>
        )}
        {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : available.length === 0 ? (
          <p className="text-sm text-muted-foreground">No published subjects available yet.</p>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              {available.map((subj) => {
                const active = selectedIds.includes(subj.id);
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => toggleSubject(subj.id)}
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer",
                      active
                        ? "border-primary bg-accent/80 text-foreground font-medium"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary/50"
                    )}
                  >
                    <span className="truncate">
                      {subj.title}
                      {subj.subjectCode ? (
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          ({subj.subjectCode})
                        </span>
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-slate-300 bg-transparent"
                      )}
                    >
                      {active && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              disabled={selectedIds.length === 0 || saveMutation.isPending}
              onClick={() => saveMutation.mutate(selectedIds)}
            >
              {saveMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Subject Combination
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
