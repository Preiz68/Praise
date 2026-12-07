"use client";

import React from "react";
import {
  Trophy,
  Medal,
  Flame,
  Target,
  Zap,
  BookCheck,
  Sparkles,
  Crown,
  Award,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { EarnedAchievementDTO } from "@/types/arena";

const ICON_MAP = {
  Trophy,
  Medal,
  Flame,
  Target,
  Zap,
  BookCheck,
  Sparkles,
  Crown,
  Award,
} as const;

const TIER_STYLES: Record<EarnedAchievementDTO["tier"], string> = {
  bronze: "border-amber-300/70 bg-amber-50/60 text-amber-900",
  silver: "border-slate-300 bg-slate-50/90 text-slate-900",
  gold: "border-yellow-400/80 bg-yellow-50/70 text-yellow-950",
  platinum: "border-indigo-300 bg-indigo-50/70 text-indigo-950",
};

export function AchievementBadgeCard({ badge }: { badge: EarnedAchievementDTO }) {
  const Icon = ICON_MAP[badge.iconName as keyof typeof ICON_MAP] ?? Award;

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border p-3.5 transition-shadow hover:shadow-xs",
        TIER_STYLES[badge.tier]
      )}
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/80 shadow-2xs">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold">{badge.title}</p>
          <span className="text-[10px] font-semibold uppercase tracking-wider opacity-75">
            {badge.tier}
          </span>
        </div>
        <p className="mt-0.5 text-xs opacity-85">{badge.description}</p>
        {badge.earnedAt && (
          <p className="mt-1 text-[10px] opacity-65">
            Earned {new Date(badge.earnedAt).toLocaleDateString()}
          </p>
        )}
      </div>
    </div>
  );
}
