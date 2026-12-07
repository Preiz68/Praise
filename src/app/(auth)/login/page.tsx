"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { Eye, EyeOff, Loader2, LogIn, ShieldCheck } from "lucide-react";
import { loginSchema } from "@/lib/validation/schemas";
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

type LoginValues = z.infer<typeof loginSchema>;

function LoginForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const errorParam = searchParams.get("error");
  const registeredParam = searchParams.get("registered");
  const nextPath = searchParams.get("next");

  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(
    errorParam === "account_inactive"
      ? "Your account has been deactivated by an administrator."
      : errorParam === "session_expired"
        ? "Your session expired. Please sign in again."
        : null
  );
  const [infoBanner] = useState<string | null>(
    registeredParam === "1"
      ? "Your account was created! Please sign in below to continue."
      : null
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(values: LoginValues) {
    setServerError(null);
    try {
      const auth = getFirebaseClientAuth();
      const credential = await signInWithEmailAndPassword(
        auth,
        values.email.toLowerCase(),
        values.password
      );
      const idToken = await credential.user.getIdToken(true);

      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await signOut(auth).catch(() => {});
        setServerError(data.error ?? "Unable to establish session.");
        return;
      }

      queryClient.clear();
      const defaultTarget = data.role === "admin" ? "/admin" : "/dashboard";
      router.replace(sanitizeRedirectPath(nextPath, defaultTarget));
      router.refresh();
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found" ||
        code === "auth/invalid-email"
      ) {
        setServerError("Invalid email address or password.");
      } else if (code === "auth/user-disabled") {
        setServerError("Your account has been deactivated by an administrator.");
      } else if (code === "auth/too-many-requests") {
        setServerError("Too many failed sign-in attempts. Please wait a moment and try again.");
      } else if (code === "auth/network-request-failed") {
        setServerError("Network connection error while contacting authentication servers. Please retry.");
      } else {
        setServerError("Unable to sign in right now. Please check your credentials and retry.");
      }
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
          <CardTitle className="text-xl">Sign in to your account</CardTitle>
          <CardDescription>Access your learning dashboard and structured assessments.</CardDescription>
        </CardHeader>
        <CardContent>
          {infoBanner && !serverError && (
            <Alert className="mb-4 border-emerald-200 bg-emerald-50 text-emerald-900">
              {infoBanner}
            </Alert>
          )}
          {serverError && (
            <Alert variant="destructive" className="mb-4">
              {serverError}
            </Alert>
          )}
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="student@example.com"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "login-email-error" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="login-email-error" className="text-xs font-medium text-destructive">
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
                  autoComplete="current-password"
                  className="pr-10"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? "login-password-error" : undefined}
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
              {errors.password && (
                <p id="login-password-error" className="text-xs font-medium text-destructive">
                  {errors.password.message}
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              {isSubmitting ? "Signing in..." : "Sign In"}
            </Button>
          </form>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            New student?{" "}
            <Link
              href={nextPath ? `/register?next=${encodeURIComponent(nextPath)}` : "/register"}
              className="font-semibold text-primary hover:underline"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>

      <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" />
        Protected by server-authoritative session verification
      </p>
    </FadeSlideIn>
  );
}

export default function LoginPage() {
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
            <Skeleton className="h-[340px] w-full rounded-2xl" />
          </div>
        }
      >
        <LoginForm />
      </React.Suspense>
    </div>
  );
}
