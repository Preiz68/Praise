"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { StudentMathInput } from "@/components/math/StudentMathInput";
import { useAppUser } from "@/components/providers/UserContext";
import { getMediaAsset } from "@/lib/offline/db";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils/cn";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";

interface QuestionRendererProps {
  question: SanitizedQuestionDTO;
  disabled?: boolean;
  protectedMode?: boolean;
  selectedOptionId: string;
  onSelectOption: (id: string) => void;
  selectedOptionIds?: string[];
  onToggleOption?: (id: string) => void;
  textAnswer: string;
  onChangeTextAnswer: (val: string) => void;
  numericValue: string;
  onChangeNumericValue: (val: string) => void;
  unitValue: string;
  onChangeUnitValue: (val: string) => void;
  onEnterSubmit?: () => void;
}

export function buildAnswerPayload(
  question: SanitizedQuestionDTO,
  state: {
    selectedOptionId: string;
    selectedOptionIds?: string[];
    textAnswer: string;
    numericValue: string;
    unitValue: string;
  }
): SubmittedAnswerPayload | null {
  if (question.question_type === "mcq") {
    if (!state.selectedOptionId) return null;
    return { questionType: "mcq", selectedOptionId: state.selectedOptionId };
  }
  if (question.question_type === "multiple_select") {
    const ids = state.selectedOptionIds ?? [];
    if (ids.length === 0) return null;
    return { questionType: "multiple_select", selectedOptionIds: ids };
  }
  if (question.question_type === "short_answer") {
    if (!state.textAnswer.trim()) return null;
    return { questionType: "short_answer", textAnswer: state.textAnswer };
  }
  if (question.question_type === "essay") {
    if (!state.textAnswer.trim()) return null;
    return { questionType: "essay", essayText: state.textAnswer };
  }
  if (!state.numericValue.trim()) return null;
  return {
    questionType: "numerical",
    numericValue: state.numericValue,
    unit: state.unitValue.trim() || undefined,
  };
}

function OfflineQuestionImage({
  imageId,
  publicUrl,
  altText,
  protectedMode,
}: {
  imageId: string;
  publicUrl: string;
  altText: string;
  protectedMode: boolean;
}) {
  const user = useAppUser();
  const [fallbackForUrl, setFallbackForUrl] = useState<{ url: string; blobUrl: string } | null>(
    null
  );
  const src = fallbackForUrl?.url === publicUrl ? fallbackForUrl.blobUrl : publicUrl;

  useEffect(() => {
    const blobUrl = fallbackForUrl?.blobUrl;
    return () => {
      if (blobUrl && blobUrl.startsWith("blob:")) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [fallbackForUrl]);

  async function handleError() {
    if (fallbackForUrl?.url === publicUrl || !user?.userId) return;
    try {
      const asset = await getMediaAsset(user.userId, imageId);
      if (asset?.blob) {
        setFallbackForUrl({ url: publicUrl, blobUrl: URL.createObjectURL(asset.blob) });
      }
    } catch {
      // Ignore if offline asset unavailable
    }
  }

  return (
    <Image
      src={src}
      alt={altText || "Question illustration"}
      fill
      unoptimized
      draggable={protectedMode ? false : undefined}
      sizes="(max-width: 768px) 100vw, 50vw"
      className="object-contain"
      onError={() => void handleError()}
    />
  );
}

export function QuestionRenderer({
  question,
  disabled = false,
  protectedMode = false,
  selectedOptionId,
  onSelectOption,
  selectedOptionIds = [],
  onToggleOption,
  textAnswer,
  onChangeTextAnswer,
  numericValue,
  onChangeNumericValue,
  unitValue,
  onChangeUnitValue,
  onEnterSubmit,
}: QuestionRendererProps) {
  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !disabled && onEnterSubmit) {
      e.preventDefault();
      onEnterSubmit();
    }
  }

  function handleProtectedEvent(e: React.SyntheticEvent) {
    if (!protectedMode) return;
    e.preventDefault();
  }

  return (
    <div className={cn("space-y-6", protectedMode && "assessment-protected-print")}>
      <div
        className={cn("space-y-4", protectedMode && "select-none")}
        onContextMenu={handleProtectedEvent}
        onCopy={handleProtectedEvent}
        onCut={handleProtectedEvent}
        onDragStart={handleProtectedEvent}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="capitalize">
            {question.question_type.replace("_", " ")}
          </Badge>
        </div>

        <div className="min-w-0 text-base sm:text-[1.125rem] font-medium leading-[1.65] tracking-[-0.01em] text-foreground">
          <MathText text={question.prompt_markdown} />
        </div>

        {question.images.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {question.images.map((img) => (
              <figure
                key={img.id}
                className="overflow-hidden rounded-xl border border-border/90 bg-secondary/35 p-3"
              >
                <div className="relative aspect-video w-full">
                  <OfflineQuestionImage
                    imageId={img.id}
                    publicUrl={img.public_url}
                    altText={img.alt_text}
                    protectedMode={protectedMode}
                  />
                </div>
                {img.alt_text && (
                  <figcaption className="mt-2 text-center text-xs text-muted-foreground">
                    {img.alt_text}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        )}
      </div>

      {question.question_type === "mcq" && (
        <div
          className={cn("space-y-2.5", protectedMode && "select-none")}
          role="radiogroup"
          aria-label="Answer options"
          onContextMenu={handleProtectedEvent}
          onCopy={handleProtectedEvent}
          onCut={handleProtectedEvent}
          onDragStart={handleProtectedEvent}
        >
          {question.options.map((opt) => {
            const active = selectedOptionId === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onSelectOption(opt.id)}
                className={cn(
                  "group flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer",
                  active
                    ? "border-primary bg-accent/85 shadow-[0_0_0_1px_var(--color-primary)]"
                    : "border-border bg-card hover:border-slate-300 hover:bg-secondary/50",
                  disabled && "cursor-not-allowed opacity-75"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-secondary text-foreground group-hover:border-slate-300"
                  )}
                >
                  {opt.option_label}
                </span>
                <span className="min-w-0 flex-1 pt-0.5 text-sm sm:text-base leading-relaxed text-foreground">
                  <MathText text={opt.option_text} />
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-slate-300 bg-transparent"
                  )}
                >
                  {active && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {question.question_type === "multiple_select" && (
        <div
          className={cn("space-y-2.5", protectedMode && "select-none")}
          role="group"
          aria-label="Multiple select answer options"
          onContextMenu={handleProtectedEvent}
          onCopy={handleProtectedEvent}
          onCut={handleProtectedEvent}
          onDragStart={handleProtectedEvent}
        >
          <p className="text-xs font-medium text-muted-foreground">
            Select all options that apply.
          </p>
          {question.options.map((opt) => {
            const active = selectedOptionIds.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                role="checkbox"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onToggleOption?.(opt.id)}
                className={cn(
                  "group flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer",
                  active
                    ? "border-primary bg-accent/85 shadow-[0_0_0_1px_var(--color-primary)]"
                    : "border-border bg-card hover:border-slate-300 hover:bg-secondary/50",
                  disabled && "cursor-not-allowed opacity-75"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-secondary text-foreground group-hover:border-slate-300"
                  )}
                >
                  {opt.option_label}
                </span>
                <span className="min-w-0 flex-1 pt-0.5 text-sm sm:text-base leading-relaxed text-foreground">
                  <MathText text={opt.option_text} />
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-slate-300 bg-transparent"
                  )}
                >
                  {active && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {question.question_type === "short_answer" && (
        <div className="space-y-2">
          <Label htmlFor="short-answer-input">Your Answer</Label>
          <StudentMathInput
            id="short-answer-input"
            value={textAnswer}
            disabled={disabled}
            maxLength={question.max_length ?? undefined}
            onChange={onChangeTextAnswer}
            onEnterSubmit={onEnterSubmit}
          />
          {question.max_length && (
            <p className="text-xs text-muted-foreground">
              Maximum {question.max_length} characters
            </p>
          )}
        </div>
      )}

      {question.question_type === "essay" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="essay-answer-input">Your Written Response</Label>
            <span className="text-xs text-muted-foreground tabular-nums">
              {textAnswer.trim() ? textAnswer.trim().split(/\s+/).length : 0} words
              {question.essay_constraints?.min_words
                ? ` · min ${question.essay_constraints.min_words}`
                : ""}
              {question.essay_constraints?.max_words
                ? ` · max ${question.essay_constraints.max_words}`
                : ""}
            </span>
          </div>
          <Textarea
            id="essay-answer-input"
            rows={7}
            value={textAnswer}
            disabled={disabled}
            onChange={(e) => onChangeTextAnswer(e.target.value)}
            placeholder="Write a clear, structured response..."
            className="text-base leading-relaxed"
          />
          <p className="text-xs text-muted-foreground">
            This long-answer question is evaluated by an instructor/administrator.
          </p>
        </div>
      )}

      {question.question_type === "numerical" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="numeric-value-input">Numerical Value</Label>
            <Input
              id="numeric-value-input"
              type="text"
              inputMode="decimal"
              value={numericValue}
              disabled={disabled}
              onChange={(e) => onChangeNumericValue(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="e.g. 9.81"
              autoComplete="off"
              className="h-11 font-mono text-base"
            />
          </div>
          {question.requires_unit && (
            <div className="space-y-2">
              <Label htmlFor="numeric-unit-input">Unit (Required)</Label>
              <Input
                id="numeric-unit-input"
                type="text"
                value={unitValue}
                disabled={disabled}
                onChange={(e) => onChangeUnitValue(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="e.g. m/s^2"
                autoComplete="off"
                className="h-11 font-mono text-base"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
