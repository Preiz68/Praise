"use client";

import React, { useMemo, useRef, useState } from "react";
import { AlertTriangle, Code2, Columns2, Eye, Sigma } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { MathText } from "@/components/math/MathText";
import { validateMathExpressions } from "@/lib/math/latex";
import { cn } from "@/lib/utils/cn";

export interface EquationSnippet {
  id: string;
  label: string;
  ariaLabel: string;
  before: string;
  placeholder: string;
  after: string;
}

export interface EquationCategory {
  id: string;
  label: string;
  snippets: EquationSnippet[];
}

export const EQUATION_CATEGORIES: EquationCategory[] = [
  {
    id: "core",
    label: "Powers, Roots & Logs",
    snippets: [
      { id: "sup", label: "xⁿ", ariaLabel: "Insert superscript", before: "^{", placeholder: "2", after: "}" },
      { id: "sub", label: "xₙ", ariaLabel: "Insert subscript", before: "_{", placeholder: "n", after: "}" },
      { id: "frac", label: "a/b", ariaLabel: "Insert fraction", before: "\\frac{", placeholder: "a", after: "}{b}" },
      { id: "sqrt", label: "√x", ariaLabel: "Insert square root", before: "\\sqrt{", placeholder: "x", after: "}" },
      { id: "nroot", label: "ⁿ√x", ariaLabel: "Insert nth root", before: "\\sqrt[", placeholder: "3", after: "]{27}" },
      { id: "log", label: "log_b", ariaLabel: "Insert logarithm", before: "\\log_{", placeholder: "2", after: "} 8" },
      { id: "ln", label: "ln(x)", ariaLabel: "Insert natural logarithm", before: "\\ln(", placeholder: "x", after: ")" },
    ],
  },
  {
    id: "brackets",
    label: "Brackets",
    snippets: [
      { id: "paren", label: "( )", ariaLabel: "Insert parentheses", before: "(", placeholder: "x+1", after: ")" },
      { id: "lrparen", label: "left( )", ariaLabel: "Insert scaled parentheses", before: "\\left(", placeholder: "\\frac{a}{b}", after: "\\right)" },
      { id: "sq", label: "[ ]", ariaLabel: "Insert square brackets", before: "[", placeholder: "a, b", after: "]" },
      { id: "brace", label: "{ }", ariaLabel: "Insert curly braces", before: "\\{", placeholder: "x", after: "\\}" },
      { id: "abs", label: "|x|", ariaLabel: "Insert absolute value", before: "|", placeholder: "x", after: "|" },
    ],
  },
  {
    id: "symbols",
    label: "Symbols & Calculus",
    snippets: [
      { id: "sum", label: "∑", ariaLabel: "Insert summation", before: "\\sum_{i=1}^{", placeholder: "n", after: "} " },
      { id: "int", label: "∫", ariaLabel: "Insert integral", before: "\\int_{", placeholder: "a", after: "}^{b} f(x)\\,dx" },
      { id: "lim", label: "lim", ariaLabel: "Insert limit", before: "\\lim_{", placeholder: "x \\to 0", after: "} " },
      { id: "pm", label: "±", ariaLabel: "Insert plus-minus", before: "\\pm ", placeholder: "", after: "" },
      { id: "times", label: "×", ariaLabel: "Insert multiplication sign", before: "\\times ", placeholder: "", after: "" },
      { id: "div", label: "÷", ariaLabel: "Insert division sign", before: "\\div ", placeholder: "", after: "" },
      { id: "leq", label: "≤", ariaLabel: "Insert less than or equal", before: "\\leq ", placeholder: "", after: "" },
      { id: "geq", label: "≥", ariaLabel: "Insert greater than or equal", before: "\\geq ", placeholder: "", after: "" },
      { id: "neq", label: "≠", ariaLabel: "Insert not equal", before: "\\neq ", placeholder: "", after: "" },
      { id: "approx", label: "≈", ariaLabel: "Insert approximately equal", before: "\\approx ", placeholder: "", after: "" },
      { id: "inf", label: "∞", ariaLabel: "Insert infinity", before: "\\infty ", placeholder: "", after: "" },
    ],
  },
  {
    id: "greek",
    label: "Greek & Chem",
    snippets: [
      { id: "alpha", label: "α", ariaLabel: "Insert alpha", before: "\\alpha ", placeholder: "", after: "" },
      { id: "beta", label: "β", ariaLabel: "Insert beta", before: "\\beta ", placeholder: "", after: "" },
      { id: "gamma", label: "γ", ariaLabel: "Insert gamma", before: "\\gamma ", placeholder: "", after: "" },
      { id: "theta", label: "θ", ariaLabel: "Insert theta", before: "\\theta ", placeholder: "", after: "" },
      { id: "pi", label: "π", ariaLabel: "Insert pi", before: "\\pi ", placeholder: "", after: "" },
      { id: "delta", label: "Δ", ariaLabel: "Insert Delta", before: "\\Delta ", placeholder: "", after: "" },
      { id: "arrow", label: "→", ariaLabel: "Insert reaction arrow", before: "\\rightarrow ", placeholder: "", after: "" },
      { id: "eqarrow", label: "⇌", ariaLabel: "Insert equilibrium arrow", before: "\\rightleftharpoons ", placeholder: "", after: "" },
      { id: "h2o", label: "H₂O", ariaLabel: "Insert water formula", before: "H_2O", placeholder: "", after: "" },
    ],
  },
];

type EditorViewMode = "split" | "source" | "preview";

interface EquationEditorProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  required?: boolean;
  compact?: boolean;
  defaultMode?: EditorViewMode;
  ariaLabel?: string;
}

/**
 * Checks whether the caret position in `text` is already inside an explicit $...$ or $$...$$ block.
 */
function isInsideDollarMath(text: string, caretPos: number): boolean {
  const before = text.slice(0, caretPos).replace(/\\\$/g, "  ");
  let inBlock = false;
  let inInline = false;
  for (let i = 0; i < before.length; i++) {
    if (before[i] === "$" && before[i + 1] === "$") {
      inBlock = !inBlock;
      i++;
    } else if (before[i] === "$" && !inBlock) {
      inInline = !inInline;
    }
  }
  return inBlock || inInline;
}

export function insertLatexSnippet(
  currentValue: string,
  selectionStart: number,
  selectionEnd: number,
  snippet: EquationSnippet
): { nextValue: string; nextCaretStart: number; nextCaretEnd: number } {
  const selected = currentValue.slice(selectionStart, selectionEnd);
  const inner = selected || snippet.placeholder;
  const rawInserted = `${snippet.before}${inner}${snippet.after}`;
  const insideMath = isInsideDollarMath(currentValue, selectionStart);

  // If inserting outside explicit delimiters and snippet doesn't already wrap in $, wrap in $...$
  // unless user already placed a ^ or _ right before caret (e.g., typing 2 then clicking x^n)
  const charBefore = selectionStart > 0 ? currentValue[selectionStart - 1] : "";
  const attachToBase =
    !insideMath &&
    (snippet.id === "sup" || snippet.id === "sub") &&
    /[A-Za-z0-9)]/.test(charBefore ?? "");

  let finalInserted = rawInserted;
  let innerOffsetInFinal = snippet.before.length;

  if (!insideMath && !attachToBase) {
    finalInserted = `$${rawInserted}$`;
    innerOffsetInFinal = 1 + snippet.before.length;
  }

  const nextValue =
    currentValue.slice(0, selectionStart) + finalInserted + currentValue.slice(selectionEnd);
  const nextCaretStart = selectionStart + innerOffsetInFinal;
  const nextCaretEnd = nextCaretStart + inner.length;

  return { nextValue, nextCaretStart, nextCaretEnd };
}

export function EquationEditor({
  id,
  value,
  onChange,
  placeholder,
  rows = 3,
  required = false,
  compact = false,
  defaultMode = "split",
  ariaLabel,
}: EquationEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>("core");
  const [viewMode, setViewMode] = useState<EditorViewMode>(defaultMode);
  const [toolbarOpen, setToolbarOpen] = useState(!compact);

  const validation = useMemo(() => validateMathExpressions(value), [value]);

  const activeSnippets = useMemo(
    () => EQUATION_CATEGORIES.find((c) => c.id === activeCategory)?.snippets ?? [],
    [activeCategory]
  );

  function handleInsert(snippet: EquationSnippet) {
    const el = textareaRef.current;
    const start = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? value.length) : value.length;

    const { nextValue, nextCaretStart, nextCaretEnd } = insertLatexSnippet(
      value,
      start,
      end,
      snippet
    );
    onChange(nextValue);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(nextCaretStart, nextCaretEnd);
    });
  }

  function handleWrapSelection(blockMode: boolean) {
    const el = textareaRef.current;
    const start = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? value.length) : value.length;
    const selected = value.slice(start, end) || "x";
    const delim = blockMode ? "$$" : "$";
    const wrapped = `${delim}${selected}${delim}`;
    const nextValue = value.slice(0, start) + wrapped + value.slice(end);
    onChange(nextValue);
    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(start + delim.length, start + delim.length + selected.length);
    });
  }

  return (
    <div className="space-y-2 rounded-xl border border-border/90 bg-card p-3">
      {/* Header bar: Equation Editor toggle + Source / Split / Preview switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setToolbarOpen((o) => !o)}
            aria-expanded={toolbarOpen}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              toolbarOpen
                ? "border-primary/40 bg-accent text-primary"
                : "border-border bg-secondary/60 text-muted-foreground hover:text-foreground"
            )}
          >
            <Sigma className="h-3.5 w-3.5" />
            Equation Controls
          </button>
          <button
            type="button"
            onClick={() => handleWrapSelection(false)}
            className="rounded-lg border border-border bg-secondary/40 px-2 py-1 font-mono text-[11px] text-foreground hover:bg-secondary cursor-pointer"
            title="Wrap selection in inline $...$"
            aria-label="Wrap selection in inline math delimiters"
          >
            $…$
          </button>
          <button
            type="button"
            onClick={() => handleWrapSelection(true)}
            className="rounded-lg border border-border bg-secondary/40 px-2 py-1 font-mono text-[11px] text-foreground hover:bg-secondary cursor-pointer"
            title="Wrap selection in display $$...$$"
            aria-label="Wrap selection in display math delimiters"
          >
            $$…$$
          </button>
        </div>

        <div
          className="inline-flex rounded-lg border border-border bg-secondary/50 p-0.5 text-xs"
          role="group"
          aria-label="Editor view mode"
        >
          {(
            [
              { id: "source", label: "Source", icon: Code2 },
              { id: "split", label: "Split", icon: Columns2 },
              { id: "preview", label: "Preview", icon: Eye },
            ] as const
          ).map(({ id: modeId, label, icon: Icon }) => (
            <button
              key={modeId}
              type="button"
              onClick={() => setViewMode(modeId)}
              aria-pressed={viewMode === modeId}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors cursor-pointer",
                viewMode === modeId
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-3 w-3" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Symbol & Template Insertion Palette */}
      {toolbarOpen && viewMode !== "preview" && (
        <div
          className="space-y-2 rounded-lg border border-border/80 bg-secondary/35 p-2.5"
          role="region"
          aria-label="Mathematical symbol palette"
        >
          <div className="flex flex-wrap gap-1">
            {EQUATION_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  "rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                  activeCategory === cat.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {activeSnippets.map((snip) => (
              <button
                key={snip.id}
                type="button"
                aria-label={snip.ariaLabel}
                title={`${snip.ariaLabel} (${snip.before}${snip.placeholder}${snip.after})`}
                onClick={() => handleInsert(snip)}
                className="inline-flex min-w-[2.25rem] items-center justify-center rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:border-primary/40 hover:bg-accent cursor-pointer"
              >
                {snip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Editor + Live Preview Surface */}
      <div className={cn("grid gap-3", viewMode === "split" && "md:grid-cols-2")}>
        {viewMode !== "preview" && (
          <Textarea
            ref={textareaRef}
            id={id}
            aria-label={ariaLabel}
            required={required}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="font-mono text-sm leading-relaxed"
          />
        )}

        {viewMode !== "source" && (
          <div className="min-h-[76px] rounded-lg border border-border/80 bg-secondary/25 p-3 text-sm">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Rendered KaTeX Preview
            </p>
            {value.trim() ? (
              <div className="text-foreground leading-relaxed">
                <MathText text={value} />
              </div>
            ) : (
              <p className="text-xs italic text-muted-foreground">
                Mathematical notation preview appears here…
              </p>
            )}
          </div>
        )}
      </div>

      {/* Live Malformed Math Validation Feedback */}
      {!validation.valid && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
          <div className="space-y-0.5">
            {validation.issues.slice(0, 3).map((issue, idx) => (
              <p key={idx}>{issue.message}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
