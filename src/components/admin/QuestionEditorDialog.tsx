"use client";

import React, { useEffect, useState } from "react";
import { Plus, Trash2, Upload, Loader2, X, CheckCircle2 } from "lucide-react";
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
import { cn } from "@/lib/utils/cn";
import type { QuestionDifficulty, QuestionStatus, QuestionType } from "@/types/domain";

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
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [questionType, setQuestionType] = useState<QuestionType>("mcq");
  const [promptMarkdown, setPromptMarkdown] = useState("");
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>("medium");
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

  // Short answer
  const [expectedText, setExpectedText] = useState("");
  const [alternativesText, setAlternativesText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [maxLength, setMaxLength] = useState("");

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

  useEffect(() => {
    if (!open || !questionId) return;

    let active = true;
    fetch(`/api/admin/questions/${questionId}`)
      .then((r) => {
        if (active) setLoadingExisting(true);
        return r.json();
      })
      .then((data) => {
        if (!active || !data.question) return;
        const q = data.question;
        setQuestionType((q.question_type as QuestionType) ?? "mcq");
        setPromptMarkdown(String(q.prompt_markdown ?? ""));
        setDifficulty((q.difficulty as QuestionDifficulty) ?? "medium");
        setMarks(String(q.marks ?? 1));
        setStatus((q.status as QuestionStatus) ?? "draft");
        setExplanationPrivate(String(q.explanation_private ?? ""));
        setUploadedImages(
          (q.images ?? []).map((img: { id: string; public_url: string }) => ({
            id: img.id,
            public_url: img.public_url,
          }))
        );

        const ansRows = (q.acceptedAnswers ?? []) as Array<{
          correct_option_id?: string | null;
          answer_text?: string | null;
          case_sensitive?: boolean;
          max_length?: number | null;
          numeric_value?: number | null;
          numeric_tolerance?: number | null;
          tolerance_type?: "absolute" | "percentage";
          expected_unit?: string | null;
          unit_required?: boolean;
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
          const texts = ansRows.map((a) => a.answer_text).filter(Boolean) as string[];
          setExpectedText(texts[0] ?? "");
          setAlternativesText(texts.slice(1).join(", "));
          setCaseSensitive(Boolean(ansRows[0]?.case_sensitive));
          setMaxLength(ansRows[0]?.max_length ? String(ansRows[0].max_length) : "");
        } else if (q.question_type === "numerical") {
          const row = ansRows[0];
          setNumValue(row?.numeric_value !== undefined && row?.numeric_value !== null ? String(row.numeric_value) : "0");
          setNumTolerance(row?.numeric_tolerance !== undefined && row?.numeric_tolerance !== null ? String(row.numeric_tolerance) : "0");
          setToleranceType(row?.tolerance_type ?? "absolute");
          setExpectedUnit(row?.expected_unit ?? "");
          setUnitRequired(Boolean(row?.unit_required));
        } else if (q.question_type === "essay") {
          const cfg = q.essay_config ?? {};
          setEssayExpectedAnswer(String(cfg.expected_answer ?? ""));
          setEssayMarkingGuide(String(cfg.marking_guide ?? ""));
          setEssayMinWords(cfg.min_words ? String(cfg.min_words) : "");
          setEssayMaxWords(cfg.max_words ? String(cfg.max_words) : "");
          setRequiresManualGrading(cfg.requires_manual_grading !== false);
        }
      })
      .catch(() => {
        if (active) setError("Could not load question details.");
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });

    return () => {
      active = false;
    };
  }, [open, questionId]);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const payload: Record<string, unknown> = {
      [setIdFieldName]: targetSetId,
      questionType,
      promptMarkdown,
      difficulty,
      marks: Number(marks) > 0 ? Number(marks) : 1,
      status,
      explanationPrivate: explanationPrivate || null,
      imageIds: uploadedImages.map((i) => i.id),
    };

    if (questionType === "mcq") {
      payload.options = options;
    } else if (questionType === "short_answer") {
      payload.shortAnswers = {
        expected: expectedText,
        alternatives: alternativesText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        caseSensitive,
        trimWhitespace: true,
        collapseWhitespace: true,
        maxLength: maxLength ? Number(maxLength) : null,
      };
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
    const res = await fetch(targetUrl, {
      method: isEditMode ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    setSaving(false);

    if (!res.ok) {
      setError(data.error ?? "Could not save question.");
      return;
    }

    setPromptMarkdown("");
    setExplanationPrivate("");
    setUploadedImages([]);
    onOpenChange(false);
    onSaved();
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
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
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

          <div className="space-y-2">
            <Label htmlFor="q-prompt">Question Prompt</Label>
            <Textarea
              id="q-prompt"
              required
              value={promptMarkdown}
              onChange={(e) => setPromptMarkdown(e.target.value)}
              placeholder="e.g. Solve for $x$ in $2x + 4 = 10$."
            />
            {promptMarkdown.trim() && (
              <div className="rounded-xl border border-border/80 bg-secondary/40 p-3.5 text-sm">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Live KaTeX Preview
                </p>
                <MathText text={promptMarkdown} />
              </div>
            )}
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
                        "flex items-center gap-2 rounded-xl border p-2 transition-colors",
                        opt.isCorrect
                          ? "border-emerald-300 bg-emerald-50/60"
                          : "border-border/80 bg-card"
                      )}
                    >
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
                        placeholder={`Option ${opt.label} text`}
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
                  ))}
                </div>
              </>
            )}

            {questionType === "short_answer" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="q-short-expected">Primary Expected Answer</Label>
                  <Input
                    id="q-short-expected"
                    required
                    value={expectedText}
                    onChange={(e) => setExpectedText(e.target.value)}
                    placeholder="e.g. photosynthesis"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-short-alts">Accepted Alternatives (comma-separated)</Label>
                  <Input
                    id="q-short-alts"
                    value={alternativesText}
                    onChange={(e) => setAlternativesText(e.target.value)}
                    placeholder="e.g. photo-synthesis, light synthesis"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2 items-center pt-1">
                  <div className="flex items-center gap-2.5">
                    <Switch
                      id="q-case-sensitive"
                      checked={caseSensitive}
                      onCheckedChange={setCaseSensitive}
                    />
                    <Label htmlFor="q-case-sensitive">Case sensitive matching</Label>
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
                  <Textarea
                    id="q-essay-guide"
                    rows={3}
                    value={essayMarkingGuide}
                    onChange={(e) => setEssayMarkingGuide(e.target.value)}
                    placeholder="- Key concept 1&#10;- Key concept 2"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-essay-expected">Expected Model Answer (Optional)</Label>
                  <Textarea
                    id="q-essay-expected"
                    rows={2}
                    value={essayExpectedAnswer}
                    onChange={(e) => setEssayExpectedAnswer(e.target.value)}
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
