import katex from "katex";

export type MathSegment =
  | { type: "text"; content: string }
  | { type: "inline"; content: string }
  | { type: "block"; content: string };

export interface MathValidationIssue {
  expression: string;
  message: string;
}

export interface MathValidationResult {
  valid: boolean;
  issues: MathValidationIssue[];
}

export const KATEX_SAFE_OPTIONS = {
  throwOnError: false,
  strict: false as const,
  trust: false,
  maxSize: 500,
  maxExpand: 1000,
};

const TWO_ARG_COMMANDS = new Set(["frac", "dfrac", "tfrac", "cfrac", "binom", "dbinom", "tbinom"]);
const ONE_ARG_WITH_OPTIONAL_BRACKET = new Set(["sqrt"]);
const FUNCTION_COMMANDS = new Set([
  "log",
  "ln",
  "lg",
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "arcsin",
  "arccos",
  "arctan",
  "sinh",
  "cosh",
  "tanh",
  "lim",
  "sup",
  "inf",
  "max",
  "min",
  "sum",
  "prod",
  "int",
  "iint",
  "iiint",
  "oint",
]);

function readBalancedGroup(input: string, start: number, openChar: string, closeChar: string): number {
  if (input[start] !== openChar) return start;
  let depth = 0;
  for (let i = start; i < input.length; i++) {
    if (input[i] === "\\" && i + 1 < input.length) {
      i++;
      continue;
    }
    if (input[i] === openChar) depth++;
    else if (input[i] === closeChar) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return input.length;
}

function readScriptArgument(input: string, pos: number): number {
  let i = pos;
  while (i < input.length && input[i] === " ") i++;
  if (i >= input.length) return pos;
  if (input[i] === "{") {
    return readBalancedGroup(input, i, "{", "}");
  }
  const m = /^[A-Za-z0-9+\-]+/.exec(input.slice(i));
  return m ? i + m[0].length : pos;
}

function consumeLatexCommand(input: string, start: number): number {
  if (input[start] !== "\\") return start;
  const cmdMatch = /^\\([A-Za-z]+)/.exec(input.slice(start));
  if (!cmdMatch) {
    // Escaped spacing / symbol command like \, \; \: \! \{ \}
    return Math.min(input.length, start + 2);
  }

  const cmd = cmdMatch[1]!;
  let pos = start + cmdMatch[0].length;

  // Optional [...] for \sqrt[3]{27}
  if (ONE_ARG_WITH_OPTIONAL_BRACKET.has(cmd) && input[pos] === "[") {
    pos = readBalancedGroup(input, pos, "[", "]");
  }

  // Required {...} arguments
  const requiredBraces = TWO_ARG_COMMANDS.has(cmd) ? 2 : 1;
  if (TWO_ARG_COMMANDS.has(cmd) || ONE_ARG_WITH_OPTIONAL_BRACKET.has(cmd)) {
    for (let k = 0; k < requiredBraces; k++) {
      while (pos < input.length && input[pos] === " ") pos++;
      if (input[pos] === "{") {
        pos = readBalancedGroup(input, pos, "{", "}");
      }
    }
  } else {
    // Consume attached brace group if immediately following (e.g., \text{...}, \mathrm{...}, \vec{v})
    if (input[pos] === "{") {
      pos = readBalancedGroup(input, pos, "{", "}");
    }
  }

  // Consume attached _ or ^ scripts (e.g., \log_2, \sum_{i=1}^{n}, \int_0^1)
  while (pos < input.length && (input[pos] === "_" || input[pos] === "^")) {
    pos = readScriptArgument(input, pos + 1);
  }

  // For function/operator commands like \log_2 8, \sum_{i=1}^n i^2, \int_0^1 x^2\,dx
  if (FUNCTION_COMMANDS.has(cmd)) {
    while (pos < input.length) {
      const rest = input.slice(pos);
      const argMatch =
        /^(?:\s*(?:\\[A-Za-z,;:\!]|(?:\([^()\s]+\)|[A-Za-z0-9]+)(?:\s*(?:\^|_)\s*(?:\{[^}]*\}|[A-Za-z0-9+\-]+))+)|\s+(?:\d+(?:\.\d+)?|[A-Za-z]{1,2}(?![A-Za-z]))|(?:dx|dy|dz|dt)(?![A-Za-z])|\\[,;:\!])/.exec(
          rest
        );
      if (!argMatch) break;
      if (rest.trimStart().startsWith("\\")) {
        const ws = /^\s*/.exec(rest)?.[0].length ?? 0;
        pos = consumeLatexCommand(input, pos + ws);
      } else {
        pos += argMatch[0].length;
      }
    }
  }

  return pos;
}

function isUrlPrefix(text: string, idx: number): boolean {
  const before = text.slice(Math.max(0, idx - 80), idx);
  return /https?:\/\/[^\s]*$/i.test(before);
}

function hasUnbalancedBraces(expr: string): boolean {
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === "\\" && i + 1 < expr.length) {
      i++;
      continue;
    }
    if (expr[i] === "{") depth++;
    else if (expr[i] === "}") {
      depth--;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

/**
 * Deterministically scans plain text (outside explicit $...$ delimiters) for bare
 * mathematical expressions (LaTeX commands like \frac{a+b}{c}, \sqrt[3]{27}, \log_2 8,
 * or exponent/subscript expressions like 2^3, 3^{x+1}, x^2+5x+6, H_2O).
 */
function splitBareMathInPlainText(text: string): MathSegment[] {
  const out: MathSegment[] = [];
  let i = 0;
  let textStart = 0;

  const pushText = (end: number) => {
    if (end > textStart) {
      out.push({ type: "text", content: text.slice(textStart, end) });
    }
  };

  while (i < text.length) {
    // 1) Bare LaTeX command: \frac{a+b}{c}, \sqrt[3]{27}, \log_2 8, \alpha, etc.
    if (text[i] === "\\" && /^\\[A-Za-z]+/.test(text.slice(i))) {
      const exprStart = i;
      let exprEnd = consumeLatexCommand(text, i);

      // Continue consuming chained math operators + terms (e.g. "\frac{1}{2} + \frac{1}{3}" or "\alpha + \beta = \pi")
      while (exprEnd < text.length) {
        const rest = text.slice(exprEnd);
        const opMatch = /^(\s*(?:[+\-*/=<>≤≥]|\\[A-Za-z]+)\s*)/.exec(rest);
        if (!opMatch) break;
        const afterOp = exprEnd + opMatch[0].length;
        if (text[afterOp] === "\\") {
          exprEnd = consumeLatexCommand(text, afterOp);
        } else {
          const termMatch = /^(?:\d+(?:\.\d+)?|[A-Za-z0-9()]+(?:\s*(?:\^|_)\s*(?:\{[^}]*\}|[A-Za-z0-9+\-]+))+|[A-Za-z](?=\s|$|[+\-*/=<>.,;!?)]))/.exec(
            text.slice(afterOp)
          );
          if (!termMatch) break;
          exprEnd = afterOp + termMatch[0].length;
        }
      }

      pushText(exprStart);
      out.push({ type: "inline", content: text.slice(exprStart, exprEnd).trim() });
      i = exprEnd;
      textStart = i;
      continue;
    }

    // 2) Bare exponent/subscript token or algebraic polynomial like 2^3, 3^{x+1}, x^2+5x+6, H_2O
    // Match a leading term containing ^ or _ (and not part of a URL or multi-letter snake_case word)
    const slice = text.slice(i);
    const bareStartMatch =
      /^(?:\([^()\s]+\)|[A-Za-z0-9]+)(?:\^|_)/.exec(slice);

    if (
      bareStartMatch &&
      (i === 0 || /[\s(,;:=+\-*/<>[\]]/.test(text[i - 1]!)) &&
      !isUrlPrefix(text, i)
    ) {
      // Avoid matching snake_case identifiers like short_answer or question_set_id
      const snakeCheck = /^[a-z]{2,}_[a-z]{2,}(?![0-9{^])/.exec(slice);
      if (!snakeCheck) {
        const exprStart = i;
        let pos = i + bareStartMatch[0].length;
        pos = readScriptArgument(text, pos);

        // Continue consuming chained scripts & algebraic operators (+, -, =, <, >, etc.)
        while (pos < text.length) {
          if (text[pos] === "^" || text[pos] === "_") {
            pos = readScriptArgument(text, pos + 1);
            continue;
          }
          const chainMatch = /^(\s*(?:[+\-*/=<>]|\\[A-Za-z]+)\s*(?:\([^()\s]+\)|[A-Za-z0-9]+(?:\s*(?:\^|_)\s*(?:\{[^}]*\}|[A-Za-z0-9+\-]+))*[A-Za-z0-9]*))/.exec(
            text.slice(pos)
          );
          if (chainMatch) {
            pos += chainMatch[0].length;
            continue;
          }
          // Trailing algebraic letters/digits right after script (e.g., H_2O or SO_4^{2-})
          const attachMatch = /^([A-Za-z0-9]+(?:\^|\_)(?:\{[^}]*\}|[A-Za-z0-9+\-]+)|[A-Z][a-z]?\d*)/.exec(
            text.slice(pos)
          );
          if (attachMatch && text[pos] !== " ") {
            pos += attachMatch[0].length;
            continue;
          }
          break;
        }

        pushText(exprStart);
        out.push({ type: "inline", content: text.slice(exprStart, pos).trim() });
        i = pos;
        textStart = i;
        continue;
      }
    }

    i++;
  }

  pushText(text.length);
  return out;
}

/**
 * Parses text containing explicit KaTeX delimiters ($$...$$, \[...\], $...$, \(...\))
 * as well as bare deterministic mathematical syntax into typed segments.
 */
export function parseMathSegments(text: string): MathSegment[] {
  if (!text) return [];
  const segments: MathSegment[] = [];
  // Matches $$...$$, \[...\], \(...\), or $...$ (ignoring escaped \$)
  const explicitRegex =
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?:\\.|[^$\n\\])+?(?<!\\)\$)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = explicitRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index).replace(/\\\$/g, "$");
      segments.push(...splitBareMathInPlainText(plain));
    }
    const token = match[0];
    if (token.startsWith("$$") && token.endsWith("$$")) {
      segments.push({ type: "block", content: token.slice(2, -2).trim() });
    } else if (token.startsWith("\\[") && token.endsWith("\\]")) {
      segments.push({ type: "block", content: token.slice(2, -2).trim() });
    } else if (token.startsWith("\\(") && token.endsWith("\\)")) {
      segments.push({ type: "inline", content: token.slice(2, -2).trim() });
    } else {
      segments.push({ type: "inline", content: token.slice(1, -1).trim() });
    }
    lastIndex = explicitRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    const plain = text.slice(lastIndex).replace(/\\\$/g, "$");
    segments.push(...splitBareMathInPlainText(plain));
  }

  return segments;
}

/**
 * Validates mathematical expressions in a string without modifying the source.
 * Flags unclosed delimiters, empty math blocks, unbalanced braces, and KaTeX parse errors.
 */
export function validateMathExpressions(text: string): MathValidationResult {
  const issues: MathValidationIssue[] = [];
  if (!text || !text.trim()) {
    return { valid: true, issues };
  }

  // 1) Check unclosed explicit delimiters
  const withoutEscaped = text.replace(/\\\$/g, "");
  const withoutBlocks = withoutEscaped.replace(/\$\$[\s\S]+?\$\$/g, "");
  if (withoutBlocks.includes("$$")) {
    issues.push({ expression: "$$", message: "Unclosed display math delimiter ($$)." });
  }
  const withoutInline = withoutBlocks.replace(/\$(?:\\.|[^$\n\\])+?\$/g, "");
  if (/(?<!\\)\$/.test(withoutInline)) {
    issues.push({ expression: "$", message: "Unclosed inline math delimiter ($)." });
  }
  const openBracketCount = (text.match(/\\\[/g) ?? []).length;
  const closeBracketCount = (text.match(/\\\]/g) ?? []).length;
  if (openBracketCount !== closeBracketCount) {
    issues.push({ expression: "\\[...\\]", message: "Mismatched \\[ and \\] delimiters." });
  }
  const openParenCount = (text.match(/\\\(/g) ?? []).length;
  const closeParenCount = (text.match(/\\\)/g) ?? []).length;
  if (openParenCount !== closeParenCount) {
    issues.push({ expression: "\\(...\\)", message: "Mismatched \\( and \\) delimiters." });
  }

  // 2) Validate each parsed math segment with KaTeX strict error checking
  const segments = parseMathSegments(text);
  for (const seg of segments) {
    if (seg.type === "text") continue;
    if (!seg.content) {
      issues.push({ expression: "", message: "Empty mathematical expression." });
      continue;
    }
    if (hasUnbalancedBraces(seg.content)) {
      issues.push({
        expression: seg.content,
        message: `Unbalanced curly braces in "${seg.content}".`,
      });
      continue;
    }
    try {
      katex.renderToString(seg.content, {
        displayMode: seg.type === "block",
        throwOnError: true,
        strict: "ignore",
        trust: false,
        maxSize: 500,
        maxExpand: 1000,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.replace(/^KaTeX parse error:\s*/i, "") : "Invalid LaTeX syntax";
      issues.push({
        expression: seg.content,
        message: `Invalid math "${seg.content}": ${msg}`,
      });
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

/**
 * Renders a string with KaTeX safely (trust: false, zero arbitrary HTML execution).
 * Primarily useful for unit tests and server-safe verification.
 */
export function renderMathToSafeHtmlSegments(text: string): Array<
  | { type: "text"; content: string }
  | { type: "math"; displayMode: boolean; html: string; source: string; error: boolean }
> {
  return parseMathSegments(text).map((seg) => {
    if (seg.type === "text") {
      return { type: "text", content: seg.content };
    }
    try {
      const html = katex.renderToString(seg.content, {
        ...KATEX_SAFE_OPTIONS,
        displayMode: seg.type === "block",
      });
      return {
        type: "math",
        displayMode: seg.type === "block",
        html,
        source: seg.content,
        error: false,
      };
    } catch {
      return {
        type: "math",
        displayMode: seg.type === "block",
        html: "",
        source: seg.content,
        error: true,
      };
    }
  });
}
