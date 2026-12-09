"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Upload, Loader2, X, CheckCircle2, FlaskConical, Clock } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/alert";
import { MathText } from "@/components/math/MathText";
import { EquationEditor } from "@/components/math/EquationEditor";
import { cn } from "@/lib/utils/cn";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  DIFFICULTY_LABELS,
  resolveQuestionTiming,
  type DifficultyTimingsMap,
} from "@/lib/timing/difficulty";
import { useAdminSettingsQuery } from "@/hooks/queries/usePlatformQueries";
import {
  useAdminQuestionDetailQuery,
  useSaveQuestionMutation,
} from "@/hooks/queries/useAdminQueries";
import type {
  AnswerFormat,
  AnswerValidationDetail,
  EquivalenceMode,
} from "@/lib/math/engine/types";
import type { QuestionDifficulty, QuestionStatus, QuestionType } from "@/types/domain";

interface ShortAnswerRuleDraft {
  expression: string;
  format: AnswerFormat;
  equivalenceMode: EquivalenceMode;
  tolerance: string;
  toleranceType: "absolute" | "percentage";
}

interface QuestionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  endpointUrl: string;
  setIdFieldName: "questionSetId" | "practiceQuestionSetId";
  targetSetId: string;
  questionId?: string | null;
  onSaved: () => void;
}

export function QuestionEditorDialog({
  open,
  onOpenChange,
  endpointUrl,
  setIdFieldName,
  targetSetId,
  questionId,
  onSaved,
}: QuestionEditorDialogProps) {
  const isEditMode = Boolean(questionId);
  const [questionType, setQuestionType] = useState<QuestionType>("mcq");
  const [promptMarkdown, setPromptMarkdown] = useState("");
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>("medium");
  const [timeOverrideSeconds, setTimeOverrideSeconds] = useState("");
  const [marks, setMarks] = useState("1");
  const [status, setStatus] = useState<QuestionStatus>("published");
  const [explanationPrivate, setExplanationPrivate] = useState("");

  // MCQ
  const [options, setOptions] = useState([
    { label: "A", text: "", isCorrect: true },
    { label: "B", text: "", isCorrect: false },
    { label: "C", text: "", isCorrect: false },
    { label: "D", text: "", isCorrect: false },
  ]);

  // Short answer (multiple accepted answers + mathematical equivalence)
  const [shortAnswerRules, setShortAnswerRules] = useState<ShortAnswerRuleDraft[]>([
    { expression: "", format: "plain", equivalenceMode: "numeric", tolerance: "0", toleranceType: "absolute" },
  ]);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(true);
  const [maxLength, setMaxLength] = useState("");
  const [shortRequiredUnit, setShortRequiredUnit] = useState("");
  const [shortAllowMissingUnit, setShortAllowMissingUnit] = useState(false);

  // Admin Answer Validation Tester
  const [sampleTestInput, setSampleTestInput] = useState("");
  const [sampleTestUnit, setSampleTestUnit] = useState("");
  const [testingValidation, setTestingValidation] = useState(false);
  const [testValidationResult, setTestValidationResult] = useState<AnswerValidationDetail | null>(null);

  // Numerical
  const [numValue, setNumValue] = useState("0");
  const [numTolerance, setNumTolerance] = useState("0.01");
  const [toleranceType, setToleranceType] = useState<"absolute" | "percentage">("absolute");
  const [expectedUnit, setExpectedUnit] = useState("");
  const [unitRequired, setUnitRequired] = useState(false);

  // Essay
  const [essayExpectedAnswer, setEssayExpectedAnswer] = useState("");
  const [essayMarkingGuide, setEssayMarkingGuide] = useState("");
  const [essayMinWords, setEssayMinWords] = useState("");
  const [essayMaxWords, setEssayMaxWords] = useState("");
  const [requiresManualGrading, setRequiresManualGrading] = useState(true);

  // Images
  const [uploadedImages, setUploadedImages] = useState<{ id: string; public_url: string }[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settingsQuery = useAdminSettingsQuery();
  const questionDetailQuery = useAdminQuestionDetailQuery(
    questionId ?? null,
    Boolean(open && questionId)
  );
  const saveQuestionMutation = useSaveQuestionMutation();

  const loadingExisting = Boolean(open && questionId && questionDetailQuery.isLoading);

  const difficultyTimings = useMemo<DifficultyTimingsMap>(() => {
    const row = (settingsQuery.data?.settings ?? []).find(
      (s) => s.key === "difficulty_timings"
    );
    const val = row?.value?.value as Partial<DifficultyTimingsMap> | undefined;
    return val ? { ...DEFAULT_DIFFICULTY_TIMINGS, ...val } : DEFAULT_DIFFICULTY_TIMINGS;
  }, [settingsQuery.data]);

  useEffect(() => {
    if (!open || !questionId) return;
    if (questionDetailQuery.error) {
      queueMicrotask(() => setError("Could not load question details."));
      return;
    }
    const q = questionDetailQuery.data?.question as Record<string, unknown> | undefined;
    if (!q) return;
    queueMicrotask(() => {
      setQuestionType((q.question_type as QuestionType) ?? "mcq");
      setPromptMarkdown(String(q.prompt_markdown ?? ""));
      setDifficulty((q.difficulty as QuestionDifficulty) ?? "medium");
      setTimeOverrideSeconds(
        q.time_override_seconds ? String(q.time_override_seconds) : ""
      );
      setMarks(String(q.marks ?? 1));
      setStatus((q.status as QuestionStatus) ?? "draft");
      setExplanationPrivate(String(q.explanation_private ?? ""));
      setUploadedImages(
        ((q.images ?? []) as { id: string; public_url: string }[]).map((img) => ({
          id: img.id,
          public_url: img.public_url,
        }))
      );

      const ansRows = (q.acceptedAnswers ?? []) as Array<{
        correct_option_id?: string | null;
        answer_text?: string | null;
        case_sensitive?: boolean;
        trim_whitespace?: boolean;
        collapse_whitespace?: boolean;
        max_length?: number | null;
        numeric_value?: number | null;
        numeric_tolerance?: number | null;
        tolerance_type?: "absolute" | "percentage";
        expected_unit?: string | null;
        unit_required?: boolean;
        format?: AnswerFormat;
        equivalence_mode?: EquivalenceMode;
        allow_missing_unit?: boolean;
      }>;

      if (q.question_type === "mcq") {
        const correctId = ansRows.find((a) => a.correct_option_id)?.correct_option_id;
        const opts = (q.options ?? []) as Array<{
          id: string;
          option_label: string;
          option_text: string;
        }>;
        setOptions(
          opts.length > 0
            ? opts.map((o, i) => ({
                label: o.option_label || String.fromCharCode(65 + i),
                text: o.option_text,
                isCorrect: o.id === correctId,
              }))
            : [
                { label: "A", text: "", isCorrect: true },
                { label: "B", text: "", isCorrect: false },
              ]
        );
      } else if (q.question_type === "short_answer") {
        const rules: ShortAnswerRuleDraft[] = ansRows
          .filter((a) => Boolean(a.answer_text))
          .map((a) => ({
            expression: String(a.answer_text ?? ""),
            format: a.format ?? "plain",
            equivalenceMode: a.equivalence_mode ?? "exact",
            tolerance:
              a.numeric_tolerance !== undefined && a.numeric_tolerance !== null
                ? String(a.numeric_tolerance)
                : "0",
            toleranceType: a.tolerance_type ?? "absolute",
          }));
        setShortAnswerRules(
          rules.length > 0
            ? rules
            : [
                {
                  expression: "",
                  format: "plain",
                  equivalenceMode: "exact",
                  tolerance: "0",
                  toleranceType: "absolute",
                },
              ]
        );
        setCaseSensitive(Boolean(ansRows[0]?.case_sensitive));
        setIgnoreWhitespace(ansRows[0]?.trim_whitespace !== false);
        setMaxLength(ansRows[0]?.max_length ? String(ansRows[0].max_length) : "");
        setShortRequiredUnit(ansRows[0]?.expected_unit ?? "");
        setShortAllowMissingUnit(Boolean(ansRows[0]?.allow_missing_unit));
      } else if (q.question_type === "numerical") {
        const row = ansRows[0];
        setNumValue(
          row?.numeric_value !== undefined && row?.numeric_value !== null
            ? String(row.numeric_value)
            : "0"
        );
        setNumTolerance(
          row?.numeric_tolerance !== undefined && row?.numeric_tolerance !== null
            ? String(row.numeric_tolerance)
            : "0"
        );
        setToleranceType(row?.tolerance_type ?? "absolute");
        setExpectedUnit(row?.expected_unit ?? "");
        setUnitRequired(Boolean(row?.unit_required));
      } else if (q.question_type === "essay") {
        const cfg = (q.essay_config ?? {}) as Record<string, unknown>;
        setEssayExpectedAnswer(String(cfg.expected_answer ?? ""));
        setEssayMarkingGuide(String(cfg.marking_guide ?? ""));
        setEssayMinWords(cfg.min_words ? String(cfg.min_words) : "");
        setEssayMaxWords(cfg.max_words ? String(cfg.max_words) : "");
        setRequiresManualGrading(cfg.requires_manual_grading !== false);
      }
    });
  }, [
    open,
    questionId,
    questionDetailQuery.data,
    questionDetailQuery.error,
  ]);

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("altText", file.name);
    const res = await fetch("/api/admin/uploads/question-image", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    setUploadingImage(false);
    if (!res.ok) {
      setError(data.error ?? "Image upload failed.");
      return;
    }
    setUploadedImages((prev) => [...prev, data.image]);
  }

  function buildShortAnswersPayload() {
    const cleaned = shortAnswerRules
      .map((r) => ({
        expression: r.expression.trim(),
        format: r.format,
        equivalenceMode: r.equivalenceMode,
        tolerance: Math.max(0, Number(r.tolerance) || 0),
        toleranceType: r.toleranceType,
      }))
      .filter((r) => r.expression.length > 0);

    return {
      expected: cleaned[0]?.expression ?? "",
      alternatives: cleaned.slice(1).map((r) => r.expression),
      acceptedAnswers: cleaned,
      allowEquivalentForms: cleaned.some((r) => r.equivalenceMode !== "exact"),
      allowEquivalentNotation: true,
      caseSensitive,
      trimWhitespace: ignoreWhitespace,
      collapseWhitespace: ignoreWhitespace,
      maxLength: maxLength ? Number(maxLength) : null,
      requiredUnit: shortRequiredUnit.trim() || null,
      allowMissingUnit: shortAllowMissingUnit,
    };
  }

  async function handleRunValidationTest() {
    setTestingValidation(true);
    setTestValidationResult(null);
    setError(null);
    try {
      const bodyPayload =
        questionType === "short_answer"
          ? {
              questionType: "short_answer",
              sampleAnswer: sampleTestInput,
              shortAnswers: buildShortAnswersPayload(),
            }
          : {
              questionType: "numerical",
              sampleAnswer: sampleTestInput,
              sampleUnit: sampleTestUnit,
              numericalAnswer: {
                value: Number(numValue),
                tolerance: Number(numTolerance),
                toleranceType,
                expectedUnit: expectedUnit.trim() || null,
                unitRequired,
              },
            };

      const res = await fetch("/api/admin/questions/test-validation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Validation test failed.");
      } else {
        setTestValidationResult(data as AnswerValidationDetail);
      }
    } catch {
      setError("Network error while testing answer validation.");
    } finally {
      setTestingValidation(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const payload: Record<string, unknown> = {
      [setIdFieldName]: targetSetId,
      questionType,
      promptMarkdown,
      difficulty,
      timeOverrideSeconds:
        timeOverrideSeconds.trim() && Number(timeOverrideSeconds) > 0
          ? Math.round(Number(timeOverrideSeconds))
          : null,
      marks: Number(marks) > 0 ? Number(marks) : 1,
      status,
      explanationPrivate: explanationPrivate || null,
      imageIds: uploadedImages.map((i) => i.id),
    };

    if (questionType === "mcq") {
      payload.options = options;
    } else if (questionType === "short_answer") {
      payload.shortAnswers = buildShortAnswersPayload();
    } else if (questionType === "numerical") {
      payload.numericalAnswer = {
        value: Number(numValue),
        tolerance: Number(numTolerance),
        toleranceType,
        expectedUnit: expectedUnit.trim() || null,
        unitRequired,
      };
    } else if (questionType === "essay") {
      payload.essayConfig = {
        expectedAnswer: essayExpectedAnswer.trim() || null,
        markingGuide: essayMarkingGuide.trim() || null,
        minWords: essayMinWords ? Number(essayMinWords) : null,
        maxWords: essayMaxWords ? Number(essayMaxWords) : null,
        requiresManualGrading,
      };
    }

    const targetUrl = isEditMode ? `/api/admin/questions/${questionId}` : endpointUrl;
    try {
      await saveQuestionMutation.mutateAsync({
        targetUrl,
        method: isEditMode ? "PATCH" : "POST",
        payload,
        questionId,
      });
      setPromptMarkdown("");
      setExplanationPrivate("");
      setUploadedImages([]);
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save question.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEditMode ? "Edit Question" : "Create Question"}</DialogTitle>
          <DialogDescription>
            Use <code className="rounded bg-secondary px-1 py-0.5 text-xs">$...$</code> for inline
            KaTeX math or{" "}
            <code className="rounded bg-secondary px-1 py-0.5 text-xs">$$...$$</code> for display
            formulas. Answer keys remain strictly hidden from students.
          </DialogDescription>
        </DialogHeader>

        {loadingExisting ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading question details...
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && <Alert variant="destructive">{error}</Alert>}

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="q-type">Type</Label>
              <Select
                id="q-type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value as QuestionType)}
              >
                <option value="mcq">Multiple Choice</option>
                <option value="short_answer">Short Answer</option>
                <option value="numerical">Numerical</option>
                <option value="essay">Long Answer / Essay</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-difficulty">Difficulty</Label>
              <Select
                id="q-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
              >
                <option value="easy">Easy ({difficultyTimings.easy}s)</option>
                <option value="medium">Medium ({difficultyTimings.medium}s)</option>
                <option value="hard">Hard ({difficultyTimings.hard}s)</option>
                <option value="very_hard">Very Hard ({difficultyTimings.very_hard}s)</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-marks">Marks</Label>
              <Input
                id="q-marks"
                type="number"
                min="0.5"
                step="0.5"
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-status">Status</Label>
              <Select
                id="q-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as QuestionStatus)}
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="needs_review">Needs Review</option>
                <option value="archived">Archived</option>
              </Select>
            </div>
          </div>

          {/* Difficulty-Based Timing Allocation & Optional Override */}
          {(() => {
            const parsedOverride =
              timeOverrideSeconds.trim() && Number(timeOverrideSeconds) > 0
                ? Math.round(Number(timeOverrideSeconds))
                : null;
            const resolvedTiming = resolveQuestionTiming({
              difficulty,
              timeOverrideSeconds: parsedOverride,
              timingsConfig: difficultyTimings,
            });
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-secondary/35 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary" />
                  <div>
                    <p className="font-semibold text-foreground">
                      Difficulty: {DIFFICULTY_LABELS[difficulty]} · Allocated time:{" "}
                      <span className="text-primary tabular-nums">
                        {resolvedTiming.effectiveDurationSeconds} seconds
                      </span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {resolvedTiming.timingSource === "time_override"
                        ? `Individual override active (difficulty default is ${resolvedTiming.defaultDifficultyDurationSeconds}s)`
                        : resolvedTiming.timingSource === "admin_difficulty"
                          ? "Using administrator-customized difficulty duration"
                          : "Using default difficulty timing"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="q-time-override" className="text-[11px] text-muted-foreground">
                    Time Override (s):
                  </Label>
                  <Input
                    id="q-time-override"
                    type="number"
                    min={5}
                    max={3600}
                    className="h-8 w-24 text-xs"
                    placeholder={`${resolvedTiming.defaultDifficultyDurationSeconds}`}
                    value={timeOverrideSeconds}
                    onChange={(e) => setTimeOverrideSeconds(e.target.value)}
                  />
                  {parsedOverride !== null && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-xs"
                      onClick={() => setTimeOverrideSeconds("")}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="space-y-2">
            <Label htmlFor="q-prompt">Question Prompt (LaTeX &amp; Equation Editor)</Label>
            <EquationEditor
              id="q-prompt"
              required
              rows={3}
              value={promptMarkdown}
              onChange={setPromptMarkdown}
              placeholder="e.g. Solve $x^2+5x+6=0$ or evaluate \frac{a+b}{c} and \sqrt[3]{27}."
            />
          </div>

          {/* Image Attachment */}
          <div className="space-y-2">
            <Label>Question Images (Optional)</Label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-secondary/70 px-3.5 py-2 text-xs font-medium transition-colors hover:bg-secondary">
                {uploadingImage ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                Upload PNG / JPEG / WebP (max 700 KB)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleImageUpload}
                />
              </label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {uploadedImages.length} image(s) attached
              </span>
            </div>
            {uploadedImages.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {uploadedImages.map((img, i) => (
                  <div
                    key={img.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/50 px-2.5 py-1 text-xs"
                  >
                    <span>Image {i + 1}</span>
                    <button
                      type="button"
                      aria-label={`Remove image ${i + 1}`}
                      onClick={() =>
                        setUploadedImages((prev) => prev.filter((item) => item.id !== img.id))
                      }
                      className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Type-specific Answer Key Config */}
          <div className="rounded-xl border border-border/80 bg-secondary/25 p-4 space-y-3">
            {questionType === "mcq" && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Label>Answer Options (Select the single correct answer)</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setOptions((prev) => [
                        ...prev,
                        {
                          label: String.fromCharCode(65 + prev.length),
                          text: "",
                          isCorrect: false,
                        },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Option
                  </Button>
                </div>
                <div className="space-y-2">
                  {options.map((opt, idx) => (
                    <div
                      key={idx}
                      className={cn(
                        "space-y-2 rounded-xl border p-2.5 transition-colors",
                        opt.isCorrect
                          ? "border-emerald-300 bg-emerald-50/60"
                          : "border-border/80 bg-card"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Mark option ${opt.label} as correct`}
                          onClick={() =>
                            setOptions((prev) =>
                              prev.map((o, i) => ({ ...o, isCorrect: i === idx }))
                            )
                          }
                          className={cn(
                            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer",
                            opt.isCorrect
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-slate-300 bg-card text-transparent hover:border-emerald-500"
                          )}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                        <Input
                          className="w-14 text-center font-semibold"
                          aria-label={`Option ${idx + 1} label`}
                          value={opt.label}
                          onChange={(e) =>
                            setOptions((prev) =>
                              prev.map((o, i) => (i === idx ? { ...o, label: e.target.value } : o))
                            )
                          }
                        />
                        <Input
                          required
                          placeholder={`Option ${opt.label} text (supports LaTeX, e.g. \\frac{1}{2} or 2^3)`}
                          value={opt.text}
                          onChange={(e) =>
                            setOptions((prev) =>
                              prev.map((o, i) => (i === idx ? { ...o, text: e.target.value } : o))
                            )
                          }
                        />
                        {options.length > 2 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Remove option ${opt.label}`}
                            onClick={() =>
                              setOptions((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        )}
                      </div>
                      {opt.text.trim() && (
                        <div className="ml-8 rounded-lg bg-secondary/40 px-2.5 py-1.5 text-xs">
                          <span className="mr-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                            Preview:
                          </span>
                          <MathText text={opt.text} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {questionType === "short_answer" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Label>Accepted Answers ({shortAnswerRules.length})</Label>
                    <p className="text-xs text-muted-foreground">
                      Add primary and alternative accepted answers. Matching any single rule awards marks.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setShortAnswerRules((prev) => [
                        ...prev,
                        {
                          expression: "",
                          format: "plain",
                          equivalenceMode: prev[0]?.equivalenceMode ?? "numeric",
                          tolerance: "0",
                          toleranceType: "absolute",
                        },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Accepted Answer
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {shortAnswerRules.map((rule, idx) => (
                    <div
                      key={idx}
                      className="space-y-2 rounded-xl border border-border/80 bg-card p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                          {idx === 0 ? "Primary" : `Alt #${idx}`}
                        </span>
                        <Input
                          required={idx === 0}
                          className="min-w-[180px] flex-1 font-mono text-sm"
                          placeholder={idx === 0 ? "e.g. 1/2 or (x+1)^2" : "e.g. 0.5, 2^-1, 50%"}
                          value={rule.expression}
                          onChange={(e) =>
                            setShortAnswerRules((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, expression: e.target.value } : r
                              )
                            )
                          }
                        />
                        <Select
                          className="w-28"
                          aria-label={`Rule ${idx + 1} format`}
                          value={rule.format}
                          onChange={(e) =>
                            setShortAnswerRules((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, format: e.target.value as AnswerFormat } : r
                              )
                            )
                          }
                        >
                          <option value="plain">Plain</option>
                          <option value="latex">LaTeX</option>
                        </Select>
                        <Select
                          className="w-36"
                          aria-label={`Rule ${idx + 1} equivalence mode`}
                          value={rule.equivalenceMode}
                          onChange={(e) =>
                            setShortAnswerRules((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, equivalenceMode: e.target.value as EquivalenceMode }
                                  : r
                              )
                            )
                          }
                        >
                          <option value="numeric">Numeric Equiv.</option>
                          <option value="symbolic">Symbolic Algebra</option>
                          <option value="exact">Exact Text</option>
                        </Select>
                        {shortAnswerRules.length > 1 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Remove accepted answer ${idx + 1}`}
                            onClick={() =>
                              setShortAnswerRules((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        )}
                      </div>

                      {rule.equivalenceMode === "numeric" && (
                        <div className="flex flex-wrap items-center gap-2 pl-1">
                          <Label className="text-xs text-muted-foreground">Tolerance:</Label>
                          <Input
                            type="number"
                            step="any"
                            min={0}
                            className="h-8 w-24 text-xs"
                            value={rule.tolerance}
                            onChange={(e) =>
                              setShortAnswerRules((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, tolerance: e.target.value } : r
                                )
                              )
                            }
                          />
                          <Select
                            className="h-8 w-32 text-xs"
                            value={rule.toleranceType}
                            onChange={(e) =>
                              setShortAnswerRules((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        toleranceType: e.target.value as "absolute" | "percentage",
                                      }
                                    : r
                                )
                              )
                            }
                          >
                            <option value="absolute">Absolute (±)</option>
                            <option value="percentage">Relative (%)</option>
                          </Select>
                        </div>
                      )}

                      {rule.expression.trim() && (
                        <div className="rounded-lg bg-secondary/40 px-2.5 py-1 text-xs">
                          <span className="mr-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                            Preview:
                          </span>
                          <MathText text={rule.expression} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 items-center pt-1">
                  <div className="flex items-center gap-2.5">
                    <Switch
                      id="q-case-sensitive"
                      checked={caseSensitive}
                      onCheckedChange={setCaseSensitive}
                    />
                    <Label htmlFor="q-case-sensitive">Case sensitive (Exact mode)</Label>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Switch
                      id="q-ignore-ws"
                      checked={ignoreWhitespace}
                      onCheckedChange={setIgnoreWhitespace}
                    />
                    <Label htmlFor="q-ignore-ws">Ignore extra whitespace</Label>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="q-short-unit">Required Unit (optional, e.g. m)</Label>
                    <Input
                      id="q-short-unit"
                      value={shortRequiredUnit}
                      onChange={(e) => setShortRequiredUnit(e.target.value)}
                      placeholder="e.g. m, cm, kg, s"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="q-max-len">Max Answer Length (optional)</Label>
                    <Input
                      id="q-max-len"
                      type="number"
                      min={1}
                      max={2000}
                      value={maxLength}
                      onChange={(e) => setMaxLength(e.target.value)}
                      placeholder="e.g. 50"
                    />
                  </div>
                  {shortRequiredUnit.trim() && (
                    <div className="flex items-center gap-2.5 sm:col-span-2">
                      <Switch
                        id="q-allow-missing-unit"
                        checked={shortAllowMissingUnit}
                        onCheckedChange={setShortAllowMissingUnit}
                      />
                      <Label htmlFor="q-allow-missing-unit">Allow missing unit</Label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {questionType === "numerical" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="q-num-val">Expected Numerical Value</Label>
                  <Input
                    id="q-num-val"
                    type="number"
                    step="any"
                    required
                    value={numValue}
                    onChange={(e) => setNumValue(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-num-tol">Tolerance</Label>
                  <Input
                    id="q-num-tol"
                    type="number"
                    step="any"
                    min={0}
                    value={numTolerance}
                    onChange={(e) => setNumTolerance(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-num-tol-type">Tolerance Type</Label>
                  <Select
                    id="q-num-tol-type"
                    value={toleranceType}
                    onChange={(e) =>
                      setToleranceType(e.target.value as "absolute" | "percentage")
                    }
                  >
                    <option value="absolute">Absolute (± value)</option>
                    <option value="percentage">Percentage (± %)</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-num-unit">Expected Unit (Optional)</Label>
                  <Input
                    id="q-num-unit"
                    value={expectedUnit}
                    onChange={(e) => setExpectedUnit(e.target.value)}
                    placeholder="e.g. m/s"
                  />
                </div>
                <div className="flex items-center gap-2.5 sm:col-span-2 pt-1">
                  <Switch
                    id="q-unit-req"
                    checked={unitRequired}
                    onCheckedChange={setUnitRequired}
                  />
                  <Label htmlFor="q-unit-req">Require unit match</Label>
                </div>
              </div>
            )}

            {questionType === "essay" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="q-essay-guide">Marking Guide / Key Points</Label>
                  <EquationEditor
                    id="q-essay-guide"
                    compact
                    defaultMode="source"
                    rows={3}
                    value={essayMarkingGuide}
                    onChange={setEssayMarkingGuide}
                    placeholder="- Key concept 1 (supports LaTeX like \frac{a+b}{c})&#10;- Key concept 2"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-essay-expected">Expected Model Answer (Optional)</Label>
                  <EquationEditor
                    id="q-essay-expected"
                    compact
                    defaultMode="source"
                    rows={2}
                    value={essayExpectedAnswer}
                    onChange={setEssayExpectedAnswer}
                    placeholder="Reference response for graders..."
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="q-essay-min-words">Min Words (Optional)</Label>
                    <Input
                      id="q-essay-min-words"
                      type="number"
                      min={0}
                      value={essayMinWords}
                      onChange={(e) => setEssayMinWords(e.target.value)}
                      placeholder="e.g. 50"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="q-essay-max-words">Max Words (Optional)</Label>
                    <Input
                      id="q-essay-max-words"
                      type="number"
                      min={1}
                      value={essayMaxWords}
                      onChange={(e) => setEssayMaxWords(e.target.value)}
                      placeholder="e.g. 500"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2.5 pt-1">
                  <Switch
                    id="q-manual-grading"
                    checked={requiresManualGrading}
                    onCheckedChange={setRequiresManualGrading}
                  />
                  <Label htmlFor="q-manual-grading">
                    Requires manual administrator grading (never auto-marked)
                  </Label>
                </div>
              </div>
            )}
            {(questionType === "short_answer" || questionType === "numerical") && (
              <div className="mt-4 space-y-2.5 rounded-xl border border-dashed border-primary/35 bg-accent/25 p-3.5">
                <div className="flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-primary" />
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-foreground">
                    Admin Answer Validation Tester
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Test how the server mathematical grading engine evaluates a sample student response before publishing.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Input
                    className="min-w-[180px] flex-1 font-mono text-sm"
                    placeholder="Sample student answer (e.g. 2^-1, 50%, 0.5, 500 cm)"
                    value={sampleTestInput}
                    onChange={(e) => setSampleTestInput(e.target.value)}
                  />
                  {questionType === "numerical" && unitRequired && (
                    <Input
                      className="w-28 font-mono text-sm"
                      placeholder="Unit"
                      value={sampleTestUnit}
                      onChange={(e) => setSampleTestUnit(e.target.value)}
                    />
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={testingValidation || !sampleTestInput.trim()}
                    onClick={handleRunValidationTest}
                  >
                    {testingValidation ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FlaskConical className="h-3.5 w-3.5" />
                    )}
                    Test Validation
                  </Button>
                </div>
                {testValidationResult && (
                  <div
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs space-y-1",
                      testValidationResult.isCorrect
                        ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                        : "border-rose-300 bg-rose-50 text-rose-950"
                    )}
                  >
                    <p className="font-semibold">
                      {testValidationResult.isCorrect ? "ACCEPTED" : "REJECTED"} —{" "}
                      {testValidationResult.reason}
                    </p>
                    <p className="text-[11px] opacity-85">
                      Normalized input: <code>{testValidationResult.normalizedStudentInput || "—"}</code> ·
                      Method: <code>{testValidationResult.gradingMethod}</code>
                      {testValidationResult.matchedRuleId &&
                        ` · Matched rule: ${testValidationResult.matchedRuleId} (${testValidationResult.matchedExpression})`}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="q-private-exp">
              Private Admin Explanation (Never shown to students)
            </Label>
            <Textarea
              id="q-private-exp"
              value={explanationPrivate}
              onChange={(e) => setExplanationPrivate(e.target.value)}
              placeholder="Internal grading notes..."
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? "Saving..." : isEditMode ? "Update Question" : "Save Question"}
            </Button>
          </div>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
