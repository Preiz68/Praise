"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Search, Users, CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert } from "@/components/ui/alert";
import type { QuizBatchRecord } from "@/modules/quiz-batches/types";
import type { QuizBatchResultRow } from "@/modules/quiz-batches/grading-service";

interface BatchResultsPayload {
  batch: QuizBatchRecord;
  summary: {
    totalEligible: number;
    started: number;
    submitted: number;
    completed: number;
    missed: number;
    pendingReviews: number;
    approved: number;
    invalidated: number;
    averageScore: number;
    highestScore: number;
    lowestScore: number;
    participationRate: number;
  };
  rows: QuizBatchResultRow[];
}

export default function AdminQuizBatchResultsPage() {
  const params = useParams<{ batchId: string }>();
  const batchId = params.batchId;

  const [search, setSearch] = useState("");
  const [integrityFilter, setIntegrityFilter] = useState("ALL");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["admin", "quiz-batch-results", batchId],
    queryFn: () => apiFetch<BatchResultsPayload>(`/api/admin/quiz-batches/${batchId}/results`),
  });

  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    return rows.filter((r) => {
      if (integrityFilter !== "ALL" && r.integrityStatus !== integrityFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          r.studentName.toLowerCase().includes(q) ||
          r.studentEmail.toLowerCase().includes(q) ||
          r.combinationLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.rows, search, integrityFilter]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-1/3 rounded-xl" />
        <Skeleton className="h-32 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Alert variant="destructive">
        {error instanceof Error ? error.message : "Could not load quiz batch results."}
      </Alert>
    );
  }

  const { batch, summary } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link href="/admin/quiz-batches">
              <ArrowLeft className="h-4 w-4" />
              Back to Quiz Batches
            </Link>
          </Button>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {batch.title} — Results
          </h1>
          <p className="text-sm text-muted-foreground">
            Participation, score distribution, and integrity review status across all eligible
            subject combinations.
          </p>
        </div>

        <Button variant="outline" asChild>
          <a href={`/api/admin/quiz-batches/${batchId}/export`}>
            <Download className="h-4 w-4" />
            Export CSV
          </a>
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Eligible / Started</span>
              <Users className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summary.started} / {summary.totalEligible}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Participation: {summary.participationRate}% · Missed: {summary.missed}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Average Score</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.averageScore}%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            High: {summary.highestScore}% · Low: {summary.lowestScore}%
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Pending Reviews</span>
              <ShieldAlert className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.pendingReviews}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Approved: {summary.approved}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Invalidated</span>
              <XCircle className="h-4 w-4 text-destructive" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.invalidated}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Completed: {summary.completed}
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Filter by student, email, or combination..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select
          value={integrityFilter}
          onChange={(e) => setIntegrityFilter(e.target.value)}
          className="w-56"
        >
          <option value="ALL">All Integrity Statuses</option>
          <option value="NOT_REVIEWED">Not Reviewed</option>
          <option value="PENDING_INTEGRITY_REVIEW">Pending Review</option>
          <option value="APPROVED">Approved</option>
          <option value="INVALIDATED">Invalidated</option>
          <option value="INCONCLUSIVE">Inconclusive</option>
        </Select>
      </div>

      {/* Results Table */}
      <Card>
        <CardContent className="pt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-4">Student</th>
                <th className="py-2 pr-4">Combination</th>
                <th className="py-2 pr-4">Attempt</th>
                <th className="py-2 pr-4">Integrity</th>
                <th className="py-2 pr-4 text-right">Score</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => (
                <tr key={row.studentId} className="border-b border-border/50 last:border-0">
                  <td className="py-2.5 pr-4">
                    <p className="font-medium">{row.studentName}</p>
                    <p className="text-xs text-muted-foreground">{row.studentEmail}</p>
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-muted-foreground">
                    {row.combinationLabel}
                  </td>
                  <td className="py-2.5 pr-4">
                    <Badge variant="outline">{row.attemptStatus}</Badge>
                  </td>
                  <td className="py-2.5 pr-4">
                    <Badge
                      variant={
                        row.integrityStatus === "APPROVED"
                          ? "success"
                          : row.integrityStatus === "INVALIDATED"
                            ? "destructive"
                            : row.integrityStatus === "PENDING_INTEGRITY_REVIEW"
                              ? "warning"
                              : "secondary"
                      }
                    >
                      {row.integrityStatus}
                    </Badge>
                  </td>
                  <td className="py-2.5 pr-4 text-right font-semibold tabular-nums">
                    {row.scorePercentage !== null ? `${row.scorePercentage}%` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
