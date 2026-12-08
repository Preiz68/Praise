import Decimal from "decimal.js";
import {
  addRational,
  collectVariables,
  divRational,
  evaluateAstDecimal,
  evaluateAstRational,
  makeRational,
  mulRational,
  powRationalInt,
  rationalsEqual,
  subRational,
} from "@/lib/math/engine/evaluator";
import { normalizeMathExpressionInput } from "@/lib/math/engine/normalizer";
import { parseMathAst } from "@/lib/math/engine/parser";
import type { EquivalenceMode, MathAstNode, Rational } from "@/lib/math/engine/types";

/**
 * Exact multivariate polynomial representation over Rational coefficients.
 * Key format: sorted "var1^e1*var2^e2" or "" for constant term.
 */
type Poly = Map<string, Rational>;

const ZERO_RATIONAL: Rational = { num: 0n, den: 1n };
const ONE_RATIONAL: Rational = { num: 1n, den: 1n };
const MAX_POLY_TERMS = 120;

function parseMonomialKey(key: string): Map<string, number> {
  const m = new Map<string, number>();
  if (!key) return m;
  for (const part of key.split("*")) {
    const [v, e] = part.split("^");
    if (v) m.set(v, Number(e ?? 1));
  }
  return m;
}

function formatMonomialKey(powers: Map<string, number>): string {
  return Array.from(powers.entries())
    .filter(([, e]) => e > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([v, e]) => (e === 1 ? v : `${v}^${e}`))
    .join("*");
}

function polyAdd(a: Poly, b: Poly, sign: 1 | -1 = 1): Poly {
  const res: Poly = new Map(a);
  for (const [k, coef] of b.entries()) {
    const signed = sign === 1 ? coef : { num: -coef.num, den: coef.den };
    const existing = res.get(k);
    const sum = existing ? addRational(existing, signed) : signed;
    if (sum.num === 0n) res.delete(k);
    else res.set(k, sum);
  }
  if (res.size > MAX_POLY_TERMS) throw new Error("Polynomial expansion limit exceeded.");
  return res;
}

function polyMul(a: Poly, b: Poly): Poly {
  const res: Poly = new Map();
  for (const [k1, c1] of a.entries()) {
    const p1 = parseMonomialKey(k1);
    for (const [k2, c2] of b.entries()) {
      const merged = new Map(p1);
      for (const [v, e] of parseMonomialKey(k2).entries()) {
        merged.set(v, (merged.get(v) ?? 0) + e);
      }
      const key = formatMonomialKey(merged);
      const prod = mulRational(c1, c2);
      const existing = res.get(key);
      const sum = existing ? addRational(existing, prod) : prod;
      if (sum.num === 0n) res.delete(key);
      else res.set(key, sum);
      if (res.size > MAX_POLY_TERMS) throw new Error("Polynomial expansion limit exceeded.");
    }
  }
  return res;
}

function polyPow(base: Poly, exp: number): Poly {
  if (exp < 0 || exp > 12 || !Number.isInteger(exp)) {
    throw new Error("Unsupported polynomial exponent");
  }
  let res: Poly = new Map([["", ONE_RATIONAL]]);
  for (let i = 0; i < exp; i++) {
    res = polyMul(res, base);
  }
  return res;
}

function polysEqual(a: Poly, b: Poly): boolean {
  if (a.size !== b.size) return false;
  for (const [k, c] of a.entries()) {
    const other = b.get(k);
    if (!other || !rationalsEqual(c, other)) return false;
  }
  return true;
}

/**
 * Converts an AST into an exact multivariate polynomial P(x)/1 if inside the polynomial ring.
 * Returns null if expression contains non-polynomial functions, irrational constants, or variable denominators.
 */
function astToPolynomial(node: MathAstNode): Poly | null {
  switch (node.kind) {
    case "number": {
      const r = evaluateAstRational(node);
      if (!r) return null;
      return r.num === 0n ? new Map() : new Map([["", r]]);
    }
    case "variable":
      return new Map([[node.name, ONE_RATIONAL]]);
    case "constant":
      return null;
    case "unary": {
      const inner = astToPolynomial(node.arg);
      if (!inner) return null;
      return node.op === "-" ? polyAdd(new Map(), inner, -1) : inner;
    }
    case "binary": {
      const l = astToPolynomial(node.left);
      const r = astToPolynomial(node.right);
      if (!l || !r) return null;
      if (node.op === "+") return polyAdd(l, r, 1);
      if (node.op === "-") return polyAdd(l, r, -1);
      if (node.op === "*") return polyMul(l, r);
      if (node.op === "/") {
        if (r.size !== 1 || !r.has("")) return null;
        const denom = r.get("")!;
        if (denom.num === 0n) throw new Error("Division by zero");
        const inv: Poly = new Map([["", divRational(ONE_RATIONAL, denom)]]);
        return polyMul(l, inv);
      }
      if (node.op === "^") {
        if (r.size === 0) return new Map([["", ONE_RATIONAL]]);
        if (r.size !== 1 || !r.has("")) return null;
        const expRat = r.get("")!;
        if (expRat.den !== 1n) return null;
        return polyPow(l, Number(expRat.num));
      }
      return null;
    }
    case "func":
      return null;
  }
}

/**
 * Normalizes root expressions like sqrt(x) -> x^(1/2) and nthroot(n, x) -> x^(1/n)
 * and builds a canonical string key for structural AST comparison.
 */
function canonicalizeAst(node: MathAstNode): MathAstNode {
  if (node.kind === "func" && node.name === "sqrt") {
    return {
      kind: "binary",
      op: "^",
      left: canonicalizeAst(node.args[0]!),
      right: { kind: "binary", op: "/", left: { kind: "number", raw: "1" }, right: { kind: "number", raw: "2" } },
    };
  }
  if (node.kind === "func" && node.name === "nthroot") {
    return {
      kind: "binary",
      op: "^",
      left: canonicalizeAst(node.args[1]!),
      right: { kind: "binary", op: "/", left: { kind: "number", raw: "1" }, right: canonicalizeAst(node.args[0]!) },
    };
  }
  if (node.kind === "unary") {
    return { kind: "unary", op: node.op, arg: canonicalizeAst(node.arg) };
  }
  if (node.kind === "binary") {
    return {
      kind: "binary",
      op: node.op,
      left: canonicalizeAst(node.left),
      right: canonicalizeAst(node.right),
    };
  }
  if (node.kind === "func") {
    return { kind: "func", name: node.name, args: node.args.map(canonicalizeAst) };
  }
  return node;
}

function serializeCanonicalAst(node: MathAstNode): string {
  switch (node.kind) {
    case "number": {
      const r = evaluateAstRational(node);
      return r ? `${r.num}/${r.den}` : node.raw;
    }
    case "variable":
      return node.name;
    case "constant":
      return node.name;
    case "unary":
      return `${node.op}(${serializeCanonicalAst(node.arg)})`;
    case "binary": {
      if (node.op === "+" || node.op === "*") {
        const parts = [serializeCanonicalAst(node.left), serializeCanonicalAst(node.right)].sort();
        return `(${parts[0]}${node.op}${parts[1]})`;
      }
      if (node.op === "^") {
        const rRat = evaluateAstRational(node.right);
        const rStr = rRat ? `${rRat.num}/${rRat.den}` : serializeCanonicalAst(node.right);
        return `(${serializeCanonicalAst(node.left)})^(${rStr})`;
      }
      return `(${serializeCanonicalAst(node.left)}${node.op}${serializeCanonicalAst(node.right)})`;
    }
    case "func":
      return `${node.name}(${node.args.map(serializeCanonicalAst).join(",")})`;
  }
}

export interface EquivalenceCheckOptions {
  mode: EquivalenceMode;
  tolerance?: number;
  toleranceType?: "absolute" | "percentage";
  unitConversionFactor?: number; // multiplies student value into expected unit space
}

/**
 * Compares a student mathematical expression against an expected expression under the requested mode.
 */
export function areExpressionsEquivalent(
  studentRaw: string,
  expectedRaw: string,
  options: EquivalenceCheckOptions
): { equivalent: boolean; normalizedStudent: string; reason: string } {
  let normStudent = "";
  let normExpected = "";

  try {
    normStudent = normalizeMathExpressionInput(studentRaw);
    normExpected = normalizeMathExpressionInput(expectedRaw);
  } catch (err) {
    return {
      equivalent: false,
      normalizedStudent: studentRaw.trim(),
      reason: err instanceof Error ? err.message : "Normalization failed",
    };
  }

  if (!normStudent || !normExpected) {
    return { equivalent: false, normalizedStudent: normStudent, reason: "Empty expression" };
  }

  let studentAst: MathAstNode;
  let expectedAst: MathAstNode;
  try {
    studentAst = parseMathAst(normStudent);
    expectedAst = parseMathAst(normExpected);
  } catch (err) {
    return {
      equivalent: false,
      normalizedStudent: normStudent,
      reason: err instanceof Error ? err.message : "Malformed expression",
    };
  }

  const unitFactor = options.unitConversionFactor ?? 1;
  const studentScaledAst: MathAstNode =
    unitFactor === 1
      ? studentAst
      : {
          kind: "binary",
          op: "*",
          left: studentAst,
          right: { kind: "number", raw: String(unitFactor) },
        };

  const sVars = collectVariables(studentScaledAst);
  const eVars = collectVariables(expectedAst);

  // 1) Variable-free numerical comparison (Exact Rational first, then Decimal with explicit tolerance)
  if (sVars.size === 0 && eVars.size === 0) {
    try {
      const sRat = evaluateAstRational(studentScaledAst);
      const eRat = evaluateAstRational(expectedAst);
      if (sRat && eRat) {
        if (rationalsEqual(sRat, eRat)) {
          return { equivalent: true, normalizedStudent: normStudent, reason: "Exact rational match" };
        }
        if ((options.tolerance ?? 0) === 0) {
          return { equivalent: false, normalizedStudent: normStudent, reason: "Rational mismatch" };
        }
      }
    } catch {
      return { equivalent: false, normalizedStudent: normStudent, reason: "Undefined arithmetic" };
    }

    const sDec = evaluateAstDecimal(studentScaledAst);
    const eDec = evaluateAstDecimal(expectedAst);
    if (!sDec || !eDec) {
      return { equivalent: false, normalizedStudent: normStudent, reason: "Domain error" };
    }

    const diff = sDec.minus(eDec).abs();
    const tol = new Decimal(options.tolerance ?? 0);

    if (tol.gt(0)) {
      const allowed =
        options.toleranceType === "percentage"
          ? eDec.abs().times(tol.div(100))
          : tol;
      return {
        equivalent: diff.lte(allowed),
        normalizedStudent: normStudent,
        reason: diff.lte(allowed) ? "Within configured numerical tolerance" : "Outside tolerance",
      };
    }

    // Zero tolerance: allow only 1e-12 floating-point epsilon for irrational functions (e.g. sqrt(2) == 2^(1/2))
    const isExactFloatMatch = diff.lte(new Decimal("1e-12"));
    return {
      equivalent: isExactFloatMatch,
      normalizedStudent: normStudent,
      reason: isExactFloatMatch ? "Exact irrational value match" : "Numeric values differ",
    };
  }

  // Variable expressions require symbolic mode
  if (options.mode !== "symbolic") {
    return {
      equivalent: false,
      normalizedStudent: normStudent,
      reason: "Symbolic equivalence disabled for this rule",
    };
  }

  // Must share the exact same variable set
  if (sVars.size !== eVars.size || Array.from(sVars).some((v) => !eVars.has(v))) {
    return { equivalent: false, normalizedStudent: normStudent, reason: "Variable mismatch" };
  }

  // 2) Exact multivariate polynomial equivalence (proves (x+1)^2 == x^2+2x+1 without sampling!)
  try {
    const sPoly = astToPolynomial(studentScaledAst);
    const ePoly = astToPolynomial(expectedAst);
    if (sPoly && ePoly) {
      const eq = polysEqual(sPoly, ePoly);
      return {
        equivalent: eq,
        normalizedStudent: normStudent,
        reason: eq ? "Exact symbolic polynomial equivalence" : "Polynomials not equivalent",
      };
    }
  } catch {
    return { equivalent: false, normalizedStudent: normStudent, reason: "Symbolic expansion error" };
  }

  // 3) Canonical AST match (e.g., sqrt(x) vs x^(1/2), commutativity a+b vs b+a)
  const sCanon = serializeCanonicalAst(canonicalizeAst(studentScaledAst));
  const eCanon = serializeCanonicalAst(canonicalizeAst(expectedAst));
  if (sCanon === eCanon) {
    return {
      equivalent: true,
      normalizedStudent: normStudent,
      reason: "Canonical symbolic AST match",
    };
  }

  // 4) Supplementary multi-point Decimal check for transcendental symbolic expressions (sin, cos, ln, etc.)
  const sampleSeeds = ["1.37", "2.19", "3.41", "4.73", "5.89"];
  const varNames = Array.from(sVars);
  let validPoints = 0;

  for (let p = 0; p < sampleSeeds.length; p++) {
    const env: Record<string, Decimal> = {};
    varNames.forEach((v, idx) => {
      env[v] = new Decimal(sampleSeeds[(p + idx) % sampleSeeds.length]!);
    });
    const sv = evaluateAstDecimal(studentScaledAst, env);
    const ev = evaluateAstDecimal(expectedAst, env);
    if (!sv || !ev) continue;
    validPoints++;
    if (sv.minus(ev).abs().gt(new Decimal("1e-10"))) {
      return {
        equivalent: false,
        normalizedStudent: normStudent,
        reason: "Symbolic expressions differ",
      };
    }
  }

  return {
    equivalent: validPoints >= 3,
    normalizedStudent: normStudent,
    reason: validPoints >= 3 ? "Verified symbolic equivalence" : "Insufficient valid domain points",
  };
}

// Re-export ZERO_RATIONAL / makeRational / subRational / powRationalInt references cleanly for consumers if needed
export { ZERO_RATIONAL, makeRational, subRational, powRationalInt };
