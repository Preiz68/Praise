import Decimal from "decimal.js";
import type { MathAstNode, Rational } from "@/lib/math/engine/types";

const MAX_EXPONENT_MAGNITUDE = 1000;

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function makeRational(num: bigint, den: bigint): Rational {
  if (den === 0n) {
    throw new Error("Division by zero");
  }
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcdBigInt(n, d);
  return { num: n / g, den: d / g };
}

export function rationalFromDecimalString(raw: string): Rational | null {
  if (/[eE]/.test(raw)) {
    const dec = new Decimal(raw);
    if (!dec.isFinite()) return null;
    raw = dec.toFixed();
  }
  const neg = raw.startsWith("-");
  const clean = neg ? raw.slice(1) : raw;
  const parts = clean.split(".");
  if (parts.length > 2) return null;
  const whole = parts[0] || "0";
  const frac = parts[1] || "";
  if (!/^\d+$/.test(whole) || (frac && !/^\d+$/.test(frac))) return null;
  const den = 10n ** BigInt(frac.length);
  const num = BigInt(whole + frac) * (neg ? -1n : 1n);
  return makeRational(num, den);
}

export function addRational(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subRational(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function mulRational(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.num, a.den * b.den);
}

export function divRational(a: Rational, b: Rational): Rational {
  if (b.num === 0n) throw new Error("Division by zero");
  return makeRational(a.num * b.den, a.den * b.num);
}

export function powRationalInt(base: Rational, exp: number): Rational {
  if (!Number.isInteger(exp) || Math.abs(exp) > MAX_EXPONENT_MAGNITUDE) {
    throw new Error("Exponent out of exact rational bounds");
  }
  if (exp === 0) return { num: 1n, den: 1n };
  if (exp < 0) {
    if (base.num === 0n) throw new Error("Division by zero in negative exponent");
    const posExp = BigInt(-exp);
    return makeRational(base.den ** posExp, base.num ** posExp);
  }
  const posExp = BigInt(exp);
  return makeRational(base.num ** posExp, base.den ** posExp);
}

export function rationalsEqual(a: Rational, b: Rational): boolean {
  return a.num === b.num && a.den === b.den;
}

/**
 * Evaluates a variable-free AST using exact Rational arithmetic where possible.
 * Returns null if the expression contains variables, irrational roots/logs/trig, or non-integer exponents.
 */
export function evaluateAstRational(node: MathAstNode): Rational | null {
  switch (node.kind) {
    case "number":
      return rationalFromDecimalString(node.raw);
    case "variable":
    case "constant":
      return null;
    case "unary": {
      const inner = evaluateAstRational(node.arg);
      if (!inner) return null;
      return node.op === "-" ? { num: -inner.num, den: inner.den } : inner;
    }
    case "binary": {
      const l = evaluateAstRational(node.left);
      const r = evaluateAstRational(node.right);
      if (!l || !r) return null;
      if (node.op === "+") return addRational(l, r);
      if (node.op === "-") return subRational(l, r);
      if (node.op === "*") return mulRational(l, r);
      if (node.op === "/") return divRational(l, r);
      if (node.op === "^") {
        if (r.den !== 1n) return null;
        const expNum = Number(r.num);
        if (!Number.isSafeInteger(expNum) || Math.abs(expNum) > MAX_EXPONENT_MAGNITUDE) {
          return null;
        }
        return powRationalInt(l, expNum);
      }
      return null;
    }
    case "func":
      return null;
  }
}

/**
 * Evaluates an AST using high-precision Decimal arithmetic (with optional variable bindings).
 * Throws or returns null on domain errors (division by zero, sqrt of negative, log <= 0).
 */
export function evaluateAstDecimal(
  node: MathAstNode,
  env: Record<string, Decimal> = {}
): Decimal | null {
  try {
    switch (node.kind) {
      case "number": {
        const d = new Decimal(node.raw);
        return d.isFinite() ? d : null;
      }
      case "constant":
        return node.name === "pi" ? Decimal.acos(-1) : Decimal.exp(1);
      case "variable":
        return env[node.name] ?? null;
      case "unary": {
        const v = evaluateAstDecimal(node.arg, env);
        if (!v) return null;
        return node.op === "-" ? v.neg() : v;
      }
      case "binary": {
        const l = evaluateAstDecimal(node.left, env);
        const r = evaluateAstDecimal(node.right, env);
        if (!l || !r) return null;
        if (node.op === "+") return l.plus(r);
        if (node.op === "-") return l.minus(r);
        if (node.op === "*") return l.times(r);
        if (node.op === "/") {
          if (r.isZero()) return null;
          return l.div(r);
        }
        if (node.op === "^") {
          if (r.abs().gt(MAX_EXPONENT_MAGNITUDE)) return null;
          if (l.isZero() && r.lte(0)) return null;
          if (l.isNegative() && !r.isInteger()) return null;
          const res = l.pow(r);
          return res.isFinite() ? res : null;
        }
        return null;
      }
      case "func": {
        const args = node.args.map((a) => evaluateAstDecimal(a, env));
        if (args.some((a) => a === null)) return null;
        const a0 = args[0]!;
        switch (node.name) {
          case "sqrt":
            if (a0.isNegative()) return null;
            return a0.sqrt();
          case "nthroot": {
            const deg = a0;
            const rad = args[1]!;
            if (deg.isZero()) return null;
            if (rad.isNegative()) {
              if (!deg.isInteger() || deg.mod(2).isZero()) return null;
              return rad.neg().pow(new Decimal(1).div(deg)).neg();
            }
            return rad.pow(new Decimal(1).div(deg));
          }
          case "abs":
            return a0.abs();
          case "sin":
            return Decimal.sin(a0);
          case "cos":
            return Decimal.cos(a0);
          case "tan":
            return Decimal.tan(a0);
          case "log":
            if (a0.lte(0)) return null;
            return Decimal.log10(a0);
          case "ln":
            if (a0.lte(0)) return null;
            return Decimal.ln(a0);
        }
      }
    }
  } catch {
    return null;
  }
}

export function collectVariables(node: MathAstNode, acc = new Set<string>()): Set<string> {
  switch (node.kind) {
    case "variable":
      acc.add(node.name);
      return acc;
    case "unary":
      return collectVariables(node.arg, acc);
    case "binary":
      collectVariables(node.left, acc);
      collectVariables(node.right, acc);
      return acc;
    case "func":
      for (const a of node.args) collectVariables(a, acc);
      return acc;
    default:
      return acc;
  }
}
