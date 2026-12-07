"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signInWithCustomToken, signOut } from "firebase/auth";
import { Eye, EyeOff, Loader2, ShieldCheck, UserPlus } from "lucide-react";
import { registerSchema } from "@/lib/validation/schemas";
import { getFirebaseClientAuth } from "@/lib/firebase/client";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { FadeSlideIn } from "@/components/motion/MotionPrimitives";
import type { z } from "zod";

type RegisterValues = z.infer<typeof registerSchema>;

function RegisterForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");

  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
  });

  async function onSubmit(values: RegisterValues) {
    setServerError(null);
    let accountCreated = false;
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerError(data.error ?? "Registration failed.");
        return;
      }

      accountCreated = true;

      if (data.customToken) {
        const auth = getFirebaseClientAuth();
        const cred = await signInWithCustomToken(auth, data.customToken);
        const idToken = await cred.user.getIdToken(true);
        const sessionRes = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        });
        if (!sessionRes.ok) {
          await signOut(auth).catch(() => {});
          router.replace("/login?registered=1");
        } else {
          queryClient.clear();
          router.replace(sanitizeRedirectPath(nextPath, "/dashboard"));
        }
      } else {
        router.replace("/login?registered=1");
      }
      router.refresh();
    } catch {
      if (accountCreated) {
        router.replace("/login?registered=1");
        router.refresh();
        return;
      }
      setServerError("Network error while creating your account. Please try again.");
    }
  }

  return (
    <FadeSlideIn className="w-full max-w-md space-y-5">
        <div className="flex justify-center">
          <Link href="/" className="inline-flex items-center gap-2.5 group">
            <img
              src="/icons/icon.svg"
              alt="MasteryGate"
              className="h-9 w-9 rounded-xl shadow-[0_2px_8px_rgb(12_110_92/0.3)] transition-transform group-hover:scale-[1.03]"
            />
            <span className="text-base font-bold tracking-[-0.02em] text-foreground">
              MasteryGate
            </span>
          </Link>
        </div>

        <Card className="shadow-[var(--shadow-elevated)]">
          <CardHeader className="space-y-1">
            <CardTitle className="text-xl">Create student account</CardTitle>
            <CardDescription>
              Track your topic mastery, active study time, and historical performance.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {serverError && (
              <Alert variant="destructive" className="mb-4">
                {serverError}
              </Alert>
            )}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="fullName">Full Name</Label>
                <Input
                  id="fullName"
                  placeholder="Alex Johnson"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.fullName)}
                  aria-describedby={errors.fullName ? "register-name-error" : undefined}
                  {...register("fullName")}
                />
                {errors.fullName && (
                  <p id="register-name-error" className="text-xs font-medium text-destructive">
                    {errors.fullName.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="alex@example.com"
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? "register-email-error" : undefined}
                  {...register("email")}
                />
                {errors.email && (
                  <p id="register-email-error" className="text-xs font-medium text-destructive">
                    {errors.email.message}
                  </p>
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
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? "register-password-error" : "register-password-hint"}
                    {...register("password")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password ? (
                  <p id="register-password-error" className="text-xs font-medium text-destructive">
                    {errors.password.message}
                  </p>
                ) : (
                  <p id="register-password-hint" className="text-xs text-muted-foreground">
                    Use at least 8 characters for a secure student account.
                  </p>
                )}
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {isSubmitting ? "Creating account..." : "Register Student Account"}
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-muted-foreground">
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
          90% latest-attempt mastery · Permanent topic unlocks
        </p>
      </FadeSlideIn>
  );
}

export default function RegisterPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(12,110,92,0.10),transparent)]"
      />
      <React.Suspense
        fallback={
          <div className="w-full max-w-md space-y-4">
            <Skeleton className="mx-auto h-9 w-36" />
            <Skeleton className="h-[410px] w-full rounded-2xl" />
          </div>
        }
      >
        <RegisterForm />
      </React.Suspense>
    </div>
  );
}
