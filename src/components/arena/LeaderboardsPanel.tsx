"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Crown, Medal, Trophy, User, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import type {
  LeaderboardEntryDTO,
  LeaderboardPeriod,
  RatingScopeType,
} from "@/types/arena";

interface SubjectOption {
  id: string;
  title: string;
  topics: { id: string; title: string }[];
}

export function LeaderboardsPanel({
  subjects,
  currentUserId,
}: {
  subjects: readonly SubjectOption[];
  currentUserId: string;
}) {
  const [scopeType, setScopeType] = useState<RatingScopeType>("global");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(subjects[0]?.id ?? "");
  const effectiveSubjectId = selectedSubjectId || subjects[0]?.id || "";
  const activeSubject = subjects.find((s) => s.id === effectiveSubjectId) ?? subjects[0];
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    activeSubject?.topics[0]?.id ?? ""
  );
  const effectiveTopicId = selectedTopicId || activeSubject?.topics[0]?.id || "";
  const [period, setPeriod] = useState<LeaderboardPeriod>("all_time");

  const scopeId =
    scopeType === "global"
      ? null
      : scopeType === "subject"
        ? effectiveSubjectId
        : effectiveTopicId;

  const canQuery = scopeType === "global" || Boolean(scopeId);

  const lbQuery = useQuery({
    queryKey: ["arena", "leaderboards", { scopeType, scopeId, period }],
    enabled: canQuery,
    queryFn: () => {
      const qs = new URLSearchParams({ scopeType, period });
      if (scopeId) qs.set("scopeId", scopeId);
      return apiFetch<{
        entries: LeaderboardEntryDTO[];
        currentStudentEntry: LeaderboardEntryDTO | null;
        totalEligible: number;
      }>(`/api/arena/leaderboards?${qs.toString()}`);
    },
  });

  const entries = lbQuery.data?.entries ?? [];
  const myEntry = lbQuery.data?.currentStudentEntry ?? null;

  return (
    <div className="space-y-5">
      {/* Filter Controls */}
      <Card>
        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="grid grid-cols-3 rounded-xl bg-secondary p-1 sm:inline-flex">
              {(
                [
                  { id: "global", label: "Global" },
                  { id: "subject", label: "By Subject" },
                  { id: "topic", label: "By Topic" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeType(tab.id)}
                  className={cn(
                    "rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer sm:px-3.5 sm:py-1.5",
                    scopeType === tab.id
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 rounded-xl bg-secondary p-1 sm:inline-flex">
              {(
                [
                  { id: "all_time", label: "All-Time" },
                  { id: "weekly", label: "This Week" },
                  { id: "monthly", label: "This Month" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  className={cn(
                    "rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer sm:px-3 sm:py-1.5",
                    period === p.id
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {scopeType !== "global" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Subject
                </label>
                <select
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                  value={effectiveSubjectId}
                  onChange={(e) => {
                    const nextSub = subjects.find((s) => s.id === e.target.value);
                    setSelectedSubjectId(e.target.value);
                    setSelectedTopicId(nextSub?.topics[0]?.id ?? "");
                  }}
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>

              {scopeType === "topic" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Topic
                  </label>
                  <select
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                    value={effectiveTopicId}
                    onChange={(e) => setSelectedTopicId(e.target.value)}
                  >
                    {(activeSubject?.topics ?? []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pinned Current Student Standing */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-accent/70 px-4 py-3 text-sm">
        <div className="flex items-center gap-2.5">
          <User className="h-4 w-4 text-primary" />
          {myEntry ? (
            <span>
              Your Standing: <strong className="tabular-nums">#{myEntry.position}</strong> · Rating{" "}
              <strong className="tabular-nums">{myEntry.rating}</strong> ({myEntry.wins}W-
              {myEntry.losses}L-{myEntry.draws}D · {myEntry.winRate}%)
            </span>
          ) : (
            <span className="text-muted-foreground">
              You haven&apos;t completed a ranked battle in this bracket yet. Complete 1 battle to
              appear on the board!
            </span>
          )}
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link href="/arena/profile/me">My Competitive Profile</Link>
        </Button>
      </div>

      {/* Top 3 Podium */}
      {entries.length >= 3 && (
        <div className="grid gap-3 sm:grid-cols-3">
          {entries.slice(0, 3).map((top, i) => {
            const icons = [Crown, Medal, Trophy];
            const Icon = icons[i]!;
            const accents = [
              "border-yellow-400/80 bg-yellow-50/50",
              "border-slate-300 bg-slate-50/70",
              "border-amber-300/70 bg-amber-50/40",
            ];
            return (
              <Card key={top.studentId} className={cn("border", accents[i])}>
                <CardContent className="pt-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <Badge variant="secondary" className="tabular-nums font-bold">
                      #{top.position}
                    </Badge>
                    <Icon className="h-5 w-5 text-amber-600" />
                  </div>
                  <Link
                    href={`/arena/profile/${top.studentId}`}
                    className="block truncate text-base font-bold text-foreground hover:text-primary"
                  >
                    {top.displayName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    Lv.{top.academicLevel} {top.academicTitle}
                  </p>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-xl font-bold tabular-nums text-foreground">
                      {top.rating}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {top.winRate}% ({top.wins}W)
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Full Ranking Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Standings</CardTitle>
          <CardDescription>
            Ranked by server-verified Elo rating accounting for opponent strength
          </CardDescription>
        </CardHeader>
        <CardContent>
          {lbQuery.isLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            </div>
          ) : entries.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No completed battles recorded for this leaderboard bracket yet.
            </p>
          ) : (
            <>
              {/* Mobile Standings Cards */}
              <div className="space-y-2.5 md:hidden">
                {entries.map((row) => {
                  const isMe = row.studentId === currentUserId;
                  return (
                    <div
                      key={row.studentId}
                      className={cn(
                        "flex items-center justify-between gap-3 rounded-xl border border-border p-3",
                        isMe && "border-primary/35 bg-accent/60"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="w-8 shrink-0 text-sm font-bold tabular-nums text-muted-foreground">
                          #{row.position}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/arena/profile/${row.studentId}`}
                              className="truncate text-sm font-semibold text-foreground hover:text-primary"
                            >
                              {row.displayName}
                            </Link>
                            {isMe && (
                              <Badge variant="default" className="text-[10px] px-1.5 py-0">
                                You
                              </Badge>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-muted-foreground tabular-nums">
                            Lv.{row.academicLevel} {row.academicTitle} · {row.wins}W-{row.losses}L-
                            {row.draws}D ({row.winRate}%)
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className="text-sm font-bold text-foreground">
                          {row.rating}
                          {row.provisional && (
                            <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">
                              ?
                            </span>
                          )}
                        </p>
                        {row.ratingDelta !== undefined && row.ratingDelta !== 0 && (
                          <p
                            className={cn(
                              "text-[11px] font-medium",
                              row.ratingDelta > 0 ? "text-emerald-600" : "text-red-600"
                            )}
                          >
                            {row.ratingDelta > 0 ? `+${row.ratingDelta}` : row.ratingDelta}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tablet & Desktop Standings Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground">
                      <th className="pb-2.5 pr-3 font-medium">Pos</th>
                      <th className="pb-2.5 pr-4 font-medium">Competitor</th>
                      <th className="pb-2.5 pr-4 font-medium">Rating</th>
                      <th className="pb-2.5 pr-4 font-medium">Battles</th>
                      <th className="pb-2.5 pr-4 font-medium">W / L / D</th>
                      <th className="pb-2.5 text-right font-medium">Win Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {entries.map((row) => {
                      const isMe = row.studentId === currentUserId;
                      return (
                        <tr
                          key={row.studentId}
                          className={cn(isMe && "bg-accent/60 font-medium")}
                        >
                          <td className="py-3 pr-3 font-bold tabular-nums">#{row.position}</td>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/arena/profile/${row.studentId}`}
                                className="font-semibold text-foreground hover:text-primary"
                              >
                                {row.displayName}
                              </Link>
                              {isMe && <Badge variant="default">You</Badge>}
                              <Badge variant="outline" className="text-[10px]">
                                Lv.{row.academicLevel} {row.academicTitle}
                              </Badge>
                            </div>
                          </td>
                          <td className="py-3 pr-4 font-bold tabular-nums">
                            {row.rating}
                            {row.provisional && (
                              <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                                (Prov)
                              </span>
                            )}
                            {row.ratingDelta !== undefined && row.ratingDelta !== 0 && (
                              <span
                                className={cn(
                                  "ml-1.5 text-xs",
                                  row.ratingDelta > 0 ? "text-emerald-600" : "text-red-600"
                                )}
                              >
                                {row.ratingDelta > 0 ? `+${row.ratingDelta}` : row.ratingDelta}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4 tabular-nums">{row.battles}</td>
                          <td className="py-3 pr-4 tabular-nums text-muted-foreground">
                            {row.wins} / {row.losses} / {row.draws}
                          </td>
                          <td className="py-3 text-right tabular-nums">{row.winRate}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
