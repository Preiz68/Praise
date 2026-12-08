import React from "react";
import Link from "next/link";
import { BarChart3, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercent } from "@/lib/utils/format";

interface PerformancePreviewCardProps {
  overallAverage: number | null;
  recentAvg: number | null;
  trendDelta: number | null;
  totalCompletedAttempts: number;
}

export function PerformancePreviewCard({
  overallAverage,
  recentAvg,
  trendDelta,
  totalCompletedAttempts,
}: PerformancePreviewCardProps) {
  const displayAccuracy = recentAvg ?? overallAverage;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-primary" />
          Performance Preview
        </CardTitle>
        <Link href="/analytics" className="text-xs font-medium text-primary hover:underline">
          View Analytics →
        </Link>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border/80 bg-secondary/35 p-3">
            <p className="text-[11px] text-muted-foreground">
              {recentAvg !== null ? "Recent Accuracy" : "Overall Average"}
            </p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
              {formatPercent(displayAccuracy)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {totalCompletedAttempts} attempt{totalCompletedAttempts === 1 ? "" : "s"}
            </p>
          </div>

          <div className="rounded-xl border border-border/80 bg-secondary/35 p-3">
            <p className="text-[11px] text-muted-foreground">Short-Term Trend</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              {trendDelta === null ? (
                <>
                  <Minus className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-semibold text-muted-foreground">Building</span>
                </>
              ) : trendDelta > 0 ? (
                <>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                  <span className="text-lg font-bold tabular-nums text-emerald-700">
                    +{trendDelta}%
                  </span>
                </>
              ) : trendDelta < 0 ? (
                <>
                  <TrendingDown className="h-4 w-4 text-amber-600" />
                  <span className="text-lg font-bold tabular-nums text-amber-700">
                    {trendDelta}%
                  </span>
                </>
              ) : (
                <>
                  <Minus className="h-4 w-4 text-primary" />
                  <span className="text-sm font-semibold text-foreground">Steady</span>
                </>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {trendDelta === null ? "Need 4+ attempts" : "Last 3 vs prior 3"}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
