import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  Unlock,
  ShieldCheck,
  BarChart3,
  BookOpen,
  Sparkles,
  Check,
} from "lucide-react";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let redirectDestination: string | null = null;
  try {
    const auth = await getCurrentSessionProfile();
    if (auth?.profile.is_active) {
      redirectDestination = auth.profile.role === "admin" ? "/admin" : "/dashboard";
    }
  } catch {
    // Allow public landing render if Firebase env is not yet configured
  }

  if (redirectDestination) {
    redirect(redirectDestination);
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Subtle Ambient Top Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_75%_55%_at_50%_-10%,rgba(26,86,219,0.09),transparent)]"
      />

      <header className="sticky top-0 z-40 border-b border-border/80 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-[0_2px_8px_rgb(26_86_219/0.3)] transition-transform group-hover:scale-[1.03]">
              M
            </div>
            <div>
              <span className="text-base font-semibold tracking-[-0.02em] text-foreground">
                MasteryGate
              </span>
              <span className="hidden sm:inline-block ml-2.5 border-l border-border pl-2.5 text-xs font-medium text-muted-foreground">
                Accountability Learning Platform
              </span>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild>
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/register">Student Sign Up</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-20">
        {/* Asymmetric Hero */}
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Server-Authoritative Mastery Verification
            </div>

            <h1 className="text-4xl font-bold tracking-[-0.03em] text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.1]">
              Structured learning built on{" "}
              <span className="text-primary">verified topic mastery</span>.
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Progress through ordered subjects and topics by earning at least{" "}
              <strong className="font-semibold text-foreground">90% on your latest completed assessment</strong>.
              Every response is verified server-side, answer keys remain strictly protected, and
              earned topic unlocks stay permanent.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button size="lg" asChild>
                <Link href="/register">
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link href="/login">Sign in to Dashboard</Link>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Zero answer-key exposure
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                KaTeX math &amp; numerical grading
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Isolated practice sandbox
              </span>
            </div>
          </div>

          {/* Product Preview Card: MasteryGate Progression Rail */}
          <div className="lg:col-span-5">
            <Card className="overflow-hidden border-border/90 shadow-[var(--shadow-elevated)]">
              <div className="flex items-center justify-between border-b border-border/80 bg-secondary/45 px-5 py-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Live Mastery Gate
                  </p>
                  <p className="text-sm font-semibold text-foreground">Linear Algebra · Track 1</p>
                </div>
                <Badge variant="default" className="tabular-nums">
                  90% Threshold
                </Badge>
              </div>
              <CardContent className="space-y-4 pt-5">
                {/* Step 1: Mastered */}
                <div className="flex items-start gap-3.5">
                  <div className="flex flex-col items-center">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-4 ring-emerald-50">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div className="my-1 h-7 w-0.5 bg-emerald-200" />
                  </div>
                  <div className="flex-1 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">1. Vector Spaces</p>
                      <Badge variant="success" className="tabular-nums">
                        95% Latest
                      </Badge>
                    </div>
                    <div className="mt-2">
                      <Progress
                        value={95}
                        thresholdMarker={90}
                        indicatorClassName="bg-emerald-600"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] font-medium text-emerald-800">
                      Mastered · Permanently unlocked Topic 2
                    </p>
                  </div>
                </div>

                {/* Step 2: Unlocked & Active */}
                <div className="flex items-start gap-3.5">
                  <div className="flex flex-col items-center">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-primary ring-4 ring-primary/10">
                      <Unlock className="h-4 w-4" />
                    </div>
                    <div className="my-1 h-7 w-0.5 bg-border" />
                  </div>
                  <div className="flex-1 rounded-xl border border-primary/25 bg-card p-3 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">2. Matrix Transforms</p>
                      <Badge variant="warning" className="tabular-nums">
                        82% Latest
                      </Badge>
                    </div>
                    <div className="mt-2">
                      <Progress value={82} thresholdMarker={90} indicatorClassName="bg-amber-500" />
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Unlocked permanently · Score ≥ 90% to open Topic 3
                    </p>
                  </div>
                </div>

                {/* Step 3: Locked */}
                <div className="flex items-start gap-3.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                    <Lock className="h-4 w-4" />
                  </div>
                  <div className="flex-1 rounded-xl border border-dashed border-border bg-secondary/35 p-3 opacity-80">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-muted-foreground">3. Eigenvalues</p>
                      <Badge variant="outline">Locked</Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Requires ≥ 90% on Topic 2 latest completed attempt
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Core Pillars */}
        <section className="mt-20 space-y-6">
          <div className="max-w-2xl">
            <h2 className="text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
              Built for honest academic accountability
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Every rule is enforced server-side so progression reflects genuine, repeatable mastery.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="hover:shadow-[var(--shadow-elevated)]">
              <CardHeader>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-primary">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">90% Latest Mastery</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Qualification depends strictly on your latest completed attempt, keeping
                accountability honest across retakes.
              </CardContent>
            </Card>

            <Card className="hover:shadow-[var(--shadow-elevated)]">
              <CardHeader>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Unlock className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">Permanent Unlocks</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Once a topic is unlocked through mastery, access stays permanently available even if
                later retake scores dip.
              </CardContent>
            </Card>

            <Card className="hover:shadow-[var(--shadow-elevated)]">
              <CardHeader>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">Real-Time Analytics</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Track daily, weekly, and monthly score trends, active study time, and topic-level
                progression.
              </CardContent>
            </Card>

            <Card className="hover:shadow-[var(--shadow-elevated)]">
              <CardHeader>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                  <Sparkles className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">Isolated Practice</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">
                Practice randomized questions freely in an independent module without risking
                structured mastery status.
              </CardContent>
            </Card>
          </div>
        </section>
      </main>

      <footer className="mt-16 border-t border-border/80 bg-card/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-muted-foreground sm:px-6">
          <div className="flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5 text-primary" />
            <span className="font-medium text-foreground">MasteryGate</span>
            <span>· Student Accountability &amp; Learning Platform</span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/login" className="hover:text-foreground transition-colors">
              Sign in
            </Link>
            <Link href="/register" className="hover:text-foreground transition-colors">
              Create account
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
