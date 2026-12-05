"use client";

import React, { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

interface MathTextProps {
  text: string;
  className?: string;
}

type Segment =
  | { type: "text"; content: string }
  | { type: "block"; content: string }
  | { type: "inline"; content: string };

/**
 * Safely splits markdown/plain text containing $$...$$ or $...$ math expressions
 * and renders math using KaTeX without executing arbitrary HTML.
 */
export function MathText({ text, className }: MathTextProps) {
  const segments = useMemo<Segment[]>(() => {
    const result: Segment[] = [];
    const regex = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        result.push({ type: "text", content: text.slice(lastIndex, match.index) });
      }
      const token = match[0];
      if (token.startsWith("$$") && token.endsWith("$$")) {
        result.push({ type: "block", content: token.slice(2, -2).trim() });
      } else {
        result.push({ type: "inline", content: token.slice(1, -1).trim() });
      }
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      result.push({ type: "text", content: text.slice(lastIndex) });
    }
    return result;
  }, [text]);

  return (
    <span className={className}>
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
            displayMode: seg.type === "block",
            throwOnError: false,
            strict: false,
          });
          return (
            <span
              key={idx}
              className={seg.type === "block" ? "my-2 block overflow-x-auto" : "inline-block align-middle"}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <code key={idx}>{seg.content}</code>;
        }
      })}
    </span>
  );
}
