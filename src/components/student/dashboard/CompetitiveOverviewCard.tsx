import React from "react";
import Link from "next/link";
import { Swords, Trophy, Inbox, Radio, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CompetitiveProfileDTO } from "@/types/arena";

interface CompetitiveOverviewCardProps {
  profile: CompetitiveProfileDTO;
  activeBattleId: string | null;
  activeBattlesCount: number;
  incomingChallengesCount: number;
}

export function CompetitiveOverviewCard({
  profile,
  activeBattleId,
  activeBattlesCount,
  incomingChallengesCount,
}: CompetitiveOverviewCardProps) {
  const bestSubject = [...profile.subjectRankings].sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    return b.rating - a.rating;
  })[0];

  const latestBattle = profile.recentBattles[0];
  let latestBattleText: string | null = null;
  let latestBattleOutcome: "Win" | "Loss" | "Draw" | "Void" | null = null;

  if (latestBattle) {
    const myStanding = latestBattle.standings.find((s) => s.uid === profile.studentId);
    const opponent = latestBattle.standings.find((s) => s.uid !== profile.studentId);
    latestBattleOutcome =
      latestBattle.status !== "completed"
        ? "Void"
        : latestBattle.isDraw
          ? "Draw"
          : myStanding?.isWinner
            ? "Win"
            : "Loss";
    latestBattleText = `${latestBattle.topicTitle}${opponent ? ` vs ${opponent.displayName}` : ""}`;
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Swords className="h-4 w-4 text-primary" />
          Competitive Overview
        </CardTitle>
        <Link href="/arena" className="text-xs font-medium text-primary hover:underline">
          Arena →
        </Link>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Live Battle / Pending Challenge Alert */}
        {(activeBattlesCount > 0 || incomingChallengesCount > 0) && (
          <Link
            href={activeBattleId ? `/arena/battles/${activeBattleId}` : "/arena?tab=challenges"}
            className="flex items-center justify-between gap-2 rounded-xl border border-[#d95f2b]/35 bg-[#d95f2b]/10 px-3 py-2 text-xs transition-colors hover:bg-[#d95f2b]/15"
          >
            <span className="flex items-center gap-2 font-medium text-foreground min-w-0">
              {activeBattlesCount > 0 ? (
                <>
                  <Radio className="h-3.5 w-3.5 shrink-0 animate-pulse text-emerald-600" />
                  <span className="truncate">{activeBattlesCount} live battle in progress</span>
                </>
              ) : (
                <>
                  <Inbox className="h-3.5 w-3.5 shrink-0 text-[#d95f2b]" />
                  <span className="truncate">
                    {incomingChallengesCount} pending challenge{incomingChallengesCount === 1 ? "" : "s"}
                  </span>
                </>
              )}
            </span>
            <span className="shrink-0 font-semibold text-[#b84718]">
              {activeBattlesCount > 0 ? "Rejoin →" : "View →"}
            </span>
          </Link>
        )}

        {/* Compact Rank & Rating Row */}
        <div className="grid grid-cols-2 gap-2.5">
          <Link
            href="/rankings"
            className="rounded-xl border border-border/80 bg-secondary/35 p-2.5 transition-colors hover:border-primary/40"
          >
            <p className="text-[11px] text-muted-foreground">Global Rank</p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-foreground flex items-center gap-1.5">
              <Trophy className="h-3.5 w-3.5 text-primary shrink-0" />
              {profile.globalRank ? `#${profile.globalRank} Global` : "Unranked"}
            </p>
          </Link>

          <Link
            href="/arena/profile/me"
            className="rounded-xl border border-border/80 bg-secondary/35 p-2.5 transition-colors hover:border-primary/40"
          >
            <p className="text-[11px] text-muted-foreground">Rating</p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-foreground">
              {profile.globalRating}
              <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                ({profile.wins}W-{profile.losses}L)
              </span>
            </p>
          </Link>
        </div>

        {/* Best Subject & Recent Battle */}
        <div className="space-y-2 text-xs">
          {bestSubject && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-background/60 px-2.5 py-1.5 border border-border/60">
              <span className="text-muted-foreground truncate">
                Best: <strong className="text-foreground">{bestSubject.subjectTitle}</strong>
              </span>
              <span className="shrink-0 font-semibold text-primary tabular-nums">
                {bestSubject.rank ? `#${bestSubject.rank}` : `${bestSubject.rating} ELO`}
              </span>
            </div>
          )}

          {latestBattle && latestBattleOutcome && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-background/60 px-2.5 py-1.5 border border-border/60">
              <div className="flex items-center gap-1.5 min-w-0">
                <Badge
                  variant={
                    latestBattleOutcome === "Win"
                      ? "success"
                      : latestBattleOutcome === "Loss"
                        ? "warning"
                        : "secondary"
                  }
                  className="text-[10px] px-1.5 py-0 shrink-0"
                >
                  {latestBattleOutcome}
                </Badge>
                <span className="truncate text-muted-foreground">{latestBattleText}</span>
              </div>
              <Link
                href={`/arena/battles/${latestBattle.battleId}`}
                className="shrink-0 font-medium text-primary hover:underline"
              >
                Details
              </Link>
            </div>
          )}
        </div>

        <Button variant="outline" size="sm" className="w-full justify-between" asChild>
          <Link href="/arena">
            <span>Open Academic Arena</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
