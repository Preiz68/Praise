"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ClipboardPaste,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Trash2,
  Copy,
  Check,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  ArrowUp,
  ArrowDown,
  Loader2,
  Layers,
  Upload,
  History,
  Clock,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MathText } from "@/components/math/MathText";
import { QuestionEditorDialog } from "@/components/admin/QuestionEditorDialog";
import {
  BULK_IMPORT_TEMPLATES,
  parseBulkQuestions,
  type ParsedQuestionDraft,
} from "@/modules/question-bank/bulk-parser";
import {
  inferCsvColumnMapping,
  mapCsvRowsToDrafts,
  parseCsvMatrix,
  type CsvColumnMapping,
} from "@/modules/question-bank/csv-import";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  formatDurationHuman,
  resolveQuestionTiming,
  type DifficultyTimingsMap,
} from "@/lib/timing/difficulty";
import { cn } from "@/lib/utils/cn";
import type { QuestionDifficulty, QuestionType } from "@/types/domain";

interface SubjectOption {
  id: string;
  title: string;
  is_archived?: boolean;
}

interface TopicOption {
  id: string;
  subject_id: string;
  title: string;
  is_archived?: boolean;
}

interface QuestionSetOption {
  id: string;
  topic_id: string;
  title: string;
  is_active?: boolean;
  is_published?: boolean;
}

type ImportMethod = "paste" | "file" | "manual";
type ReviewFilter =
  | "all"
  | "mcq"
  | "short_answer"
  | "numerical"
  | "essay"
  | "needs_review"
  | "missing_answer"
  | "duplicate";

function validateDraft(d: ParsedQuestionDraft): string[] {
  const errs: string[] = [];
  if (d.promptMarkdown.trim().length < 3) {
    errs.push("Question prompt must be at least 3 characters.");
  }
  if (d.marks <= 0) {
    errs.push("Marks must be positive.");
  }
  if (d.questionType === "mcq") {
    if (d.options.length < 2) errs.push("MCQ needs at least 2 options.");
    if (d.options.some((o) => !o.text.trim())) errs.push("All MCQ options must have text.");
    if (d.options.filter((o) => o.isCorrect).length !== 1) {
      errs.push("MCQ must have exactly 1 correct option.");
    }
  } else if (d.questionType === "short_answer") {
    if (!d.shortAnswers.expected.trim()) {
      errs.push("Short-answer question needs a primary expected answer.");
    }
  } else if (d.questionType === "numerical") {
    const val = d.numericalAnswer.value.trim();
    if (!val || !Number.isFinite(Number(val))) {
      errs.push("Numerical question needs a valid finite number.");
    }
  }
  return errs;
}

function toImportPayload(
  d: ParsedQuestionDraft,
  targetStatus: "draft" | "needs_review" | "published",
  displayOrder: number
) {
  return {
    questionType: d.questionType,
    promptMarkdown: d.promptMarkdown.trim(),
    difficulty: d.difficulty,
    timeOverrideSeconds: d.timeOverrideSeconds ?? null,
    marks: d.marks,
    displayOrder,
    status: targetStatus,
    explanationPrivate: d.explanationPrivate.trim() || null,
    options:
      d.questionType === "mcq"
        ? d.options.map((o) => ({
            label: o.label.trim() || "A",
            text: o.text.trim(),
            isCorrect: o.isCorrect,
          }))
        : undefined,
    shortAnswers:
      d.questionType === "short_answer"
        ? {
            expected: d.shortAnswers.expected.trim(),
            alternatives: d.shortAnswers.alternatives.map((s) => s.trim()).filter(Boolean),
            caseSensitive: d.shortAnswers.caseSensitive,
            trimWhitespace: d.shortAnswers.trimWhitespace,
            collapseWhitespace: d.shortAnswers.collapseWhitespace,
            maxLength: d.shortAnswers.maxLength,
          }
        : undefined,
    numericalAnswer:
      d.questionType === "numerical"
        ? {
            value: Number(d.numericalAnswer.value),
            tolerance: d.numericalAnswer.tolerance,
            toleranceType: d.numericalAnswer.toleranceType,
            expectedUnit: d.numericalAnswer.expectedUnit.trim() || null,
            unitRequired: d.numericalAnswer.unitRequired,
          }
        : undefined,
    essayConfig:
      d.questionType === "essay"
        ? {
            expectedAnswer: d.essayConfig.expectedAnswer.trim() || null,
            markingGuide: d.essayConfig.markingGuide.trim() || null,
            rubric: d.essayConfig.rubric.trim() || null,
            minWords: d.essayConfig.minWords,
            maxWords: d.essayConfig.maxWords,
            requiresManualGrading: d.essayConfig.requiresManualGrading,
          }
        : undefined,
  };
}

export function BulkImportStudio() {
  // Destination state
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [questionSets, setQuestionSets] = useState<QuestionSetOption[]>([]);
  const [subjectId, setSubjectId] = useState("");
  const [topicId, setTopicId] = useState("");
  const [questionSetId, setQuestionSetId] = useState("");
  const [existingPrompts, setExistingPrompts] = useState<string[]>([]);

  const [defaultStatus, setDefaultStatus] = useState<"draft" | "needs_review">("draft");
  const [defaultDifficulty, setDefaultDifficulty] = useState<QuestionDifficulty>("medium");
  const [applyDefaultDifficultyWhenMissing, setApplyDefaultDifficultyWhenMissing] = useState(false);
  const [difficultyTimings, setDifficultyTimings] = useState<DifficultyTimingsMap>(
    DEFAULT_DIFFICULTY_TIMINGS
  );
  const [defaultMarks, setDefaultMarks] = useState("1");

  useEffect(() => {
    fetch("/api/admin/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const row = (data?.settings ?? []).find(
          (s: { key: string; value?: { value?: Partial<DifficultyTimingsMap> } }) =>
            s.key === "difficulty_timings"
        );
        if (row?.value?.value) {
          setDifficultyTimings({ ...DEFAULT_DIFFICULTY_TIMINGS, ...row.value.value });
        }
      })
      .catch(() => {});
  }, []);

  // Quick-create destination dialogs
  const [quickCreateMode, setQuickCreateMode] = useState<"subject" | "topic" | "set" | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCode, setQuickCode] = useState("");
  const [creatingDest, setCreatingDest] = useState(false);

  // Import method & editor state
  const [importMethod, setImportMethod] = useState<ImportMethod>("paste");
  const [rawText, setRawText] = useState("");
  const [copiedTemplate, setCopiedTemplate] = useState<string | null>(null);
  const [manualEditorOpen, setManualEditorOpen] = useState(false);

  // CSV state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [csvMapping, setCsvMapping] = useState<CsvColumnMapping>({ prompt: "" });

  // Parsed review state
  const [drafts, setDrafts] = useState<ParsedQuestionDraft[]>([]);
  const [hasParsed, setHasParsed] = useState(false);
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewIds, setPreviewIds] = useState<Set<string>>(new Set());
  const [rawViewIds, setRawViewIds] = useState<Set<string>>(new Set());

  // Publish / confirmation state
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );
  const [lastBatchResult, setLastBatchResult] = useState<{
    batchId: string;
    importedCount: number;
    failedCount: number;
    skippedInvalidCount: number;
  } | null>(null);

  const loadSubjects = useCallback(async () => {
    const res = await fetch("/api/admin/subjects");
    const data = await res.json();
    const list = ((data.subjects ?? []) as SubjectOption[]).filter((s) => !s.is_archived);
    setSubjects(list);
    if (list[0]) setSubjectId((prev) => prev || list[0]!.id);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/subjects")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = ((data.subjects ?? []) as SubjectOption[]).filter((s) => !s.is_archived);
        setSubjects(list);
        if (list[0]) setSubjectId((prev) => prev || list[0]!.id);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!subjectId) return;
    let active = true;
    fetch(`/api/admin/topics?subjectId=${subjectId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = ((data.topics ?? []) as TopicOption[]).filter((t) => !t.is_archived);
        setTopics(list);
        setTopicId((prev) => (list.some((t) => t.id === prev) ? prev : list[0]?.id ?? ""));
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
        const list = (data.questionSets ?? []) as QuestionSetOption[];
        setQuestionSets(list);
        const preferred = list.find((s) => s.is_active) ?? list[0];
        setQuestionSetId((prev) =>
          list.some((s) => s.id === prev) ? prev : preferred?.id ?? ""
        );
      });
    return () => {
      active = false;
    };
  }, [topicId]);

  useEffect(() => {
    if (!questionSetId) return;
    let active = true;
    fetch(`/api/admin/questions?questionSetId=${questionSetId}&limit=500`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const list = (data.questions ?? []) as Array<{ prompt_markdown?: string }>;
        setExistingPrompts(list.map((q) => String(q.prompt_markdown ?? "")));
      });
    return () => {
      active = false;
    };
  }, [questionSetId]);

  async function handleQuickCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!quickTitle.trim() || !quickCreateMode) return;
    setCreatingDest(true);
    try {
      if (quickCreateMode === "subject") {
        const res = await fetch("/api/admin/subjects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: quickTitle.trim(),
            subjectCode: quickCode.trim(),
            displayOrder: subjects.length + 1,
            isPublished: true,
          }),
        });
        const data = await res.json();
        if (res.ok && data.subject) {
          await loadSubjects();
          setSubjectId(data.subject.id);
        }
      } else if (quickCreateMode === "topic" && subjectId) {
        const res = await fetch("/api/admin/topics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId,
            title: quickTitle.trim(),
            displayOrder: topics.length + 1,
            isPublished: true,
          }),
        });
        const data = await res.json();
        if (res.ok && data.topic) {
          setTopics((prev) => [...prev, data.topic]);
          setTopicId(data.topic.id);
        }
      } else if (quickCreateMode === "set" && topicId) {
        const res = await fetch("/api/admin/question-sets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topicId,
            title: quickTitle.trim(),
            isActive: true,
            isPublished: true,
          }),
        });
        const data = await res.json();
        if (res.ok && data.questionSet) {
          setQuestionSets((prev) => [...prev, data.questionSet]);
          setQuestionSetId(data.questionSet.id);
        }
      }
      setQuickCreateMode(null);
      setQuickTitle("");
      setQuickCode("");
    } finally {
      setCreatingDest(false);
    }
  }

  function handleParseText() {
    setFeedback(null);
    setLastBatchResult(null);
    const marksNum = Number(defaultMarks);
    const result = parseBulkQuestions(rawText, {
      defaultMarks: Number.isFinite(marksNum) && marksNum > 0 ? marksNum : 1,
      defaultDifficulty,
      applyDefaultDifficultyWhenMissing,
      difficultyTimings,
      defaultStatus,
      existingPrompts,
    });
    setDrafts(result.questions);
    setHasParsed(true);
    setSelectedIds(new Set());
    setFilter("all");
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (file.name.toLowerCase().endsWith(".csv")) {
      const { headers, rows } = parseCsvMatrix(text);
      setCsvHeaders(headers);
      setCsvRows(rows);
      setCsvMapping(inferCsvColumnMapping(headers));
      setFeedback(null);
    } else {
      setCsvHeaders([]);
      setCsvRows([]);
      setRawText(text);
      setImportMethod("paste");
      setFeedback({
        type: "success",
        text: `Loaded ${file.name} into the paste editor. Click Parse Questions to extract.`,
      });
    }
  }

  function handleParseCsv() {
    const marksNum = Number(defaultMarks);
    const parsed = mapCsvRowsToDrafts(csvHeaders, csvRows, csvMapping, {
      defaultMarks: Number.isFinite(marksNum) && marksNum > 0 ? marksNum : 1,
      defaultDifficulty,
      applyDefaultDifficultyWhenMissing,
      difficultyTimings,
      defaultStatus,
    });
    setDrafts(parsed);
    setHasParsed(true);
    setSelectedIds(new Set());
    setFilter("all");
  }

  async function copyTemplate(key: keyof typeof BULK_IMPORT_TEMPLATES) {
    await navigator.clipboard.writeText(BULK_IMPORT_TEMPLATES[key]);
    setCopiedTemplate(key);
    setTimeout(() => setCopiedTemplate(null), 1800);
  }

  const liveSummary = useMemo(() => {
    const withErrors = drafts.map((d) => ({
      draft: d,
      errors: validateDraft(d),
    }));
    return {
      total: drafts.length,
      mcq: drafts.filter((d) => d.questionType === "mcq").length,
      shortAnswer: drafts.filter((d) => d.questionType === "short_answer").length,
      numerical: drafts.filter((d) => d.questionType === "numerical").length,
      essay: drafts.filter((d) => d.questionType === "essay").length,
      needsReview: drafts.filter((d) => d.needsReview || d.status === "needs_review").length,
      missingAnswer: drafts.filter((d) => d.missingAnswerKey).length,
      duplicates: drafts.filter((d) => d.isDuplicate).length,
      invalidCount: withErrors.filter((x) => x.errors.length > 0).length,
      validCount: withErrors.filter((x) => x.errors.length === 0).length,
      totalSeconds: drafts.reduce((sum, d) => sum + (d.effectiveDurationSeconds ?? 0), 0),
    };
  }, [drafts]);

  const filteredDrafts = useMemo(() => {
    return drafts.filter((d) => {
      if (filter === "all") return true;
      if (filter === "mcq") return d.questionType === "mcq";
      if (filter === "short_answer") return d.questionType === "short_answer";
      if (filter === "numerical") return d.questionType === "numerical";
      if (filter === "essay") return d.questionType === "essay";
      if (filter === "needs_review") return d.needsReview || d.status === "needs_review";
      if (filter === "missing_answer") return d.missingAnswerKey;
      if (filter === "duplicate") return d.isDuplicate;
      return true;
    });
  }, [drafts, filter]);

  function updateDraft(clientId: string, updater: (prev: ParsedQuestionDraft) => ParsedQuestionDraft) {
    setDrafts((prev) => prev.map((d) => (d.clientId === clientId ? updater(d) : d)));
  }

  function removeDraft(clientId: string) {
    setDrafts((prev) => prev.filter((d) => d.clientId !== clientId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(clientId);
      return next;
    });
  }

  function duplicateDraft(clientId: string) {
    setDrafts((prev) => {
      const idx = prev.findIndex((d) => d.clientId === clientId);
      if (idx === -1) return prev;
      const orig = prev[idx]!;
      const copy: ParsedQuestionDraft = {
        ...structuredClone(orig),
        clientId: `${orig.clientId}-copy-${Date.now()}`,
        promptMarkdown: `${orig.promptMarkdown} (Copy)`,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }

  function moveDraft(clientId: string, dir: -1 | 1) {
    setDrafts((prev) => {
      const idx = prev.findIndex((d) => d.clientId === clientId);
      const target = idx + dir;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved!);
      return next;
    });
  }

  function applyBulkSelectionUpdate(
    action:
      | "delete"
      | "easy"
      | "medium"
      | "hard"
      | "very_hard"
      | "draft"
      | "published"
      | "needs_review"
  ) {
    if (selectedIds.size === 0) return;
    if (action === "delete") {
      setDrafts((prev) => prev.filter((d) => !selectedIds.has(d.clientId)));
      setSelectedIds(new Set());
      return;
    }
    if (action === "easy" || action === "medium" || action === "hard" || action === "very_hard") {
      setDrafts((prev) =>
        prev.map((d) => {
          if (!selectedIds.has(d.clientId)) return d;
          const resolved = resolveQuestionTiming({
            difficulty: action,
            timeOverrideSeconds: d.timeOverrideSeconds,
            timingsConfig: difficultyTimings,
          });
          return {
            ...d,
            difficulty: action,
            missingDifficulty: false,
            difficultySource: "explicit",
            defaultDifficultyDurationSeconds: resolved.defaultDifficultyDurationSeconds,
            effectiveDurationSeconds: resolved.effectiveDurationSeconds,
            timingSource: resolved.timingSource,
          };
        })
      );
      return;
    }
    setDrafts((prev) =>
      prev.map((d) =>
        selectedIds.has(d.clientId)
          ? { ...d, status: action, needsReview: action === "needs_review" }
          : d
      )
    );
  }

  async function executeImport(targetStatus: "draft" | "published") {
    if (!questionSetId) {
      setFeedback({ type: "destructive", text: "Please select a target Question Set first." });
      return;
    }

    const validEntries: { draft: ParsedQuestionDraft; index: number }[] = [];
    const invalidEntries: ParsedQuestionDraft[] = [];

    drafts.forEach((d, idx) => {
      const errs = validateDraft(d);
      if (errs.length === 0) {
        validEntries.push({ draft: d, index: idx });
      } else {
        invalidEntries.push(d);
      }
    });

    if (validEntries.length === 0) {
      setFeedback({
        type: "destructive",
        text: "No valid questions to import. Fix validation errors first.",
      });
      return;
    }

    setImporting(true);
    setFeedback(null);
    setConfirmPublishOpen(false);

    try {
      const idempotencyKey = `bulk-${questionSetId}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;

      const payloadQuestions = validEntries.map((entry, idx) =>
        toImportPayload(
          entry.draft,
          entry.draft.needsReview && targetStatus === "published" ? "needs_review" : targetStatus,
          idx + 1
        )
      );

      const res = await fetch("/api/admin/questions/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionSetId,
          idempotencyKey,
          sourceType: importMethod === "file" ? "csv" : "paste",
          questions: payloadQuestions,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "destructive", text: data.error ?? "Bulk import failed." });
        return;
      }

      setLastBatchResult({
        batchId: data.batchId,
        importedCount: data.importedCount,
        failedCount: data.failedCount,
        skippedInvalidCount: invalidEntries.length,
      });

      // Keep only unresolved/invalid questions in the review queue so nothing is silently discarded!
      setDrafts(invalidEntries);
      if (invalidEntries.length === 0) {
        setRawText("");
        setHasParsed(false);
      }

      setFeedback({
        type: "success",
        text: `Imported ${data.importedCount} question(s) as ${
          targetStatus === "published" ? "Published" : "Draft"
        }.${
          invalidEntries.length > 0
            ? ` ${invalidEntries.length} unresolved question(s) remain below for review.`
            : ""
        }`,
      });
    } catch {
      setFeedback({ type: "destructive", text: "Network error during bulk import." });
    } finally {
      setImporting(false);
    }
  }

  const estimatedBlocks = useMemo(() => {
    if (!rawText.trim()) return 0;
    return rawText
      .trim()
      .split(/\n(?=(?:QUESTION\s+\d+|Q\d+|\d+[.)]\s+|TYPE\s*:))/i)
      .filter((s) => s.trim().length > 0).length;
  }, [rawText]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Question Bank Studio
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Bulk Question Import
          </h1>
          <p className="text-sm text-muted-foreground">
            Paste 50–150+ questions at once, auto-classify MCQ, Short Answer &amp; Essay, review, and publish safely.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum/import-history">
              <History className="h-4 w-4" />
              Import History
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum">
              <Layers className="h-4 w-4" />
              All Questions
            </Link>
          </Button>
        </div>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      {lastBatchResult && (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="text-sm">
              <span className="font-semibold text-emerald-900">
                Batch {lastBatchResult.batchId}
              </span>{" "}
              — {lastBatchResult.importedCount} imported, {lastBatchResult.failedCount} server failed,{" "}
              {lastBatchResult.skippedInvalidCount} held for review.
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link href="/admin/curriculum/import-history">View Batch Details</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Step 1: Destination Bar */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Step 1 · Destination &amp; Defaults</CardTitle>
          <CardDescription>
            Choose where imported questions will be stored, or create a new subject/topic inline.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1.5 lg:col-span-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="bi-subject">Subject</Label>
              <button
                type="button"
                onClick={() => setQuickCreateMode("subject")}
                className="text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                + New Subject
              </button>
            </div>
            <Select
              id="bi-subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
            >
              <option value="">Select subject...</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5 lg:col-span-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="bi-topic">Topic</Label>
              <button
                type="button"
                disabled={!subjectId}
                onClick={() => setQuickCreateMode("topic")}
                className="text-xs font-medium text-primary hover:underline disabled:opacity-40 cursor-pointer"
              >
                + New Topic
              </button>
            </div>
            <Select id="bi-topic" value={topicId} onChange={(e) => setTopicId(e.target.value)}>
              <option value="">Select topic...</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5 lg:col-span-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="bi-set">Question Set</Label>
              <button
                type="button"
                disabled={!topicId}
                onClick={() => setQuickCreateMode("set")}
                className="text-xs font-medium text-primary hover:underline disabled:opacity-40 cursor-pointer"
              >
                + New Set
              </button>
            </div>
            <Select
              id="bi-set"
              value={questionSetId}
              onChange={(e) => setQuestionSetId(e.target.value)}
            >
              <option value="">Select question set...</option>
              {questionSets.map((qs) => (
                <option key={qs.id} value={qs.id}>
                  {qs.title} {qs.is_active ? "(Active)" : ""}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
            <Label htmlFor="bi-status">Default Import Status</Label>
            <Select
              id="bi-status"
              value={defaultStatus}
              onChange={(e) => setDefaultStatus(e.target.value as "draft" | "needs_review")}
            >
              <option value="draft">Draft (Recommended)</option>
              <option value="needs_review">Needs Review</option>
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
            <Label htmlFor="bi-diff">Default Difficulty</Label>
            <Select
              id="bi-diff"
              value={defaultDifficulty}
              onChange={(e) => setDefaultDifficulty(e.target.value as QuestionDifficulty)}
            >
              <option value="easy">Easy ({difficultyTimings.easy}s)</option>
              <option value="medium">Medium ({difficultyTimings.medium}s)</option>
              <option value="hard">Hard ({difficultyTimings.hard}s)</option>
              <option value="very_hard">Very Hard ({difficultyTimings.very_hard}s)</option>
            </Select>
            <label className="flex items-center gap-1.5 pt-1 text-[11px] text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={applyDefaultDifficultyWhenMissing}
                onChange={(e) => setApplyDefaultDifficultyWhenMissing(e.target.checked)}
              />
              Auto-apply when DIFFICULTY missing
            </label>
          </div>

          <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
            <Label htmlFor="bi-marks">Default Marks</Label>
            <Input
              id="bi-marks"
              type="number"
              min="0.5"
              step="0.5"
              value={defaultMarks}
              onChange={(e) => setDefaultMarks(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Step 2 & 3: Import Method & Paste-First Editor */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Step 2 · Paste or Upload Questions</CardTitle>
                <CardDescription>
                  Paste an entire exam or question bank directly below.
                </CardDescription>
              </div>
              <div className="flex rounded-lg border border-border bg-secondary/40 p-1">
                <button
                  type="button"
                  onClick={() => setImportMethod("paste")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    importMethod === "paste"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" /> Paste Text
                </button>
                <button
                  type="button"
                  onClick={() => setImportMethod("file")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    importMethod === "file"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Upload CSV / Text
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportMethod("manual");
                    if (questionSetId) setManualEditorOpen(true);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    importMethod === "manual"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Plus className="h-3.5 w-3.5" /> Manual
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {importMethod === "paste" && (
              <>
                <Textarea
                  aria-label="Bulk question paste editor"
                  rows={16}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={`Paste 50, 100, or 150+ questions here...\n\nExample:\n1. What is the SI unit of force?\nA. Joule\nB. Newton\nC. Watt\nD. Pascal\nANSWER: B\n\n2. The chemical symbol for potassium is ______.\nANSWER: K`}
                  className="font-mono text-sm leading-relaxed"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4 text-xs text-muted-foreground tabular-nums">
                    <span>{rawText.length.toLocaleString()} characters</span>
                    <span>~{estimatedBlocks} question block(s)</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRawText(BULK_IMPORT_TEMPLATES.mixed)}
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Load Sample Format
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!rawText}
                      onClick={() => setConfirmClearOpen(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Clear All
                    </Button>
                    <Button
                      type="button"
                      disabled={!rawText.trim()}
                      onClick={handleParseText}
                    >
                      Parse Questions
                    </Button>
                  </div>
                </div>
              </>
            )}

            {importMethod === "file" && (
              <div className="space-y-4">
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-secondary/20 px-6 py-10 text-center hover:bg-secondary/40 transition-colors">
                  <Upload className="h-8 w-8 text-primary mb-2" />
                  <p className="text-sm font-medium text-foreground">
                    Click to upload a .csv or .txt question file
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    CSV files support interactive column mapping; .txt/.md files load into the parser.
                  </p>
                  <input
                    type="file"
                    accept=".csv,.txt,.md"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </label>

                {csvHeaders.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-border bg-secondary/20 p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">
                        CSV Column Mapping ({csvRows.length} rows detected)
                      </p>
                      <Button type="button" size="sm" onClick={handleParseCsv}>
                        Parse CSV Rows
                      </Button>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {(
                        [
                          ["prompt", "Question Prompt *"],
                          ["questionType", "Question Type"],
                          ["correctAnswer", "Correct Answer"],
                          ["optionA", "Option A"],
                          ["optionB", "Option B"],
                          ["optionC", "Option C"],
                          ["optionD", "Option D"],
                          ["marks", "Marks"],
                          ["difficulty", "Difficulty"],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field} className="space-y-1">
                          <Label className="text-xs">{label}</Label>
                          <Select
                            value={csvMapping[field] ?? ""}
                            onChange={(e) =>
                              setCsvMapping((prev) => ({ ...prev, [field]: e.target.value }))
                            }
                          >
                            <option value="">(None)</option>
                            {csvHeaders.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {importMethod === "manual" && (
              <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-secondary/20 py-10 text-center space-y-3">
                <p className="text-sm text-muted-foreground">
                  Create a single structured question directly in the selected Question Set.
                </p>
                <Button
                  type="button"
                  disabled={!questionSetId}
                  onClick={() => setManualEditorOpen(true)}
                >
                  <Plus className="h-4 w-4" /> Open Single Question Editor
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Templates & Format Help Panel */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Format Templates</CardTitle>
            <CardDescription>
              Copy a template to format MCQs, Fill-in-the-Blanks, or Essays.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {(
              [
                ["mcq", "MCQ Template", "Numbered questions with A-D options and ANSWER: B"],
                ["short_answer", "Short Answer Template", "Blank markers (______, - - -) and ANSWER:"],
                ["essay", "Essay Template", "TYPE: ESSAY, MARKS:, and MARKING_GUIDE:"],
                ["mixed", "Mixed Format Template", "Combine all question types in one paste"],
              ] as const
            ).map(([key, title, desc]) => (
              <div
                key={key}
                className="rounded-xl border border-border/80 bg-secondary/20 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{title}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => copyTemplate(key)}
                  >
                    {copiedTemplate === key ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </Button>
                </div>
                <p className="text-muted-foreground">{desc}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Step 4 & 5: Parse Summary + Review & Edit */}
      {hasParsed && (
        <div className="space-y-4">
          {/* Parse Summary Cards */}
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-8">
            {[
              { label: "Total", value: liveSummary.total, tone: "text-foreground" },
              { label: "MCQ", value: liveSummary.mcq, tone: "text-primary" },
              { label: "Short Ans", value: liveSummary.shortAnswer, tone: "text-indigo-700" },
              { label: "Numerical", value: liveSummary.numerical, tone: "text-cyan-700" },
              { label: "Essay", value: liveSummary.essay, tone: "text-violet-700" },
              { label: "Needs Review", value: liveSummary.needsReview, tone: "text-amber-700" },
              { label: "Missing Key", value: liveSummary.missingAnswer, tone: "text-rose-700" },
              { label: "Duplicates", value: liveSummary.duplicates, tone: "text-orange-700" },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardContent className="p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">{stat.label}</p>
                  <p className={cn("text-xl font-bold tabular-nums", stat.tone)}>{stat.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Filter & Bulk Actions Bar */}
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["all", `All (${liveSummary.total})`],
                      ["mcq", `MCQ (${liveSummary.mcq})`],
                      ["short_answer", `Short (${liveSummary.shortAnswer})`],
                      ["numerical", `Numerical (${liveSummary.numerical})`],
                      ["essay", `Essay (${liveSummary.essay})`],
                      ["needs_review", `Needs Review (${liveSummary.needsReview})`],
                      ["missing_answer", `Missing Key (${liveSummary.missingAnswer})`],
                      ["duplicate", `Duplicates (${liveSummary.duplicates})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                        filter === key
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-secondary/60"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (previewIds.size === filteredDrafts.length && filteredDrafts.length > 0) {
                        setPreviewIds(new Set());
                      } else {
                        setPreviewIds(new Set(filteredDrafts.map((d) => d.clientId)));
                      }
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {previewIds.size === filteredDrafts.length && filteredDrafts.length > 0
                      ? "Hide All Previews"
                      : "Preview All Math"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (selectedIds.size === filteredDrafts.length) {
                        setSelectedIds(new Set());
                      } else {
                        setSelectedIds(new Set(filteredDrafts.map((d) => d.clientId)));
                      }
                    }}
                  >
                    {selectedIds.size === filteredDrafts.length && filteredDrafts.length > 0
                      ? "Deselect All"
                      : "Select All Shown"}
                  </Button>
                </div>
              </div>

              {selectedIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-accent/50 px-3 py-2 text-xs">
                  <span className="font-semibold">{selectedIds.size} selected:</span>
                  <Button size="sm" variant="outline" onClick={() => applyBulkSelectionUpdate("easy")}>
                    Easy
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyBulkSelectionUpdate("medium")}>
                    Medium
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyBulkSelectionUpdate("hard")}>
                    Hard
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyBulkSelectionUpdate("draft")}>
                    Mark Draft
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => applyBulkSelectionUpdate("delete")}
                  >
                    Remove Selected
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Question Review List */}
          <div className="space-y-3">
            {filteredDrafts.map((d, idx) => {
              const errs = validateDraft(d);
              const isSelected = selectedIds.has(d.clientId);
              const showPreview = previewIds.has(d.clientId);
              const showRaw = rawViewIds.has(d.clientId);

              return (
                <Card
                  key={d.clientId}
                  className={cn(
                    "transition-colors",
                    errs.length > 0
                      ? "border-rose-300 bg-rose-50/20"
                      : d.needsReview
                        ? "border-amber-300 bg-amber-50/20"
                        : "border-border"
                  )}
                >
                  <CardContent className="p-4 space-y-3">
                    {/* Card Top Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Select question ${idx + 1}`}
                          checked={isSelected}
                          onChange={(e) => {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(d.clientId);
                              else next.delete(d.clientId);
                              return next;
                            });
                          }}
                          className="h-4 w-4 rounded border-border"
                        />
                        <Badge variant="outline" className="font-mono">
                          #{d.questionNumber ?? idx + 1}
                        </Badge>
                        <Select
                          aria-label={`Question ${idx + 1} type`}
                          value={d.questionType}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              questionType: e.target.value as QuestionType,
                              needsReview: false,
                            }))
                          }
                          className="h-8 w-36 text-xs"
                        >
                          <option value="mcq">MCQ</option>
                          <option value="short_answer">Short Answer</option>
                          <option value="numerical">Numerical</option>
                          <option value="essay">Essay</option>
                        </Select>
                        <Select
                          aria-label={`Question ${idx + 1} difficulty`}
                          value={d.difficulty}
                          onChange={(e) => {
                            const nextDiff = e.target.value as QuestionDifficulty;
                            updateDraft(d.clientId, (prev) => {
                              const resolved = resolveQuestionTiming({
                                difficulty: nextDiff,
                                timeOverrideSeconds: prev.timeOverrideSeconds,
                                timingsConfig: difficultyTimings,
                              });
                              return {
                                ...prev,
                                difficulty: nextDiff,
                                missingDifficulty: false,
                                difficultySource: "explicit",
                                defaultDifficultyDurationSeconds:
                                  resolved.defaultDifficultyDurationSeconds,
                                effectiveDurationSeconds: resolved.effectiveDurationSeconds,
                                timingSource: resolved.timingSource,
                              };
                            });
                          }}
                          className="h-8 w-32 text-xs"
                        >
                          <option value="easy">Easy ({difficultyTimings.easy}s)</option>
                          <option value="medium">Medium ({difficultyTimings.medium}s)</option>
                          <option value="hard">Hard ({difficultyTimings.hard}s)</option>
                          <option value="very_hard">Very Hard ({difficultyTimings.very_hard}s)</option>
                        </Select>
                        <div className="flex items-center gap-1 rounded-md border border-border/80 bg-secondary/45 px-2 py-1 text-xs">
                          <Clock className="h-3 w-3 text-primary" />
                          <span className="font-semibold tabular-nums">
                            {d.effectiveDurationSeconds}s
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            (
                            {d.timingSource === "time_override"
                              ? "override"
                              : d.timingSource === "admin_difficulty"
                                ? "custom diff."
                                : "default"}
                            )
                          </span>
                        </div>
                        <Input
                          aria-label={`Question ${idx + 1} time override seconds`}
                          type="number"
                          min={5}
                          max={3600}
                          placeholder="Override (s)"
                          value={d.timeOverrideSeconds ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const override =
                              raw && Number(raw) > 0 ? Math.round(Number(raw)) : null;
                            updateDraft(d.clientId, (prev) => {
                              const resolved = resolveQuestionTiming({
                                difficulty: prev.difficulty,
                                timeOverrideSeconds: override,
                                timingsConfig: difficultyTimings,
                              });
                              return {
                                ...prev,
                                timeOverrideSeconds: resolved.timeOverrideSeconds,
                                effectiveDurationSeconds: resolved.effectiveDurationSeconds,
                                timingSource: resolved.timingSource,
                              };
                            });
                          }}
                          className="h-8 w-24 text-xs"
                        />
                        <Input
                          aria-label={`Question ${idx + 1} marks`}
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={d.marks}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              marks: Number(e.target.value) || 1,
                            }))
                          }
                          className="h-8 w-20 text-xs"
                        />
                        {errs.length === 0 && !d.needsReview ? (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Valid
                          </Badge>
                        ) : (
                          <Badge variant="warning">
                            <AlertTriangle className="h-3 w-3 mr-1" />{" "}
                            {errs.length > 0 ? "Invalid" : "Needs Review"}
                          </Badge>
                        )}
                        {d.isDuplicate && <Badge variant="destructive">Duplicate</Badge>}
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setPreviewIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(d.clientId)) next.delete(d.clientId);
                              else next.add(d.clientId);
                              return next;
                            })
                          }
                        >
                          <Eye className="h-3.5 w-3.5" /> Preview
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setRawViewIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(d.clientId)) next.delete(d.clientId);
                              else next.add(d.clientId);
                              return next;
                            })
                          }
                        >
                          <FileText className="h-3.5 w-3.5" /> Raw
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Move up"
                          onClick={() => moveDraft(d.clientId, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Move down"
                          onClick={() => moveDraft(d.clientId, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Duplicate"
                          onClick={() => duplicateDraft(d.clientId)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Delete"
                          onClick={() => removeDraft(d.clientId)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>

                    {/* Warnings / Errors */}
                    {(errs.length > 0 || d.reviewReasons.length > 0) && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 space-y-0.5">
                        {errs.map((err, i) => (
                          <p key={`e-${i}`} className="font-medium text-rose-700">
                            • {err}
                          </p>
                        ))}
                        {d.reviewReasons.map((r, i) => (
                          <p key={`r-${i}`}>• {r}</p>
                        ))}
                      </div>
                    )}

                    {/* Prompt */}
                    <Textarea
                      rows={2}
                      value={d.promptMarkdown}
                      onChange={(e) =>
                        updateDraft(d.clientId, (prev) => ({
                          ...prev,
                          promptMarkdown: e.target.value,
                        }))
                      }
                      className="text-sm"
                    />

                    {/* Type-specific Answer Config */}
                    {d.questionType === "mcq" && (
                      <div className="space-y-2 pl-2 border-l-2 border-primary/20">
                        {d.options.map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${d.clientId}`}
                              checked={opt.isCorrect}
                              onChange={() =>
                                updateDraft(d.clientId, (prev) => ({
                                  ...prev,
                                  missingAnswerKey: false,
                                  options: prev.options.map((o, i) => ({
                                    ...o,
                                    isCorrect: i === optIdx,
                                  })),
                                }))
                              }
                            />
                            <Input
                              value={opt.label}
                              onChange={(e) =>
                                updateDraft(d.clientId, (prev) => ({
                                  ...prev,
                                  options: prev.options.map((o, i) =>
                                    i === optIdx ? { ...o, label: e.target.value } : o
                                  ),
                                }))
                              }
                              className="h-8 w-12 text-center text-xs font-semibold"
                            />
                            <Input
                              value={opt.text}
                              onChange={(e) =>
                                updateDraft(d.clientId, (prev) => ({
                                  ...prev,
                                  options: prev.options.map((o, i) =>
                                    i === optIdx ? { ...o, text: e.target.value } : o
                                  ),
                                }))
                              }
                              className="h-8 text-xs"
                            />
                            {d.options.length > 2 && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() =>
                                  updateDraft(d.clientId, (prev) => ({
                                    ...prev,
                                    options: prev.options.filter((_, i) => i !== optIdx),
                                  }))
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                              </Button>
                            )}
                          </div>
                        ))}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              options: [
                                ...prev.options,
                                {
                                  label: String.fromCharCode(65 + prev.options.length),
                                  text: "",
                                  isCorrect: false,
                                },
                              ],
                            }))
                          }
                        >
                          <Plus className="h-3 w-3" /> Add Option
                        </Button>
                      </div>
                    )}

                    {d.questionType === "short_answer" && (
                      <div className="grid gap-2 sm:grid-cols-2 pl-2 border-l-2 border-indigo-200">
                        <Input
                          placeholder="Expected answer..."
                          value={d.shortAnswers.expected}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              missingAnswerKey: !e.target.value.trim(),
                              shortAnswers: { ...prev.shortAnswers, expected: e.target.value },
                            }))
                          }
                          className="h-8 text-xs"
                        />
                        <Input
                          placeholder="Alternatives (comma-separated)..."
                          value={d.shortAnswers.alternatives.join(", ")}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              shortAnswers: {
                                ...prev.shortAnswers,
                                alternatives: e.target.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            }))
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                    )}

                    {d.questionType === "numerical" && (
                      <div className="grid gap-2 sm:grid-cols-3 pl-2 border-l-2 border-cyan-200">
                        <Input
                          placeholder="Numeric value..."
                          value={d.numericalAnswer.value}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              missingAnswerKey: !e.target.value.trim(),
                              numericalAnswer: { ...prev.numericalAnswer, value: e.target.value },
                            }))
                          }
                          className="h-8 text-xs"
                        />
                        <Input
                          type="number"
                          step="any"
                          placeholder="Tolerance..."
                          value={d.numericalAnswer.tolerance}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              numericalAnswer: {
                                ...prev.numericalAnswer,
                                tolerance: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className="h-8 text-xs"
                        />
                        <Input
                          placeholder="Unit (optional)..."
                          value={d.numericalAnswer.expectedUnit}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              numericalAnswer: {
                                ...prev.numericalAnswer,
                                expectedUnit: e.target.value,
                              },
                            }))
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                    )}

                    {d.questionType === "essay" && (
                      <div className="space-y-2 pl-2 border-l-2 border-violet-200">
                        <Textarea
                          rows={2}
                          placeholder="Marking guide / rubric points..."
                          value={d.essayConfig.markingGuide}
                          onChange={(e) =>
                            updateDraft(d.clientId, (prev) => ({
                              ...prev,
                              essayConfig: { ...prev.essayConfig, markingGuide: e.target.value },
                            }))
                          }
                          className="text-xs"
                        />
                      </div>
                    )}

                    {/* Student Preview */}
                    {showPreview && (
                      <div className="rounded-xl border border-border bg-secondary/30 p-3.5 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Student Preview (Answer key hidden)
                        </p>
                        <div className="text-sm font-medium">
                          <MathText text={d.promptMarkdown} />
                        </div>
                        {d.questionType === "mcq" && (
                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {d.options.map((o, i) => (
                              <div
                                key={i}
                                className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
                              >
                                <span className="font-semibold mr-1.5">{o.label}.</span>
                                <MathText text={o.text} />
                              </div>
                            ))}
                          </div>
                        )}
                        {d.questionType === "essay" && d.essayConfig.markingGuide.trim() && (
                          <div className="rounded-lg border border-border/70 bg-card px-3 py-2 text-xs">
                            <span className="font-semibold text-muted-foreground mr-1.5">
                              Marking Guide Preview:
                            </span>
                            <MathText text={d.essayConfig.markingGuide} />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Original Pasted Block */}
                    {showRaw && (
                      <pre className="rounded-xl border border-border bg-slate-950 p-3 text-xs text-slate-100 overflow-x-auto whitespace-pre-wrap">
                        {d.rawBlock}
                      </pre>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Step 6: Validate & Publish Footer */}
          <Card className="sticky bottom-4 border-primary/30 shadow-lg">
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="text-sm">
                <span className="font-semibold text-foreground">
                  {liveSummary.validCount} valid
                </span>{" "}
                of {liveSummary.total} parsed ·{" "}
                <span className="font-medium text-primary tabular-nums">
                  Total time: {liveSummary.totalSeconds}s ({formatDurationHuman(liveSummary.totalSeconds)})
                </span>
                {liveSummary.invalidCount > 0 && (
                  <span className="ml-2 text-rose-600 font-medium">
                    ({liveSummary.invalidCount} unresolved — will stay in review queue)
                  </span>
                )}
                {!questionSetId && (
                  <p className="mt-1 text-xs font-medium text-amber-700">
                    Select a Subject, Topic, and Question Set in Step 1 above to enable saving or publishing.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={importing || liveSummary.validCount === 0 || !questionSetId}
                  onClick={() => executeImport("draft")}
                >
                  {importing && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Valid as Drafts ({liveSummary.validCount})
                </Button>
                <Button
                  type="button"
                  disabled={importing || liveSummary.validCount === 0 || !questionSetId}
                  onClick={() => setConfirmPublishOpen(true)}
                >
                  Publish Valid Questions ({liveSummary.validCount})
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Quick Create Destination Dialog */}
      <Dialog
        open={quickCreateMode !== null}
        onOpenChange={(o) => !o && setQuickCreateMode(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Create New{" "}
              {quickCreateMode === "subject"
                ? "Subject"
                : quickCreateMode === "topic"
                  ? "Topic"
                  : "Question Set"}
            </DialogTitle>
            <DialogDescription>
              Quickly add a destination without leaving your bulk import workflow.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleQuickCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="qc-title">Title</Label>
              <Input
                id="qc-title"
                required
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Enter title..."
              />
            </div>
            {quickCreateMode === "subject" && (
              <div className="space-y-1.5">
                <Label htmlFor="qc-code">Subject Code (Optional)</Label>
                <Input
                  id="qc-code"
                  value={quickCode}
                  onChange={(e) => setQuickCode(e.target.value)}
                  placeholder="e.g. PHY-101"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setQuickCreateMode(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingDest}>
                {creatingDest && <Loader2 className="h-4 w-4 animate-spin" />}
                Create
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Clear Confirmation */}
      <Dialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear Pasted Content?</DialogTitle>
            <DialogDescription>
              This will clear the paste editor and any unimported parsed questions.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmClearOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setRawText("");
                setDrafts([]);
                setHasParsed(false);
                setConfirmClearOpen(false);
              }}
            >
              Clear All
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Publish Confirmation */}
      <Dialog open={confirmPublishOpen} onOpenChange={setConfirmPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Bulk Publish</DialogTitle>
            <DialogDescription>
              You are about to publish {liveSummary.validCount} validated question(s) into the
              selected Question Set. Questions flagged for review will be saved as Needs Review.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmPublishOpen(false)}>
              Cancel
            </Button>
            <Button disabled={importing} onClick={() => executeImport("published")}>
              {importing && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm &amp; Publish
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <QuestionEditorDialog
        open={manualEditorOpen}
        onOpenChange={setManualEditorOpen}
        endpointUrl="/api/admin/questions"
        setIdFieldName="questionSetId"
        targetSetId={questionSetId}
        onSaved={() =>
          setFeedback({ type: "success", text: "Question saved to the selected Question Set." })
        }
      />
    </div>
  );
}
