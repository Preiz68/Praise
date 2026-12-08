"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Swords } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/http/client";
import { useStudentHistoryQuery } from "@/hooks/queries/usePlatformQueries";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import type { CompetitiveProfileDTO } from "@/types/arena";

const PAGE_SIZE = 15;

export default function StudentHistoryPage() {
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"learning" | "battles">("learning");
  const { data, isLoading, isError, error } = useStudentHistoryQuery(page, PAGE_SIZE);

  const battleProfileQuery = useQuery({
    queryKey: ["arena", "profile", "me"],
    enabled: tab === "battles",
    queryFn: () => apiFetch<{ profile: CompetitiveProfileDTO }>("/api/arena/profile/me"),
  });

  const attempts = data?.attempts ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const compProfile = battleProfileQuery.data?.profile;
  const battles = compProfile?.recentBattles ?? [];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          Activity Archive
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Learning &amp; Battle History
        </h1>
        <p className="text-sm text-muted-foreground">
          Review your completed assessment attempts and Academic Arena battle records.
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "learning" | "battles")}>
        <TabsList>
          <TabsTrigger value="learning" className="gap-1.5">
            <BookOpen className="h-3.5 w-3.5" />
            Learning History
          </TabsTrigger>
          <TabsTrigger value="battles" className="gap-1.5">
            <Swords className="h-3.5 w-3.5" />
            Battle History
          </TabsTrigger>
        </TabsList>

        <TabsContent value="learning" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Completed Assessments ({totalCount})</CardTitle>
              <CardDescription>
                Every retake is stored independently. Only your latest completed attempt determines
                current topic qualification.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isError && (
                <Alert variant="destructive" className="mb-4">
                  {error instanceof Error ? error.message : "Failed to load assessment history."}
                </Alert>
              )}

              {isLoading ? (
                <div className="space-y-2.5 py-2">
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-12 w-full rounded-lg" />
                  <Skeleton className="h-12 w-full rounded-lg" />
                </div>
              ) : attempts.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6">No completed assessments yet.</p>
              ) : (
                <>
                  {/* Mobile Card List */}
                  <div className="space-y-3 md:hidden">
                    {attempts.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl border border-border bg-background/50 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">
                              {a.topics?.title ?? "Topic"}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {a.subjects?.title ?? ""} · Attempt #{a.attempt_number}
                            </p>
                          </div>
                          <Badge variant={a.is_qualified ? "success" : "warning"} className="shrink-0">
                            {a.is_qualified ? "Qualified" : "Not Qualified"}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/50 px-3 py-2 text-xs tabular-nums">
                          <div>
                            <p className="text-[10px] text-muted-foreground">Score</p>
                            <p className="font-bold text-foreground">
                              {formatPercent(a.score_percentage)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">Correct</p>
                            <p className="font-semibold text-foreground">
                              {a.correct_count} / {a.total_questions}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">Time</p>
                            <p className="font-semibold text-foreground">
                              {formatDuration(a.active_duration_seconds)}
                            </p>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Completed {new Date(a.completed_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Tablet & Desktop Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-xs text-muted-foreground">
                          <th className="pb-2.5 pr-4 font-medium">Subject / Topic</th>
                          <th className="pb-2.5 pr-4 font-medium">Attempt</th>
                          <th className="pb-2.5 pr-4 font-medium">Score</th>
                          <th className="pb-2.5 pr-4 font-medium">Correct / Total</th>
                          <th className="pb-2.5 pr-4 font-medium">Duration</th>
                          <th className="pb-2.5 pr-4 font-medium">Qualification</th>
                          <th className="pb-2.5 font-medium">Completed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {attempts.map((a) => (
                          <tr key={a.id}>
                            <td className="py-3 pr-4">
                              <p className="font-medium text-foreground">
                                {a.topics?.title ?? "Topic"}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {a.subjects?.title ?? ""}
                              </p>
                            </td>
                            <td className="py-3 pr-4 tabular-nums">#{a.attempt_number}</td>
                            <td className="py-3 pr-4 font-semibold tabular-nums">
                              {formatPercent(a.score_percentage)}
                            </td>
                            <td className="py-3 pr-4 tabular-nums">
                              {a.correct_count} / {a.total_questions}
                            </td>
                            <td className="py-3 pr-4 tabular-nums">
                              {formatDuration(a.active_duration_seconds)}
                            </td>
                            <td className="py-3 pr-4">
                              <Badge variant={a.is_qualified ? "success" : "warning"}>
                                {a.is_qualified ? "Qualified" : "Not Qualified"}
                              </Badge>
                            </td>
                            <td className="py-3 text-xs text-muted-foreground">
                              {new Date(a.completed_at).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Page {page} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="battles" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Recent Academic Battles</CardTitle>
                <CardDescription>
                  Opponents, accuracy, completion speed, and Elo rating changes
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href="/arena?tab=history">Open in Arena</Link>
              </Button>
            </CardHeader>
            <CardContent>
              {battleProfileQuery.isError && (
                <Alert variant="destructive" className="mb-4">
                  Unable to load battle history.
                </Alert>
              )}

              {battleProfileQuery.isLoading ? (
                <div className="space-y-2.5 py-2">
                  <Skeleton className="h-12 w-full rounded-lg" />
                  <Skeleton className="h-12 w-full rounded-lg" />
                </div>
              ) : battles.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6">
                  No completed Academic Battles yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {battles.map((b) => {
                    const myId = compProfile?.studentId;
                    const myStanding = b.standings.find((s) => s.uid === myId);
                    const opponents = b.standings
                      .filter((s) => s.uid !== myId)
                      .map((s) => s.displayName)
                      .join(", ");
                    const resultLabel =
                      b.status !== "completed"
                        ? "Void"
                        : b.isDraw
                          ? "Draw"
                          : myStanding?.isWinner
                            ? "Win"
                            : "Loss";
                    const delta = myStanding?.ratingDelta ?? 0;
                    return (
                      <Link
                        key={b.battleId}
                        href={`/arena/battles/${b.battleId}`}
                        className="flex flex-col gap-2 rounded-xl border border-border bg-background/50 p-3.5 transition-colors hover:bg-secondary/40 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                resultLabel === "Win"
                                  ? "success"
                                  : resultLabel === "Loss"
                                    ? "warning"
                                    : "secondary"
                              }
                            >
                              {resultLabel}
                            </Badge>
                            <span className="truncate font-semibold text-sm text-foreground">
                              {b.topicTitle}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              ({b.subjectTitle})
                            </span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            vs {opponents || "Opponent"} ·{" "}
                            {new Date(b.finalizedAt).toLocaleDateString()}
                          </p>
                        </div>
                        {myStanding && (
                          <div className="flex items-center gap-4 text-xs tabular-nums shrink-0">
                            <span>
                              Acc: <strong>{myStanding.accuracyPercentage}%</strong>
                            </span>
                            <span>
                              Time:{" "}
                              <strong>{(myStanding.completionTimeMs / 1000).toFixed(1)}s</strong>
                            </span>
                            <span
                              className={
                                delta > 0
                                  ? "font-bold text-emerald-700"
                                  : delta < 0
                                    ? "font-bold text-destructive"
                                    : "font-semibold text-muted-foreground"
                              }
                            >
                              {delta > 0 ? `+${delta}` : delta} ELO
                            </span>
                          </div>
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
