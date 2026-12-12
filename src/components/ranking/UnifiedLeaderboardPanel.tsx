"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  GlobalLeaderboardPeriod,
  GlobalLeaderboardScope,
  RankingConfiguration,
  UnifiedLeaderboardEntry,
} from "@/modules/ranking/types";

interface SubjectOption {
  id: string;
  title: string;
  topics: Array<{ id: string; title: string }>;
}

export function UnifiedLeaderboardPanel({ subjects }: { subjects: SubjectOption[] }) {
  const [period, setPeriod] = useState<GlobalLeaderboardPeriod>("all_time");
  const [scope, setScope] = useState<GlobalLeaderboardScope>("global");
  const [subjectId, setSubjectId] = useState<string>(subjects[0]?.id ?? "");
  const [topicId, setTopicId] = useState<string>(subjects[0]?.topics[0]?.id ?? "");

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === subjectId) ?? subjects[0],
    [subjects, subjectId]
  );

  const scopeId =
    scope === "subject" ? subjectId : scope === "topic" ? topicId : undefined;

  const { data, isLoading } = useQuery({
    queryKey: ["rankings", "unified", period, scope, scopeId ?? ""],
    queryFn: () => {
      const qs = new URLSearchParams({ period, scope });
      if (scopeId) qs.set("scopeId", scopeId);
      return apiFetch<{
        entries: UnifiedLeaderboardEntry[];
        config: RankingConfiguration;
      }>(`/api/rankings/unified?${qs.toString()}`);
    },
  });

  const entries = data?.entries ?? [];
  const config = data?.config;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <Trophy className="h-5 w-5 text-primary" />
              Unified Academic Standings
            </CardTitle>
            <CardDescription>
              Normalized performance across daily activity, structured assessments, and official
              quiz batches (approved results only).
            </CardDescription>
          </div>
          {config && (
            <Badge variant="outline" className="text-xs">
              Weights: {config.dailyWeight}% Daily · {config.structuredAssessmentWeight}%
              Assessments · {config.quizBatchWeight}% Quiz Batches
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <Select
            value={period}
            onChange={(e) => setPeriod(e.target.value as GlobalLeaderboardPeriod)}
            className="w-40"
          >
            <option value="all_time">All-Time</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </Select>

          <Select
            value={scope}
            onChange={(e) => setScope(e.target.value as GlobalLeaderboardScope)}
            className="w-40"
          >
            <option value="global">Global</option>
            <option value="subject">By Subject</option>
            <option value="topic">By Topic</option>
          </Select>

          {scope !== "global" && subjects.length > 0 && (
            <Select
              value={subjectId}
              onChange={(e) => {
                const nextSub = e.target.value;
                setSubjectId(nextSub);
                const found = subjects.find((s) => s.id === nextSub);
                setTopicId(found?.topics[0]?.id ?? "");
              }}
              className="w-48"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          )}

          {scope === "topic" && selectedSubject && selectedSubject.topics.length > 0 && (
            <Select
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="w-48"
            >
              {selectedSubject.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>
          )}
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={<Trophy className="h-6 w-6" />}
            title="No ranked results yet"
            description="Approved assessments and quiz batches for this period will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3 text-right">Daily</th>
                  <th className="py-2 pr-3 text-right">Assessments</th>
                  <th className="py-2 pr-3 text-right">Quiz Batches</th>
                  <th className="py-2 text-right">Composite</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr
                    key={entry.studentId}
                    className="border-b border-border/50 last:border-0"
                  >
                    <td className="py-2.5 pr-3 font-bold tabular-nums">#{entry.rank}</td>
                    <td className="py-2.5 pr-3 font-medium">{entry.studentName}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                      {entry.dailyScore}%
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                      {entry.structuredAssessmentScore}%
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                      {entry.quizBatchScore}%
                    </td>
                    <td className="py-2.5 text-right font-bold tabular-nums text-primary">
                      {entry.compositeScore}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
