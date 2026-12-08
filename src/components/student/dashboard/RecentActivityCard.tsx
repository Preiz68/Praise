import React from "react";
import Link from "next/link";
import { CheckCircle2, History, Unlock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatPercent } from "@/lib/utils/format";

interface RecentAttemptItem {
  id: string;
  subjectTitle: string;
  topicTitle: string;
  attemptNumber: number;
  scorePercentage: number;
  isQualified: boolean;
  completedAt: string;
}

interface RecentUnlockItem {
  id: string;
  topicTitle: string;
  subjectTitle: string;
  unlockedAt: string;
}

interface RecentActivityCardProps {
  recentAttempts: RecentAttemptItem[];
  recentUnlocks: RecentUnlockItem[];
}

export function RecentActivityCard({
  recentAttempts,
  recentUnlocks,
}: RecentActivityCardProps) {
  type ActivityItem =
    | {
        kind: "attempt";
        id: string;
        title: string;
        subtitle: string;
        badgeText: string;
        badgeVariant: "success" | "warning";
        timestamp: string;
      }
    | {
        kind: "unlock";
        id: string;
        title: string;
        subtitle: string;
        badgeText: string;
        badgeVariant: "secondary";
        timestamp: string;
      };

  const items: ActivityItem[] = [
    ...recentAttempts.slice(0, 4).map((a) => ({
      kind: "attempt" as const,
      id: `attempt-${a.id}`,
      title: a.topicTitle,
      subtitle: `${a.subjectTitle} · #${a.attemptNumber}`,
      badgeText: formatPercent(a.scorePercentage),
      badgeVariant: (a.isQualified ? "success" : "warning") as "success" | "warning",
      timestamp: a.completedAt,
    })),
    ...recentUnlocks.slice(0, 2).map((u) => ({
      kind: "unlock" as const,
      id: `unlock-${u.id}`,
      title: u.topicTitle,
      subtitle: `${u.subjectTitle} · Unlocked`,
      badgeText: "Unlocked",
      badgeVariant: "secondary" as const,
      timestamp: u.unlockedAt,
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 4);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <History className="h-4 w-4 text-primary" />
          Recent Activity
        </CardTitle>
        <Link href="/history" className="text-xs font-medium text-primary hover:underline">
          View All →
        </Link>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">
            No recent activity yet. Complete an assessment to see your progress here.
          </p>
        ) : (
          <div className="divide-y divide-border/70">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 ${
                  idx >= 3 ? "hidden md:flex" : ""
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.kind === "unlock" ? (
                    <Unlock className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                  </div>
                </div>
                <Badge variant={item.badgeVariant} className="shrink-0 tabular-nums text-[11px]">
                  {item.badgeText}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
