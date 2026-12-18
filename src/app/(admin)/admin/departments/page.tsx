"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  BookOpen,
  Check,
  CheckCircle2,
  XCircle,
  Users,
  Sparkles,
  Settings2,
  Loader2,
  ArrowRight,
  Inbox,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils/cn";
import type { AcademicSubjectPolicyDTO } from "@/modules/study-notes/types";

interface AdminDepartmentItem {
  id: string;
  code: string;
  name: string;
  slug: string;
  description: string;
  displayOrder: number;
  isActive: boolean;
  studentsCount: number;
  subjects: Array<{
    id: string;
    title: string;
    subjectCode: string | null;
    isPublished: boolean;
    isCommon: boolean;
    selectedStudentsCount: number;
  }>;
}

interface AdminSubjectMatrixItem {
  id: string;
  title: string;
  slug: string;
  subjectCode: string | null;
  description: string;
  displayOrder: number;
  isPublished: boolean;
  isArchived: boolean;
  topicsCount: number;
  notesCount: number;
  selectedStudentsCount: number;
  departmentIds: string[];
  isCommon: boolean;
}

interface AdminDepartmentsOverview {
  departments: AdminDepartmentItem[];
  subjects: AdminSubjectMatrixItem[];
  policy: AcademicSubjectPolicyDTO;
  pendingRequestsCount: number;
}

interface AdminChangeRequestRow {
  id: string;
  requestType: "DEPARTMENT_CHANGE" | "SUBJECT_CHANGE";
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason: string;
  reviewNotes: string | null;
  createdAt: string;
  student: {
    id: string;
    name: string;
    email: string;
    currentDepartment: { id: string; name: string; code: string } | null;
  };
  requestedDepartment: { id: string; name: string; code: string } | null;
  requestedSubjects: Array<{ id: string; title: string; subjectCode: string | null }>;
}

export default function AdminDepartmentsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"matrix" | "requests" | "policy">("matrix");
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );
  const [savingSubjectId, setSavingSubjectId] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["admin", "departments"],
    queryFn: () => apiFetch<AdminDepartmentsOverview>("/api/admin/departments"),
  });

  const requestsQuery = useQuery({
    queryKey: ["admin", "academic-change-requests"],
    enabled: tab === "requests",
    queryFn: () =>
      apiFetch<{ requests: AdminChangeRequestRow[] }>("/api/admin/departments/change-requests"),
  });

  const assignSubjectDeptsMutation = useMutation({
    mutationFn: (params: { subjectId: string; departmentIds: string[]; isCommon: boolean }) =>
      apiFetch(`/api/admin/departments/subjects/${params.subjectId}/assignments`, {
        method: "POST",
        body: JSON.stringify({
          departmentIds: params.departmentIds,
          isCommon: params.isCommon,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "departments"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });

  const toggleDeptActiveMutation = useMutation({
    mutationFn: (params: { id: string; isActive: boolean }) =>
      apiFetch(`/api/admin/departments/${params.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: params.isActive }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "departments"] });
      setFeedback({ type: "success", text: "Department status updated." });
    },
  });

  const policyMutation = useMutation({
    mutationFn: (payload: AcademicSubjectPolicyDTO) =>
      apiFetch("/api/admin/departments/policy/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "departments"] });
      setFeedback({ type: "success", text: "Subject selection policy updated." });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to save policy.",
      });
    },
  });

  const resolveRequestMutation = useMutation({
    mutationFn: (params: { requestId: string; decision: "APPROVED" | "REJECTED"; reviewNotes?: string }) =>
      apiFetch(`/api/admin/departments/change-requests/${params.requestId}/resolve`, {
        method: "POST",
        body: JSON.stringify({
          decision: params.decision,
          reviewNotes: params.reviewNotes,
        }),
      }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "academic-change-requests"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "departments"] });
      setFeedback({
        type: "success",
        text:
          vars.decision === "APPROVED"
            ? "Change request approved and student academic profile updated."
            : "Change request declined.",
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to resolve request.",
      });
    },
  });

  const data = overviewQuery.data;
  const departments = data?.departments ?? [];
  const activeDepartments = departments.filter((d) => d.isActive);
  const subjects = (data?.subjects ?? []).filter((s) => !s.isArchived);

  const [policyDraft, setPolicyDraft] = useState<AcademicSubjectPolicyDTO | null>(null);
  const effectivePolicy = policyDraft ??
    data?.policy ?? {
      allowStudentSubjectChanges: true,
      minSubjects: 1,
      maxSubjects: 12,
    };

  async function handleToggleSubjectDepartment(subject: AdminSubjectMatrixItem, deptId: string) {
    setFeedback(null);
    setSavingSubjectId(subject.id);
    try {
      const hasDept = subject.departmentIds.includes(deptId);
      const nextDeptIds = hasDept
        ? subject.departmentIds.filter((id) => id !== deptId)
        : [...subject.departmentIds, deptId];
      const nextIsCommon =
        activeDepartments.length > 0 &&
        activeDepartments.every((d) => nextDeptIds.includes(d.id));

      await assignSubjectDeptsMutation.mutateAsync({
        subjectId: subject.id,
        departmentIds: nextDeptIds,
        isCommon: nextIsCommon,
      });
    } catch (err) {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to update subject assignment.",
      });
    } finally {
      setSavingSubjectId(null);
    }
  }

  async function handleToggleCommonSubject(subject: AdminSubjectMatrixItem) {
    setFeedback(null);
    setSavingSubjectId(subject.id);
    try {
      const allActiveIds = activeDepartments.map((d) => d.id);
      const nextIds = subject.isCommon ? [] : allActiveIds;
      await assignSubjectDeptsMutation.mutateAsync({
        subjectId: subject.id,
        departmentIds: nextIds,
        isCommon: !subject.isCommon,
      });
    } catch (err) {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to update common subject status.",
      });
    } finally {
      setSavingSubjectId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Academic Structure
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Departments &amp; Subject Access
          </h1>
          <p className="text-sm text-muted-foreground">
            Configure Science, Art, and Commercial departments, assign common or specialized subjects,
            and manage student enrollment policies.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum/subjects">
              <BookOpen className="h-4 w-4" />
              Subject Management
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      {/* Department Summary Cards */}
      {overviewQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {departments.map((dept) => (
            <Card key={dept.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                      <Building2 className="h-4 w-4" />
                    </div>
                    <CardTitle className="truncate text-base">{dept.name}</CardTitle>
                  </div>
                  <Badge variant={dept.isActive ? "success" : "secondary"}>
                    {dept.code}
                  </Badge>
                </div>
                <CardDescription className="line-clamp-2 text-xs">
                  {dept.description}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-2 pt-2 text-xs">
                <div className="flex items-center gap-3 tabular-nums text-muted-foreground">
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <Users className="h-3.5 w-3.5 text-primary" />
                    {dept.studentsCount} students
                  </span>
                  <span>·</span>
                  <span>{dept.subjects.length} subjects</span>
                </div>
                <Switch
                  checked={dept.isActive}
                  aria-label={`Toggle ${dept.name} active`}
                  onCheckedChange={(checked) =>
                    toggleDeptActiveMutation.mutate({ id: dept.id, isActive: checked })
                  }
                />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="matrix" className="gap-1.5">
            <BookOpen className="h-3.5 w-3.5" />
            Department-Subject Mapping
          </TabsTrigger>
          <TabsTrigger value="requests" className="gap-1.5">
            <Inbox className="h-3.5 w-3.5" />
            Change Requests
            {(data?.pendingRequestsCount ?? 0) > 0 && (
              <Badge variant="warning" className="ml-1 px-1.5 py-0 text-[10px]">
                {data?.pendingRequestsCount}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="policy" className="gap-1.5">
            <Settings2 className="h-3.5 w-3.5" />
            Selection Policy
          </TabsTrigger>
        </TabsList>

        <TabsContent value="matrix">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Subject Assignment Matrix</CardTitle>
              <CardDescription>
                Assign each subject to one or more departments. Common subjects (such as English
                Language and Mathematics) are available across all departments.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {overviewQuery.isLoading ? (
                <div className="space-y-2.5">
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                </div>
              ) : subjects.length === 0 ? (
                <EmptyState
                  icon={<BookOpen className="h-5 w-5" />}
                  title="No active subjects found"
                  description="Create subjects in Subject Management to assign them to departments."
                  action={
                    <Button asChild size="sm">
                      <Link href="/admin/curriculum/subjects">Open Subject Management</Link>
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {subjects.map((subj) => {
                    const busy = savingSubjectId === subj.id;
                    return (
                      <div
                        key={subj.id}
                        className="flex flex-col gap-3 rounded-xl border border-border/85 bg-background/45 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-foreground">{subj.title}</p>
                            {subj.subjectCode && (
                              <Badge variant="outline" className="text-[11px]">
                                {subj.subjectCode}
                              </Badge>
                            )}
                            {subj.isCommon && (
                              <Badge variant="default" className="gap-1 text-[11px]">
                                <Sparkles className="h-3 w-3" />
                                Common Subject
                              </Badge>
                            )}
                            {!subj.isPublished && (
                              <Badge variant="warning" className="text-[11px]">
                                Unpublished
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {subj.selectedStudentsCount} enrolled student(s) · {subj.topicsCount} topics ·{" "}
                            {subj.notesCount} study notes
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {departments.map((dept) => {
                            const assigned = subj.departmentIds.includes(dept.id);
                            return (
                              <button
                                key={dept.id}
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleSubjectDepartment(subj, dept.id)}
                                className={cn(
                                  "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                                  assigned
                                    ? "border-primary bg-accent text-accent-foreground"
                                    : "border-border bg-card text-muted-foreground hover:bg-secondary/60",
                                  busy && "opacity-60 cursor-not-allowed"
                                )}
                              >
                                <span
                                  className={cn(
                                    "flex h-4 w-4 items-center justify-center rounded border",
                                    assigned
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-slate-300"
                                  )}
                                >
                                  {assigned && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                </span>
                                {dept.name}
                              </button>
                            );
                          })}

                          <Button
                            size="sm"
                            variant={subj.isCommon ? "secondary" : "outline"}
                            disabled={busy}
                            onClick={() => void handleToggleCommonSubject(subj)}
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : subj.isCommon ? (
                              "Clear All"
                            ) : (
                              "All Depts"
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="requests">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Student Department &amp; Subject Change Requests</CardTitle>
              <CardDescription>
                Approving a request updates the student&apos;s active department and subjects while
                preserving all historical assessment records.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {requestsQuery.isLoading ? (
                <Skeleton className="h-24 w-full rounded-xl" />
              ) : (requestsQuery.data?.requests ?? []).length === 0 ? (
                <EmptyState
                  icon={<Inbox className="h-5 w-5" />}
                  title="No academic change requests"
                  description="Student requests to change department or restricted subjects will appear here."
                />
              ) : (
                (requestsQuery.data?.requests ?? []).map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-border bg-background/50 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-foreground">{req.student.name}</p>
                        <p className="text-xs text-muted-foreground">{req.student.email}</p>
                      </div>
                      <Badge
                        variant={
                          req.status === "PENDING"
                            ? "warning"
                            : req.status === "APPROVED"
                              ? "success"
                              : "destructive"
                        }
                      >
                        {req.status}
                      </Badge>
                    </div>

                    <div className="text-xs space-y-1 text-muted-foreground">
                      <p>
                        <strong className="text-foreground">Type:</strong>{" "}
                        {req.requestType === "DEPARTMENT_CHANGE"
                          ? "Department Change"
                          : "Subject Selection Change"}
                      </p>
                      <p>
                        <strong className="text-foreground">Department:</strong>{" "}
                        {req.student.currentDepartment?.name ?? "None"} →{" "}
                        {req.requestedDepartment?.name ?? "Current"}
                      </p>
                      <p>
                        <strong className="text-foreground">Requested Subjects:</strong>{" "}
                        {req.requestedSubjects.map((s) => s.title).join(", ") || "None"}
                      </p>
                      <p>
                        <strong className="text-foreground">Reason:</strong> {req.reason}
                      </p>
                    </div>

                    {req.status === "PENDING" && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          size="sm"
                          disabled={resolveRequestMutation.isPending}
                          onClick={() =>
                            resolveRequestMutation.mutate({
                              requestId: req.id,
                              decision: "APPROVED",
                            })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve Change
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={resolveRequestMutation.isPending}
                          onClick={() =>
                            resolveRequestMutation.mutate({
                              requestId: req.id,
                              decision: "REJECTED",
                            })
                          }
                        >
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                          Decline
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="policy">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Subject Selection Policy</CardTitle>
              <CardDescription>
                Control how students manage their subject selections after completing registration or
                onboarding. Department changes always require administrator approval.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 max-w-xl">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-3.5">
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold">
                    Allow students to adjust subjects within their department
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    When disabled, students must submit an approval request to add or remove subjects.
                  </p>
                </div>
                <Switch
                  checked={effectivePolicy.allowStudentSubjectChanges}
                  onCheckedChange={(checked) =>
                    setPolicyDraft({ ...effectivePolicy, allowStudentSubjectChanges: checked })
                  }
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="min-subjects">Minimum Selected Subjects</Label>
                  <Input
                    id="min-subjects"
                    type="number"
                    min={1}
                    max={12}
                    value={effectivePolicy.minSubjects}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        minSubjects: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="max-subjects">Maximum Selected Subjects</Label>
                  <Input
                    id="max-subjects"
                    type="number"
                    min={1}
                    max={20}
                    value={effectivePolicy.maxSubjects}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        maxSubjects: Math.max(1, Number(e.target.value) || 12),
                      })
                    }
                  />
                </div>
              </div>

              <Button
                disabled={policyMutation.isPending}
                onClick={() => policyMutation.mutate(effectivePolicy)}
              >
                {policyMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Selection Policy
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
