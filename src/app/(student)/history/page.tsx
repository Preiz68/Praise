"use client";

import React, { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { useStudentHistoryQuery } from "@/hooks/queries/usePlatformQueries";
import { formatDuration, formatPercent } from "@/lib/utils/format";

const PAGE_SIZE = 15;

export default function StudentHistoryPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error } = useStudentHistoryQuery(page, PAGE_SIZE);

  const attempts = data?.attempts ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Assessment History</h1>
        <p className="text-sm text-muted-foreground">
          Permanent record of every completed structured assessment attempt. Answer keys are never
          revealed.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Completed Attempts ({totalCount})</CardTitle>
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
                          <p className="font-medium text-foreground">{a.topics?.title ?? "Topic"}</p>
                          <p className="text-xs text-muted-foreground">{a.subjects?.title ?? ""}</p>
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
    </div>
  );
}
