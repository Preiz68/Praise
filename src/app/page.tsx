import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { WelcomeInstallBanner } from "@/components/pwa/WelcomeInstallBanner";

export const dynamic = "force-dynamic";

const GROWTH_STEPS = [
  {
    num: "01",
    eyebrow: "Verify",
    title: "Clear the 90% Mastery Threshold",
    body: "Complete server-graded assessments with KaTeX math, numerical tolerance checking, and visual prompts. Your latest completed attempt sets your qualification — keeping retakes honest.",
  },
  {
    num: "02",
    eyebrow: "Unlock",
    title: "Keep Every Earned Unlock",
    body: "Once you cross 90%, the next topic unlocks permanently and never re-locks. Distinct mastered topics raise your Academic Status tier across the platform.",
  },
  {
    num: "03",
    eyebrow: "Compete",
    title: "Enter the Academic Arena",
    body: "Challenge peers to 1v1 duels or multi-player lobbies on mutually unlocked topics. Accuracy decides winners, Elo ratings update live, and global leaderboards reward consistency.",
  },
] as const;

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
    <div className="min-h-screen bg-background text-foreground">
      {/* Warm Viridian & Terracotta Ambient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(ellipse_75%_55%_at_50%_-12%,rgba(12,110,92,0.12),transparent),radial-gradient(ellipse_45%_40%_at_85%_10%,rgba(217,95,43,0.08),transparent)]"
      />

      {/* Install App Top Banner (shown only if not installed yet) */}
      <WelcomeInstallBanner />

      {/* Sticky Responsive Header */}
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-3.5">
          <Link href="/" className="flex items-center gap-2.5 group min-w-0">
            <img
              src="/icons/icon.svg"
              alt="Praevail"
              className="h-9 w-9 shrink-0 rounded-xl shadow-[0_2px_10px_rgb(12_110_92/0.25)] transition-transform group-hover:scale-[1.03]"
            />
            <div className="min-w-0">
              <span className="block truncate text-base font-bold tracking-[-0.025em] text-foreground">
                Praevail
              </span>
              <span className="hidden md:block text-[11px] font-medium text-muted-foreground">
                Accountability · Mastery · Arena
              </span>
            </div>
          </Link>

          <nav
            aria-label="Landing sections"
            className="hidden lg:flex items-center gap-7 text-sm font-medium text-muted-foreground"
          >
            <a href="#how-it-works" className="hover:text-foreground transition-colors">
              How It Works
            </a>
            <a href="#arena" className="hover:text-foreground transition-colors">
              Academic Arena
            </a>
            <a href="#platform" className="hover:text-foreground transition-colors">
              Platform
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="px-3 sm:h-10 sm:px-4 sm:text-sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button size="sm" asChild className="px-3.5 sm:h-10 sm:px-4 sm:text-sm">
              <Link href="/register">Start Free</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-14 lg:pt-16">
        {/* Asymmetric Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-primary/20 bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-foreground">
              <span className="h-2 w-2 rounded-full bg-spark" />
              <span>90% Mastery Threshold · Live Academic Arena</span>
            </div>

            <h1 className="text-[2.15rem] font-bold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-5xl lg:text-[3.4rem]">
              Earned mastery.{" "}
              <span className="text-primary">Competitive</span> student accountability.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Advance through structured subjects by scoring at least{" "}
              <strong className="font-semibold text-foreground">
                90% on your latest assessment
              </strong>
              . Every unlock stays permanent, every answer is verified server-side, and unlocked
              topics power head-to-head Elo battles in the Academic Arena.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
              <Button size="lg" asChild className="w-full sm:w-auto">
                <Link href="/register">
                  Create Student Account
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="w-full sm:w-auto">
                <Link href="/login">Sign in to Portal</Link>
              </Button>
            </div>

            {/* Clean Typographic Trust Strip (No Icon Clutter) */}
            <div className="grid grid-cols-3 gap-3 border-t border-border/80 pt-5">
              <div>
                <p className="text-xl font-bold tabular-nums text-foreground sm:text-2xl">90%</p>
                <p className="text-xs text-muted-foreground">Latest-attempt gate</p>
              </div>
              <div>
                <p className="text-xl font-bold tabular-nums text-primary sm:text-2xl">100%</p>
                <p className="text-xs text-muted-foreground">Server-verified grading</p>
              </div>
              <div>
                <p className="text-xl font-bold tabular-nums text-spark sm:text-2xl">Elo</p>
                <p className="text-xs text-muted-foreground">1v1 &amp; lobby battles</p>
              </div>
            </div>
          </div>

          {/* Visual Hero Column: Bespoke Artwork + Live Mastery & Arena Card */}
          <div className="space-y-4 lg:col-span-6">
            <div className="relative overflow-hidden rounded-3xl border border-border/90 bg-card p-3 shadow-[var(--shadow-elevated)] sm:p-4">
              <div className="relative overflow-hidden rounded-2xl bg-[#f8f7f3]">
                <img
                  src="/images/hero-mastery-crest.jpg"
                  alt="Praevail ascending crystalline viridian archway illuminated by terracotta-gold mastery light"
                  className="aspect-[16/10] w-full object-cover"
                />
                <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border border-white/60 bg-card/90 px-3 py-1 text-xs font-semibold text-foreground shadow-xs backdrop-blur-md">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  Permanent Unlock Track
                </div>
                <div className="absolute bottom-3 right-3 rounded-full border border-[#1d3c34] bg-[#0c1d19]/92 px-3 py-1 text-xs font-semibold text-emerald-100 backdrop-blur-md tabular-nums">
                  Arena Elo · 1,480
                </div>
              </div>

              {/* Compact Interactive-Style Progression Snapshot */}
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-2xl border border-primary/20 bg-accent/55 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-accent-foreground">
                      01 · Vector Spaces
                    </span>
                    <Badge variant="success" className="tabular-nums text-[11px]">
                      96% Mastered
                    </Badge>
                  </div>
                  <div className="mt-2.5">
                    <Progress
                      value={96}
                      thresholdMarker={90}
                      indicatorClassName="bg-primary"
                    />
                  </div>
                  <p className="mt-2 text-[11px] font-medium text-accent-foreground/85">
                    Permanently unlocked Topic 2 &amp; Arena eligibility
                  </p>
                </div>

                <div className="rounded-2xl border border-border bg-background/70 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      02 · Matrix Transforms
                    </span>
                    <Badge variant="spark" className="tabular-nums text-[11px]">
                      84% Latest
                    </Badge>
                  </div>
                  <div className="mt-2.5">
                    <Progress
                      value={84}
                      thresholdMarker={90}
                      indicatorClassName="bg-spark"
                    />
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Score ≥ 90% on next attempt to open Eigenvalues
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works: Editorial 3-Step Growth Loop */}
        <section id="how-it-works" className="mt-16 sm:mt-24">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">
              The Accountability Loop
            </p>
            <h2 className="text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-3xl">
              Built so progress can never be faked — and always feels earned.
            </h2>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {GROWTH_STEPS.map((step) => (
              <Card
                key={step.num}
                className="group relative overflow-hidden border-border/90 transition-all hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)]"
              >
                <CardContent className="p-6 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold tracking-tight text-primary/80">
                      {step.num}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      {step.eyebrow}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold tracking-[-0.015em] text-foreground">
                    {step.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Academic Arena Feature Spotlight */}
        <section id="arena" className="mt-16 sm:mt-24">
          <div className="relative overflow-hidden rounded-3xl border border-[#1d3c34] bg-[#0c1d19] text-slate-50 shadow-[var(--shadow-elevated)]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 left-12 h-64 w-64 rounded-full bg-[#d95f2b]/20 blur-3xl"
            />

            <div className="relative grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-12 lg:gap-10">
              <div className="space-y-5 lg:col-span-7">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#d95f2b]/40 bg-[#d95f2b]/15 px-3 py-1 text-xs font-semibold text-[#f7b18a]">
                  New · Competitive Academic Arena
                </span>
                <h2 className="text-2xl font-bold tracking-[-0.025em] text-white sm:text-4xl">
                  Turn topic mastery into live head-to-head competition.
                </h2>
                <p className="max-w-xl text-sm leading-relaxed text-emerald-100/80 sm:text-base">
                  Unlock topics through honest 90% assessments, then put your precision to the test.
                  Enter instant matchmaking, challenge classmates directly, or host multi-player
                  lobbies where every competitor receives the exact same questions and timer.
                </p>

                <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                    <p className="text-sm font-bold text-white">Accuracy-First</p>
                    <p className="mt-1 text-xs text-emerald-100/70">
                      Most correct answers win; speed only breaks ties.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                    <p className="text-sm font-bold text-emerald-300">Elo Leaderboards</p>
                    <p className="mt-1 text-xs text-emerald-100/70">
                      Global, subject, and topic rankings updated live.
                    </p>
                  </div>
                  <div className="col-span-2 rounded-2xl border border-white/10 bg-white/5 p-3.5 sm:col-span-1">
                    <p className="text-sm font-bold text-[#f49d6e]">Verified Badges</p>
                    <p className="mt-1 text-xs text-emerald-100/70">
                      Earn Academic Status levels &amp; trophy cabinet milestones.
                    </p>
                  </div>
                </div>

                <div className="pt-1">
                  <Button variant="spark" size="lg" asChild className="w-full sm:w-auto">
                    <Link href="/register">
                      Claim Your Arena Rating
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#f8f7f3] p-2 shadow-lg">
                  <img
                    src="/images/pillar-arena.jpg"
                    alt="Academic Arena competitive obsidian and viridian shields meeting over a warm terracotta spark"
                    className="aspect-square w-full rounded-xl object-cover"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Platform Capabilities Bento Grid with Bespoke Artwork */}
        <section id="platform" className="mt-16 space-y-8 sm:mt-24">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">
                Complete Learning Ecosystem
              </p>
              <h2 className="text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-3xl">
                Designed for phones, tablets, and focused study sessions.
              </h2>
            </div>
            <p className="text-sm text-muted-foreground sm:max-w-xs sm:text-right">
              Installable as a mobile web app with offline awareness and touch-first navigation.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {/* Growth & Analytics Card */}
            <Card className="overflow-hidden border-border/90">
              <div className="grid sm:grid-cols-5 h-full">
                <div className="sm:col-span-2 bg-[#f8f7f3] p-3 flex items-center justify-center">
                  <img
                    src="/images/pillar-growth.jpg"
                    alt="Ascending viridian mastery steps and rising terracotta growth curve"
                    className="aspect-[4/3] sm:aspect-square w-full rounded-xl object-cover"
                  />
                </div>
                <CardContent className="sm:col-span-3 flex flex-col justify-center p-5 sm:p-6 space-y-3">
                  <Badge variant="default" className="w-fit">
                    Real-Time Analytics
                  </Badge>
                  <h3 className="text-lg font-bold tracking-[-0.015em] text-foreground">
                    Daily, weekly &amp; monthly mastery trajectories
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Track active study time via heartbeat telemetry, maintain learning streaks,
                    inspect permanent attempt histories, and watch your Elo sparkline climb.
                  </p>
                </CardContent>
              </div>
            </Card>

            {/* Practice Sandbox Card */}
            <Card className="overflow-hidden border-border/90">
              <div className="grid sm:grid-cols-5 h-full">
                <div className="sm:col-span-2 bg-[#f8f7f3] p-3 flex items-center justify-center">
                  <img
                    src="/images/pillar-sandbox.jpg"
                    alt="Brass compass, viridian glass prism, and stacked study cards representing isolated STEM practice"
                    className="aspect-[4/3] sm:aspect-square w-full rounded-xl object-cover"
                  />
                </div>
                <CardContent className="sm:col-span-3 flex flex-col justify-center p-5 sm:p-6 space-y-3">
                  <Badge variant="spark" className="w-fit">
                    Isolated Practice Sandbox
                  </Badge>
                  <h3 className="text-lg font-bold tracking-[-0.015em] text-foreground">
                    Drill freely without risking your mastery record
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Warm up on randomized questions across subjects with KaTeX math notation,
                    numerical tolerance inputs, and visual diagrams — completely isolated from your
                    official 90% progression.
                  </p>
                </CardContent>
              </div>
            </Card>
          </div>

          {/* Dual Audience Band: Students & Administrators */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-6 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-primary">
                For Students
              </p>
              <h3 className="text-lg font-bold text-foreground">
                One clear bar, zero ambiguity
              </h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>· Mobile &amp; tablet ready with bottom-bar navigation and PWA install</li>
                <li>· Resume in-progress assessments seamlessly across devices</li>
                <li>· Public competitive profile with subject rankings &amp; earned badges</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-border bg-card p-6 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-spark">
                For Instructors &amp; Admins
              </p>
              <h3 className="text-lg font-bold text-foreground">
                Full curriculum &amp; arena governance
              </h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>· Author ordered subjects, topics, and rich KaTeX / image question banks</li>
                <li>· Moderate Academic Arena battles, matchmaking rules, and dispute reports</li>
                <li>· Monitor cohort mastery analytics and export structured CSV reports</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="mt-16 sm:mt-24">
          <div className="rounded-3xl border border-primary/20 bg-accent/65 px-6 py-10 text-center sm:px-12 sm:py-14">
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">
              Ready to raise your standard?
            </p>
            <h2 className="mx-auto mt-2 max-w-2xl text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-4xl">
              Start earning permanent unlocks and climbing the Academic Arena today.
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-muted-foreground sm:text-base">
              Built for phones, tablets, and desktops — sign up in seconds and take your first
              verified mastery assessment.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Button size="lg" asChild className="w-full sm:w-auto">
                <Link href="/register">
                  Get Started Free
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="w-full sm:w-auto bg-card">
                <Link href="/login">Sign in to Existing Account</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/80 bg-card/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/icons/icon.svg" alt="Praevail" className="h-5 w-5 rounded-md" />
            <span className="font-semibold text-foreground">Praevail</span>
            <span>· Student Accountability &amp; Competitive Learning</span>
          </div>
          <div className="flex items-center gap-5">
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
