"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Edit3,
  Eye,
  Send,
  Archive,
  Trash2,
  ArrowUp,
  ArrowDown,
  FlaskConical,
  Calculator,
  Lightbulb,
  BookOpenCheck,
  List,
  Heading3,
  Table2,
  ImagePlus,
  ClipboardPaste,
  Loader2,
  ArrowLeft,
  Save,
  FileText,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { useAdminSubjectsQuery, useAdminTopicsQuery } from "@/hooks/queries/useAdminQueries";
import { AcademicNotePointsView } from "@/components/study-notes/AcademicNoteRenderer";
import { parseStructuredNotesText } from "@/modules/study-notes/note-parser";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  StudyNoteBlockDTO,
  StudyNoteBlockType,
  StudyNoteDetailDTO,
  StudyNotePointDTO,
  StudyNoteStatus,
  StudyNoteSummaryDTO,
} from "@/modules/study-notes/types";

const STATUS_BADGE: Record<StudyNoteStatus, "secondary" | "success" | "warning"> = {
  DRAFT: "warning",
  PUBLISHED: "success",
  ARCHIVED: "secondary",
};

const BLOCK_SPECS: Array<{
  type: StudyNoteBlockType;
  label: string;
  defaultHeading: string;
  placeholder: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    type: "REACTION",
    label: "Reaction",
    defaultHeading: "Reaction",
    placeholder: "e.g. Ca(OH)2 + 2NH4Cl -> CaCl2 + 2NH3 + 2H2O",
    icon: FlaskConical,
  },
  {
    type: "EQUATION",
    label: "Math Equation",
    defaultHeading: "Equation",
    placeholder: "e.g. K_c = \\frac{[C]^c [D]^d}{[A]^a [B]^b}",
    icon: Calculator,
  },
  {
    type: "EXPLANATION",
    label: "Explanation",
    defaultHeading: "Explanation",
    placeholder: "Explain the concept, observation, or condition...",
    icon: Lightbulb,
  },
  {
    type: "WORKED_EXAMPLE",
    label: "Worked Example",
    defaultHeading: "Worked Example",
    placeholder: "Step-by-step worked solution...",
    icon: BookOpenCheck,
  },
  {
    type: "BULLET_LIST",
    label: "Bullet List",
    defaultHeading: "",
    placeholder: "Enter one bullet item per line...",
    icon: List,
  },
  {
    type: "SUBHEADING",
    label: "Subheading",
    defaultHeading: "",
    placeholder: "Section subheading...",
    icon: Heading3,
  },
  {
    type: "TABLE",
    label: "Table",
    defaultHeading: "",
    placeholder: "Property | Value\nBoiling point | -183 °C\nDensity | 1.429 g/L",
    icon: Table2,
  },
  {
    type: "IMAGE",
    label: "Diagram",
    defaultHeading: "",
    placeholder: "https://... or upload diagram image below",
    icon: ImagePlus,
  },
];

const QUICK_SYMBOLS = [
  { label: "→", insert: " → " },
  { label: "⇌", insert: " ⇌ " },
  { label: "Δ", insert: "Δ" },
  { label: "₂", insert: "₂" },
  { label: "₃", insert: "₃" },
  { label: "₄", insert: "₄" },
  { label: "⁺", insert: "⁺" },
  { label: "⁻", insert: "⁻" },
  { label: "°C", insert: "°C" },
  { label: "LaTeX $…$", insert: "$x^2$" },
  { label: "**Bold**", insert: "**term**" },
];

export default function AdminStudyNotesPage() {
  const queryClient = useQueryClient();

  // List filters
  const [filterSubjectId, setFilterSubjectId] = useState("");
  const [filterTopicId, setFilterTopicId] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [search, setSearch] = useState("");

  // Editor mode
  const [mode, setMode] = useState<"list" | "editor">("list");
  const [editorTab, setEditorTab] = useState<"edit" | "preview">("edit");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteSubjectId, setNoteSubjectId] = useState("");
  const [noteTopicId, setNoteTopicId] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteSummary, setNoteSummary] = useState("");
  const [noteOrder, setNoteOrder] = useState(1);
  const [noteStatus, setNoteStatus] = useState<StudyNoteStatus>("DRAFT");
  const [points, setPoints] = useState<StudyNotePointDTO[]>([
    { position: 1, statement: "", blocks: [] },
  ]);

  // Bulk paste dialog
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [uploadingImageKey, setUploadingImageKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  const subjectsQuery = useAdminSubjectsQuery(false);
  const filterTopicsQuery = useAdminTopicsQuery(filterSubjectId);
  const editorTopicsQuery = useAdminTopicsQuery(noteSubjectId);

  const subjects = useMemo(
    () => (subjectsQuery.data?.subjects ?? []).filter((s) => !s.is_archived),
    [subjectsQuery.data]
  );
  const filterTopics = filterSubjectId ? (filterTopicsQuery.data?.topics ?? []) : [];
  const editorTopics = noteSubjectId ? (editorTopicsQuery.data?.topics ?? []) : [];

  const notesQuery = useQuery({
    queryKey: ["admin", "study-notes", { filterSubjectId, filterTopicId, filterStatus, search }],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (filterSubjectId) qs.set("subjectId", filterSubjectId);
      if (filterTopicId) qs.set("topicId", filterTopicId);
      if (filterStatus !== "all") qs.set("status", filterStatus);
      if (search.trim()) qs.set("search", search.trim());
      return apiFetch<{ notes: StudyNoteSummaryDTO[] }>(
        `/api/admin/study-notes?${qs.toString()}`
      );
    },
  });

  const saveNoteMutation = useMutation({
    mutationFn: (params: { targetStatus: StudyNoteStatus }) => {
      const normalizedPoints = points
        .map((pt, pIdx) => ({
          position: pIdx + 1,
          statement: pt.statement.trim(),
          blocks: pt.blocks.map((blk, bIdx) => ({
            position: bIdx + 1,
            type: blk.type,
            label: blk.label?.trim() || null,
            content: blk.content,
            metadata:
              blk.type === "BULLET_LIST"
                ? {
                    ...blk.metadata,
                    items: blk.content
                      .split("\n")
                      .map((l) => l.replace(/^\s*[-*•]\s+/, "").trim())
                      .filter(Boolean),
                  }
                : blk.metadata,
          })),
        }))
        .filter((pt) => pt.statement.length > 0 || pt.blocks.length > 0);

      const payload = {
        subjectId: noteSubjectId,
        topicId: noteTopicId,
        title: noteTitle.trim(),
        summary: noteSummary.trim(),
        displayOrder: noteOrder,
        status: params.targetStatus,
        points: normalizedPoints,
      };

      return editingNoteId
        ? apiFetch<{ note: StudyNoteDetailDTO }>(`/api/admin/study-notes/${editingNoteId}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          })
        : apiFetch<{ note: StudyNoteDetailDTO }>("/api/admin/study-notes", {
            method: "POST",
            body: JSON.stringify(payload),
          });
    },
    onSuccess: (res, vars) => {
      setEditingNoteId(res.note.id);
      setNoteStatus(res.note.status);
      queryClient.invalidateQueries({ queryKey: ["admin", "study-notes"] });
      setFeedback({
        type: "success",
        text:
          vars.targetStatus === "PUBLISHED"
            ? `Study note "${res.note.title}" published to students.`
            : `Study note "${res.note.title}" saved as ${vars.targetStatus.toLowerCase()}.`,
      });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to save study note.",
      });
    },
  });

  const lifecycleMutation = useMutation({
    mutationFn: (params: { id: string; action: "PUBLISH" | "UNPUBLISH" | "ARCHIVE" }) =>
      apiFetch(`/api/admin/study-notes/${params.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ action: params.action }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "study-notes"] });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Action failed.",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ archived: boolean }>(`/api/admin/study-notes/${id}`, {
        method: "DELETE",
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "study-notes"] });
      setFeedback({
        type: "success",
        text: res.archived ? "Published note archived." : "Draft note deleted.",
      });
    },
  });

  function startNewNote() {
    setFeedback(null);
    setEditingNoteId(null);
    const defaultSubj = filterSubjectId || subjects[0]?.id || "";
    setNoteSubjectId(defaultSubj);
    setNoteTopicId(filterTopicId || "");
    setNoteTitle("");
    setNoteSummary("");
    setNoteOrder(1);
    setNoteStatus("DRAFT");
    setPoints([{ position: 1, statement: "", blocks: [] }]);
    setEditorTab("edit");
    setMode("editor");
  }

  async function openExistingNote(id: string) {
    setFeedback(null);
    try {
      const res = await apiFetch<{ note: StudyNoteDetailDTO }>(`/api/admin/study-notes/${id}`);
      const n = res.note;
      setEditingNoteId(n.id);
      setNoteSubjectId(n.subjectId);
      setNoteTopicId(n.topicId);
      setNoteTitle(n.title);
      setNoteSummary(n.summary);
      setNoteOrder(n.displayOrder);
      setNoteStatus(n.status);
      setPoints(
        n.points.length > 0
          ? n.points.map((pt, idx) => ({
              ...pt,
              position: idx + 1,
              blocks: pt.blocks.map((blk, bIdx) => ({
                ...blk,
                position: bIdx + 1,
                content:
                  blk.type === "BULLET_LIST" && blk.metadata?.items?.length
                    ? blk.metadata.items.join("\n")
                    : blk.content,
              })),
            }))
          : [{ position: 1, statement: "", blocks: [] }]
      );
      setEditorTab("edit");
      setMode("editor");
    } catch (err) {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to load note.",
      });
    }
  }

  // Point helpers (automatic renumbering via array index)
  function renumberPoints(list: StudyNotePointDTO[]): StudyNotePointDTO[] {
    return list.map((pt, idx) => ({
      ...pt,
      position: idx + 1,
      blocks: pt.blocks.map((b, bIdx) => ({ ...b, position: bIdx + 1 })),
    }));
  }

  function addPointAfter(index: number) {
    setPoints((prev) => {
      const copy = [...prev];
      copy.splice(index + 1, 0, { position: index + 2, statement: "", blocks: [] });
      return renumberPoints(copy);
    });
  }

  function movePoint(index: number, delta: -1 | 1) {
    setPoints((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target]!, copy[index]!];
      return renumberPoints(copy);
    });
  }

  function removePoint(index: number) {
    setPoints((prev) => {
      if (prev.length <= 1) {
        return [{ position: 1, statement: "", blocks: [] }];
      }
      return renumberPoints(prev.filter((_, i) => i !== index));
    });
  }

  function updatePointStatement(index: number, statement: string) {
    setPoints((prev) =>
      prev.map((pt, i) => (i === index ? { ...pt, statement } : pt))
    );
  }

  function addBlockToPoint(pointIndex: number, type: StudyNoteBlockType) {
    const spec = BLOCK_SPECS.find((s) => s.type === type);
    setPoints((prev) =>
      prev.map((pt, i) => {
        if (i !== pointIndex) return pt;
        const nextBlocks: StudyNoteBlockDTO[] = [
          ...pt.blocks,
          {
            position: pt.blocks.length + 1,
            type,
            label: spec?.defaultHeading || null,
            content: "",
          },
        ];
        return { ...pt, blocks: nextBlocks };
      })
    );
  }

  function updateBlock(
    pointIndex: number,
    blockIndex: number,
    patch: Partial<StudyNoteBlockDTO>
  ) {
    setPoints((prev) =>
      prev.map((pt, i) => {
        if (i !== pointIndex) return pt;
        return {
          ...pt,
          blocks: pt.blocks.map((blk, bIdx) =>
            bIdx === blockIndex ? { ...blk, ...patch } : blk
          ),
        };
      })
    );
  }

  function moveBlock(pointIndex: number, blockIndex: number, delta: -1 | 1) {
    setPoints((prev) =>
      prev.map((pt, i) => {
        if (i !== pointIndex) return pt;
        const target = blockIndex + delta;
        if (target < 0 || target >= pt.blocks.length) return pt;
        const copy = [...pt.blocks];
        [copy[blockIndex], copy[target]] = [copy[target]!, copy[blockIndex]!];
        return {
          ...pt,
          blocks: copy.map((b, bIdx) => ({ ...b, position: bIdx + 1 })),
        };
      })
    );
  }

  function removeBlock(pointIndex: number, blockIndex: number) {
    setPoints((prev) =>
      prev.map((pt, i) => {
        if (i !== pointIndex) return pt;
        return {
          ...pt,
          blocks: pt.blocks
            .filter((_, bIdx) => bIdx !== blockIndex)
            .map((b, bIdx) => ({ ...b, position: bIdx + 1 })),
        };
      })
    );
  }

  async function handleUploadDiagram(pointIndex: number, blockIndex: number, file: File) {
    const key = `${pointIndex}-${blockIndex}`;
    setUploadingImageKey(key);
    setFeedback(null);
    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read image file"));
        reader.readAsDataURL(file);
      });
      const rawBase64 = base64.includes(",") ? base64.split(",")[1]! : base64;
      const res = await apiFetch<{ publicUrl: string }>("/api/admin/uploads/question-image", {
        method: "POST",
        body: JSON.stringify({
          mimeType: file.type || "image/png",
          dataBase64: rawBase64,
        }),
      });
      updateBlock(pointIndex, blockIndex, {
        content: res.publicUrl,
        metadata: {
          imageUrl: res.publicUrl,
          altText: file.name.replace(/\.[^.]+$/, ""),
        },
      });
    } catch (err) {
      setFeedback({
        type: "destructive",
        text: err instanceof Error ? err.message : "Image upload failed.",
      });
    } finally {
      setUploadingImageKey(null);
    }
  }

  function handleApplyBulkPaste() {
    const parsed = parseStructuredNotesText(pasteText);
    if (parsed.length === 0) {
      setFeedback({ type: "destructive", text: "No numbered points found in pasted text." });
      return;
    }
    const normalizedParsed = parsed.map((pt) => ({
      ...pt,
      blocks: pt.blocks.map((blk) => ({
        ...blk,
        content:
          blk.type === "BULLET_LIST" && blk.metadata?.items?.length
            ? blk.metadata.items.join("\n")
            : blk.content,
      })),
    }));
    setPoints((prev) => {
      const nonEmpty = prev.filter((p) => p.statement.trim() || p.blocks.length > 0);
      return renumberPoints([...nonEmpty, ...normalizedParsed]);
    });
    setPasteText("");
    setPasteOpen(false);
    setFeedback({
      type: "success",
      text: `Parsed and added ${parsed.length} numbered academic point(s).`,
    });
  }

  if (mode === "editor") {
    const previewPoints: StudyNotePointDTO[] = points.map((pt, idx) => ({
      ...pt,
      position: idx + 1,
      blocks: pt.blocks.map((blk, bIdx) => ({
        ...blk,
        position: bIdx + 1,
        metadata:
          blk.type === "BULLET_LIST"
            ? {
                ...blk.metadata,
                items: blk.content
                  .split("\n")
                  .map((l) => l.replace(/^\s*[-*•]\s+/, "").trim())
                  .filter(Boolean),
              }
            : blk.metadata,
      })),
    }));

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Button variant="ghost" size="sm" onClick={() => setMode("list")}>
              <ArrowLeft className="h-4 w-4" />
              All Notes
            </Button>
            <Badge variant={STATUS_BADGE[noteStatus]}>{noteStatus}</Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="h-3.5 w-3.5" />
              Bulk Paste Points
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={
                saveNoteMutation.isPending ||
                !noteSubjectId ||
                !noteTopicId ||
                noteTitle.trim().length < 2
              }
              onClick={() => saveNoteMutation.mutate({ targetStatus: "DRAFT" })}
            >
              {saveNoteMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Draft
            </Button>
            <Button
              size="sm"
              disabled={
                saveNoteMutation.isPending ||
                !noteSubjectId ||
                !noteTopicId ||
                noteTitle.trim().length < 2
              }
              onClick={() => saveNoteMutation.mutate({ targetStatus: "PUBLISHED" })}
            >
              <Send className="h-3.5 w-3.5" />
              Publish Note
            </Button>
          </div>
        </div>

        {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

        {/* Note Metadata */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              {editingNoteId ? "Edit Structured Study Note" : "Create Structured Study Note"}
            </CardTitle>
            <CardDescription>
              Select subject and topic, then author concise numbered points with optional reactions,
              equations, examples, and explanations.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Select
                  value={noteSubjectId}
                  onChange={(e) => {
                    setNoteSubjectId(e.target.value);
                    setNoteTopicId("");
                  }}
                >
                  <option value="">Select subject...</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Topic</Label>
                <Select
                  value={noteTopicId}
                  disabled={!noteSubjectId}
                  onChange={(e) => setNoteTopicId(e.target.value)}
                >
                  <option value="">Select topic...</option>
                  {editorTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.display_order}. {t.title}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="note-title">Note Title</Label>
                <Input
                  id="note-title"
                  placeholder="e.g. Properties and Reactions of Oxygen"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="note-summary">Short Topic Overview (Optional)</Label>
                <Input
                  id="note-summary"
                  placeholder="Brief one-line summary shown in the topic notes list..."
                  value={noteSummary}
                  onChange={(e) => setNoteSummary(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="note-order">Display Order</Label>
                <Input
                  id="note-order"
                  type="number"
                  min={1}
                  value={noteOrder}
                  onChange={(e) => setNoteOrder(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Tabs value={editorTab} onValueChange={(v) => setEditorTab(v as "edit" | "preview")}>
          <TabsList>
            <TabsTrigger value="edit" className="gap-1.5">
              <Edit3 className="h-3.5 w-3.5" />
              Structured Points ({points.length})
            </TabsTrigger>
            <TabsTrigger value="preview" className="gap-1.5">
              <Eye className="h-3.5 w-3.5" />
              Student Preview
            </TabsTrigger>
          </TabsList>

          <TabsContent value="edit" className="space-y-4">
            {points.map((pt, pIdx) => (
              <Card key={pIdx} className="border-border/90">
                <CardContent className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-bold tabular-nums text-primary">
                        {pIdx + 1}
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                        Point {pIdx + 1}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={pIdx === 0}
                        aria-label="Move point up"
                        onClick={() => movePoint(pIdx, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={pIdx === points.length - 1}
                        aria-label="Move point down"
                        onClick={() => movePoint(pIdx, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:text-destructive"
                        aria-label="Delete point"
                        onClick={() => removePoint(pIdx)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Quick chemistry / math symbol helper */}
                  <div className="flex flex-wrap items-center gap-1">
                    {QUICK_SYMBOLS.map((sym) => (
                      <button
                        key={sym.label}
                        type="button"
                        onClick={() => updatePointStatement(pIdx, `${pt.statement}${sym.insert}`)}
                        className="rounded-md border border-border bg-secondary/50 px-2 py-0.5 text-[11px] font-mono text-foreground transition-colors hover:bg-accent hover:text-primary cursor-pointer"
                      >
                        {sym.label}
                      </button>
                    ))}
                  </div>

                  <Textarea
                    rows={2}
                    placeholder="Write a clear, concise academic point (supports **bold**, *italic*, $LaTeX$, and chemical formulas)..."
                    value={pt.statement}
                    onChange={(e) => updatePointStatement(pIdx, e.target.value)}
                  />

                  {/* Supporting Blocks beneath this point */}
                  {pt.blocks.length > 0 && (
                    <div className="space-y-2.5 border-l-2 border-primary/25 pl-3.5">
                      {pt.blocks.map((blk, bIdx) => {
                        const spec = BLOCK_SPECS.find((s) => s.type === blk.type);
                        const uploadKey = `${pIdx}-${bIdx}`;
                        return (
                          <div
                            key={bIdx}
                            className="rounded-xl border border-border/80 bg-secondary/30 p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Badge variant="secondary" className="text-[11px]">
                                  {spec?.label ?? blk.type}
                                </Badge>
                                {blk.type !== "SUBHEADING" && blk.type !== "TABLE" && (
                                  <Input
                                    placeholder="Optional block heading..."
                                    value={blk.label ?? ""}
                                    onChange={(e) =>
                                      updateBlock(pIdx, bIdx, { label: e.target.value })
                                    }
                                    className="h-7 w-40 text-xs"
                                  />
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  disabled={bIdx === 0}
                                  onClick={() => moveBlock(pIdx, bIdx, -1)}
                                  aria-label="Move block up"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  disabled={bIdx === pt.blocks.length - 1}
                                  onClick={() => moveBlock(pIdx, bIdx, 1)}
                                  aria-label="Move block down"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  onClick={() => removeBlock(pIdx, bIdx)}
                                  aria-label="Remove supporting block"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            </div>

                            {blk.type === "IMAGE" ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Input
                                    placeholder="Diagram URL (/api/images/... or https://...)"
                                    value={blk.metadata?.imageUrl ?? blk.content}
                                    onChange={(e) =>
                                      updateBlock(pIdx, bIdx, {
                                        content: e.target.value,
                                        metadata: { ...blk.metadata, imageUrl: e.target.value },
                                      })
                                    }
                                    className="flex-1"
                                  />
                                  <label className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium cursor-pointer hover:bg-secondary">
                                    {uploadingImageKey === uploadKey ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Upload className="h-3.5 w-3.5" />
                                    )}
                                    Upload Image
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) void handleUploadDiagram(pIdx, bIdx, f);
                                      }}
                                    />
                                  </label>
                                </div>
                                <Input
                                  placeholder="Caption / Alt description..."
                                  value={blk.metadata?.caption ?? ""}
                                  onChange={(e) =>
                                    updateBlock(pIdx, bIdx, {
                                      metadata: {
                                        ...blk.metadata,
                                        caption: e.target.value,
                                        altText: e.target.value,
                                      },
                                    })
                                  }
                                  className="text-xs"
                                />
                              </div>
                            ) : (
                              <Textarea
                                rows={blk.type === "SUBHEADING" ? 1 : 2}
                                placeholder={spec?.placeholder}
                                value={blk.content}
                                onChange={(e) =>
                                  updateBlock(pIdx, bIdx, { content: e.target.value })
                                }
                                className={
                                  blk.type === "REACTION" || blk.type === "EQUATION"
                                    ? "font-mono text-sm"
                                    : "text-sm"
                                }
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add Supporting Block Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground mr-1">
                        Add beneath point:
                      </span>
                      {BLOCK_SPECS.map((spec) => {
                        const Icon = spec.icon;
                        return (
                          <Button
                            key={spec.type}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => addBlockToPoint(pIdx, spec.type)}
                          >
                            <Icon className="h-3 w-3 text-primary" />
                            {spec.label}
                          </Button>
                        );
                      })}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-primary"
                      onClick={() => addPointAfter(pIdx)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Insert Point Below
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}

            <Button
              type="button"
              variant="outline"
              className="w-full border-dashed"
              onClick={() => addPointAfter(points.length - 1)}
            >
              <Plus className="h-4 w-4" />
              Add Point {points.length + 1}
            </Button>
          </TabsContent>

          <TabsContent value="preview">
            <Card>
              <CardHeader className="border-b border-border/70">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
                  {editorTopics.find((t) => t.id === noteTopicId)?.title ?? "Topic Study Note"}
                </p>
                <CardTitle className="text-xl sm:text-2xl">
                  {noteTitle.trim() || "Untitled Study Note"}
                </CardTitle>
                {noteSummary.trim() && <CardDescription>{noteSummary}</CardDescription>}
              </CardHeader>
              <CardContent className="pt-5">
                <AcademicNotePointsView points={previewPoints} />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Bulk Paste Dialog */}
        <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Bulk Paste Formatted Study Notes</DialogTitle>
              <DialogDescription>
                Paste numbered academic points (`1.`, `2.`, `3.`). Lines prefixed with `Reaction:`,
                `Equation:`, `Explanation:`, `Example:`, or bullet `-` beneath a point are
                automatically organized into supporting blocks.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Textarea
                rows={10}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`1. Oxygen is the most abundant element in nature by mass in the Earth's crust.\n\n2. Alkalis such as calcium hydroxide react with ammonium salts to liberate ammonia gas.\nReaction: Ca(OH)2 + 2NH4Cl -> CaCl2 + 2NH3 + 2H2O\nExplanation: Ammonia turns damp red litmus paper blue.`}
                className="font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPasteOpen(false)}>
                  Cancel
                </Button>
                <Button disabled={!pasteText.trim()} onClick={handleApplyBulkPaste}>
                  Parse into Numbered Points
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  const notes = notesQuery.data?.notes ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Curriculum Materials
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Structured Study Notes
          </h1>
          <p className="text-sm text-muted-foreground">
            Author numbered academic study notes with chemical reactions, mathematical expressions,
            and worked examples.
          </p>
        </div>
        <Button onClick={startNewNote}>
          <Plus className="h-4 w-4" />
          New Study Note
        </Button>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      <Card>
        <CardContent className="p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search note title or topic..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by subject"
              value={filterSubjectId}
              onChange={(e) => {
                setFilterSubjectId(e.target.value);
                setFilterTopicId("");
              }}
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by topic"
              value={filterTopicId}
              disabled={!filterSubjectId}
              onChange={(e) => setFilterTopicId(e.target.value)}
            >
              <option value="">All Topics</option>
              {filterTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="PUBLISHED">Published</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Study Notes ({notes.length})</CardTitle>
          <CardDescription>
            Only published notes in published topics are visible to students enrolled in that
            subject.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {notesQuery.isLoading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          ) : notes.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No study notes match your filters"
              description="Create a structured study note with numbered academic points for any topic."
              action={
                <Button onClick={startNewNote}>
                  <Plus className="h-4 w-4" />
                  Create First Note
                </Button>
              }
            />
          ) : (
            notes.map((note) => {
              const st = (note.status ?? "DRAFT") as StudyNoteStatus;
              return (
                <div
                  key={note.id}
                  className="flex flex-col gap-3 rounded-xl border border-border/85 bg-background/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-foreground">{note.title}</p>
                      <Badge variant={STATUS_BADGE[st]}>{st}</Badge>
                      <Badge variant="outline" className="tabular-nums text-[11px]">
                        {note.pointsCount} point{note.pointsCount === 1 ? "" : "s"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {note.subject?.title ?? "Subject"} → {note.topic?.title ?? "Topic"}
                      {note.version ? ` · v${note.version}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void openExistingNote(note.id)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>

                    {st !== "PUBLISHED" ? (
                      <Button
                        size="sm"
                        disabled={lifecycleMutation.isPending}
                        onClick={() =>
                          lifecycleMutation.mutate({ id: note.id, action: "PUBLISH" })
                        }
                      >
                        <Send className="h-3.5 w-3.5" />
                        Publish
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={lifecycleMutation.isPending}
                        onClick={() =>
                          lifecycleMutation.mutate({ id: note.id, action: "UNPUBLISH" })
                        }
                      >
                        Unpublish
                      </Button>
                    )}

                    {st !== "ARCHIVED" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={lifecycleMutation.isPending}
                        onClick={() =>
                          lifecycleMutation.mutate({ id: note.id, action: "ARCHIVE" })
                        }
                        aria-label="Archive note"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </Button>
                    )}

                    {st === "DRAFT" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(note.id)}
                        aria-label="Delete draft note"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
