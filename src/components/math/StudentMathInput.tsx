"use client";

import React, { useMemo, useRef, useState } from "react";
import { Calculator } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MathText } from "@/components/math/MathText";
import { cn } from "@/lib/utils/cn";

interface StudentToolbarButton {
  id: string;
  label: string;
  ariaLabel: string;
  before: string;
  placeholder: string;
  after: string;
}

const STUDENT_MATH_BUTTONS: StudentToolbarButton[] = [
  { id: "frac", label: "a/b", ariaLabel: "Insert fraction", before: "(", placeholder: "1", after: ")/2" },
  { id: "exp", label: "xⁿ", ariaLabel: "Insert exponent", before: "^(", placeholder: "-1", after: ")" },
  { id: "sq", label: "x²", ariaLabel: "Insert square", before: "^2", placeholder: "", after: "" },
  { id: "sqrt", label: "√", ariaLabel: "Insert square root", before: "sqrt(", placeholder: "25", after: ")" },
  { id: "paren", label: "( )", ariaLabel: "Insert parentheses", before: "(", placeholder: "", after: ")" },
  { id: "mul", label: "×", ariaLabel: "Insert multiplication", before: "*", placeholder: "", after: "" },
  { id: "div", label: "÷", ariaLabel: "Insert division", before: "/", placeholder: "", after: "" },
  { id: "plus", label: "+", ariaLabel: "Insert plus", before: "+", placeholder: "", after: "" },
  { id: "minus", label: "−", ariaLabel: "Insert minus", before: "-", placeholder: "", after: "" },
  { id: "pi", label: "π", ariaLabel: "Insert pi", before: "pi", placeholder: "", after: "" },
  { id: "sub", label: "xₙ", ariaLabel: "Insert subscript", before: "_", placeholder: "1", after: "" },
  { id: "log", label: "log", ariaLabel: "Insert logarithm", before: "log(", placeholder: "100", after: ")" },
];

/**
 * Converts keyboard math notation (e.g., 2^-1, 2^(-1), 2**-1, sqrt(25), 1/2)
 * into clean KaTeX display syntax solely for the student visual preview.
 * Never alters the raw string submitted to the server for grading.
 */
export function formatStudentInputForPreview(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  // Only render as math preview when mathematical operators/functions are present
  const looksLikeMath =
    /[\^*/+\-()]|\b(?:sqrt|log|ln|sin|cos|tan|pi)\b|\\frac|\\sqrt/i.test(trimmed);
  if (!looksLikeMath) return "";

  let tex = trimmed
    .replace(/\*\*/g, "^")
    .replace(/\u2212/g, "-")
    .replace(/\u00D7/g, "\\times ")
    .replace(/\*/g, " \\cdot ")
    .replace(/\bpi\b/gi, "\\pi ")
    .replace(/\bsqrt\(([^)]+)\)/gi, "\\sqrt{$1}")
    .replace(/\b(log|ln|sin|cos|tan)\(/gi, "\\$1(")
    .replace(/\^\(([^)]+)\)/g, "^{$1}")
    .replace(/\^(-?\d+(?:\.\d+)?)/g, "^{$1}")
    .replace(/(\d+(?:\.\d+)?|[A-Za-z])\s*\/\s*(\d+(?:\.\d+)?|[A-Za-z])/g, "\\frac{$1}{$2}");

  if (tex.startsWith("$") && tex.endsWith("$")) {
    return tex;
  }
  tex = `$${tex}$`;
  return tex;
}

interface StudentMathInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  maxLength?: number;
  placeholder?: string;
  onEnterSubmit?: () => void;
}

export function StudentMathInput({
  id = "short-answer-input",
  value,
  onChange,
  disabled = false,
  maxLength,
  placeholder = "Type your answer (e.g. 1/2, 0.5, 2^-1, sqrt(25))...",
  onEnterSubmit,
}: StudentMathInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [toolbarOpen, setToolbarOpen] = useState(false);

  const mathPreview = useMemo(() => formatStudentInputForPreview(value), [value]);

  function handleInsert(btn: StudentToolbarButton) {
    if (disabled) return;
    const el = inputRef.current;
    const start = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? value.length) : value.length;
    const selected = value.slice(start, end);
    const inner = selected || btn.placeholder;
    const inserted = `${btn.before}${inner}${btn.after}`;
    const nextValue = value.slice(0, start) + inserted + value.slice(end);
    onChange(nextValue);

    requestAnimationFrame(() => {
      if (!inputRef.current) return;
      inputRef.current.focus();
      const caretStart = start + btn.before.length;
      inputRef.current.setSelectionRange(caretStart, caretStart + inner.length);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          id={id}
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !disabled && onEnterSubmit) {
              e.preventDefault();
              onEnterSubmit();
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="h-11 flex-1 font-mono text-base"
        />
        <button
          type="button"
          disabled={disabled}
          aria-expanded={toolbarOpen}
          aria-label="Toggle mathematical input toolbar"
          onClick={() => setToolbarOpen((o) => !o)}
          className={cn(
            "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer",
            toolbarOpen
              ? "border-primary bg-accent text-primary"
              : "border-border bg-secondary/60 text-muted-foreground hover:text-foreground",
            disabled && "cursor-not-allowed opacity-60"
          )}
        >
          <Calculator className="h-4 w-4" />
          <span className="hidden sm:inline">Math Pad</span>
        </button>
      </div>

      {toolbarOpen && (
        <div
          role="region"
          aria-label="Mathematical input toolbar"
          className="flex flex-wrap gap-1.5 rounded-xl border border-border/80 bg-secondary/35 p-2.5"
        >
          {STUDENT_MATH_BUTTONS.map((btn) => (
            <button
              key={btn.id}
              type="button"
              disabled={disabled}
              aria-label={btn.ariaLabel}
              onClick={() => handleInsert(btn)}
              className="inline-flex min-w-[2.4rem] items-center justify-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary/40 hover:bg-accent cursor-pointer"
            >
              {btn.label}
            </button>
          ))}
        </div>
      )}

      {mathPreview && (
        <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-secondary/30 px-3 py-1.5 text-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Formatted:
          </span>
          <MathText text={mathPreview} />
        </div>
      )}
    </div>
  );
}
