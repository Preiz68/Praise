"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, Loader2, Save } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils/cn";

interface DepartmentSubjectOption {
  id: string;
  title: string;
  subjectCode: string | null;
  description?: string;
  isCommon?: boolean;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
  slug: string;
  description: string;
  subjects: DepartmentSubjectOption[];
}

interface DepartmentsResponse {
  departments: DepartmentOption[];
  allPublishedSubjects: DepartmentSubjectOption[];
}

interface AcademicProfileResponse {
  academicProfile: {
    studentId: string;
    departmentId: string | null;
    department: { id: string; code: string; name: string; slug: string } | null;
    registeredSubjectIds: string[];
    combinationLabel: string | null;
    isComplete: boolean;
  };
}

/**
 * Shown on the Student Dashboard when an existing user has not yet chosen
 * their academic department (Science, Art, Commercial) and enrolled subjects.
 * Preserves their existing account and all historical assessment records.
 */
export function AcademicProfileBanner() {
  const queryClient = useQueryClient();
  const [selectedDeptId, setSelectedDeptId] = useState<string>("");
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ["students", "me", "academic-profile"],
    queryFn: () => apiFetch<AcademicProfileResponse>("/api/students/me/academic-profile"),
    staleTime: 60_000,
  });

  const deptsQuery = useQuery({
    queryKey: ["departments", "list"],
    queryFn: () => apiFetch<DepartmentsResponse>("/api/departments"),
    enabled: profileQuery.data?.academicProfile?.isComplete === false,
    staleTime: 300_000,
  });

  const saveMutation = useMutation({
    mutationFn: (payload: { departmentId: string; subjectIds: string[] }) =>
      apiFetch<AcademicProfileResponse>("/api/students/me/academic-profile", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["students", "me", "academic-profile"] });
      queryClient.invalidateQueries({ queryKey: ["profile", "subjects"] });
    },
    onError: (err) => {
      setFeedback(err instanceof Error ? err.message : "Could not save academic profile.");
    },
  });

  const academic = profileQuery.data?.academicProfile;
  if (profileQuery.isLoading || !academic || academic.isComplete) {
    return null;
  }

  const departments = deptsQuery.data?.departments ?? [];
  const activeDeptId = selectedDeptId || academic.departmentId || departments[0]?.id || "";
  const activeDept = departments.find((d) => d.id === activeDeptId);
  const availableSubjects =
    activeDept && activeDept.subjects.length > 0
      ? activeDept.subjects
      : (deptsQuery.data?.allPublishedSubjects ?? []);

  const effectiveSubjectIds =
    selectedSubjectIds.length > 0 ? selectedSubjectIds : academic.registeredSubjectIds;

  function handleSelectDept(deptId: string) {
    setFeedback(null);
    setSelectedDeptId(deptId);
    const dept = departments.find((d) => d.id === deptId);
    if (dept && dept.subjects.length > 0) {
      const allowed = new Set(dept.subjects.map((s) => s.id));
      setSelectedSubjectIds((prev) => prev.filter((id) => allowed.has(id)));
    }
  }

  function toggleSubject(subjectId: string) {
    setFeedback(null);
    setSelectedSubjectIds((prev) => {
      const base = prev.length > 0 ? prev : academic?.registeredSubjectIds ?? [];
      return base.includes(subjectId)
        ? base.filter((id) => id !== subjectId)
        : [...base, subjectId];
    });
  }

  return (
    <section
      aria-label="Complete Academic Profile"
      className="rounded-xl border border-primary/25 bg-card p-5 shadow-[var(--shadow-surface)] space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Complete your academic profile
            </h2>
            <Badge variant="default">Required</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Choose your department and enrolled subjects to personalize your Study Hub and quiz
            eligibility. All existing scores and unlocks remain preserved.
          </p>
        </div>
      </div>

      {feedback && <Alert variant="destructive">{feedback}</Alert>}

      <div className="space-y-3">
        <div>
          <p className="mb-2 text-xs font-medium text-foreground">1. Select Department</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {departments.map((dept) => {
              const active = dept.id === activeDeptId;
              return (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => handleSelectDept(dept.id)}
                  className={cn(
                    "rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                    active
                      ? "border-primary bg-accent/70 text-foreground"
                      : "border-border bg-background/50 text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                  )}
                >
                  <p className="text-sm font-semibold text-foreground">{dept.name}</p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                    {dept.subjects.length > 0
                      ? `${dept.subjects.length} subject${dept.subjects.length === 1 ? "" : "s"}`
                      : dept.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {availableSubjects.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-foreground">
              2. Select Subjects ({effectiveSubjectIds.length} selected)
            </p>
            <div className="flex flex-wrap gap-2">
              {availableSubjects.map((subj) => {
                const active = effectiveSubjectIds.includes(subj.id);
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => toggleSubject(subj.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-secondary/70"
                    )}
                  >
                    {active && <Check className="h-3 w-3" />}
                    <span>{subj.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end">
        <Button
          size="sm"
          disabled={!activeDeptId || effectiveSubjectIds.length === 0 || saveMutation.isPending}
          onClick={() =>
            saveMutation.mutate({
              departmentId: activeDeptId,
              subjectIds: effectiveSubjectIds,
            })
          }
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Save Academic Profile
        </Button>
      </div>
    </section>
  );
}
