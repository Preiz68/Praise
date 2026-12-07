"use client";

import React from "react";
import { Shield, Sparkles, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { AcademicStatusSummary } from "@/types/arena";

export function AcademicStatusCard({
  status,
  compact = false,
}: {
  status: AcademicStatusSummary;
  compact?: boolean;
}) {
  return (
    <Card className="overflow-hidden border-border/90">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-[#0d221d] px-4 py-3.5 text-slate-50 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
            <Shield className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-emerald-200/70">
              Academic Status · Level {status.level}
            </p>
            <p className="text-sm font-bold tracking-tight text-white">{status.title}</p>
          </div>
        </div>
        <Badge className="border-emerald-400/30 bg-emerald-500/20 text-emerald-100 tabular-nums">
          {status.distinctTopicsMastered} Topics Mastered
        </Badge>
      </div>

      <CardContent className={compact ? "pt-4 pb-4 space-y-2.5" : "pt-5 space-y-3.5"}>
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-foreground">
            {status.nextLevel ? (
              <span className="inline-flex items-center gap-1">
                Next: <strong>{status.nextLevel.title}</strong> (Lv.{status.nextLevel.level})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                <Sparkles className="h-3.5 w-3.5" /> Highest Academic Tier Reached
              </span>
            )}
          </span>
          <span className="text-muted-foreground tabular-nums">{status.progressPercentage}%</span>
        </div>

        <Progress value={status.progressPercentage} />

        {status.nextLevel && (
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {status.remainingTopicsToNextLevel} more distinct topic
              {status.remainingTopicsToNextLevel === 1 ? "" : "s"} needed
            </span>
            <span className="inline-flex items-center gap-0.5 tabular-nums">
              Target: {status.nextLevel.minTopicsMastered}
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
