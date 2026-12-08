"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  FolderTree,
  ArrowUp,
  ArrowDown,
  Layers,
  Upload,
  Loader2,
  BookOpen,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SubjectRow {
  id: string;
  title: string;
  subject_code?: string;
  icon?: string | null;
  description: string;
  display_order: number;
  is_published: boolean;
  is_archived?: boolean;
  updated_at?: string;
  topic_count?: number;
  question_count?: number;
  enrolled_count?: number;
}

interface TopicRow {
  id: string;
  subject_id: string;
  title: string;
  description: string;
  display_order: number;
  is_published: boolean;
  is_archived?: boolean;
  mastery_threshold?: number;
}

export default function AdminSubjectsPage() {
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  // Subject create/edit modal
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectRow | null>(null);
  const [subTitle, setSubTitle] = useState("");
  const [subCode, setSubCode] = useState("");
  const [subDesc, setSubDesc] = useState("");
  const [subOrder, setSubOrder] = useState("1");
  const [subPublished, setSubPublished] = useState(true);
  const [savingSubject, setSavingSubject] = useState(false);

  // Delete subject confirmation
  const [deleteTarget, setDeleteTarget] = useState<SubjectRow | null>(null);

  // Topic management drawer/panel
  const [managedSubject, setManagedSubject] = useState<SubjectRow | null>(null);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [newTopicDesc, setNewTopicDesc] = useState("");
  const [editingTopic, setEditingTopic] = useState<TopicRow | null>(null);
  const [pendingReorder, setPendingReorder] = useState<TopicRow[] | null>(null);

  const loadSubjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/subjects?includeStats=1");
      const data = await res.json();
      setSubjects(data.subjects ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/subjects?includeStats=1")
      .then((r) => r.json())
      .then((data) => {
        if (active) setSubjects(data.subjects ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadTopics = useCallback(async (subjectId: string) => {
    setLoadingTopics(true);
    try {
      const res = await fetch(`/api/admin/topics?subjectId=${subjectId}`);
      const data = await res.json();
      setTopics(data.topics ?? []);
    } finally {
      setLoadingTopics(false);
    }
  }, []);

  function openCreateSubject() {
    setEditingSubject(null);
    setSubTitle("");
    setSubCode("");
    setSubDesc("");
    setSubOrder(String(subjects.length + 1));
    setSubPublished(true);
    setSubjectModalOpen(true);
  }

  function openEditSubject(s: SubjectRow) {
    setEditingSubject(s);
    setSubTitle(s.title);
    setSubCode(s.subject_code ?? "");
    setSubDesc(s.description ?? "");
    setSubOrder(String(s.display_order ?? 1));
    setSubPublished(s.is_published);
    setSubjectModalOpen(true);
  }

  async function saveSubject(e: React.FormEvent) {
    e.preventDefault();
    setSavingSubject(true);
    setFeedback(null);
    try {
      const payload = {
        title: subTitle.trim(),
        subjectCode: subCode.trim(),
        description: subDesc.trim(),
        displayOrder: Number(subOrder) || 1,
        isPublished: subPublished,
      };
      const res = await fetch(
        editingSubject ? `/api/admin/subjects/${editingSubject.id}` : "/api/admin/subjects",
        {
          method: editingSubject ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "destructive", text: data.error ?? "Failed to save subject." });
        return;
      }
      setSubjectModalOpen(false);
      await loadSubjects();
      setFeedback({
        type: "success",
        text: editingSubject
          ? "Subject updated without affecting historical records."
          : "Subject created. You can now add topics and import questions.",
      });
    } finally {
      setSavingSubject(false);
    }
  }

  async function toggleArchiveSubject(s: SubjectRow) {
    const nextArchive = !s.is_archived;
    const res = await fetch(`/api/admin/subjects/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isArchived: nextArchive,
        isPublished: nextArchive ? false : true,
      }),
    });
    if (res.ok) {
      await loadSubjects();
      setFeedback({
        type: "success",
        text: nextArchive
          ? `"${s.title}" archived. Student progress and historical results are preserved.`
          : `"${s.title}" restored to active subjects.`,
      });
    }
  }

  async function confirmDeleteSubject() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/admin/subjects/${deleteTarget.id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    setDeleteTarget(null);
    if (!res.ok) {
      setFeedback({ type: "destructive", text: data.error ?? "Cannot delete subject." });
      return;
    }
    await loadSubjects();
    setFeedback({ type: "success", text: `Deleted "${deleteTarget.title}".` });
  }

  async function handleCreateTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!managedSubject || !newTopicTitle.trim()) return;
    const res = await fetch("/api/admin/topics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: managedSubject.id,
        title: newTopicTitle.trim(),
        description: newTopicDesc.trim(),
        displayOrder: topics.length + 1,
        isPublished: true,
      }),
    });
    if (res.ok) {
      setNewTopicTitle("");
      setNewTopicDesc("");
      await loadTopics(managedSubject.id);
      await loadSubjects();
    }
  }

  async function handleSaveTopicEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTopic || !managedSubject) return;
    const res = await fetch(`/api/admin/topics/${editingTopic.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: editingTopic.title.trim(),
        description: editingTopic.description.trim(),
        isPublished: editingTopic.is_published,
      }),
    });
    if (res.ok) {
      setEditingTopic(null);
      await loadTopics(managedSubject.id);
    }
  }

  async function toggleArchiveTopic(t: TopicRow) {
    if (!managedSubject) return;
    const nextArchive = !t.is_archived;
    await fetch(`/api/admin/topics/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isArchived: nextArchive,
        isPublished: nextArchive ? false : true,
      }),
    });
    await loadTopics(managedSubject.id);
    await loadSubjects();
  }

  function requestMoveTopic(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= topics.length) return;
    const next = [...topics];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    setPendingReorder(next);
  }

  async function confirmTopicReorder() {
    if (!pendingReorder || !managedSubject) return;
    await fetch("/api/admin/topics/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: managedSubject.id,
        orderedTopicIds: pendingReorder.map((t) => t.id),
      }),
    });
    setPendingReorder(null);
    await loadTopics(managedSubject.id);
  }

  const filteredSubjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subjects.filter((s) => {
      if (!showArchived && s.is_archived) return false;
      if (showArchived && !s.is_archived) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        String(s.subject_code ?? "").toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      );
    });
  }, [subjects, search, showArchived]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Academic Structure
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Subjects &amp; Topics
          </h1>
          <p className="text-sm text-muted-foreground">
            Create, edit, archive, or restore subjects and manage ordered topic progression.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum/bulk-import">
              <Upload className="h-4 w-4" /> Bulk Import
            </Link>
          </Button>
          <Button onClick={openCreateSubject}>
            <Plus className="h-4 w-4" /> Add Subject
          </Button>
        </div>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      {/* Search & Archive Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search subjects by name, code, or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={!showArchived ? "default" : "outline"}
            size="sm"
            onClick={() => setShowArchived(false)}
          >
            Active Subjects ({subjects.filter((s) => !s.is_archived).length})
          </Button>
          <Button
            variant={showArchived ? "default" : "outline"}
            size="sm"
            onClick={() => setShowArchived(true)}
          >
            Archived ({subjects.filter((s) => s.is_archived).length})
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading subjects...
        </div>
      ) : filteredSubjects.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title={showArchived ? "No archived subjects" : "No subjects found"}
          description={
            showArchived
              ? "Archived subjects appear here and preserve all historical student records."
              : "Create your first subject to organize topics and question sets."
          }
          action={
            !showArchived ? (
              <Button onClick={openCreateSubject}>
                <Plus className="h-4 w-4" /> Add Subject
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredSubjects.map((s) => (
            <Card key={s.id} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {s.subject_code && (
                        <Badge variant="outline" className="font-mono text-xs">
                          {s.subject_code}
                        </Badge>
                      )}
                      {s.is_archived ? (
                        <Badge variant="secondary">Archived</Badge>
                      ) : s.is_published ? (
                        <Badge variant="success">Active</Badge>
                      ) : (
                        <Badge variant="warning">Draft</Badge>
                      )}
                    </div>
                    <CardTitle className="text-lg">{s.title}</CardTitle>
                  </div>
                </div>
                <CardDescription className="line-clamp-2">
                  {s.description || "No description provided."}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-secondary/25 p-2.5 text-center text-xs">
                  <div>
                    <p className="text-muted-foreground">Topics</p>
                    <p className="font-bold text-sm tabular-nums">{s.topic_count ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Questions</p>
                    <p className="font-bold text-sm tabular-nums">{s.question_count ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Enrolled</p>
                    <p className="font-bold text-sm tabular-nums">{s.enrolled_count ?? 0}</p>
                  </div>
                </div>

                {s.updated_at && (
                  <p className="text-[11px] text-muted-foreground">
                    Updated {new Date(s.updated_at).toLocaleDateString()}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setManagedSubject(s);
                      loadTopics(s.id);
                    }}
                  >
                    <FolderTree className="h-3.5 w-3.5" /> Topics
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/admin/curriculum?subjectId=${s.id}`}>
                      <Layers className="h-3.5 w-3.5" /> Questions
                    </Link>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openEditSubject(s)}>
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleArchiveSubject(s)}>
                    {s.is_archived ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" /> Archive
                      </>
                    )}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Subject Dialog */}
      <Dialog open={subjectModalOpen} onOpenChange={setSubjectModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingSubject ? "Edit Subject" : "Add New Subject"}</DialogTitle>
            <DialogDescription>
              Editing subject metadata preserves all existing questions and student history.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveSubject} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="sub-title">Subject Name *</Label>
                <Input
                  id="sub-title"
                  required
                  value={subTitle}
                  onChange={(e) => setSubTitle(e.target.value)}
                  placeholder="e.g. Physics"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sub-code">Subject Code</Label>
                <Input
                  id="sub-code"
                  value={subCode}
                  onChange={(e) => setSubCode(e.target.value)}
                  placeholder="e.g. PHY-101"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sub-desc">Description</Label>
              <Textarea
                id="sub-desc"
                rows={3}
                value={subDesc}
                onChange={(e) => setSubDesc(e.target.value)}
                placeholder="Curriculum summary..."
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 items-center">
              <div className="space-y-1.5">
                <Label htmlFor="sub-order">Display Order</Label>
                <Input
                  id="sub-order"
                  type="number"
                  min={1}
                  value={subOrder}
                  onChange={(e) => setSubOrder(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-2.5 pt-5">
                <Switch
                  id="sub-pub"
                  checked={subPublished}
                  onCheckedChange={setSubPublished}
                />
                <Label htmlFor="sub-pub">Active &amp; visible to students</Label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSubjectModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingSubject}>
                {savingSubject && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingSubject ? "Save Changes" : "Create Subject"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Safe Delete Confirmation */}
      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Subject &ldquo;{deleteTarget?.title}&rdquo;?</DialogTitle>
            <DialogDescription>
              Permanent deletion is only allowed when a subject has no topics and no recorded student
              assessment history. Otherwise, archive the subject to preserve student progress.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDeleteSubject}>
              Confirm Permanent Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Topic Management Modal */}
      <Dialog open={managedSubject !== null} onOpenChange={(o) => !o && setManagedSubject(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Topics in {managedSubject?.title}</DialogTitle>
            <DialogDescription>
              Ordered progression is preserved. Reordering topics will prompt confirmation if
              student progression paths are affected.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateTopic} className="grid gap-2 sm:grid-cols-5">
            <Input
              className="sm:col-span-2"
              placeholder="New topic title..."
              value={newTopicTitle}
              onChange={(e) => setNewTopicTitle(e.target.value)}
            />
            <Input
              className="sm:col-span-2"
              placeholder="Short description..."
              value={newTopicDesc}
              onChange={(e) => setNewTopicDesc(e.target.value)}
            />
            <Button type="submit">
              <Plus className="h-4 w-4" /> Add
            </Button>
          </form>

          {loadingTopics ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading topics...</div>
          ) : topics.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No topics yet. Add the first topic above.
            </div>
          ) : (
            <div className="max-h-[380px] overflow-y-auto space-y-2 pr-1">
              {topics.map((t, idx) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-xs">
                        #{idx + 1}
                      </Badge>
                      <span className="font-medium text-sm">{t.title}</span>
                      {t.is_archived ? (
                        <Badge variant="secondary">Archived</Badge>
                      ) : t.is_published ? (
                        <Badge variant="success">Active</Badge>
                      ) : (
                        <Badge variant="warning">Draft</Badge>
                      )}
                    </div>
                    {t.description && (
                      <p className="text-xs text-muted-foreground">{t.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Move topic up"
                      disabled={idx === 0}
                      onClick={() => requestMoveTopic(idx, -1)}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Move topic down"
                      disabled={idx === topics.length - 1}
                      onClick={() => requestMoveTopic(idx, 1)}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingTopic(t)}>
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => toggleArchiveTopic(t)}>
                      {t.is_archived ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {editingTopic && (
            <form
              onSubmit={handleSaveTopicEdit}
              className="rounded-xl border border-primary/30 bg-accent/30 p-3 space-y-2"
            >
              <p className="text-xs font-semibold">Edit Topic</p>
              <Input
                value={editingTopic.title}
                onChange={(e) => setEditingTopic({ ...editingTopic, title: e.target.value })}
              />
              <Input
                value={editingTopic.description}
                onChange={(e) =>
                  setEditingTopic({ ...editingTopic, description: e.target.value })
                }
                placeholder="Description..."
              />
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setEditingTopic(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save Topic
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Topic Reorder Progression Warning */}
      <Dialog open={pendingReorder !== null} onOpenChange={(o) => !o && setPendingReorder(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Topic Order Change</DialogTitle>
            <DialogDescription>
              Changing topic order updates the progression sequence for new students. Existing
              permanent topic unlocks and student progress records will be preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPendingReorder(null)}>
              Cancel
            </Button>
            <Button onClick={confirmTopicReorder}>Confirm Reorder</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
