export const MAX_EXPRESSION_LENGTH = 500;

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
  "⁺": "+",
};

const UNICODE_SUPER_RUN_REGEX = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g;

function readBalanced(input: string, start: number, open: string, close: string): { content: string; nextIndex: number } | null {
  if (input[start] !== open) return null;
  let depth = 0;
  for (let i = start; i < input.length; i++) {
    if (input[i] === "\\" && i + 1 < input.length) {
      i++;
      continue;
    }
    if (input[i] === open) depth++;
    else if (input[i] === close) {
      depth--;
      if (depth === 0) {
        return { content: input.slice(start + 1, i), nextIndex: i + 1 };
      }
    }
  }
  return null;
}

function replaceLatexCommandWithTwoArgs(
  input: string,
  cmdPattern: RegExp,
  formatter: (a: string, b: string) => string
): string {
  let out = input;
  let safety = 0;
  while (safety++ < 40) {
    const match = cmdPattern.exec(out);
    if (!match) break;
    const cmdStart = match.index;
    let pos = cmdStart + match[0].length;
    while (pos < out.length && out[pos] === " ") pos++;
    const arg1 = readBalanced(out, pos, "{", "}");
    if (!arg1) break;
    pos = arg1.nextIndex;
    while (pos < out.length && out[pos] === " ") pos++;
    const arg2 = readBalanced(out, pos, "{", "}");
    if (!arg2) break;
    const replacement = formatter(arg1.content, arg2.content);
    out = out.slice(0, cmdStart) + replacement + out.slice(arg2.nextIndex);
  }
  return out;
}

function replaceLatexSqrt(input: string): string {
  let out = input;
  let safety = 0;
  while (safety++ < 40) {
    const match = /\\sqrt\b/.exec(out);
    if (!match) break;
    const cmdStart = match.index;
    let pos = cmdStart + match[0].length;
    while (pos < out.length && out[pos] === " ") pos++;

    let rootDegree: string | null = null;
    if (out[pos] === "[") {
      const deg = readBalanced(out, pos, "[", "]");
      if (!deg) break;
      rootDegree = deg.content;
      pos = deg.nextIndex;
      while (pos < out.length && out[pos] === " ") pos++;
    }

    const radicand = readBalanced(out, pos, "{", "}");
    if (!radicand) break;

    const replacement = rootDegree
      ? `nthroot((${rootDegree}),(${radicand.content}))`
      : `sqrt(${radicand.content})`;
    out = out.slice(0, cmdStart) + replacement + out.slice(radicand.nextIndex);
  }
  return out;
}

function replaceLatexLogBase(input: string): string {
  let out = input;
  let safety = 0;
  while (safety++ < 40) {
    const match = /\\?log_/.exec(out);
    if (!match) break;
    const start = match.index;
    let pos = start + match[0].length;
    while (pos < out.length && out[pos] === " ") pos++;

    let base = "";
    if (out[pos] === "{") {
      const grp = readBalanced(out, pos, "{", "}");
      if (!grp) break;
      base = grp.content;
      pos = grp.nextIndex;
    } else {
      const numM = /^([A-Za-z0-9.]+)/.exec(out.slice(pos));
      if (!numM) break;
      base = numM[1]!;
      pos += base.length;
    }

    while (pos < out.length && out[pos] === " ") pos++;
    let arg = "";
    if (out[pos] === "(") {
      const grp = readBalanced(out, pos, "(", ")");
      if (!grp) break;
      arg = grp.content;
      pos = grp.nextIndex;
    } else if (out[pos] === "{") {
      const grp = readBalanced(out, pos, "{", "}");
      if (!grp) break;
      arg = grp.content;
      pos = grp.nextIndex;
    } else {
      const argM = /^([A-Za-z0-9.]+)/.exec(out.slice(pos));
      if (!argM) break;
      arg = argM[1]!;
      pos += arg.length;
    }

    const replacement = `(ln(${arg})/ln(${base}))`;
    out = out.slice(0, start) + replacement + out.slice(pos);
  }
  return out;
}

/**
 * Normalizes student or administrator mathematical input (plain keyboard or LaTeX)
 * into a deterministic expression string ready for AST tokenization.
 */
export function normalizeMathExpressionInput(raw: string): string {
  let s = raw.normalize("NFC").trim();
  if (!s) return "";
  if (s.length > MAX_EXPRESSION_LENGTH) {
    throw new Error("Expression exceeds maximum allowed length.");
  }

  // Strip surrounding explicit math delimiters if present
  if ((s.startsWith("$$") && s.endsWith("$$")) || (s.startsWith("\\[") && s.endsWith("\\]"))) {
    s = s.slice(2, -2).trim();
  } else if (
    (s.startsWith("$") && s.endsWith("$") && s.length >= 2) ||
    (s.startsWith("\\(") && s.endsWith("\\)"))
  ) {
    s = s.startsWith("$") ? s.slice(1, -1).trim() : s.slice(2, -2).trim();
  }

  // Normalize Unicode mathematical symbols & keyboard superscripts
  s = s
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/[\u00D7\u22C5\u00B7]/g, "*")
    .replace(/\u00F7/g, "/")
    .replace(/\u221A/g, "sqrt")
    .replace(/\u03C0/g, "pi")
    .replace(UNICODE_SUPER_RUN_REGEX, (run) => {
      const mapped = run
        .split("")
        .map((ch) => SUPERSCRIPT_MAP[ch] ?? ch)
        .join("");
      return `^(${mapped})`;
    });

  // Normalize Python-style exponent operator ** -> ^
  s = s.replace(/\*\*/g, "^");

  // Strip LaTeX sizing & spacing wrappers
  s = s
    .replace(/\\left\s*/g, "")
    .replace(/\\right\s*/g, "")
    .replace(/\\[,;:! ]/g, " ");

  // Convert \frac{a}{b}, \dfrac{a}{b}, \tfrac{a}{b} -> ((a)/(b))
  s = replaceLatexCommandWithTwoArgs(s, /\\(?:d|t|c)?frac\b/, (a, b) => `((${a})/(${b}))`);

  // Convert \sqrt[n]{x} and \sqrt{x}
  s = replaceLatexSqrt(s);

  // Convert \log_{b}(x) or log_b x
  s = replaceLatexLogBase(s);

  // Convert LaTeX operators & functions
  s = s
    .replace(/\\times\b/g, "*")
    .replace(/\\cdot\b/g, "*")
    .replace(/\\div\b/g, "/")
    .replace(/\\pi\b/g, "pi")
    .replace(/\\(sin|cos|tan|log|ln|abs)\b/g, "$1")
    .replace(/\\mathrm\{([^}]*)\}/g, "$1")
    .replace(/\\text\{([^}]*)\}/g, "$1");

  // Convert remaining curly braces used for grouping (e.g. 3^{x+1}) into parentheses
  s = s.replace(/\{/g, "(").replace(/\}/g, ")");

  // Convert trailing percentage literals: e.g. "50%" -> "(50/100)", "(12.5)%" -> "((12.5)/100)"
  s = s.replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)");

  // Collapse whitespace
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

/**
 * Splits a value + unit string (e.g., "500 cm", "9.81 m/s^2", "5 m") into expression and unit.
 * Supports optional SI conversion to a canonical base unit.
 */
const UNIT_TO_BASE: Record<string, { dimension: string; factor: number }> = {
  mm: { dimension: "length", factor: 0.001 },
  cm: { dimension: "length", factor: 0.01 },
  m: { dimension: "length", factor: 1 },
  km: { dimension: "length", factor: 1000 },
  mg: { dimension: "mass", factor: 0.000001 },
  g: { dimension: "mass", factor: 0.001 },
  kg: { dimension: "mass", factor: 1 },
  ms: { dimension: "time", factor: 0.001 },
  s: { dimension: "time", factor: 1 },
  sec: { dimension: "time", factor: 1 },
  min: { dimension: "time", factor: 60 },
  h: { dimension: "time", factor: 3600 },
  hr: { dimension: "time", factor: 3600 },
  ml: { dimension: "volume", factor: 0.001 },
  l: { dimension: "volume", factor: 1 },
};

export function splitExpressionAndUnit(raw: string): {
  expressionPart: string;
  unitPart: string | null;
} {
  const trimmed = raw.trim();
  const unitMatch = /^(.+?)\s+([A-Za-z°Ωµμ][A-Za-z0-9/*^.\-]*)$/.exec(trimmed);
  if (!unitMatch) {
    return { expressionPart: trimmed, unitPart: null };
  }
  const candidateExpr = unitMatch[1]!.trim();
  const candidateUnit = unitMatch[2]!.trim();
  // Do not strip function names or trailing variables like "x" if expression ends with operator
  if (/[+\-*/^,(]$/.test(candidateExpr)) {
    return { expressionPart: trimmed, unitPart: null };
  }
  return { expressionPart: candidateExpr, unitPart: candidateUnit };
}

export function computeUnitConversionRatio(
  studentUnit: string | null | undefined,
  expectedUnit: string | null | undefined
): number | null {
  const su = (studentUnit ?? "").trim().toLowerCase();
  const eu = (expectedUnit ?? "").trim().toLowerCase();
  if (!su || !eu) return null;
  if (su === eu) return 1;

  const sInfo = UNIT_TO_BASE[su];
  const eInfo = UNIT_TO_BASE[eu];
  if (sInfo && eInfo && sInfo.dimension === eInfo.dimension) {
    return sInfo.factor / eInfo.factor;
  }
  return null;
}
