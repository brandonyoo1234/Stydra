/**
 * The whiteboard's function grammar (SPEC.md section 5): what a `plot` piece's
 * `fn` may say, parsed by hand into a small tree and walked with Math.*.
 *
 * Nothing here evaluates text as code. The tokenizer knows ten words and
 * rejects every other letter, so `constructor`, `toString` or `alert` never
 * become anything but null; there is no lookup by a model string anywhere.
 */
import { LIMITS } from "./types";

export type Fn = "sin" | "cos" | "tan" | "sqrt" | "abs" | "log" | "exp";

export type Expr =
  | { k: "num"; v: number }
  | { k: "x" }
  | { k: "neg"; a: Expr }
  | { k: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Expr; b: Expr }
  | { k: "call"; f: Fn; a: Expr };

type Tok =
  | { t: "num"; v: number }
  | { t: "x" }
  | { t: "const"; v: number }
  | { t: "fn"; f: Fn }
  | { t: "op"; c: "+" | "-" | "*" | "/" | "^" }
  | { t: "(" }
  | { t: ")" };

/** Longest first, so `exp` wins over `e` and `sqrt` over nothing shorter. */
const WORDS: readonly string[] = ["sqrt", "sin", "cos", "tan", "abs", "log", "exp", "pi", "x", "e"];

function wordTok(w: string): Tok | null {
  switch (w) {
    case "sqrt": case "sin": case "cos": case "tan": case "abs": case "log": case "exp":
      return { t: "fn", f: w };
    case "pi": return { t: "const", v: Math.PI };
    case "e": return { t: "const", v: Math.E };
    case "x": return { t: "x" };
    default: return null;
  }
}

const isDigit = (c: string) => c >= "0" && c <= "9";
const isLetter = (c: string) => c >= "a" && c <= "z";

function tokenize(src: string): Tok[] | null {
  const s = src.toLowerCase();
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === " " || c === "\t") { i++; continue; }
    if (isDigit(c) || (c === "." && i + 1 < s.length && isDigit(s[i + 1]))) {
      const start = i;
      while (i < s.length && isDigit(s[i])) i++;
      if (s[i] === ".") {
        i++;
        if (!(i < s.length && isDigit(s[i])) && start === i - 1) return null;
        while (i < s.length && isDigit(s[i])) i++;
      }
      if (s[i] === "e") {
        const j = s[i + 1] === "+" || s[i + 1] === "-" ? i + 2 : i + 1;
        if (j < s.length && isDigit(s[j])) {
          i = j;
          while (i < s.length && isDigit(s[i])) i++;
        }
      }
      if (s[i] === ".") return null;
      const v = Number(s.slice(start, i));
      if (!Number.isFinite(v)) return null;
      const prev = out[out.length - 1];
      if (prev && prev.t === "num") return null;
      out.push({ t: "num", v });
      continue;
    }
    if (isLetter(c)) {
      let matched: string | null = null;
      for (const w of WORDS) {
        if (s.startsWith(w, i)) { matched = w; break; }
      }
      if (!matched) return null;
      const tok = wordTok(matched);
      if (!tok) return null;
      out.push(tok);
      i += matched.length;
      continue;
    }
    switch (c) {
      case "+": case "-": case "*": case "/": case "^":
        out.push({ t: "op", c }); i++; continue;
      case "(": out.push({ t: "(" }); i++; continue;
      case ")": out.push({ t: ")" }); i++; continue;
      default: return null;
    }
  }
  return out;
}

class Parser {
  private i = 0;
  nodes = 0;
  constructor(private toks: Tok[]) {}

  private peek(): Tok | undefined { return this.toks[this.i]; }

  private node<T extends Expr>(e: T): T {
    this.nodes++;
    if (this.nodes > LIMITS.exprNodes) throw new Error("nodes");
    return e;
  }

  done(): boolean { return this.i === this.toks.length; }

  expr(): Expr {
    let a = this.term();
    for (;;) {
      const t = this.peek();
      if (t && t.t === "op" && (t.c === "+" || t.c === "-")) {
        this.i++;
        a = this.node({ k: "bin", op: t.c, a, b: this.term() });
      } else return a;
    }
  }

  private startsPrimary(t: Tok | undefined): boolean {
    return !!t && (t.t === "x" || t.t === "const" || t.t === "fn" || t.t === "(");
  }

  private term(): Expr {
    let a = this.unary();
    for (;;) {
      const t = this.peek();
      if (t && t.t === "op" && (t.c === "*" || t.c === "/")) {
        this.i++;
        a = this.node({ k: "bin", op: t.c, a, b: this.unary() });
      } else if (this.startsPrimary(t)) {
        // Implicit multiplication: 2x, 3sin(x), 2(x+1), x(x-1). A bare number
        // on the right (x2) is not one.
        a = this.node({ k: "bin", op: "*", a, b: this.power() });
      } else return a;
    }
  }

  private unary(): Expr {
    const t = this.peek();
    if (t && t.t === "op" && t.c === "-") {
      this.i++;
      return this.node({ k: "neg", a: this.unary() });
    }
    if (t && t.t === "op" && t.c === "+") {
      this.i++;
      return this.unary();
    }
    return this.power();
  }

  private power(): Expr {
    const base = this.primary();
    const t = this.peek();
    if (t && t.t === "op" && t.c === "^") {
      this.i++;
      return this.node({ k: "bin", op: "^", a: base, b: this.unary() });
    }
    return base;
  }

  private primary(): Expr {
    const t = this.peek();
    if (!t) throw new Error("end");
    this.i++;
    switch (t.t) {
      case "num": return this.node({ k: "num", v: t.v });
      case "const": return this.node({ k: "num", v: t.v });
      case "x": return this.node({ k: "x" });
      case "fn": {
        const open = this.peek();
        if (!open || open.t !== "(") throw new Error("call");
        this.i++;
        const a = this.expr();
        const close = this.peek();
        if (!close || close.t !== ")") throw new Error("close");
        this.i++;
        return this.node({ k: "call", f: t.f, a });
      }
      case "(": {
        const a = this.expr();
        const close = this.peek();
        if (!close || close.t !== ")") throw new Error("close");
        this.i++;
        return a;
      }
      default: throw new Error("token");
    }
  }
}

/** The tree for `src`, or null for anything outside the grammar. Never throws. */
export function parseExpr(src: string): Expr | null {
  if (typeof src !== "string" || src.length > LIMITS.exprChars) return null;
  try {
    const toks = tokenize(src);
    if (!toks || toks.length === 0) return null;
    const p = new Parser(toks);
    const e = p.expr();
    return p.done() ? e : null;
  } catch {
    return null;
  }
}

/** The value of `e` at `x`; NaN or an infinity where it has none. */
export function evalExpr(e: Expr, x: number): number {
  switch (e.k) {
    case "num": return e.v;
    case "x": return x;
    case "neg": return -evalExpr(e.a, x);
    case "bin": {
      const a = evalExpr(e.a, x);
      const b = evalExpr(e.b, x);
      switch (e.op) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": return a / b;
        case "^": return Math.pow(a, b);
      }
      return NaN;
    }
    case "call": {
      const a = evalExpr(e.a, x);
      switch (e.f) {
        case "sin": return Math.sin(a);
        case "cos": return Math.cos(a);
        case "tan": return Math.tan(a);
        case "sqrt": return Math.sqrt(a);
        case "abs": return Math.abs(a);
        case "log": return Math.log10(a);
        case "exp": return Math.exp(a);
      }
      return NaN;
    }
  }
  return NaN;
}

/**
 * The y range a set of values asks for when none is given (SPEC section 4):
 * the 5th to 95th percentile, padded 10%, widened to take in 0 when 0 is
 * within 25% of the span. Null when there is no finite value.
 */
export function autoRange(values: number[]): [number, number] | null {
  const v = values.filter((y) => Number.isFinite(y)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const at = (q: number) => v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))];
  let lo = at(0.05);
  let hi = at(0.95);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const span = hi - lo;
  lo -= span * 0.1;
  hi += span * 0.1;
  const padded = hi - lo;
  if (lo > 0 && lo <= padded * 0.25) lo = 0;
  if (hi < 0 && -hi <= padded * 0.25) hi = 0;
  return [lo, hi];
}

/** The x on the finite side of the edge between a (not finite) and b (finite). */
function edge(e: Expr, a: number, b: number): [number, number] | null {
  let bad = a;
  let good = b;
  for (let k = 0; k < 48; k++) {
    const m = (bad + good) / 2;
    if (Number.isFinite(evalExpr(e, m))) good = m; else bad = m;
  }
  const y = evalExpr(e, good);
  return Number.isFinite(y) ? [good, y] : null;
}

/**
 * `e` sampled at `n` evenly spaced x from x0 to x1, as runs to draw each on
 * its own: cut where the value is not finite (with the edge found by
 * bisection, so sqrt(x) starts at 0), where it leaves the view by more than
 * the view's own span (one point past is kept, so the curve reaches the
 * edge), and where it jumps across the view between neighbours with a sign
 * change (an asymptote: tan's pi/2 is never joined). `view` defaults to
 * autoRange of the samples.
 */
export function sampleExpr(
  e: Expr, x0: number, x1: number, n: number, view?: [number, number],
): [number, number][][] {
  const runs: [number, number][][] = [];
  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !(x1 > x0)) return runs;
  const count = Math.max(2, Math.min(4000, Math.floor(n) || 2));
  const pts: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const x = i === count - 1 ? x1 : x0 + ((x1 - x0) * i) / (count - 1);
    pts.push([x, evalExpr(e, x)]);
  }
  const v = view ?? autoRange(pts.map((p) => p[1]));
  if (!v) return runs;
  const [lo, hi] = v;
  const span = Math.max(hi - lo, 1e-9);
  const far = (y: number) => y > hi + span || y < lo - span;
  const across = (a: number, b: number) =>
    (a > hi && b < lo) || (a < lo && b > hi) || (a * b < 0 && Math.abs(b - a) > span);

  let run: [number, number][] = [];
  const close = () => {
    if (run.length >= 2) runs.push(run);
    run = [];
  };
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const prev = i > 0 ? pts[i - 1] : null;
    if (!Number.isFinite(y)) {
      if (run.length > 0 && prev && Number.isFinite(prev[1]) && !far(prev[1])) {
        const ed = edge(e, x, prev[0]);
        if (ed && !far(ed[1])) run.push(ed);
      }
      close();
      continue;
    }
    if (far(y)) {
      if (run.length > 0 && prev && !across(prev[1], y)) run.push([x, y]);
      close();
      continue;
    }
    if (prev && Number.isFinite(prev[1]) && across(prev[1], y)) close();
    if (run.length === 0 && prev) {
      if (!Number.isFinite(prev[1])) {
        const ed = edge(e, prev[0], x);
        if (ed && !far(ed[1])) run.push(ed);
      } else if (far(prev[1]) && !across(prev[1], y)) {
        run.push(prev);
      }
    }
    run.push([x, y]);
  }
  close();
  return runs;
}
