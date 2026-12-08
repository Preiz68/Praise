import type { MathAstNode } from "@/lib/math/engine/types";

const MAX_TOKENS = 200;
const MAX_NESTING_DEPTH = 24;

type Token =
  | { type: "num"; value: string }
  | { type: "ident"; value: string }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "^" }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const SUPPORTED_FUNCTIONS = new Set([
  "sqrt",
  "nthroot",
  "abs",
  "sin",
  "cos",
  "tan",
  "log",
  "ln",
]);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(i));
      if (!m) {
        throw new Error(`Malformed number near "${input.slice(i, i + 10)}"`);
      }
      tokens.push({ type: "num", value: m[0] });
      i += m[0].length;
    } else if (/[A-Za-z]/.test(ch)) {
      const m = /^[A-Za-z][A-Za-z0-9]*/.exec(input.slice(i));
      const ident = m![0];
      const lower = ident.toLowerCase();

      if (SUPPORTED_FUNCTIONS.has(lower) || lower === "pi" || ident === "e") {
        tokens.push({ type: "ident", value: lower });
      } else {
        // Implicit multiplication of single-letter variables like "xy" -> "x", "*", "y"
        // or subscripted variable like "x1" kept as single variable
        if (/^[A-Za-z]\d+$/.test(ident)) {
          tokens.push({ type: "ident", value: ident });
        } else {
          for (let k = 0; k < ident.length; k++) {
            if (k > 0) tokens.push({ type: "op", value: "*" });
            tokens.push({ type: "ident", value: ident[k]! });
          }
        }
      }
      i += ident.length;
    } else if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i++;
    } else if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
    } else if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
    } else if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
    } else {
      throw new Error(`Unsupported character "${ch}" in mathematical expression.`);
    }

    if (tokens.length > MAX_TOKENS) {
      throw new Error("Expression exceeds maximum token limit.");
    }
  }

  // Insert unambiguous implicit multiplication tokens:
  // e.g., 2x, 2(x+1), (x+1)(x-1), (x+1)2, x(y+1), 2sqrt(3), 2pi
  const withImplicitMul: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const curr = tokens[idx]!;
    const prev = withImplicitMul[withImplicitMul.length - 1];

    if (prev) {
      const prevIsValue =
        prev.type === "num" ||
        prev.type === "rparen" ||
        (prev.type === "ident" && !SUPPORTED_FUNCTIONS.has(prev.value));

      const currStartsValue =
        curr.type === "num" || curr.type === "lparen" || curr.type === "ident";

      if (prevIsValue && currStartsValue) {
        withImplicitMul.push({ type: "op", value: "*" });
      }
    }
    withImplicitMul.push(curr);
  }

  return withImplicitMul;
}

/**
 * Recursive-descent mathematical AST parser with strict depth & complexity guards.
 */
export function parseMathAst(normalizedInput: string): MathAstNode {
  if (!normalizedInput.trim()) {
    throw new Error("Empty mathematical expression.");
  }

  const tokens = tokenize(normalizedInput);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  function parseAdditive(depth: number): MathAstNode {
    if (depth > MAX_NESTING_DEPTH) throw new Error("Expression nesting exceeds limit.");
    let left = parseMultiplicative(depth);

    while (true) {
      const tok = peek();
      if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseMultiplicative(depth);
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  function parseMultiplicative(depth: number): MathAstNode {
    let left = parseUnary(depth);

    while (true) {
      const tok = peek();
      if (tok?.type === "op" && (tok.value === "*" || tok.value === "/")) {
        consume();
        const right = parseUnary(depth);
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(depth: number): MathAstNode {
    if (depth > MAX_NESTING_DEPTH) throw new Error("Expression nesting exceeds limit.");
    const tok = peek();
    if (tok?.type === "op" && (tok.value === "-" || tok.value === "+")) {
      consume();
      const arg = parseUnary(depth + 1);
      return { kind: "unary", op: tok.value, arg };
    }
    return parsePower(depth);
  }

  // Right-associative exponentiation, allowing unary minus in exponent: 2^-1 -> 2^(-1)
  function parsePower(depth: number): MathAstNode {
    const base = parsePrimary(depth);
    const tok = peek();
    if (tok?.type === "op" && tok.value === "^") {
      consume();
      const exponent = parseUnary(depth + 1);
      return { kind: "binary", op: "^", left: base, right: exponent };
    }
    return base;
  }

  function parsePrimary(depth: number): MathAstNode {
    if (depth > MAX_NESTING_DEPTH) throw new Error("Expression nesting exceeds limit.");
    const tok = consume();
    if (!tok) {
      throw new Error("Unexpected end of mathematical expression.");
    }

    if (tok.type === "num") {
      return { kind: "number", raw: tok.value };
    }

    if (tok.type === "lparen") {
      const expr = parseAdditive(depth + 1);
      const close = consume();
      if (close?.type !== "rparen") {
        throw new Error("Missing closing parenthesis ')'.");
      }
      return expr;
    }

    if (tok.type === "ident") {
      if (tok.value === "pi" || tok.value === "e") {
        return { kind: "constant", name: tok.value };
      }

      if (SUPPORTED_FUNCTIONS.has(tok.value)) {
        const next = peek();
        if (next?.type !== "lparen") {
          throw new Error(`Function "${tok.value}" must be followed by parentheses.`);
        }
        consume(); // '('
        const args: MathAstNode[] = [];
        args.push(parseAdditive(depth + 1));
        while (peek()?.type === "comma") {
          consume();
          args.push(parseAdditive(depth + 1));
        }
        const close = consume();
        if (close?.type !== "rparen") {
          throw new Error(`Missing closing ')' for function ${tok.value}.`);
        }

        const expectedArity = tok.value === "nthroot" ? 2 : 1;
        if (args.length !== expectedArity) {
          throw new Error(
            `Function "${tok.value}" expects ${expectedArity} argument(s), got ${args.length}.`
          );
        }

        return {
          kind: "func",
          name: tok.value as Extract<MathAstNode, { kind: "func" }>["name"],
          args,
        };
      }

      return { kind: "variable", name: tok.value };
    }

    throw new Error("Unexpected token in mathematical expression.");
  }

  const ast = parseAdditive(0);
  if (pos < tokens.length) {
    throw new Error("Unexpected trailing tokens in mathematical expression.");
  }
  return ast;
}
