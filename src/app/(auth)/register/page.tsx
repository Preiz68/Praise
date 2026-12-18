"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { registerSchema } from "@/lib/validation/schemas";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { FadeSlideIn } from "@/components/motion/MotionPrimitives";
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

function RegisterForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [selectedDeptId, setSelectedDeptId] = useState<string>("");
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const deptsQuery = useQuery({
    queryKey: ["public", "departments"],
    queryFn: () =>
      apiFetch<{
        departments: DepartmentOption[];
        allPublishedSubjects: DeptSubjectOption[];
      }>("/api/departments"),
    staleTime: 300_000,
  });

  const departments = deptsQuery.data?.departments ?? [];
  const activeDept = departments.find((d) => d.id === selectedDeptId) ?? null;
  const availableSubjects = activeDept?.subjects ?? [];

  function handleNextFromStep1(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    const parsed = registerSchema.safeParse({ fullName, email, password });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setStep(2);
  }

  function handleChooseDepartment(deptId: string) {
    setServerError(null);
    setSelectedDeptId(deptId);
    const dept = departments.find((d) => d.id === deptId);
    if (dept) {
      const allowed = new Set(dept.subjects.map((s) => s.id));
      const kept = selectedSubjectIds.filter((id) => allowed.has(id));
      // Pre-select common subjects (like English / Mathematics) if nothing kept yet
      if (kept.length === 0) {
        const commonIds = dept.subjects.filter((s) => s.isCommon).map((s) => s.id);
        setSelectedSubjectIds(commonIds);
      } else {
        setSelectedSubjectIds(kept);
      }
    }
  }

  function toggleSubject(subjectId: string) {
    setServerError(null);
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  }

  async function handleConfirmRegistration() {
    if (!activeDept || selectedSubjectIds.length === 0) return;
    setServerError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerError(data.message ?? data.error ?? "Registration failed.");
        setSubmitting(false);
        return;
      }

      const setupRes = await fetch("/api/students/me/academic-profile", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: activeDept.id,
          subjectIds: selectedSubjectIds,
        }),
      });

      if (!setupRes.ok) {
        // Account created; direct to one-time onboarding to retry academic setup safely
        queryClient.clear();
        router.replace("/onboarding");
        router.refresh();
        return;
      }

      queryClient.clear();
      router.replace(sanitizeRedirectPath(nextPath, "/dashboard"));
      router.refresh();
    } catch {
      setServerError("Network error while creating your account. Please try again.");
      setSubmitting(false);
    }
  }

  const selectedSubjectObjects = availableSubjects.filter((s) =>
    selectedSubjectIds.includes(s.id)
  );

  return (
    <FadeSlideIn className="w-full max-w-lg space-y-5">
      <div className="flex justify-center">
        <Link href="/" className="inline-flex items-center gap-2.5 group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/icon.svg"
            alt="Praevail"
            className="h-9 w-9 rounded-xl shadow-[0_2px_8px_rgb(12_110_92/0.3)] transition-transform group-hover:scale-[1.03]"
          />
          <span className="text-base font-bold tracking-[-0.02em] text-foreground">Praevail</span>
        </Link>
      </div>

      {/* Step Progress Indicator */}
      <div className="grid grid-cols-4 gap-1.5 px-1" aria-label={`Registration step ${step} of 4`}>
        {[
          { n: 1, label: "Account" },
          { n: 2, label: "Department" },
          { n: 3, label: "Subjects" },
          { n: 4, label: "Review" },
        ].map((item) => {
          const done = step > item.n;
          const current = step === item.n;
          return (
            <div key={item.n} className="space-y-1">
              <div
                className={cn(
                  "h-1.5 rounded-full transition-colors",
                  done || current ? "bg-primary" : "bg-border"
                )}
              />
              <p
                className={cn(
                  "text-[11px] font-medium text-center",
                  current ? "text-primary font-semibold" : "text-muted-foreground"
                )}
              >
                {item.n}. {item.label}
              </p>
            </div>
          );
        })}
      </div>

      <Card className="shadow-[var(--shadow-elevated)]">
        <CardHeader className="space-y-1">
          <CardTitle className="text-xl">
            {step === 1 && "Create student account"}
            {step === 2 && "Select your department"}
            {step === 3 && `Select ${activeDept?.name ?? ""} subjects`}
            {step === 4 && "Review academic profile"}
          </CardTitle>
          <CardDescription>
            {step === 1 && "Enter your personal details to get started."}
            {step === 2 && "Your department determines which subjects are available to you."}
            {step === 3 && "Choose the subjects you offer in your academic programme."}
            {step === 4 && "Confirm your department and selected subjects before creating your account."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {serverError && <Alert variant="destructive">{serverError}</Alert>}

          {/* STEP 1: PERSONAL INFORMATION */}
          {step === 1 && (
            <form onSubmit={handleNextFromStep1} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="fullName">Full Name</Label>
                <Input
                  id="fullName"
                  placeholder="Alex Johnson"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.fullName)}
                />
                {fieldErrors.fullName && (
                  <p className="text-xs font-medium text-destructive">{fieldErrors.fullName}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="alex@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.email)}
                />
                {fieldErrors.email && (
                  <p className="text-xs font-medium text-destructive">{fieldErrors.email}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    className="pr-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.password ? (
                  <p className="text-xs font-medium text-destructive">{fieldErrors.password}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Use at least 8 characters with uppercase, lowercase, and a number.
                  </p>
                )}
              </div>

              <Button type="submit" className="w-full" size="lg">
                Continue to Department
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          )}

          {/* STEP 2: DEPARTMENT SELECTION */}
          {step === 2 && (
            <div className="space-y-4">
              {deptsQuery.isLoading ? (
                <div className="space-y-2.5">
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-20 w-full rounded-xl" />
                </div>
              ) : (
                <div className="space-y-2.5" role="radiogroup" aria-label="Academic department">
                  {departments.map((dept) => {
                    const active = dept.id === selectedDeptId;
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleChooseDepartment(dept.id)}
                        className={cn(
                          "flex w-full items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer",
                          active
                            ? "border-primary bg-accent/80 shadow-[0_0_0_1px_var(--color-primary)]"
                            : "border-border bg-card hover:bg-secondary/50"
                        )}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <Building2
                              className={cn(
                                "h-4 w-4 shrink-0",
                                active ? "text-primary" : "text-muted-foreground"
                              )}
                            />
                            <span className="font-semibold text-foreground">{dept.name}</span>
                            <Badge variant="outline" className="text-[10px]">
                              {dept.subjects.length} subjects
                            </Badge>
                          </div>
                          {dept.description && (
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {dept.description}
                            </p>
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

              <div className="flex items-center justify-between gap-3 pt-1">
                <Button type="button" variant="outline" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  type="button"
                  disabled={!activeDept}
                  onClick={() => setStep(3)}
                >
                  Continue to Subjects
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {/* STEP 3: SUBJECT SELECTION */}
          {step === 3 && activeDept && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Department: <strong className="text-foreground">{activeDept.name}</strong></span>
                <Badge variant="secondary">{selectedSubjectIds.length} selected</Badge>
              </div>

              {availableSubjects.length === 0 ? (
                <Alert variant="warning">
                  No published subjects are currently assigned to {activeDept.name}. Please contact
                  your administrator.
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
                            <Sparkles
                              aria-label="Common subject"
                              className="ml-1 inline h-3 w-3 text-primary"
                            />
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
                <Button type="button" variant="outline" onClick={() => setStep(2)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  type="button"
                  disabled={selectedSubjectIds.length === 0}
                  onClick={() => setStep(4)}
                >
                  Review Selections
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {/* STEP 4: REVIEW & CONFIRMATION */}
          {step === 4 && activeDept && (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-secondary/35 p-4 space-y-3 text-sm">
                <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <div>
                    <p className="text-xs text-muted-foreground">Student</p>
                    <p className="font-semibold text-foreground">{fullName.trim()}</p>
                    <p className="text-xs text-muted-foreground">{email.trim().toLowerCase()}</p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
                    Edit
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <div>
                    <p className="text-xs text-muted-foreground">Selected Department</p>
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                      {activeDept.name} ({activeDept.code})
                    </p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(2)}>
                    Change
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      Selected Subjects ({selectedSubjectObjects.length})
                    </p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setStep(3)}>
                      Change
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSubjectObjects.map((s) => (
                      <Badge key={s.id} variant="default">
                        {s.title}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setStep(3)}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmRegistration()}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )}
                  {submitting ? "Creating Account..." : "Confirm & Create Account"}
                </Button>
              </div>
            </div>
          )}

          <p className="pt-2 text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link
              href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"}
              className="font-semibold text-primary hover:underline"
            >
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>

      <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" />
        90% latest-attempt mastery · Department-verified curriculum
      </p>
    </FadeSlideIn>
  );
}

export default function RegisterPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(12,110,92,0.10),transparent)]"
      />
      <Suspense fallback={<Skeleton className="h-96 w-full max-w-lg rounded-2xl" />}>
        <RegisterForm />
      </Suspense>
    </div>
  );
}
