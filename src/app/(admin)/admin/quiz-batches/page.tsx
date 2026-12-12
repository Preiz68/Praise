"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Layers,
  Eye,
  Send,
  Lock,
  Unlock,
  XCircle,
  Archive,
  Camera,
  Mic,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Calendar,
  Users,
  BarChart3,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  CombinationPreviewDTO,
  MonitoringMode,
  QuizBatchCategory,
  QuizBatchRecord,
  SubjectAllocationConfig,
} from "@/modules/quiz-batches/types";

interface SubjectRow {
  id: string;
  title: string;
  is_published: boolean;
}

const STATUS_BADGE: Record<string, "secondary" | "warning" | "success" | "destructive"> = {
  DRAFT: "secondary",
  SCHEDULED: "warning",
  AVAILABLE: "success",
  IN_PROGRESS: "success",
  COMPLETED: "secondary",
  CLOSED: "secondary",
  CANCELLED: "destructive",
  ARCHIVED: "secondary",
};

const MONITORING_LABEL: Record<MonitoringMode, string> = {
  DISABLED: "Monitoring Off",
  CAMERA_REQUIRED: "Camera Required",
  CAMERA_AND_MICROPHONE_REQUIRED: "Camera & Mic Required",
};

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export default function AdminQuizBatchesPage() {
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  // Create batch dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<QuizBatchCategory>("normal_quiz");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [allocations, setAllocations] = useState<Record<string, SubjectAllocationConfig>>({});
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [opensAt, setOpensAt] = useState(() => toLocalDateTimeInput(new Date()));
  const [closesAt, setClosesAt] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 7 * 24 * 3600 * 1000))
  );
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [isCompulsory, setIsCompulsory] = useState(false);
  const [resultReleasePolicy, setResultReleasePolicy] = useState<"immediate" | "after_review">(
    "immediate"
  );
  const [allowAnswerReview, setAllowAnswerReview] = useState(true);
  const [contributesToRanking, setContributesToRanking] = useState(true);
  const [qualifyingThreshold, setQualifyingThreshold] = useState(90);
  const [monitoringMode, setMonitoringMode] = useState<MonitoringMode>("DISABLED");
  const [requireFullscreen, setRequireFullscreen] = useState(false);
  const [terminateOnExit, setTerminateOnExit] = useState(true);
  const [reviewBandMarginPercent, setReviewBandMarginPercent] = useState(5);

  // Combination preview dialog state
  const [previewBatch, setPreviewBatch] = useState<QuizBatchRecord | null>(null);
  const [previewData, setPreviewData] = useState<{
    combinations: CombinationPreviewDTO[];
    totalEligibleStudents: number;
  } | null>(null);

  const batchesQuery = useQuery({
    queryKey: ["admin", "quiz-batches"],
    queryFn: () => apiFetch<{ batches: QuizBatchRecord[] }>("/api/admin/quiz-batches"),
  });

  const subjectsQuery = useQuery({
    queryKey: ["admin", "subjects-list"],
    queryFn: () => apiFetch<{ subjects: SubjectRow[] }>("/api/admin/subjects"),
  });

  const publishedSubjects = useMemo(
    () => (subjectsQuery.data?.subjects ?? []).filter((s) => s.is_published),
    [subjectsQuery.data?.subjects]
  );

  function toggleSubject(subjectId: string) {
    setSelectedSubjectIds((prev) => {
      if (prev.includes(subjectId)) {
        return prev.filter((id) => id !== subjectId);
      }
      setAllocations((curr) => ({
        ...curr,
        [subjectId]: curr[subjectId] ?? {
          subjectId,
          questionCount: 10,
          marksPerQuestion: 1,
          subjectWeight: 1,
          selectionMode: "auto",
        },
      }));
      return [...prev, subjectId];
    });
  }

  function updateAllocation(subjectId: string, patch: Partial<SubjectAllocationConfig>) {
    setAllocations((curr) => ({
      ...curr,
      [subjectId]: {
        ...(curr[subjectId] ?? {
          subjectId,
          questionCount: 10,
          marksPerQuestion: 1,
          subjectWeight: 1,
          selectionMode: "auto",
        }),
        ...patch,
      },
    }));
  }

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ batch: QuizBatchRecord }>("/api/admin/quiz-batches", {
        method: "POST",
        body: JSON.stringify({
          title,
          description,
          instructions,
          category,
          subjectIds: selectedSubjectIds,
          subjectAllocations: selectedSubjectIds.map(
            (sid) =>
              allocations[sid] ?? {
                subjectId: sid,
                questionCount: 10,
                marksPerQuestion: 1,
                subjectWeight: 1,
                selectionMode: "auto",
              }
          ),
          durationSeconds: Math.max(60, durationMinutes * 60),
          opensAt: new Date(opensAt).toISOString(),
          closesAt: new Date(closesAt).toISOString(),
          maxAttempts,
          isCompulsory,
          resultReleasePolicy,
          allowAnswerReview,
          contributesToRanking,
          unlocksTopics: false,
          qualifyingThreshold,
          qualifyingAttemptPolicy: "latest",
          monitoringMode,
          integrityPolicy: {
            requireFullscreen,
            terminateOnExit,
            terminateOnFullscreenExit: false,
            allowRetakeAfterInvalidation: true,
            reviewBandMarginPercent,
            highConcernAlwaysReview: true,
            evidenceRetentionDays: 90,
            sensitivity: "standard",
          },
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "quiz-batches"] });
      setCreateOpen(false);
      setWizardStep(1);
      setTitle("");
      setDescription("");
      setInstructions("");
      setSelectedSubjectIds([]);
      setFeedback({ type: "success", text: "Quiz batch saved as DRAFT." });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to create quiz batch.",
      });
    },
  });

  const previewMutation = useMutation({
    mutationFn: (batchId: string) =>
      apiFetch<{
        batchId: string;
        combinations: CombinationPreviewDTO[];
        totalEligibleStudents: number;
      }>(`/api/admin/quiz-batches/${batchId}/preview-combinations`, { method: "POST" }),
    onSuccess: (data) => {
      setPreviewData({
        combinations: data.combinations,
        totalEligibleStudents: data.totalEligibleStudents,
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Could not preview combinations.",
      });
    },
  });

  const publishMutation = useMutation({
    mutationFn: (batchId: string) =>
      apiFetch<{ batch: QuizBatchRecord }>(`/api/admin/quiz-batches/${batchId}/publish`, {
        method: "POST",
      }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "quiz-batches"] });
      setPreviewBatch(null);
      setPreviewData(null);
      setFeedback({
        type: "success",
        text: `Published "${data.batch.title}" with ${data.batch.published_version_count} combination version(s).`,
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to publish quiz batch.",
      });
    },
  });

  const lifecycleMutation = useMutation({
    mutationFn: ({ batchId, action }: { batchId: string; action: "open" | "close" | "cancel" | "archive" }) =>
      apiFetch<{ batch: QuizBatchRecord }>(`/api/admin/quiz-batches/${batchId}/lifecycle`, {
        method: "POST",
        body: JSON.stringify({ action }),
      }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "quiz-batches"] });
      setFeedback({
        type: "success",
        text: `Batch "${data.batch.title}" is now ${data.batch.status}.`,
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Lifecycle action failed.",
      });
    },
  });

  function openPreview(batch: QuizBatchRecord) {
    setPreviewBatch(batch);
    setPreviewData(null);
    previewMutation.mutate(batch.id);
  }

  const batches = batchesQuery.data?.batches ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Centralized Examinations
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Quiz Batch Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Create centralized quizzes and official examinations that automatically generate
            combination-matched versions for registered students.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Create New Quiz Batch
        </Button>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      {batchesQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      ) : batches.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="No quiz batches yet"
          description="Create your first centralized quiz batch or official examination to generate subject-combination versions."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create New Quiz Batch
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4">
          {batches.map((batch) => (
            <Card key={batch.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-lg">{batch.title}</CardTitle>
                      <Badge variant={STATUS_BADGE[batch.status] ?? "secondary"}>
                        {batch.status}
                      </Badge>
                      <Badge variant="outline">
                        {batch.category === "official_exam" ? "Official Examination" : "Normal Quiz"}
                      </Badge>
                      <Badge
                        variant={batch.monitoring_mode === "DISABLED" ? "secondary" : "warning"}
                        className="gap-1"
                      >
                        {batch.monitoring_mode !== "DISABLED" && <Camera className="h-3 w-3" />}
                        {batch.monitoring_mode === "CAMERA_AND_MICROPHONE_REQUIRED" && (
                          <Mic className="h-3 w-3" />
                        )}
                        {MONITORING_LABEL[batch.monitoring_mode]}
                      </Badge>
                    </div>
                    {batch.description && (
                      <CardDescription>{batch.description}</CardDescription>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {batch.status === "DRAFT" && (
                      <Button size="sm" variant="outline" onClick={() => openPreview(batch)}>
                        <Eye className="h-3.5 w-3.5" />
                        Preview &amp; Publish
                      </Button>
                    )}
                    {batch.status !== "DRAFT" && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/admin/quiz-batches/${batch.id}/results`}>
                          <BarChart3 className="h-3.5 w-3.5" />
                          Results
                        </Link>
                      </Button>
                    )}
                    {batch.status === "SCHEDULED" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          lifecycleMutation.mutate({ batchId: batch.id, action: "open" })
                        }
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        Open Now
                      </Button>
                    )}
                    {(batch.status === "AVAILABLE" || batch.status === "IN_PROGRESS") && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          lifecycleMutation.mutate({ batchId: batch.id, action: "close" })
                        }
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Close
                      </Button>
                    )}
                    {batch.status !== "CANCELLED" && batch.status !== "ARCHIVED" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          lifecycleMutation.mutate({ batchId: batch.id, action: "cancel" })
                        }
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </Button>
                    )}
                    {(batch.status === "CLOSED" || batch.status === "CANCELLED") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          lifecycleMutation.mutate({ batchId: batch.id, action: "archive" })
                        }
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  Opens: {new Date(batch.opens_at).toLocaleString()} · Closes:{" "}
                  {new Date(batch.closes_at).toLocaleString()}
                </span>
                <span>Duration: {Math.round(batch.duration_seconds / 60)} mins</span>
                <span>Subjects: {batch.subject_ids.length}</span>
                {batch.published_at && (
                  <span className="flex items-center gap-1.5 text-foreground font-medium">
                    <Users className="h-3.5 w-3.5 text-primary" />
                    {batch.published_version_count} version(s) · {batch.eligible_student_count}{" "}
                    eligible student(s)
                  </span>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Quiz Batch Wizard Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create New Quiz Batch (Step {wizardStep} of 4)</DialogTitle>
            <DialogDescription>
              Configure a centralized quiz or official examination. Combinations are generated when
              you preview and publish.
            </DialogDescription>
          </DialogHeader>

          {wizardStep === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="batch-title">Quiz Batch Title</Label>
                <Input
                  id="batch-title"
                  placeholder="e.g., December General Academic Challenge"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-category">Quiz Category</Label>
                <Select
                  id="batch-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as QuizBatchCategory)}
                >
                  <option value="normal_quiz">Normal Quiz</option>
                  <option value="official_exam">Official Examination</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-desc">Description</Label>
                <Textarea
                  id="batch-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-instr">Candidate Instructions</Label>
                <Textarea
                  id="batch-instr"
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button disabled={title.trim().length < 3} onClick={() => setWizardStep(2)}>
                  Next: Subjects &amp; Questions
                </Button>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Select Covered Subjects</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {publishedSubjects.map((s) => {
                    const checked = selectedSubjectIds.includes(s.id);
                    const alloc = allocations[s.id];
                    return (
                      <div
                        key={s.id}
                        className="rounded-xl border border-border p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">{s.title}</span>
                          <Switch checked={checked} onCheckedChange={() => toggleSubject(s.id)} />
                        </div>
                        {checked && alloc && (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div>
                              <Label className="text-[11px]">Questions</Label>
                              <Input
                                type="number"
                                min={1}
                                max={200}
                                value={alloc.questionCount}
                                onChange={(e) =>
                                  updateAllocation(s.id, {
                                    questionCount: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                              />
                            </div>
                            <div>
                              <Label className="text-[11px]">Marks / Q</Label>
                              <Input
                                type="number"
                                min={0.5}
                                step={0.5}
                                value={alloc.marksPerQuestion}
                                onChange={(e) =>
                                  updateAllocation(s.id, {
                                    marksPerQuestion: Math.max(0.5, Number(e.target.value) || 1),
                                  })
                                }
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setWizardStep(1)}>
                  Back
                </Button>
                <Button
                  disabled={selectedSubjectIds.length === 0}
                  onClick={() => setWizardStep(3)}
                >
                  Next: Schedule &amp; Policies
                </Button>
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Opens At</Label>
                  <Input
                    type="datetime-local"
                    value={opensAt}
                    onChange={(e) => setOpensAt(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Closes At</Label>
                  <Input
                    type="datetime-local"
                    value={closesAt}
                    onChange={(e) => setClosesAt(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Duration (minutes)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={480}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Max Attempts</Label>
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Result Release Policy</Label>
                  <Select
                    value={resultReleasePolicy}
                    onChange={(e) =>
                      setResultReleasePolicy(e.target.value as "immediate" | "after_review")
                    }
                  >
                    <option value="immediate">Immediate (unless flagged for review)</option>
                    <option value="after_review">After Administrator Review</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Qualifying Threshold (%)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={qualifyingThreshold}
                    onChange={(e) =>
                      setQualifyingThreshold(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                    }
                  />
                </div>
              </div>
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <Label>Compulsory Participation</Label>
                  <Switch checked={isCompulsory} onCheckedChange={setIsCompulsory} />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Contribute to Global Rankings</Label>
                  <Switch checked={contributesToRanking} onCheckedChange={setContributesToRanking} />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Allow Answer Review After Submission</Label>
                  <Switch checked={allowAnswerReview} onCheckedChange={setAllowAnswerReview} />
                </div>
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setWizardStep(2)}>
                  Back
                </Button>
                <Button onClick={() => setWizardStep(4)}>Next: Monitoring &amp; Integrity</Button>
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="monitoring-mode">Require Camera and Microphone Monitoring</Label>
                <Select
                  id="monitoring-mode"
                  value={monitoringMode}
                  onChange={(e) => setMonitoringMode(e.target.value as MonitoringMode)}
                >
                  <option value="DISABLED">Disabled</option>
                  <option value="CAMERA_REQUIRED">Camera required</option>
                  <option value="CAMERA_AND_MICROPHONE_REQUIRED">
                    Camera and microphone required
                  </option>
                </Select>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label>Require Fullscreen</Label>
                  <Switch checked={requireFullscreen} onCheckedChange={setRequireFullscreen} />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Terminate Attempt on Tab/App Exit</Label>
                  <Switch checked={terminateOnExit} onCheckedChange={setTerminateOnExit} />
                </div>
                <div className="space-y-1.5">
                  <Label>Integrity Review Band Margin (+/- % around threshold)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    value={reviewBandMarginPercent}
                    onChange={(e) =>
                      setReviewBandMarginPercent(Math.min(50, Math.max(0, Number(e.target.value) || 0)))
                    }
                  />
                </div>
              </div>
              <div className="flex justify-between pt-2">
                <Button variant="outline" onClick={() => setWizardStep(3)}>
                  Back
                </Button>
                <Button
                  disabled={createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                >
                  {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save as Draft
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Preview Combinations & Publish Dialog */}
      <Dialog open={Boolean(previewBatch)} onOpenChange={(open) => !open && setPreviewBatch(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Combination Preview: {previewBatch?.title}</DialogTitle>
            <DialogDescription>
              Review the generated subject-combination versions and question bank validation before
              freezing and publishing.
            </DialogDescription>
          </DialogHeader>

          {previewMutation.isPending ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : previewData ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Total eligible students matched:{" "}
                <span className="font-semibold text-foreground">
                  {previewData.totalEligibleStudents}
                </span>
              </p>

              {previewData.combinations.length === 0 ? (
                <Alert variant="warning">
                  No active students have registered subject combinations matching this batch yet.
                </Alert>
              ) : (
                <div className="space-y-2.5">
                  {previewData.combinations.map((combo) => (
                    <div
                      key={combo.combinationKey}
                      className="rounded-xl border border-border p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm">{combo.combinationLabel}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">{combo.studentCount} student(s)</Badge>
                          <Badge variant={combo.isValid ? "success" : "destructive"}>
                            {combo.isValid ? (
                              <span className="flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Valid
                              </span>
                            ) : (
                              <span className="flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3" /> Issues
                              </span>
                            )}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {combo.totalQuestions} questions · {combo.totalMarks} total marks
                      </p>
                      {combo.validationIssues.length > 0 && (
                        <ul className="text-xs text-destructive list-disc pl-4">
                          {combo.validationIssues.map((issue, idx) => (
                            <li key={idx}>{issue}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setPreviewBatch(null)}>
                  Close
                </Button>
                <Button
                  disabled={
                    publishMutation.isPending ||
                    previewData.combinations.length === 0 ||
                    previewData.combinations.some((c) => !c.isValid)
                  }
                  onClick={() => previewBatch && publishMutation.mutate(previewBatch.id)}
                >
                  {publishMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Freeze &amp; Publish Batch
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
