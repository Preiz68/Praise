"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Building2, Check, Loader2, Save, Send } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils/cn";
import type { StudentAcademicProfileDTO } from "@/modules/study-notes/types";

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
  subjects: Array<{ id: string; title: string; subjectCode: string | null }>;
}

export function SubjectCombinationCard() {
  const queryClient = useQueryClient();
  const [draftIds, setDraftIds] = useState<string[] | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  // Department / Restricted Change Request Dialog
  const [requestOpen, setRequestOpen] = useState(false);
  const [reqDeptId, setReqDeptId] = useState("");
  const [reqSubjectIds, setReqSubjectIds] = useState<string[]>([]);
  const [reqReason, setReqReason] = useState("");

  const academicQuery = useQuery({
    queryKey: ["students", "me", "academic-profile"],
    queryFn: () =>
      apiFetch<{ academicProfile: StudentAcademicProfileDTO }>("/api/students/me/academic-profile"),
  });

  const deptsQuery = useQuery({
    queryKey: ["departments", "list"],
    enabled: requestOpen,
    queryFn: () => apiFetch<{ departments: DepartmentOption[] }>("/api/departments"),
  });

  const academic = academicQuery.data?.academicProfile;
  const available = academic?.availableDepartmentSubjects ?? [];
  const selectedIds = draftIds ?? academic?.selectedSubjectIds ?? [];
  const canEditSubjectsDirectly = academic?.policy?.allowStudentSubjectChanges ?? true;

  const saveSubjectsMutation = useMutation({
    mutationFn: (subjectIds: string[]) =>
      apiFetch<{ academicProfile: StudentAcademicProfileDTO }>("/api/students/me/subjects", {
        method: "PUT",
        body: JSON.stringify({ subjectIds }),
      }),
    onSuccess: () => {
      setDraftIds(null);
      queryClient.invalidateQueries({ queryKey: ["students", "me", "academic-profile"] });
      queryClient.invalidateQueries({ queryKey: ["profile", "subjects"] });
      queryClient.invalidateQueries({ queryKey: ["student"] });
      setFeedback({
        type: "success",
        text: "Selected subjects updated. Your historical assessment records remain preserved.",
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Could not update subject selection.",
      });
    },
  });

  const changeRequestMutation = useMutation({
    mutationFn: (payload: {
      requestType: "DEPARTMENT_CHANGE" | "SUBJECT_CHANGE";
      requestedDepartmentId: string;
      requestedSubjectIds: string[];
      reason: string;
    }) =>
      apiFetch("/api/students/me/change-requests", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setRequestOpen(false);
      setReqReason("");
      queryClient.invalidateQueries({ queryKey: ["students", "me", "academic-profile"] });
      setFeedback({
        type: "success",
        text: "Change request submitted for administrator review.",
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to submit request.",
      });
    },
  });

  function toggleSubject(id: string) {
    if (!canEditSubjectsDirectly) return;
    setFeedback(null);
    setDraftIds((prev) => {
      const base = prev ?? academic?.selectedSubjectIds ?? [];
      return base.includes(id) ? base.filter((item) => item !== id) : [...base, id];
    });
  }

  function openRequestModal() {
    setReqDeptId(academic?.department?.id ?? "");
    setReqSubjectIds(academic?.selectedSubjectIds ?? []);
    setReqReason("");
    setRequestOpen(true);
  }

  const reqDepts = deptsQuery.data?.departments ?? [];
  const activeReqDept = reqDepts.find((d) => d.id === reqDeptId) ?? reqDepts[0];
  const pendingReq = academic?.changeRequests?.find((r) => r.status === "PENDING");

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            Department &amp; Selected Subjects
          </CardTitle>
          {academic?.department && (
            <Badge variant="default" className="gap-1">
              <Building2 className="h-3 w-3" />
              {academic.department.name}
            </Badge>
          )}
        </div>
        <CardDescription>
          Your selected subjects control what appears in your Study section, Practice, Assessments,
          and Quiz Batches. Department changes require administrator approval.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

        {pendingReq && (
          <Alert variant="warning">
            <strong>Pending Approval:</strong> Your{" "}
            {pendingReq.requestType === "DEPARTMENT_CHANGE"
              ? `request to move to ${pendingReq.requestedDepartment?.name ?? "another department"}`
              : "subject change request"}{" "}
            is awaiting administrator review.
          </Alert>
        )}

        {academicQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : available.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No published subjects found for your department.
          </p>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              {available.map((subj) => {
                const active = selectedIds.includes(subj.id);
                return (
                  <button
                    key={subj.id}
                    type="button"
                    disabled={!canEditSubjectsDirectly}
                    onClick={() => toggleSubject(subj.id)}
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors",
                      canEditSubjectsDirectly ? "cursor-pointer" : "cursor-default",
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {canEditSubjectsDirectly ? (
                <Button
                  type="button"
                  disabled={selectedIds.length === 0 || saveSubjectsMutation.isPending}
                  onClick={() => saveSubjectsMutation.mutate(selectedIds)}
                >
                  {saveSubjectsMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Selected Subjects
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Subject updates require administrator approval under current policy.
                </p>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(pendingReq)}
                onClick={openRequestModal}
              >
                Request Department Change
              </Button>
            </div>
          </>
        )}
      </CardContent>

      <Dialog open={requestOpen} onOpenChange={setRequestOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Academic Department or Subject Change</DialogTitle>
            <DialogDescription>
              Department changes are reviewed by an administrator. Existing assessment history and
              scores are always preserved.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Requested Department</Label>
              <Select
                value={reqDeptId}
                onChange={(e) => {
                  const nextDept = e.target.value;
                  setReqDeptId(nextDept);
                  const found = reqDepts.find((d) => d.id === nextDept);
                  if (found) {
                    const allowed = new Set(found.subjects.map((s) => s.id));
                    setReqSubjectIds((prev) => prev.filter((id) => allowed.has(id)));
                  }
                }}
              >
                {reqDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </Select>
            </div>

            {activeReqDept && (
              <div className="space-y-1.5">
                <Label>Subjects in {activeReqDept.name}</Label>
                <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
                  {activeReqDept.subjects.map((s) => {
                    const checked = reqSubjectIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setReqSubjectIds((prev) =>
                            prev.includes(s.id) ? prev.filter((i) => i !== s.id) : [...prev, s.id]
                          )
                        }
                        className={cn(
                          "flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs cursor-pointer",
                          checked
                            ? "border-primary bg-accent font-medium text-foreground"
                            : "border-border bg-card text-muted-foreground"
                        )}
                      >
                        <span className="truncate">{s.title}</span>
                        {checked && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="change-reason">Reason for Request</Label>
              <Textarea
                id="change-reason"
                rows={3}
                placeholder="Briefly explain why you need to switch department or subjects..."
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRequestOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={
                  !activeReqDept ||
                  reqSubjectIds.length === 0 ||
                  reqReason.trim().length < 3 ||
                  changeRequestMutation.isPending
                }
                onClick={() =>
                  changeRequestMutation.mutate({
                    requestType:
                      activeReqDept?.id !== academic?.department?.id
                        ? "DEPARTMENT_CHANGE"
                        : "SUBJECT_CHANGE",
                    requestedDepartmentId: activeReqDept!.id,
                    requestedSubjectIds: reqSubjectIds,
                    reason: reqReason.trim(),
                  })
                }
              >
                {changeRequestMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Submit Request
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
