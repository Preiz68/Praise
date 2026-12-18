"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Calculator,
  FlaskConical,
  Lightbulb,
  Sparkles,
} from "lucide-react";
import { MathText } from "@/components/math/MathText";
import {
  FormattedAcademicInline,
  formatChemicalNotation,
} from "@/components/study-notes/AcademicNoteRenderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export type StudyNoteBlockType =
  | "EXPLANATION"
  | "REACTION"
  | "EQUATION"
  | "WORKED_EXAMPLE"
  | "SUBHEADING"
  | "BULLET_LIST"
  | "TABLE"
  | "IMAGE";

export interface StudyNoteBlockDTO {
  id?: string;
  position: number;
  type: StudyNoteBlockType;
  label?: string | null;
  content: string;
  metadata?: Record<string, unknown> | null;
}

export interface StudyNotePointDTO {
  id?: string;
  position: number;
  statement: string;
  blocks: StudyNoteBlockDTO[];
}

export interface StudyNoteDetailDTO {
  id?: string;
  subjectId: string;
  subjectTitle?: string;
  subjectCode?: string | null;
  topicId: string;
  topicTitle?: string;
  title: string;
  summary?: string;
  status?: string;
  version?: number;
  updatedAt?: string;
  points: StudyNotePointDTO[];
}

function renderTableBlock(content: string) {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const parseRow = (line: string) =>
    line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const header = parseRow(lines[0]!);
  const bodyLines = lines.slice(1).filter((l) => !/^\|?[\s:-]+\|?$/.test(l));
  const rows = bodyLines.map(parseRow);

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="border-b border-border bg-secondary/50 text-xs font-semibold text-foreground">
          <tr>
            {header.map((cell, idx) => (
              <th key={idx} className="px-3.5 py-2">
                <MathText text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/80">
          {rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {row.map((cell, cIdx) => (
                <td key={cIdx} className="px-3.5 py-2 text-foreground/90">
                  <MathText text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SupportingBlock({ block }: { block: StudyNoteBlockDTO }) {
  switch (block.type) {
    case "REACTION": {
      const hasLatex = /\$|\\\[|\\\(/.test(block.content);
      return (
        <div className="rounded-lg border border-primary/20 bg-accent/45 px-4 py-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-primary">
            <FlaskConical className="h-3.5 w-3.5 shrink-0" />
            <span>{block.label || "Reaction"}</span>
          </div>
          <div className="no-scrollbar max-w-full overflow-x-auto font-mono text-sm sm:text-[15px] font-medium leading-relaxed text-foreground">
            {hasLatex ? (
              <MathText text={block.content} />
            ) : (
              <span className="whitespace-pre-wrap">{formatChemicalNotation(block.content)}</span>
            )}
          </div>
        </div>
      );
    }

    case "EQUATION": {
      const wrapped = /\$|\\\[|\\\(/.test(block.content) ? block.content : `$$${block.content}$$`;
      return (
        <div className="rounded-lg border border-border bg-secondary/45 px-4 py-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
            <Calculator className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>{block.label || "Equation"}</span>
          </div>
          <div className="no-scrollbar max-w-full overflow-x-auto text-sm sm:text-base text-foreground">
            <MathText text={wrapped} />
          </div>
        </div>
      );
    }

    case "WORKED_EXAMPLE":
      return (
        <div className="rounded-lg border-l-2 border-primary bg-secondary/35 px-4 py-3">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-primary">
            <Lightbulb className="h-3.5 w-3.5 shrink-0" />
            <span>{block.label || "Worked Example"}</span>
          </div>
          <div className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
            <FormattedAcademicInline text={block.content} />
          </div>
        </div>
      );

    case "SUBHEADING":
      return (
        <h4 className="pt-1 text-sm font-semibold tracking-[-0.01em] text-foreground">
          <FormattedAcademicInline text={block.content} />
        </h4>
      );

    case "BULLET_LIST": {
      const metaItems = Array.isArray((block.metadata as { items?: unknown })?.items)
        ? ((block.metadata as { items: string[] }).items ?? [])
        : [];
      const items =
        metaItems.length > 0
          ? metaItems
          : block.content
              .split(/\r?\n/)
              .map((line) => line.replace(/^[-•*]\s*/, "").trim())
              .filter(Boolean);
      return (
        <div className="space-y-1">
          {block.label && (
            <p className="text-xs font-semibold text-muted-foreground">{block.label}</p>
          )}
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground/90">
            {items.map((item, idx) => (
              <li key={idx}>
                <FormattedAcademicInline text={item} />
              </li>
            ))}
          </ul>
        </div>
      );
    }

    case "TABLE":
      return (
        <div className="space-y-1.5">
          {block.label && (
            <p className="text-xs font-semibold text-muted-foreground">{block.label}</p>
          )}
          {renderTableBlock(block.content)}
        </div>
      );

    case "IMAGE": {
      const meta = (block.metadata ?? {}) as {
        imageUrl?: string;
        altText?: string;
        caption?: string;
      };
      const url = (meta.imageUrl || block.content).trim();
      if (!url) return null;
      return (
        <figure className="overflow-hidden rounded-lg border border-border bg-secondary/30 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={meta.altText || block.label || "Study note diagram"}
            className="mx-auto max-h-80 max-w-full rounded object-contain"
          />
          {(meta.caption || block.label) && (
            <figcaption className="mt-2 text-center text-xs text-muted-foreground">
              {meta.caption || block.label}
            </figcaption>
          )}
        </figure>
      );
    }

    case "EXPLANATION":
    default:
      return (
        <div className="space-y-1">
          {block.label && (
            <p className="text-xs font-semibold text-muted-foreground">{block.label}</p>
          )}
          <div className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            <FormattedAcademicInline text={block.content} />
          </div>
        </div>
      );
  }
}

export interface AdjacentNoteLink {
  id: string;
  title: string;
  topicTitle: string;
}

interface StudyNoteReaderProps {
  note: StudyNoteDetailDTO;
  previousNote?: AdjacentNoteLink | null;
  nextNote?: AdjacentNoteLink | null;
  onSelectNote?: (noteId: string) => void;
  previewMode?: boolean;
  className?: string;
}

/**
 * Notion-inspired academic Study Notes reader.
 * Preserves the exact visual hierarchy between each numbered point and its
 * supporting reactions, equations, worked examples, explanations, tables, and images.
 */
export function StudyNoteReader({
  note,
  previousNote,
  nextNote,
  onSelectNote,
  previewMode = false,
  className,
}: StudyNoteReaderProps) {
  return (
    <article
      className={cn(
        "study-note-measure mx-auto w-full space-y-8",
        className
      )}
    >
      {/* Document Header */}
      <header className="space-y-3 border-b border-border pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {note.subjectTitle && (
            <span className="inline-flex items-center gap-1 font-medium text-primary">
              <BookOpen className="h-3.5 w-3.5" />
              {note.subjectTitle}
            </span>
          )}
          {note.subjectTitle && note.topicTitle && <span aria-hidden="true">/</span>}
          {note.topicTitle && <span>{note.topicTitle}</span>}
          {previewMode && note.status && (
            <Badge
              variant={
                note.status === "PUBLISHED"
                  ? "success"
                  : note.status === "ARCHIVED"
                    ? "outline"
                    : "warning"
              }
            >
              {note.status}
            </Badge>
          )}
        </div>

        <h1 className="text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-[1.75rem] leading-tight">
          {note.title || "Untitled Study Note"}
        </h1>

        {note.summary && (
          <p className="text-sm sm:text-[15px] leading-relaxed text-muted-foreground">
            <MathText text={note.summary} />
          </p>
        )}

        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted-foreground">
          <span>{note.points.length} numbered key point{note.points.length === 1 ? "" : "s"}</span>
          {note.updatedAt && (
            <span>Updated {new Date(note.updatedAt).toLocaleDateString()}</span>
          )}
        </div>
      </header>

      {/* Numbered Academic Points */}
      {note.points.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-secondary/30 px-6 py-10 text-center text-sm text-muted-foreground">
          No numbered points have been added to this study note yet.
        </div>
      ) : (
        <ol className="space-y-7">
          {note.points.map((point, index) => (
            <li key={point.id ?? index} className="group flex gap-3.5 sm:gap-4">
              <div className="flex flex-col items-center">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/70 font-mono text-xs font-semibold text-foreground tabular-nums">
                  {index + 1}
                </span>
                {point.blocks.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="mt-2 w-px flex-1 bg-border/80"
                  />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-3 pb-1">
                <div className="text-[15px] sm:text-base font-medium leading-[1.65] text-foreground">
                  <FormattedAcademicInline text={point.statement} />
                </div>

                {point.blocks.length > 0 && (
                  <div className="space-y-3 pl-0.5">
                    {point.blocks.map((block, bIdx) => (
                      <SupportingBlock key={block.id ?? bIdx} block={block} />
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* Previous / Next Note Navigation */}
      {!previewMode && (previousNote || nextNote) && (
        <nav
          aria-label="Adjacent study notes"
          className="grid gap-3 border-t border-border pt-6 sm:grid-cols-2"
        >
          {previousNote ? (
            <button
              type="button"
              onClick={() => onSelectNote?.(previousNote.id)}
              className="flex flex-col items-start rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-accent/30 cursor-pointer"
            >
              <span className="text-[11px] font-medium text-muted-foreground">← Previous Note</span>
              <span className="mt-0.5 line-clamp-1 text-sm font-semibold text-foreground">
                {previousNote.title}
              </span>
              <span className="line-clamp-1 text-xs text-muted-foreground">
                {previousNote.topicTitle}
              </span>
            </button>
          ) : (
            <div className="hidden sm:block" />
          )}

          {nextNote && (
            <button
              type="button"
              onClick={() => onSelectNote?.(nextNote.id)}
              className="flex flex-col items-end rounded-xl border border-border bg-card p-3.5 text-right transition-colors hover:border-primary/40 hover:bg-accent/30 cursor-pointer"
            >
              <span className="text-[11px] font-medium text-muted-foreground">Next Note →</span>
              <span className="mt-0.5 line-clamp-1 text-sm font-semibold text-foreground">
                {nextNote.title}
              </span>
              <span className="line-clamp-1 text-xs text-muted-foreground">
                {nextNote.topicTitle}
              </span>
            </button>
          )}
        </nav>
      )}

      {/* Next Learning Actions (Student View) */}
      {!previewMode && note.topicId && (
        <footer className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">Ready to apply this topic?</p>
            <p className="text-xs text-muted-foreground">
              Drill freely in Practice or test for 90% mastery in an Assessment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/practice">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Practice Topic
              </Link>
            </Button>
            <Button size="sm" asChild>
              <Link href={`/topics/${note.topicId}/assess`}>
                Take Assessment
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </footer>
      )}
    </article>
  );
}
