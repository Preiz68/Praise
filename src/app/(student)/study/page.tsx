"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  FileText,
  GraduationCap,
  Lock,
  PlayCircle,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formatPercent } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import type { StudentTopicSummary } from "@/types/domain";

interface StudySubjectItem {
  id: string;
  title: string;
  description: string;
  subjectCode?: string | null;
  topicsCount: number;
  masteredCount: number;
  unlockedCount: number;
  publishedNotesCount: number;
  practiceSetsCount: number;
  practiceQuestionsCount: number;
  topics: StudentTopicSummary[];
}

interface SubjectTopicNotesGroup {
  id: string;
  title: string;
  description: string;
  displayOrder: number;
  notes: Array<{
    id: string;
    topicId: string;
    title: string;
    summary: string;
    pointsCount: number;
    updatedAt: string;
  }>;
}

export default function StudentStudyHubPage() {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<string>("notes");
  const [selectedTopicFilter, setSelectedTopicFilter] = useState<string>("all");

  const studyQuery = useQuery({
    queryKey: ["student", "study-subjects"],
    queryFn: () =>
      apiFetch<{
        department: { id: string; code: string; name: string } | null;
        onboardingCompleted: boolean;
        subjects: StudySubjectItem[];
      }>("/api/study/subjects"),
  });

  const subjects = useMemo(() => studyQuery.data?.subjects ?? [], [studyQuery.data]);
  const department = studyQuery.data?.department ?? null;
  const effectiveSubjectId = selectedSubjectId || subjects[0]?.id || "";

  const activeSubject = useMemo(
    () => subjects.find((s) => s.id === effectiveSubjectId) ?? subjects[0] ?? null,
    [subjects, effectiveSubjectId]
  );

  const subjectNotesQuery = useQuery({
    queryKey: ["student", "subject-notes", activeSubject?.id],
    enabled: Boolean(activeSubject?.id),
    queryFn: () =>
      apiFetch<{
        subject: { id: string; title: string };
        topics: SubjectTopicNotesGroup[];
      }>(`/api/subjects/${activeSubject!.id}/notes`),
  });

  const topicGroupsWithNotes = useMemo(
    () => (subjectNotesQuery.data?.topics ?? []).filter((t) => t.notes.length > 0),
    [subjectNotesQuery.data]
  );

  const filteredTopicGroups = useMemo(() => {
    if (selectedTopicFilter === "all") return topicGroupsWithNotes;
    return topicGroupsWithNotes.filter((t) => t.id === selectedTopicFilter);
  }, [topicGroupsWithNotes, selectedTopicFilter]);

  const totalSubjectNotes = useMemo(
    () => topicGroupsWithNotes.reduce((acc, t) => acc + t.notes.length, 0),
    [topicGroupsWithNotes]
  );

  const masteryPct =
    activeSubject && activeSubject.topicsCount > 0
      ? Math.round((activeSubject.masteredCount / activeSubject.topicsCount) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={department ? `${department.name} Department · Study` : "Study"}
        title="Study"
        description="Access structured Study Notes, practise questions, and complete qualifying assessments for your selected subjects."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {department && (
              <Badge variant="secondary" className="gap-1">
                <Building2 className="h-3 w-3 text-primary" />
                {department.name}
              </Badge>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link href="/profile">Manage Subjects</Link>
            </Button>
          </div>
        }
      />

      {studyQuery.isLoading ? (
        <div className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1">
            <Skeleton className="h-10 w-32 rounded-lg" />
            <Skeleton className="h-10 w-32 rounded-lg" />
            <Skeleton className="h-10 w-28 rounded-lg" />
          </div>
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      ) : subjects.length === 0 ? (
        <EmptyState
          icon={<GraduationCap className="h-5 w-5" />}
          title="No selected subjects available"
          description="Select your subjects in your academic profile to access Study Notes, Practice, and Assessments."
          action={
            <Button asChild size="sm">
              <Link href="/profile">Configure Subjects</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Subject Selector Strip */}
          <div
            className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
            role="tablist"
            aria-label="Select subject"
          >
            {subjects.map((subject) => {
              const active = subject.id === activeSubject?.id;
              const pct =
                subject.topicsCount > 0
                  ? Math.round((subject.masteredCount / subject.topicsCount) * 100)
                  : 0;
              return (
                <button
                  key={subject.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedSubjectId(subject.id);
                    setSelectedTopicFilter("all");
                  }}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer",
                    active
                      ? "border-primary bg-accent text-accent-foreground font-semibold"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                  )}
                >
                  <span>{subject.title}</span>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      active ? "text-primary" : "text-muted-foreground"
                    )}
                  >
                    {pct}%
                  </span>
                </button>
              );
            })}
          </div>

          {activeSubject && (
            <div className="space-y-5">
              {/* Clean Subject Summary Bar */}
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-foreground">
                      {activeSubject.title}
                    </h2>
                    <Badge
                      variant={masteryPct === 100 && activeSubject.topicsCount > 0 ? "success" : "secondary"}
                      className="tabular-nums"
                    >
                      {activeSubject.masteredCount}/{activeSubject.topicsCount} topics mastered
                    </Badge>
                  </div>
                  {activeSubject.description && (
                    <p className="text-xs text-muted-foreground">{activeSubject.description}</p>
                  )}
                </div>
                <div className="w-full sm:w-48 shrink-0 space-y-1">
                  <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                    <span>Mastery Progress</span>
                    <span className="font-medium text-foreground">{masteryPct}%</span>
                  </div>
                  <Progress value={masteryPct} />
                </div>
              </div>

              {/* Three Sections: 1. Notes · 2. Practice · 3. Assessments */}
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList>
                  <TabsTrigger value="notes" className="gap-1.5">
                    <FileText className="h-3.5 w-3.5" />
                    Notes ({activeSubject.publishedNotesCount})
                  </TabsTrigger>
                  <TabsTrigger value="practice" className="gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    Practice ({activeSubject.practiceQuestionsCount})
                  </TabsTrigger>
                  <TabsTrigger value="assessments" className="gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" />
                    Assessments ({activeSubject.topics.length})
                  </TabsTrigger>
                </TabsList>

                {/* 1. NOTES (Grouped by Topic) */}
                <TabsContent value="notes" className="space-y-4">
                  {subjectNotesQuery.isLoading ? (
                    <Skeleton className="h-40 w-full rounded-xl" />
                  ) : totalSubjectNotes === 0 ? (
                    <EmptyState
                      icon={<FileText className="h-5 w-5" />}
                      title={`No published notes for ${activeSubject.title} yet`}
                      description="Structured academic study notes with numbered points, equations, and chemical reactions will appear here once published by an instructor."
                    />
                  ) : (
                    <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
                      {topicGroupsWithNotes.length > 1 && (
                        <>
                          {/* Mobile Compact Topic Selector */}
                          <div className="lg:hidden">
                            <Select
                              aria-label="Filter notes by topic"
                              value={selectedTopicFilter}
                              onChange={(e) => setSelectedTopicFilter(e.target.value)}
                            >
                              <option value="all">All Topics ({totalSubjectNotes} notes)</option>
                              {topicGroupsWithNotes.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.displayOrder}. {t.title} ({t.notes.length})
                                </option>
                              ))}
                            </Select>
                          </div>

                          {/* Desktop Topic Sidebar */}
                          <aside className="hidden lg:block lg:col-span-4 rounded-xl border border-border bg-card p-2.5 space-y-1">
                            <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                              Topics
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedTopicFilter("all")}
                              className={cn(
                                "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer",
                                selectedTopicFilter === "all"
                                  ? "bg-accent text-accent-foreground"
                                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                              )}
                            >
                              <span>All Topics</span>
                              <span className="tabular-nums">{totalSubjectNotes}</span>
                            </button>
                            {topicGroupsWithNotes.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setSelectedTopicFilter(t.id)}
                                className={cn(
                                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer",
                                  selectedTopicFilter === t.id
                                    ? "bg-accent text-accent-foreground"
                                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                                )}
                              >
                                <span className="truncate">
                                  {t.displayOrder}. {t.title}
                                </span>
                                <span className="shrink-0 tabular-nums">{t.notes.length}</span>
                              </button>
                            ))}
                          </aside>
                        </>
                      )}

                      <div
                        className={cn(
                          "min-w-0 space-y-4",
                          topicGroupsWithNotes.length > 1 ? "lg:col-span-8" : "lg:col-span-12"
                        )}
                      >
                        {filteredTopicGroups.map((topicGroup) => (
                          <div
                            key={topicGroup.id}
                            className="overflow-hidden rounded-xl border border-border bg-card"
                          >
                            <div className="border-b border-border/80 bg-secondary/35 px-4 py-2.5">
                              <p className="text-xs font-semibold text-foreground">
                                Topic {topicGroup.displayOrder}: {topicGroup.title}
                              </p>
                            </div>
                            <div className="divide-y divide-border/80">
                              {topicGroup.notes.map((note) => (
                                <Link
                                  key={note.id}
                                  href={`/notes?noteId=${encodeURIComponent(note.id)}`}
                                  className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-secondary/40 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                      {note.title}
                                    </p>
                                    {note.summary && (
                                      <p className="line-clamp-1 text-xs text-muted-foreground">
                                        {note.summary}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                                    <span className="tabular-nums">
                                      {note.pointsCount} point{note.pointsCount === 1 ? "" : "s"}
                                    </span>
                                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                                      Read Note
                                      <ArrowRight className="h-3.5 w-3.5" />
                                    </span>
                                  </div>
                                </Link>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </TabsContent>

                {/* 2. PRACTICE */}
                <TabsContent value="practice" className="space-y-3">
                  {activeSubject.practiceQuestionsCount === 0 ? (
                    <EmptyState
                      icon={<Sparkles className="h-5 w-5" />}
                      title={`No practice questions published for ${activeSubject.title} yet`}
                      description="Once practice sets are published for this subject, you can practise randomized questions here without affecting your mastery record."
                    />
                  ) : (
                    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Sparkles className="h-4 w-4 text-primary" />
                          <h3 className="text-sm font-semibold text-foreground">
                            Practice Question Bank — {activeSubject.title}
                          </h3>
                          <Badge variant="secondary" className="tabular-nums">
                            {activeSubject.practiceQuestionsCount} questions ·{" "}
                            {activeSubject.practiceSetsCount} set
                            {activeSubject.practiceSetsCount === 1 ? "" : "s"}
                          </Badge>
                        </div>
                        <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
                          Practise randomized questions with immediate answer verification. Practice
                          sessions do not alter your 90% mastery qualification or rankings.
                        </p>
                      </div>
                      <Button asChild className="shrink-0">
                        <Link href={`/practice?subjectId=${encodeURIComponent(activeSubject.id)}`}>
                          Start Practice
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  )}
                </TabsContent>

                {/* 3. ASSESSMENTS */}
                <TabsContent value="assessments" className="space-y-3">
                  {activeSubject.topics.length === 0 ||
                  activeSubject.topics.every((t) => !t.hasActiveQuestionSet) ? (
                    <EmptyState
                      icon={<BookOpen className="h-5 w-5" />}
                      title={`No active assessments for ${activeSubject.title} yet`}
                      description="Structured topic assessments will appear here once published by an administrator."
                    />
                  ) : (
                    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                      {activeSubject.topics.map((topic) => {
                        const isLocked = topic.state === "locked";
                        const isMastered = topic.state === "mastered";
                        return (
                          <div
                            key={topic.id}
                            className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-start gap-3">
                              <span
                                className={cn(
                                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-semibold tabular-nums",
                                  isMastered
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : isLocked
                                      ? "bg-secondary text-muted-foreground border border-border"
                                      : "bg-accent text-primary border border-primary/20"
                                )}
                              >
                                {isMastered ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                ) : isLocked ? (
                                  <Lock className="h-3.5 w-3.5" />
                                ) : (
                                  topic.displayOrder
                                )}
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="truncate text-sm font-semibold text-foreground">
                                    {topic.title}
                                  </p>
                                  <Badge
                                    variant={
                                      isMastered
                                        ? "success"
                                        : isLocked
                                          ? "outline"
                                          : topic.state === "in_progress" ||
                                              topic.state === "completed"
                                            ? "warning"
                                            : "default"
                                    }
                                  >
                                    {isMastered
                                      ? "Mastered ≥ 90%"
                                      : isLocked
                                        ? "Locked"
                                        : !topic.hasActiveQuestionSet
                                          ? "No Questions Yet"
                                          : topic.state === "in_progress"
                                            ? "In Progress"
                                            : topic.state === "completed"
                                              ? "Below 90%"
                                              : "Available"}
                                  </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground tabular-nums">
                                  {topic.latestScore !== null
                                    ? `Latest score: ${formatPercent(topic.latestScore)} · ${topic.completedAttemptsCount} attempt${topic.completedAttemptsCount === 1 ? "" : "s"}`
                                    : "Score 90% or higher on your latest attempt to permanently unlock the next topic"}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2 pl-10 sm:pl-0">
                              {isLocked ? (
                                <Button size="sm" variant="outline" disabled>
                                  <Lock className="h-3.5 w-3.5" />
                                  Need 90% prior
                                </Button>
                              ) : !topic.hasActiveQuestionSet ? (
                                <Button size="sm" variant="outline" disabled>
                                  Unavailable
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant={isMastered ? "outline" : "default"}
                                  asChild
                                >
                                  <Link href={`/topics/${topic.id}/assess`}>
                                    {isMastered ? (
                                      <>
                                        <RotateCcw className="h-3.5 w-3.5" />
                                        Retake
                                      </>
                                    ) : (
                                      <>
                                        <PlayCircle className="h-3.5 w-3.5" />
                                        {topic.state === "in_progress"
                                          ? "Resume"
                                          : "Start Assessment"}
                                      </>
                                    )}
                                  </Link>
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
