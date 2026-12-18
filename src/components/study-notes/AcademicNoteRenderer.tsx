"use client";

import React from "react";
import { FlaskConical, Lightbulb, Calculator, BookOpenCheck } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { cn } from "@/lib/utils/cn";
import type { StudyNoteBlockDTO, StudyNotePointDTO } from "@/modules/study-notes/types";

const SUBSCRIPT_DIGITS: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
};

const SUPERSCRIPT_CHARS: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
};

/**
 * Formats ASCII chemical reaction notation cleanly into readable Unicode chemistry notation
 * when not wrapped in explicit LaTeX delimiters:
 * e.g. "Ca(OH)2 + 2NH4Cl -> CaCl2 + 2NH3 + 2H2O" -> "Ca(OH)₂ + 2NH₄Cl → CaCl₂ + 2NH₃ + 2H₂O"
 */
export function formatChemicalNotation(raw: string): string {
  if (!raw) return "";
  // If user wrote explicit LaTeX delimiters, preserve for KaTeX
  if (/\$|\\\[|\\\(/.test(raw)) {
    return raw;
  }

  let formatted = raw
    .replace(/<=>|<->/g, "⇌")
    .replace(/->/g, "→");

  // Explicit charge superscripts like Fe^{3+} or SO4^{2-} or Na^+
  formatted = formatted.replace(/\^\{([0-9+-]+)\}|\^([0-9]?[+-])/g, (_m, braced, bare) => {
    const token = String(braced ?? bare ?? "");
    return token
      .split("")
      .map((ch) => SUPERSCRIPT_CHARS[ch] ?? ch)
      .join("");
  });

  // Explicit underscore subscripts like H_2O or Ca(OH)_2
  formatted = formatted.replace(/_\{([0-9]+)\}|_([0-9]+)/g, (_m, braced, bare) => {
    const digits = String(braced ?? bare ?? "");
    return digits
      .split("")
      .map((d) => SUBSCRIPT_DIGITS[d] ?? d)
      .join("");
  });

  // Chemical formula trailing digits after element symbols or closing parenthesis: H2O, Ca(OH)2, NH4Cl, O2
  formatted = formatted.replace(/([A-Z][a-z]?|\))(\d+)/g, (_m, prefix: string, digits: string) => {
    const sub = digits
      .split("")
      .map((d) => SUBSCRIPT_DIGITS[d] ?? d)
      .join("");
    return `${prefix}${sub}`;
  });

  return formatted;
}

/**
 * Renders safe inline emphasis (**bold**, *italic*) combined with MathText (KaTeX trust:false).
 * Never injects raw HTML.
 */
export function FormattedAcademicInline({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  if (!text) return null;

  // Split by **bold** and *italic* while keeping math delimiters intact
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);

  return (
    <span className={cn("break-words", className)}>
      {tokens.map((tok, idx) => {
        if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-foreground">
              <MathText text={tok.slice(2, -2)} />
            </strong>
          );
        }
        if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
          return (
            <em key={idx} className="italic">
              <MathText text={tok.slice(1, -1)} />
            </em>
          );
        }
        return <MathText key={idx} text={tok} />;
      })}
    </span>
  );
}

function SupportingBlockView({ block }: { block: StudyNoteBlockDTO }) {
  switch (block.type) {
    case "REACTION": {
      const chemText = formatChemicalNotation(block.content);
      const hasLatex = /\$|\\\[|\\\(/.test(block.content);
      return (
        <div className="rounded-xl border border-primary/20 bg-accent/45 px-3.5 py-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-primary">
            <FlaskConical className="h-3.5 w-3.5 shrink-0" />
            <span>{block.label || "Reaction"}</span>
          </div>
          <div className="no-scrollbar max-w-full overflow-x-auto py-0.5 font-mono text-sm sm:text-[15px] font-medium tracking-wide text-foreground">
            {hasLatex ? (
              <MathText text={block.content} />
            ) : (
              <span className="whitespace-pre-wrap">{chemText}</span>
            )}
          </div>
        </div>
      );
    }

    case "EQUATION": {
      const wrapped =
        /\$|\\\[|\\\(/.test(block.content) ? block.content : `$$${block.content}$$`;
      return (
        <div className="rounded-xl border border-border bg-secondary/45 px-3.5 py-3">
          {block.label && (
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              <Calculator className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>{block.label}</span>
            </div>
          )}
          <div className="no-scrollbar max-w-full overflow-x-auto text-sm sm:text-base text-foreground">
            <MathText text={wrapped} />
          </div>
        </div>
      );
    }

    case "WORKED_EXAMPLE":
      return (
        <div className="rounded-xl border border-amber-200/85 bg-amber-50/45 px-3.5 py-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-amber-900">
            <BookOpenCheck className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>{block.label || "Worked Example"}</span>
          </div>
          <div className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">
            <FormattedAcademicInline text={block.content} />
          </div>
        </div>
      );

    case "EXPLANATION":
      return (
        <div className="rounded-xl border border-border/80 bg-background/70 px-3.5 py-2.5 space-y-1">
          {block.label && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              <Lightbulb className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>{block.label}</span>
            </div>
          )}
          <div className="text-sm leading-relaxed text-muted-foreground">
            <FormattedAcademicInline text={block.content} />
          </div>
        </div>
      );

    case "SUBHEADING":
      return (
        <h4 className="pt-1 text-sm font-semibold tracking-tight text-foreground">
          <FormattedAcademicInline text={block.content} />
        </h4>
      );

    case "BULLET_LIST": {
      const items =
        block.metadata?.items && block.metadata.items.length > 0
          ? block.metadata.items
          : block.content
              .split("\n")
              .map((l) => l.replace(/^\s*[-*•]\s+/, "").trim())
              .filter(Boolean);
      return (
        <div className="space-y-1.5 pl-1">
          {block.label && (
            <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
              {block.label}
            </p>
          )}
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-foreground marker:text-primary">
            {items.map((item, idx) => (
              <li key={idx}>
                <FormattedAcademicInline text={item} />
              </li>
            ))}
          </ul>
        </div>
      );
    }

    case "TABLE": {
      const headers = block.metadata?.headers ?? [];
      const rows =
        block.metadata?.rows && block.metadata.rows.length > 0
          ? block.metadata.rows
          : block.content
              .split("\n")
              .map((r) => r.trim())
              .filter(Boolean)
              .map((r) => r.split("|").map((c) => c.trim()));
      const effectiveHeaders = headers.length > 0 ? headers : (rows[0] ?? []);
      const effectiveBody = headers.length > 0 ? rows : rows.slice(1);

      return (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[260px] border-collapse text-left text-xs sm:text-sm">
            {effectiveHeaders.length > 0 && (
              <thead>
                <tr className="border-b border-border bg-secondary/60">
                  {effectiveHeaders.map((h, i) => (
                    <th key={i} className="px-3 py-2 font-semibold text-foreground">
                      <FormattedAcademicInline text={h} />
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-border/70 bg-card">
              {effectiveBody.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-foreground align-top">
                      <FormattedAcademicInline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "IMAGE": {
      const src = block.metadata?.imageUrl || block.content.trim();
      if (!src) return null;
      return (
        <figure className="overflow-hidden rounded-xl border border-border bg-secondary/25 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={block.metadata?.altText || block.label || "Study note diagram"}
            className="mx-auto max-h-80 max-w-full rounded-lg object-contain"
            loading="lazy"
          />
          {(block.metadata?.caption || block.label) && (
            <figcaption className="mt-2 text-center text-xs text-muted-foreground">
              {block.metadata?.caption || block.label}
            </figcaption>
          )}
        </figure>
      );
    }

    default:
      return null;
  }
}

export function AcademicNotePointsView({
  points,
  className,
}: {
  points: StudyNotePointDTO[];
  className?: string;
}) {
  if (points.length === 0) {
    return (
      <p className="py-6 text-sm text-muted-foreground">
        No numbered points have been added to this note yet.
      </p>
    );
  }

  return (
    <ol className={cn("space-y-4 sm:space-y-5", className)}>
      {points.map((point, idx) => {
        const displayNum = idx + 1;
        return (
          <li
            key={point.id ?? `pt-${displayNum}`}
            className="min-w-0 rounded-2xl border border-border/85 bg-card p-4 sm:p-5 shadow-[var(--shadow-surface)]"
          >
            <div className="flex items-start gap-3 sm:gap-3.5">
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-xs font-bold tabular-nums text-primary ring-1 ring-primary/15"
              >
                {displayNum}
              </span>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="text-[15px] sm:text-base font-medium leading-[1.65] text-foreground">
                  <FormattedAcademicInline text={point.statement} />
                </div>

                {point.blocks.length > 0 && (
                  <div className="space-y-2.5 pt-0.5">
                    {point.blocks.map((blk, bIdx) => (
                      <SupportingBlockView
                        key={blk.id ?? `blk-${displayNum}-${bIdx}`}
                        block={blk}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
