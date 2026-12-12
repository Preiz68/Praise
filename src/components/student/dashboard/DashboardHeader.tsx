import React from "react";
import Link from "next/link";
import { Flame, Shield, Trophy } from "lucide-react";
import { DashboardInstallButton } from "@/components/pwa/DashboardInstallButton";
import { getInitials, getTimeGreeting } from "./dashboard-helpers";

interface DashboardHeaderProps {
  fullName: string;
  streakDays: number;
  academicLevel: number;
  academicTitle: string;
  globalRank: number | null;
}

export function DashboardHeader({
  fullName,
  streakDays,
  academicLevel,
  academicTitle,
  globalRank,
}: DashboardHeaderProps) {
  const firstName = fullName.trim().split(/\s+/)[0] || fullName;
  const initials = getInitials(fullName);
  const greeting = getTimeGreeting();

  return (
    <header className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3 min-w-0">
        <Link
          href="/profile"
          aria-label="Open student profile"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-bold text-primary ring-1 ring-primary/20 transition-colors hover:bg-primary/20"
        >
          {initials}
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{greeting}</p>
          <h1 className="truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">
            <span className="sm:hidden">{firstName}</span>
            <span className="hidden sm:inline">{fullName}</span>
          </h1>
        </div>
      </div>

      {/* Compact Status Indicators */}
      <div className="flex flex-wrap items-center gap-2">
        <DashboardInstallButton />

        <div
          className="inline-flex items-center gap-1 rounded-full border border-amber-200/90 bg-amber-50/80 px-2.5 py-1 text-xs font-semibold text-amber-800 tabular-nums"
          title={`${streakDays} day learning streak`}
          aria-label={`${streakDays} day learning streak`}
        >
          <Flame className="h-3.5 w-3.5 text-amber-600" />
          <span>{streakDays}</span>
        </div>

        <Link
          href="/rankings"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary/40 hover:bg-accent/50 tabular-nums"
          title="View global leaderboard"
        >
          <Trophy className="h-3.5 w-3.5 text-primary" />
          <span>{globalRank ? `#${globalRank} Global` : "Unranked"}</span>
        </Link>

        <Link
          href="/profile"
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-1 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100/70"
          title="View academic status"
        >
          <Shield className="h-3.5 w-3.5 text-emerald-700" />
          <span>
            Lv.{academicLevel} · {academicTitle}
          </span>
        </Link>
      </div>
    </header>
  );
}
