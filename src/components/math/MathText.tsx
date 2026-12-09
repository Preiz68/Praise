"use client";

import React, { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { KATEX_SAFE_OPTIONS, parseMathSegments } from "@/lib/math/latex";
import { cn } from "@/lib/utils/cn";

interface MathTextProps {
  text: string;
  className?: string;
}

/**
 * Renders text containing explicit LaTeX delimiters ($$...$$, $...$, \[...\], \(...\))
 * or deterministic bare mathematical notation using KaTeX with trust: false (no untrusted HTML).
 * Uses responsive overflow containers so long equations never break mobile layouts.
 */
export function MathText({ text, className }: MathTextProps) {
  const segments = useMemo(() => parseMathSegments(text), [text]);

  return (
    <span className={cn("break-words", className)}>
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          return (
            <span key={idx} className="whitespace-pre-wrap">
              {seg.content}
            </span>
          );
        }
        try {
          const html = katex.renderToString(seg.content, {
            ...KATEX_SAFE_OPTIONS,
            displayMode: seg.type === "block",
          });
          return (
            <span
              key={idx}
              className={
                seg.type === "block"
                  ? "no-scrollbar my-2 block max-w-full overflow-x-auto overflow-y-hidden py-1"
                  : "no-scrollbar inline-block max-w-full overflow-x-auto overflow-y-hidden py-0.5 align-middle"
              }
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return (
            <code key={idx} className="rounded bg-secondary px-1 py-0.5 text-xs">
              {seg.content}
            </code>
          );
        }
      })}
    </span>
  );
}
