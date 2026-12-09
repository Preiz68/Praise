"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Plus,
  Upload,
  Trash2,
  ChevronRight,
  FileQuestion,
  Search,
  Edit3,
  Copy,
  BookOpen,
  History,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { MathText } from "@/components/math/MathText";
import { QuestionEditorDialog } from "@/components/admin/QuestionEditorDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SubjectItem {
  id: string;
  title: string;
  is_archived?: boolean;
}

interface TopicItem {
  id: string;
  subject_id: string;
  title: string;
  is_archived?: boolean;
}

interface QuestionSetItem {
  id: string;
  topic_id: string;
  title: string;
  is_active: boolean;
  is_published: boolean;
}

interface QuestionRow {
  id: string;
  question_set_id: string;
  subject_id?: string | null;
  topic_id?: string | null;
  subject_title?: string | null;
  topic_title?: string | null;
  question_set_title?: string | null;
  question_type: string;
  prompt_markdown: string;
  difficulty: string;
  marks?: number;
  status: string;
  created_at?: string;
}

const PAGE_SIZE = 25;

export default function AdminQuestionBankStudioPage() {
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [questionSets, setQuestionSets] = useState<QuestionSetItem[]>([]);
  const [allSets, setAllSets] = useState<QuestionSetItem[]>([]);

  // Filters
  const [subjectId, setSubjectId] = useState("");
  const [topicId, setTopicId] = useState("");
  const [questionSetId, setQuestionSetId] = useState("");
  const [questionType, setQuestionType] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [loading, setLoading] = useState(true);

  // Selection & Editor
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveTargetSetId, setMoveTargetSetId] = useState("");
  const [newSetTitle, setNewSetTitle] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  useEffect(() => {
    Promise.all([
      fetch("/api/admin/subjects").then((r) => r.json()),
      fetch("/api/admin/question-sets").then((r) => r.json()),
    ]).then(([subData, setData]) => {
      setSubjects(subData.subjects ?? []);
      setAllSets(setData.questionSets ?? []);
    });
  }, []);

  useEffect(() => {
    if (!subjectId) return;
    let active = true;
    fetch(`/api/admin/topics?subjectId=${subjectId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setTopics(data.topics ?? []);
        setTopicId("");
      });
    return () => {
      active = false;
    };
  }, [subjectId]);

  useEffect(() => {
    if (!topicId) return;
    let active = true;
    fetch(`/api/admin/question-sets?topicId=${topicId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = (data.questionSets ?? []) as QuestionSetItem[];
        setQuestionSets(list);
        setQuestionSetId("");
      });
    return () => {
      active = false;
    };
  }, [topicId]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (subjectId) params.set("subjectId", subjectId);
      if (topicId) params.set("topicId", topicId);
      if (questionSetId) params.set("questionSetId", questionSetId);
      if (questionType !== "all") params.set("questionType", questionType);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (difficultyFilter !== "all") params.set("difficulty", difficultyFilter);
      if (search.trim()) params.set("search", search.trim());
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(page * PAGE_SIZE));

      const res = await fetch(`/api/admin/questions?${params.toString()}`);
      const data = await res.json();
      setQuestions(data.questions ?? []);
      setTotalQuestions(Number(data.total ?? 0));
    } finally {
      setLoading(false);
    }
  }, [
    subjectId,
    topicId,
    questionSetId,
    questionType,
    statusFilter,
    difficultyFilter,
    search,
    page,
  ]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (subjectId) params.set("subjectId", subjectId);
    if (topicId) params.set("topicId", topicId);
    if (questionSetId) params.set("questionSetId", questionSetId);
    if (questionType !== "all") params.set("questionType", questionType);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (difficultyFilter !== "all") params.set("difficulty", difficultyFilter);
    if (search.trim()) params.set("search", search.trim());
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(page * PAGE_SIZE));

    fetch(`/api/admin/questions?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setQuestions(data.questions ?? []);
        setTotalQuestions(Number(data.total ?? 0));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    subjectId,
    topicId,
    questionSetId,
    questionType,
    statusFilter,
    difficultyFilter,
    search,
    page,
  ]);

  async function runBulkAction(
    action: "move" | "set_difficulty" | "set_marks" | "set_status" | "duplicate" | "delete",
    extra?: { targetQuestionSetId?: string; difficulty?: string; marks?: number; status?: string }
  ) {
    if (selectedIds.size === 0) return;
    setFeedback(null);
    const res = await fetch("/api/admin/questions/bulk-action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        questionIds: Array.from(selectedIds),
        action,
        ...extra,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback({ type: "destructive", text: data.error ?? "Bulk action failed." });
      return;
    }
    setSelectedIds(new Set());
    setMoveModalOpen(false);
    if (action === "delete") {
      const deletedCount = Number(data.deletedCount ?? 0);
      const archivedCount = Number(data.archivedCount ?? 0);
      const parts: string[] = [];
      if (deletedCount > 0) parts.push(`Deleted ${deletedCount} question(s)`);
      if (archivedCount > 0) {
        parts.push(`archived ${archivedCount} question(s) with existing student responses`);
      }
      setFeedback({
        type: "success",
        text: parts.length > 0 ? `${parts.join(", ")}.` : `Updated ${data.affectedCount} question(s).`,
      });
    } else {
      setFeedback({
        type: "success",
        text: `Updated ${data.affectedCount} question(s).`,
      });
    }
    loadQuestions();
  }

  async function deleteSingleQuestion(id: string) {
    setFeedback(null);
    setDeletingId(id);
    try {
      const res = await fetch(`/api/admin/questions/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "destructive",
          text: data.error ?? "Failed to delete question.",
        });
        return;
      }
      setSelectedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setFeedback({
        type: "success",
        text: data.archived
          ? "Question archived (it already has student responses, so it cannot be permanently deleted)."
          : "Question permanently deleted.",
      });
      await loadQuestions();
    } catch {
      setFeedback({
        type: "destructive",
        text: "Network error while deleting question.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function createQuickSet(e: React.FormEvent) {
    e.preventDefault();
    if (!topicId || !newSetTitle.trim()) return;
    const res = await fetch("/api/admin/question-sets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topicId,
        title: newSetTitle.trim(),
        isActive: true,
        isPublished: true,
      }),
    });
    const data = await res.json();
    if (res.ok && data.questionSet) {
      setNewSetTitle("");
      setQuestionSets((prev) => [...prev, data.questionSet]);
      setAllSets((prev) => [...prev, data.questionSet]);
      setQuestionSetId(data.questionSet.id);
    }
  }

  const activeSubject = subjects.find((s) => s.id === subjectId);
  const activeTopic = topics.find((t) => t.id === topicId);
  const activeSet = questionSets.find((qs) => qs.id === questionSetId);
  const totalPages = Math.max(1, Math.ceil(totalQuestions / PAGE_SIZE));

  const targetSetForCreate = useMemo(
    () => questionSetId || questionSets[0]?.id || allSets[0]?.id || "",
    [questionSetId, questionSets, allSets]
  );

  return (
    <div className="space-y-6">
      {/* Studio Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Question Bank Management Studio
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Central Question Bank
          </h1>
          <p className="text-sm text-muted-foreground">
            Navigate Subject → Topic → Question Set, search globally, edit, or bulk-import questions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum/subjects">
              <BookOpen className="h-4 w-4" /> Subjects &amp; Topics
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum/import-history">
              <History className="h-4 w-4" /> Import History
            </Link>
          </Button>
          <Button asChild>
            <Link href="/admin/curriculum/bulk-import">
              <Upload className="h-4 w-4" /> Bulk Question Import
            </Link>
          </Button>
          <Button
            variant="outline"
            disabled={!targetSetForCreate}
            onClick={() => {
              setEditingQuestionId(null);
              setEditorOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add Question
          </Button>
        </div>
      </div>

      {/* Navigation Breadcrumb */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-card px-4 py-2.5 text-xs">
        <span className="font-semibold uppercase tracking-wider text-muted-foreground mr-1">
          Scope:
        </span>
        <span className="font-medium text-foreground">
          {activeSubject ? activeSubject.title : "All Subjects"}
        </span>
        {activeTopic && (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="font-medium text-foreground">{activeTopic.title}</span>
          </>
        )}
        {activeSet && (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            <Badge variant="default">{activeSet.title}</Badge>
          </>
        )}
        <span className="ml-auto text-muted-foreground tabular-nums">
          {totalQuestions} matching question(s)
        </span>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative sm:col-span-2">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by question wording, ID, subject, or topic..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by subject"
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                  {s.is_archived ? " (Archived)" : ""}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by topic"
              value={topicId}
              disabled={!subjectId}
              onChange={(e) => {
                setTopicId(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All Topics</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              aria-label="Filter by question set"
              value={questionSetId}
              disabled={!topicId}
              onChange={(e) => {
                setQuestionSetId(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All Question Sets</option>
              {questionSets.map((qs) => (
                <option key={qs.id} value={qs.id}>
                  {qs.title}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by type"
              value={questionType}
              onChange={(e) => {
                setQuestionType(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All Types</option>
              <option value="mcq">Multiple Choice</option>
              <option value="short_answer">Short Answer</option>
              <option value="numerical">Numerical</option>
              <option value="essay">Long Answer / Essay</option>
            </Select>

            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All Statuses</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="needs_review">Needs Review</option>
              <option value="archived">Archived</option>
            </Select>

            <Select
              aria-label="Filter by difficulty"
              value={difficultyFilter}
              onChange={(e) => {
                setDifficultyFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All Difficulties</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>

            <Button
              variant="outline"
              onClick={() => {
                setSubjectId("");
                setTopicId("");
                setQuestionSetId("");
                setQuestionType("all");
                setStatusFilter("all");
                setDifficultyFilter("all");
                setSearch("");
                setPage(0);
              }}
            >
              Reset Filters
            </Button>
          </div>

          {topicId && (
            <form onSubmit={createQuickSet} className="flex flex-wrap gap-2 pt-1 border-t border-border/60">
              <Input
                placeholder="New question set title in selected topic..."
                value={newSetTitle}
                onChange={(e) => setNewSetTitle(e.target.value)}
                className="max-w-sm h-9 text-xs"
              />
              <Button type="submit" size="sm" variant="outline">
                <Plus className="h-3.5 w-3.5" /> Create Question Set
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Bulk Selection Bar */}
      {selectedIds.size > 0 && (
        <Card className="border-primary/40 bg-accent/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
            <span className="font-semibold">{selectedIds.size} question(s) selected</span>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setMoveModalOpen(true)}>
                Move Set
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => runBulkAction("set_status", { status: "published" })}
              >
                Publish
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => runBulkAction("set_status", { status: "draft" })}
              >
                Set Draft
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => runBulkAction("set_status", { status: "archived" })}
              >
                Archive
              </Button>
              <Button size="sm" variant="outline" onClick={() => runBulkAction("duplicate")}>
                Duplicate
              </Button>
              <Button size="sm" variant="destructive" onClick={() => runBulkAction("delete")}>
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Question List */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Questions</CardTitle>
              <CardDescription>
                Showing page {page + 1} of {totalPages}
              </CardDescription>
            </div>
            {questions.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (selectedIds.size === questions.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(questions.map((q) => q.id)));
                  }
                }}
              >
                {selectedIds.size === questions.length ? "Deselect Page" : "Select Page"}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {loading ? (
            <div className="flex items-center justify-center py-14 text-sm text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading question bank...
            </div>
          ) : questions.length === 0 ? (
            <EmptyState
              icon={<FileQuestion className="h-6 w-6" />}
              title="No questions match your filters"
              description="Use Bulk Question Import to paste 50–150+ questions at once, or add a single question."
              action={
                <Button asChild>
                  <Link href="/admin/curriculum/bulk-import">
                    <Upload className="h-4 w-4" /> Open Bulk Import
                  </Link>
                </Button>
              }
            />
          ) : (
            questions.map((q) => (
              <div
                key={q.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border/80 bg-card p-4 transition-colors hover:bg-secondary/20"
              >
                <div className="flex items-start gap-3 flex-1 min-w-[260px]">
                  <input
                    type="checkbox"
                    aria-label={`Select question ${q.id}`}
                    checked={selectedIds.has(q.id)}
                    onChange={(e) => {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(q.id);
                        else next.delete(q.id);
                        return next;
                      });
                    }}
                    className="mt-1 h-4 w-4 rounded border-border"
                  />
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="capitalize">
                        {q.question_type.replace("_", " ")}
                      </Badge>
                      <Badge variant="secondary" className="capitalize">
                        {q.difficulty}
                      </Badge>
                      <Badge variant="outline" className="tabular-nums">
                        {q.marks ?? 1} mk
                      </Badge>
                      <Badge
                        variant={
                          q.status === "published"
                            ? "success"
                            : q.status === "needs_review"
                              ? "warning"
                              : "secondary"
                        }
                        className="capitalize"
                      >
                        {q.status.replace("_", " ")}
                      </Badge>
                      {(q.subject_title || q.topic_title) && (
                        <span className="text-[11px] text-muted-foreground">
                          {q.subject_title ?? "Subject"} → {q.topic_title ?? "Topic"}
                          {q.question_set_title ? ` → ${q.question_set_title}` : ""}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-foreground">
                      <MathText text={q.prompt_markdown} />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingQuestionId(q.id);
                      setEditorOpen(true);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Duplicate question"
                    onClick={async () => {
                      await fetch("/api/admin/questions/bulk-action", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ questionIds: [q.id], action: "duplicate" }),
                      });
                      loadQuestions();
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Delete or archive question"
                    disabled={deletingId === q.id}
                    onClick={() => deleteSingleQuestion(q.id)}
                  >
                    {deletingId === q.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    )}
                  </Button>
                </div>
              </div>
            ))
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-3 border-t border-border/60 text-xs">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <span className="text-muted-foreground tabular-nums">
                Page {page + 1} of {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Move to Question Set Modal */}
      <Dialog open={moveModalOpen} onOpenChange={setMoveModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move Selected Questions</DialogTitle>
            <DialogDescription>
              Choose the destination Question Set for {selectedIds.size} selected question(s).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Select
              value={moveTargetSetId}
              onChange={(e) => setMoveTargetSetId(e.target.value)}
            >
              <option value="">Select destination set...</option>
              {allSets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setMoveModalOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={!moveTargetSetId}
                onClick={() =>
                  runBulkAction("move", { targetQuestionSetId: moveTargetSetId })
                }
              >
                Move Questions
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <QuestionEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        endpointUrl="/api/admin/questions"
        setIdFieldName="questionSetId"
        targetSetId={targetSetForCreate}
        questionId={editingQuestionId}
        onSaved={loadQuestions}
      />
    </div>
  );
}
