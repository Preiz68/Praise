"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils/cn";

interface DeptSubjectOption {
  id: string;
  title: string;
  subjectCode: string | null;
  isCommon?: boolean;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
  description: string;
  subjects: DeptSubjectOption[];
}

export function OnboardingWizard({
  studentName,
  initialSubjectIds = [],
  initialDepartmentId = null,
}: {
  studentName: string;
  initialSubjectIds?: string[];
  initialDepartmentId?: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<1 | 2 | 3>(initialDepartmentId ? 2 : 1);
  const [selectedDeptId, setSelectedDeptId] = useState<string>(initialDepartmentId ?? "");
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>(initialSubjectIds);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const deptsQuery = useQuery({
    queryKey: ["public", "departments"],
    queryFn: () =>
      apiFetch<{
        departments: DepartmentOption[];
      }>("/api/departments"),
  });

  const departments = deptsQuery.data?.departments ?? [];
  const activeDept = departments.find((d) => d.id === selectedDeptId) ?? null;
  const availableSubjects = activeDept?.subjects ?? [];

  function handleSelectDepartment(deptId: string) {
    setError(null);
    setSelectedDeptId(deptId);
    const dept = departments.find((d) => d.id === deptId);
    if (dept) {
      const allowed = new Set(dept.subjects.map((s) => s.id));
      const kept = selectedSubjectIds.filter((id) => allowed.has(id));
      if (kept.length > 0) {
        setSelectedSubjectIds(kept);
      } else {
        const common = dept.subjects.filter((s) => s.isCommon).map((s) => s.id);
        setSelectedSubjectIds(common);
      }
    }
  }

  function toggleSubject(subjectId: string) {
    setError(null);
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  }

  async function handleConfirm() {
    if (!activeDept || selectedSubjectIds.length === 0) return;
    setError(null);
    setSaving(true);
    try {
      await apiFetch("/api/students/me/academic-profile", {
        method: "PUT",
        body: JSON.stringify({
          departmentId: activeDept.id,
          subjectIds: selectedSubjectIds,
        }),
      });
      queryClient.clear();
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save academic profile.");
      setSaving(false);
    }
  }

  const chosenSubjects = availableSubjects.filter((s) => selectedSubjectIds.includes(s.id));

  return (
    <div className="mx-auto w-full max-w-lg space-y-5">
      <div className="text-center space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          One-Time Academic Setup
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Welcome back, {studentName}
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure your department and subjects to personalize your Study Notes, Practice, and
          Assessments. All your existing scores, history, and unlocked topics remain intact.
        </p>
      </div>

      {/* 3-Step Indicator */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { n: 1, label: "Department" },
          { n: 2, label: "Subjects" },
          { n: 3, label: "Confirm" },
        ].map((item) => (
          <div key={item.n} className="space-y-1">
            <div
              className={cn(
                "h-1.5 rounded-full",
                step >= item.n ? "bg-primary" : "bg-border"
              )}
            />
            <p
              className={cn(
                "text-center text-[11px] font-medium",
                step === item.n ? "text-primary font-semibold" : "text-muted-foreground"
              )}
            >
              {item.n}. {item.label}
            </p>
          </div>
        ))}
      </div>

      <Card className="shadow-[var(--shadow-elevated)]">
        <CardHeader>
          <CardTitle className="text-lg">
            {step === 1 && "1. Select your department"}
            {step === 2 && `2. Choose your ${activeDept?.name ?? ""} subjects`}
            {step === 3 && "3. Review and confirm"}
          </CardTitle>
          <CardDescription>
            {step === 1 && "Choose Science, Art, or Commercial."}
            {step === 2 && "Select the subjects you currently offer."}
            {step === 3 && "Confirm your academic profile to continue to your dashboard."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && <Alert variant="destructive">{error}</Alert>}

          {step === 1 && (
            <div className="space-y-4">
              {deptsQuery.isLoading ? (
                <div className="space-y-2.5">
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-20 w-full rounded-xl" />
                </div>
              ) : (
                <div className="space-y-2.5" role="radiogroup" aria-label="Select department">
                  {departments.map((dept) => {
                    const active = dept.id === selectedDeptId;
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleSelectDepartment(dept.id)}
                        className={cn(
                          "flex w-full items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer",
                          active
                            ? "border-primary bg-accent/80 shadow-[0_0_0_1px_var(--color-primary)]"
                            : "border-border bg-card hover:bg-secondary/50"
                        )}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Building2
                              className={cn(
                                "h-4 w-4",
                                active ? "text-primary" : "text-muted-foreground"
                              )}
                            />
                            <span className="font-semibold text-foreground">{dept.name}</span>
                            <Badge variant="outline" className="text-[10px]">
                              {dept.subjects.length} subjects
                            </Badge>
                          </div>
                          {dept.description && (
                            <p className="text-xs text-muted-foreground">{dept.description}</p>
                          )}
                        </div>
                        <span
                          className={cn(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-slate-300"
                          )}
                        >
                          {active && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end">
                <Button disabled={!activeDept} onClick={() => setStep(2)}>
                  Continue to Subjects
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 2 && activeDept && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Department: <strong className="text-foreground">{activeDept.name}</strong>
                </span>
                <Badge variant="secondary">{selectedSubjectIds.length} selected</Badge>
              </div>

              {availableSubjects.length === 0 ? (
                <Alert variant="warning">
                  No published subjects are assigned to {activeDept.name} yet.
                </Alert>
              ) : (
                <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {availableSubjects.map((subj) => {
                    const checked = selectedSubjectIds.includes(subj.id);
                    return (
                      <button
                        key={subj.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleSubject(subj.id)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer",
                          checked
                            ? "border-primary bg-accent/80 font-medium text-foreground"
                            : "border-border bg-card text-muted-foreground hover:bg-secondary/50"
                        )}
                      >
                        <span className="min-w-0 truncate">
                          {subj.title}
                          {subj.isCommon && (
                            <Sparkles className="ml-1 inline h-3 w-3 text-primary" />
                          )}
                        </span>
                        <span
                          className={cn(
                            "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-slate-300"
                          )}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <Button variant="outline" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button disabled={selectedSubjectIds.length === 0} onClick={() => setStep(3)}>
                  Review Selections
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 3 && activeDept && (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-secondary/35 p-4 space-y-3 text-sm">
                <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
                  <div>
                    <p className="text-xs text-muted-foreground">Department</p>
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                      {activeDept.name} ({activeDept.code})
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setStep(1)}>
                    Change
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      Selected Subjects ({chosenSubjects.length})
                    </p>
                    <Button variant="ghost" size="sm" onClick={() => setStep(2)}>
                      Change
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {chosenSubjects.map((s) => (
                      <Badge key={s.id} variant="default">
                        {s.title}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <Button variant="outline" disabled={saving} onClick={() => setStep(2)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button disabled={saving} onClick={() => void handleConfirm()}>
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  {saving ? "Saving Setup..." : "Confirm & Open Dashboard"}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" />
        Your historical assessments, rankings, and unlocked topics are preserved
      </p>
    </div>
  );
}
