"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Sparkles, FileQuestion } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { MathText } from "@/components/math/MathText";
import { QuestionEditorDialog } from "@/components/admin/QuestionEditorDialog";
import { cn } from "@/lib/utils/cn";

export default function AdminPracticeBankPage() {
  const [subjects, setSubjects] = useState<{ id: string; title: string }[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [sets, setSets] = useState<{ id: string; title: string; subjects?: { title?: string } }[]>(
    []
  );
  const [selectedSetId, setSelectedSetId] = useState("");
  const [questions, setQuestions] = useState<
    { id: string; question_type: string; prompt_markdown: string; status: string }[]
  >([]);
  const [newSetTitle, setNewSetTitle] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);

  const loadData = useCallback(async () => {
    const [subRes, setRes] = await Promise.all([
      fetch("/api/admin/subjects"),
      fetch("/api/admin/practice/sets"),
    ]);
    const subData = await subRes.json();
    const setData = await setRes.json();
    setSubjects(subData.subjects ?? []);
    if (subData.subjects?.[0]?.id && !selectedSubjectId) {
      setSelectedSubjectId(subData.subjects[0].id);
    }
    const setList = setData.practiceSets ?? [];
    setSets(setList);
    if (setList[0]?.id && !selectedSetId) {
      setSelectedSetId(setList[0].id);
    }
  }, [selectedSubjectId, selectedSetId]);

  const loadQuestions = useCallback(async (setId: string) => {
    if (!setId) return;
    const res = await fetch(`/api/admin/practice/questions?practiceSetId=${setId}`);
    const data = await res.json();
    setQuestions(data.questions ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/admin/subjects").then((r) => r.json()),
      fetch("/api/admin/practice/sets").then((r) => r.json()),
    ]).then(([subData, setData]) => {
      if (!active) return;
      setSubjects(subData.subjects ?? []);
      if (subData.subjects?.[0]?.id) {
        setSelectedSubjectId((prev) => prev || subData.subjects[0].id);
      }
      const setList = setData.practiceSets ?? [];
      setSets(setList);
      if (setList[0]?.id) {
        setSelectedSetId((prev) => prev || setList[0].id);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedSetId) return;
    let active = true;
    fetch(`/api/admin/practice/questions?practiceSetId=${selectedSetId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setQuestions(data.questions ?? []);
      });
    return () => {
      active = false;
    };
  }, [selectedSetId]);

  async function createPracticeSet(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSubjectId || !newSetTitle.trim()) return;
    const res = await fetch("/api/admin/practice/sets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: selectedSubjectId,
        title: newSetTitle.trim(),
        isPublished: true,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setNewSetTitle("");
      await loadData();
      setSelectedSetId(data.practiceSet.id);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          Isolated Sandbox
        </p>
        <h1 className="flex items-center gap-2.5 text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
          <Sparkles className="h-6 w-6 text-primary" />
          Independent Practice Bank
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage practice question collections strictly separated from structured assessments.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Practice Sets</CardTitle>
            <CardDescription>Create or select a practice collection</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={createPracticeSet} className="space-y-2">
              <Select
                aria-label="Select subject"
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
              >
                {subjects.length === 0 && <option value="">No subjects yet</option>}
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
              <div className="flex gap-2">
                <Input
                  placeholder="New practice set title..."
                  value={newSetTitle}
                  onChange={(e) => setNewSetTitle(e.target.value)}
                />
                <Button type="submit" size="icon" aria-label="Create practice set">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </form>

            <div className="space-y-1.5">
              {sets.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  No practice sets created yet.
                </p>
              ) : (
                sets.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSetId(s.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-all cursor-pointer",
                      selectedSetId === s.id
                        ? "border-primary bg-accent font-medium text-foreground shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-border/90 hover:bg-secondary/60"
                    )}
                  >
                    <span className="truncate">{s.title}</span>
                    <Badge variant="outline" className="shrink-0">
                      {s.subjects?.title ?? "Subject"}
                    </Badge>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70">
            <div>
              <CardTitle className="text-base tabular-nums">
                Practice Questions ({questions.length})
              </CardTitle>
              <CardDescription>Never affects structured progression or unlocks</CardDescription>
            </div>
            <Button disabled={!selectedSetId} onClick={() => setEditorOpen(true)}>
              <Plus className="h-4 w-4" /> Add Practice Question
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-4">
            {questions.length === 0 ? (
              <EmptyState
                icon={<FileQuestion className="h-5 w-5" />}
                title="No practice questions yet"
                description="Add questions to this practice set so students can drill freely."
                action={
                  selectedSetId ? (
                    <Button size="sm" onClick={() => setEditorOpen(true)}>
                      <Plus className="h-3.5 w-3.5" /> Add Practice Question
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="space-y-1.5 rounded-xl border border-border/90 bg-background/40 p-3.5 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      P{idx + 1}
                    </span>
                    <Badge variant="outline" className="capitalize">
                      {q.question_type.replace("_", " ")}
                    </Badge>
                    <Badge variant="success">{q.status}</Badge>
                  </div>
                  <div className="text-foreground">
                    <MathText text={q.prompt_markdown} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {selectedSetId && (
        <QuestionEditorDialog
          open={editorOpen}
          onOpenChange={setEditorOpen}
          endpointUrl="/api/admin/practice/questions"
          setIdFieldName="practiceQuestionSetId"
          targetSetId={selectedSetId}
          onSaved={() => loadQuestions(selectedSetId)}
        />
      )}
    </div>
  );
}
