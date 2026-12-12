"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Trophy } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import type { QualifyingAttemptPolicy, RankingConfiguration } from "@/modules/ranking/types";

export function RankingConfigCard() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Partial<RankingConfiguration> | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  const { data } = useQuery({
    queryKey: ["admin", "ranking-config"],
    queryFn: () => apiFetch<{ config: RankingConfiguration }>("/api/admin/ranking-config"),
  });

  const dailyWeight = draft?.dailyWeight ?? data?.config?.dailyWeight ?? 30;
  const structuredWeight =
    draft?.structuredAssessmentWeight ?? data?.config?.structuredAssessmentWeight ?? 30;
  const quizBatchWeight = draft?.quizBatchWeight ?? data?.config?.quizBatchWeight ?? 40;
  const policy =
    draft?.qualifyingAttemptPolicy ?? data?.config?.qualifyingAttemptPolicy ?? "latest";

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ config: RankingConfiguration }>("/api/admin/ranking-config", {
        method: "PATCH",
        body: JSON.stringify({
          dailyWeight,
          structuredAssessmentWeight: structuredWeight,
          quizBatchWeight,
          qualifyingAttemptPolicy: policy,
        }),
      }),
    onSuccess: () => {
      setDraft(null);
      queryClient.invalidateQueries({ queryKey: ["admin", "ranking-config"] });
      setFeedback({ type: "success", text: "Global ranking weights updated." });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Could not save ranking configuration.",
      });
    },
  });

  const total = Math.round((dailyWeight + structuredWeight + quizBatchWeight) * 100) / 100;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Trophy className="h-4 w-4 text-primary" />
          Global Ranking Weights
        </CardTitle>
        <CardDescription>
          Configure how daily performance, structured topic assessments, and quiz batches combine
          into the unified global ranking. Weights must total 100%.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Daily Performance (%)</Label>
            <Input
              type="number"
              min={0}
              max={100}
              value={dailyWeight}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, dailyWeight: Number(e.target.value) || 0 }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label>Structured Assessments (%)</Label>
            <Input
              type="number"
              min={0}
              max={100}
              value={structuredWeight}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  structuredAssessmentWeight: Number(e.target.value) || 0,
                }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label>Quiz Batches &amp; Exams (%)</Label>
            <Input
              type="number"
              min={0}
              max={100}
              value={quizBatchWeight}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, quizBatchWeight: Number(e.target.value) || 0 }))
              }
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Qualifying Attempt Policy (Retake Handling)</Label>
          <Select
            value={policy}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                qualifyingAttemptPolicy: e.target.value as QualifyingAttemptPolicy,
              }))
            }
          >
            <option value="latest">Latest Approved Attempt</option>
            <option value="best">Best Approved Attempt</option>
            <option value="first">First Approved Attempt</option>
          </Select>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className={total === 100 ? "text-xs text-muted-foreground" : "text-xs text-destructive font-semibold"}>
            Total: {total}% {total !== 100 ? "(Must equal 100%)" : ""}
          </span>
          <Button
            disabled={total !== 100 || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Ranking Weights
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
