"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, ArrowUp, ArrowDown, Upload, Trash2, ChevronRight, FileQuestion } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { MathText } from "@/components/math/MathText";
import { QuestionEditorDialog } from "@/components/admin/QuestionEditorDialog";
import { cn } from "@/lib/utils/cn";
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
  description: string;
  display_order: number;
  is_published: boolean;
}

interface TopicItem {
  id: string;
  subject_id: string;
  title: string;
  description: string;
  display_order: number;
  is_published: boolean;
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
  question_type: string;
  prompt_markdown: string;
  difficulty: string;
  status: string;
}

export default function AdminCurriculumPage() {
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<string>("");
  const [questionSets, setQuestionSets] = useState<QuestionSetItem[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string>("");
  const [questions, setQuestions] = useState<QuestionRow[]>([]);

  const [newSubjectTitle, setNewSubjectTitle] = useState("");
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [newSetTitle, setNewSetTitle] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  const loadSubjects = useCallback(async () => {
    const res = await fetch("/api/admin/subjects");
    const data = await res.json();
    const list = (data.subjects ?? []) as SubjectItem[];
    setSubjects(list);
    if (list[0] && !selectedSubjectId) {
      setSelectedSubjectId(list[0].id);
    }
  }, [selectedSubjectId]);

  const loadTopics = useCallback(async (subjectId: string) => {
    if (!subjectId) {
      setTopics([]);
      return;
    }
    const res = await fetch(`/api/admin/topics?subjectId=${subjectId}`);
    const data = await res.json();
    const list = (data.topics ?? []) as TopicItem[];
    setTopics(list);
    if (list[0]) setSelectedTopicId(list[0].id);
    else setSelectedTopicId("");
  }, []);

  const loadSets = useCallback(async (topicId: string) => {
    if (!topicId) {
      setQuestionSets([]);
      return;
    }
    const res = await fetch(`/api/admin/question-sets?topicId=${topicId}`);
    const data = await res.json();
    const list = (data.questionSets ?? []) as QuestionSetItem[];
    setQuestionSets(list);
    if (list[0]) setSelectedSetId(list[0].id);
    else setSelectedSetId("");
  }, []);

  const loadQuestions = useCallback(async (setId: string) => {
    if (!setId) {
      setQuestions([]);
      return;
    }
    const res = await fetch(`/api/admin/questions?questionSetId=${setId}`);
    const data = await res.json();
    setQuestions(data.questions ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/subjects")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = (data.subjects ?? []) as SubjectItem[];
        setSubjects(list);
        if (list[0]) setSelectedSubjectId((prev) => prev || list[0]!.id);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedSubjectId) return;
    let active = true;
    fetch(`/api/admin/topics?subjectId=${selectedSubjectId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = (data.topics ?? []) as TopicItem[];
        setTopics(list);
        setSelectedTopicId(list[0]?.id ?? "");
      });
    return () => {
      active = false;
    };
  }, [selectedSubjectId]);

  useEffect(() => {
    if (!selectedTopicId) return;
    let active = true;
    fetch(`/api/admin/question-sets?topicId=${selectedTopicId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = (data.questionSets ?? []) as QuestionSetItem[];
        setQuestionSets(list);
        setSelectedSetId(list[0]?.id ?? "");
      });
    return () => {
      active = false;
    };
  }, [selectedTopicId]);

  useEffect(() => {
    if (!selectedSetId) return;
    let active = true;
    fetch(`/api/admin/questions?questionSetId=${selectedSetId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setQuestions(data.questions ?? []);
      });
    return () => {
      active = false;
    };
  }, [selectedSetId]);

  async function createSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubjectTitle.trim()) return;
    const res = await fetch("/api/admin/subjects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newSubjectTitle.trim(),
        displayOrder: subjects.length + 1,
        isPublished: true,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setNewSubjectTitle("");
      await loadSubjects();
      setSelectedSubjectId(data.subject.id);
    }
  }

  async function createTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSubjectId || !newTopicTitle.trim()) return;
    const res = await fetch("/api/admin/topics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: selectedSubjectId,
        title: newTopicTitle.trim(),
        displayOrder: topics.length + 1,
        isPublished: true,
      }),
    });
    if (res.ok) {
      setNewTopicTitle("");
      loadTopics(selectedSubjectId);
    }
  }

  async function moveTopic(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= topics.length) return;
    const reordered = [...topics];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved!);
    setTopics(reordered);

    await fetch("/api/admin/topics/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: selectedSubjectId,
        orderedTopicIds: reordered.map((t) => t.id),
      }),
    });
    loadTopics(selectedSubjectId);
  }

  async function createSet(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTopicId || !newSetTitle.trim()) return;
    const res = await fetch("/api/admin/question-sets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topicId: selectedTopicId,
        title: newSetTitle.trim(),
        isActive: true,
        isPublished: true,
      }),
    });
    if (res.ok) {
      setNewSetTitle("");
      loadSets(selectedTopicId);
    }
  }

  async function deleteQuestion(id: string) {
    await fetch(`/api/admin/questions/${id}`, { method: "DELETE" });
    loadQuestions(selectedSetId);
  }

  async function handleBulkImport() {
    if (!selectedSetId) return;
    setFeedback(null);
    try {
      const parsed = JSON.parse(importJson);
      const res = await fetch("/api/admin/questions/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionSetId: selectedSetId,
          questions: Array.isArray(parsed) ? parsed : parsed.questions,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "destructive", text: data.error ?? "Bulk import failed." });
        return;
      }
      setFeedback({
        type: "success",
        text: `Imported ${data.importedCount} question(s) (${data.failedCount} failed).`,
      });
      setImportOpen(false);
      setImportJson("");
      loadQuestions(selectedSetId);
    } catch {
      setFeedback({ type: "destructive", text: "Invalid JSON syntax." });
    }
  }

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId);
  const activeTopic = topics.find((t) => t.id === selectedTopicId);
  const activeSet = questionSets.find((qs) => qs.id === selectedSetId);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">Authoring</p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Curriculum &amp; Question Bank
        </h1>
        <p className="text-sm text-muted-foreground">
          Organize Subjects, Ordered Topics, Question Sets, and server-verified Answer Keys.
        </p>
      </div>

      {/* Active Selection Breadcrumb */}
      {(activeSubject || activeTopic || activeSet) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-card px-4 py-2.5 text-xs">
          <span className="font-semibold uppercase tracking-wider text-muted-foreground mr-1">
            Selection:
          </span>
          {activeSubject && (
            <span className="font-medium text-foreground">{activeSubject.title}</span>
          )}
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
        </div>
      )}

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Subjects */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Subjects</CardTitle>
            <CardDescription>Create and select a subject</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={createSubject} className="flex gap-2">
              <Input
                placeholder="New subject title..."
                value={newSubjectTitle}
                onChange={(e) => setNewSubjectTitle(e.target.value)}
              />
              <Button type="submit" size="icon" aria-label="Add subject">
                <Plus className="h-4 w-4" />
              </Button>
            </form>
            <div className="space-y-1.5">
              {subjects.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">No subjects yet.</p>
              ) : (
                subjects.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSubjectId(s.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-all cursor-pointer",
                      selectedSubjectId === s.id
                        ? "border-primary bg-accent font-medium text-foreground shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-border/90 hover:bg-secondary/60"
                    )}
                  >
                    <span className="truncate">{s.title}</span>
                    <Badge variant={s.is_published ? "success" : "outline"} className="shrink-0">
                      {s.is_published ? "Published" : "Draft"}
                    </Badge>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Topics */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Ordered Topics</CardTitle>
            <CardDescription>Order determines sequential unlocking</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={createTopic} className="flex gap-2">
              <Input
                placeholder="New topic title..."
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                disabled={!selectedSubjectId}
              />
              <Button type="submit" size="icon" disabled={!selectedSubjectId} aria-label="Add topic">
                <Plus className="h-4 w-4" />
              </Button>
            </form>
            <div className="space-y-1.5">
              {topics.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {selectedSubjectId ? "No topics in this subject." : "Select a subject first."}
                </p>
              ) : (
                topics.map((t, idx) => (
                  <div
                    key={t.id}
                    className={cn(
                      "flex items-center justify-between gap-1 rounded-xl border px-2.5 py-2 text-sm transition-all",
                      selectedTopicId === t.id
                        ? "border-primary bg-accent shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-border/90 hover:bg-secondary/45"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedTopicId(t.id)}
                      className="flex-1 truncate text-left font-medium cursor-pointer"
                    >
                      <span className="mr-1.5 text-xs text-muted-foreground tabular-nums">
                        {idx + 1}.
                      </span>
                      {t.title}
                    </button>
                    <div className="flex items-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        aria-label={`Move ${t.title} up`}
                        disabled={idx === 0}
                        onClick={() => moveTopic(idx, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        aria-label={`Move ${t.title} down`}
                        disabled={idx === topics.length - 1}
                        onClick={() => moveTopic(idx, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Question Sets */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">3. Question Sets</CardTitle>
            <CardDescription>Active set used for topic assessment</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={createSet} className="flex gap-2">
              <Input
                placeholder="New question set..."
                value={newSetTitle}
                onChange={(e) => setNewSetTitle(e.target.value)}
                disabled={!selectedTopicId}
              />
              <Button type="submit" size="icon" disabled={!selectedTopicId} aria-label="Add question set">
                <Plus className="h-4 w-4" />
              </Button>
            </form>
            <div className="space-y-1.5">
              {questionSets.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {selectedTopicId ? "No question sets yet." : "Select a topic first."}
                </p>
              ) : (
                questionSets.map((qs) => (
                  <button
                    key={qs.id}
                    type="button"
                    onClick={() => setSelectedSetId(qs.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-all cursor-pointer",
                      selectedSetId === qs.id
                        ? "border-primary bg-accent font-medium text-foreground shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-border/90 hover:bg-secondary/60"
                    )}
                  >
                    <span className="truncate">{qs.title}</span>
                    <Badge variant={qs.is_active ? "success" : "outline"} className="shrink-0">
                      {qs.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Questions in Selected Set */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70">
          <div>
            <CardTitle className="text-base tabular-nums">
              4. Questions ({questions.length})
            </CardTitle>
            <CardDescription>
              Author MCQ, short-answer, numerical, KaTeX math, and image-based questions.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!selectedSetId}
              onClick={() => setImportOpen(true)}
            >
              <Upload className="h-4 w-4" /> Bulk Import JSON
            </Button>
            <Button disabled={!selectedSetId} onClick={() => setEditorOpen(true)}>
              <Plus className="h-4 w-4" /> New Question
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2.5 pt-4">
          {!selectedSetId ? (
            <EmptyState
              icon={<FileQuestion className="h-5 w-5" />}
              title="No question set selected"
              description="Select or create a question set above to author or import questions."
            />
          ) : questions.length === 0 ? (
            <EmptyState
              icon={<FileQuestion className="h-5 w-5" />}
              title="No questions in this set yet"
              description="Add your first question manually or bulk import a JSON array."
              action={
                <Button size="sm" onClick={() => setEditorOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> New Question
                </Button>
              }
            />
          ) : (
            questions.map((q, i) => (
              <div
                key={q.id}
                className="flex items-start justify-between gap-4 rounded-xl border border-border/90 bg-background/40 p-3.5 text-sm transition-colors hover:bg-secondary/35"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      Q{i + 1}
                    </span>
                    <Badge variant="outline" className="capitalize">
                      {q.question_type.replace("_", " ")}
                    </Badge>
                    <Badge variant="secondary" className="capitalize">
                      {q.difficulty}
                    </Badge>
                    <Badge variant={q.status === "published" ? "success" : "warning"}>
                      {q.status}
                    </Badge>
                  </div>
                  <div className="text-foreground line-clamp-2">
                    <MathText text={q.prompt_markdown} />
                  </div>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete question ${i + 1}`}
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => deleteQuestion(q.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {selectedSetId && (
        <QuestionEditorDialog
          open={editorOpen}
          onOpenChange={setEditorOpen}
          endpointUrl="/api/admin/questions"
          setIdFieldName="questionSetId"
          targetSetId={selectedSetId}
          onSaved={() => loadQuestions(selectedSetId)}
        />
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk Import Questions (JSON)</DialogTitle>
            <DialogDescription>
              Paste an array of question objects matching the question schema.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              className="min-h-50 font-mono text-xs"
              placeholder='[{"questionType":"short_answer","promptMarkdown":"Capital of France?","status":"published","shortAnswers":{"expected":"Paris","alternatives":[]}}]'
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleBulkImport}>Import Questions</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
