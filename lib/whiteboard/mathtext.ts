/**
 * Written maths on the board (SPEC section 3): a line of plain text with five
 * marks (a/b, ^, _, sqrt( ) and the root sign, * and pi and minus), parsed
 * into a small tree and typeset into text and path strokes.
 *
 * Positions here are relative: pen x from 0, baseline at y = 0. Layout moves
 * them into place. A line past depth 3, or with a mark that cannot be read,
 * comes back as plain text, never half-typeset.
 *
 * ASCII source: every character drawn that is not ASCII is an escape.
 */
import { LIMITS, textWidth } from "./types";
import type { PathStroke, Stroke, TextStroke } from "./types";

const ROOT_SIGN = "\u221a";
const TIMES = "\u00d7";
const MINUS = "\u2212";
const PI = "\u03c0";
/** A sign a stacked fraction can follow with no space: -1/2, +3/4, the plus-minus sign. */
const SIGNS = [MINUS, "+", "\u00b1"];

type Chunk = { d: string; s0: number; s1: number };

export type MNode =
  | { k: "text"; chunks: Chunk[]; run: boolean; s0: number; s1: number }
  | { k: "space"; s0: number; s1: number }
  | { k: "slash"; s0: number; s1: number }
  | { k: "group"; kids: MNode[]; s0: number; s1: number }
  | { k: "sqrt"; kids: MNode[]; s0: number; s1: number }
  | { k: "sup"; kids: MNode[]; s0: number; s1: number }
  | { k: "sub"; kids: MNode[]; s0: number; s1: number }
  | { k: "frac"; num: MNode[]; den: MNode[]; s0: number; s1: number };

class Unreadable extends Error {}

const isAsciiLetter = (c: string | undefined) => !!c && ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z"));
const isDigit = (c: string | undefined) => !!c && c >= "0" && c <= "9";
const isRunChar = (c: string | undefined) => isAsciiLetter(c) || isDigit(c) || c === ".";
const isWordChar = (c: string | undefined) => isAsciiLetter(c) || isDigit(c) || c === "_";

/** A run's display: `pi` (alone or after digits, as in 25pi) is the letter. */
function runChunks(src: string, s0: number, s1: number): Chunk[] {
  const run = src.slice(s0, s1);
  let k = 0;
  while (k < run.length && (isDigit(run[k]) || run[k] === ".")) k++;
  if (run.slice(k) === "pi") {
    const out: Chunk[] = [];
    if (k > 0) out.push({ d: run.slice(0, k), s0, s1: s0 + k });
    out.push({ d: PI, s0: s0 + k, s1 });
    return out;
  }
  return [{ d: run, s0, s1 }];
}

class MathParser {
  i = 0;
  constructor(private src: string) {}

  seq(inGroup: boolean): MNode[] {
    const out: MNode[] = [];
    const s = this.src;
    while (this.i < s.length) {
      const c = s[this.i];
      const at = this.i;
      if (c === ")") {
        if (inGroup) return fractions(out);
        throw new Unreadable("close");
      }
      if (c === "(") {
        this.i++;
        const kids = this.seq(true);
        if (s[this.i] !== ")") throw new Unreadable("open");
        this.i++;
        out.push({ k: "group", kids, s0: at, s1: this.i });
        continue;
      }
      if (s.startsWith("sqrt(", this.i)) {
        this.i += 5;
        const kids = this.seq(true);
        if (s[this.i] !== ")") throw new Unreadable("open");
        this.i++;
        out.push({ k: "sqrt", kids, s0: at, s1: this.i });
        continue;
      }
      if (c === ROOT_SIGN) {
        this.i++;
        const kids = this.operand(false);
        out.push({ k: "sqrt", kids, s0: at, s1: this.i });
        continue;
      }
      if (c === "_" && isAsciiLetter(s[this.i + 1]) && !(s.startsWith("pi", this.i + 1) && !isWordChar(s[this.i + 3]))) {
        // A subscript that starts with a letter is the rest of the word: W_parallel,
        // f_s_max (a further `_` is drawn as a space). x_1 and x_(n+1) are as before.
        this.i++;
        const from = this.i;
        while (this.i < s.length && isWordChar(s[this.i])) this.i++;
        const d = s.slice(from, this.i).replace(/_+/g, " ").trim();
        out.push({ k: "sub", kids: [{ k: "text", chunks: [{ d, s0: from, s1: this.i }], run: true, s0: from, s1: this.i }], s0: at, s1: this.i });
        continue;
      }
      if (c === "^" || c === "_") {
        this.i++;
        const kids = this.operand(true);
        out.push({ k: c === "^" ? "sup" : "sub", kids, s0: at, s1: this.i });
        continue;
      }
      if (c === "/") { this.i++; out.push({ k: "slash", s0: at, s1: this.i }); continue; }
      if (c === " ") { this.i++; out.push({ k: "space", s0: at, s1: this.i }); continue; }
      if (isRunChar(c)) {
        while (this.i < s.length && isRunChar(s[this.i]) && !s.startsWith("sqrt(", this.i)) this.i++;
        out.push({ k: "text", chunks: runChunks(s, at, this.i), run: true, s0: at, s1: this.i });
        continue;
      }
      const cp = s.codePointAt(this.i) ?? 0;
      const ch = String.fromCodePoint(cp);
      this.i += ch.length;
      let d = ch;
      if (c === "*") d = TIMES;
      else if (c === "-" && !(isAsciiLetter(s[at - 1]) && isAsciiLetter(s[at + 1]))) d = MINUS;
      out.push({ k: "text", chunks: [{ d, s0: at, s1: this.i }], run: false, s0: at, s1: this.i });
    }
    if (inGroup) throw new Unreadable("open");
    return fractions(out);
  }

  /** What ^, _ or the root sign applies to. Scripts take a signed number, one letter or a group. */
  private operand(script: boolean): MNode[] {
    const s = this.src;
    const at = this.i;
    const c = s[this.i];
    if (c === "(") {
      this.i++;
      const kids = this.seq(true);
      if (s[this.i] !== ")") throw new Unreadable("open");
      this.i++;
      return kids;
    }
    if (s.startsWith("sqrt(", this.i)) {
      this.i += 5;
      const kids = this.seq(true);
      if (s[this.i] !== ")") throw new Unreadable("open");
      this.i++;
      return [{ k: "sqrt", kids, s0: at, s1: this.i }];
    }
    let j = this.i;
    if (script && (s[j] === "-" || s[j] === "+") && (isDigit(s[j + 1]) || (s[j + 1] === "." && isDigit(s[j + 2])))) j++;
    if (isDigit(s[j]) || (s[j] === "." && isDigit(s[j + 1]))) {
      while (isDigit(s[j]) || (s[j] === "." && isDigit(s[j + 1]))) j++;
      this.i = j;
      const chunks: Chunk[] = [];
      if (s[at] === "-") chunks.push({ d: MINUS, s0: at, s1: at + 1 }, { d: s.slice(at + 1, j), s0: at + 1, s1: j });
      else chunks.push({ d: s.slice(at, j), s0: at, s1: j });
      return [{ k: "text", chunks, run: true, s0: at, s1: j }];
    }
    if (s.startsWith("pi", this.i) && !isAsciiLetter(s[this.i + 2])) {
      this.i += 2;
      return [{ k: "text", chunks: [{ d: PI, s0: at, s1: this.i }], run: true, s0: at, s1: this.i }];
    }
    if (isAsciiLetter(c)) {
      if (!script) {
        // The root sign takes a whole run: the square root of 25, of 2x.
        while (this.i < s.length && isRunChar(s[this.i])) this.i++;
        return [{ k: "text", chunks: runChunks(s, at, this.i), run: true, s0: at, s1: this.i }];
      }
      this.i++;
      return [{ k: "text", chunks: [{ d: c, s0: at, s1: this.i }], run: true, s0: at, s1: this.i }];
    }
    throw new Unreadable("operand");
  }
}

const isBase = (n: MNode | undefined) =>
  !!n && ((n.k === "text" && n.run) || n.k === "group" || n.k === "sqrt" || n.k === "frac");
const isScript = (n: MNode | undefined) => !!n && (n.k === "sup" || n.k === "sub");

/** a/b with nothing between: stack it. ^ binds first, so x^2/4 is (x^2)/4. */
function fractions(nodes: MNode[]): MNode[] {
  const out = nodes.slice();
  for (let guard = 0; guard < 200; guard++) {
    let changed = false;
    for (let j = 1; j < out.length - 1; j++) {
      const sl = out[j];
      if (sl.k !== "slash") continue;
      let a = j - 1;
      while (a > 0 && isScript(out[a]) && out[a - 1].s1 === out[a].s0) a--;
      if (!isBase(out[a]) || out[j - 1].s1 !== sl.s0) continue;
      const b0 = j + 1;
      if (!isBase(out[b0]) || out[b0].k === "frac" || out[b0].s0 !== sl.s1) continue;
      let b = b0;
      while (b + 1 < out.length && isScript(out[b + 1]) && out[b].s1 === out[b + 1].s0) b++;
      const unwrap = (part: MNode[]) => {
        const only = part.length === 1 ? part[0] : null;
        return only && only.k === "group" ? only.kids : part;
      };
      const num = unwrap(out.slice(a, j));
      const den = unwrap(out.slice(b0, b + 1));
      out.splice(a, b - a + 1, { k: "frac", num, den, s0: out[a].s0, s1: out[b].s1 });
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return out;
}

export function mathDepth(nodes: MNode[]): number {
  let d = 0;
  for (const n of nodes) {
    switch (n.k) {
      case "group": d = Math.max(d, mathDepth(n.kids)); break;
      case "sqrt": case "sup": case "sub": d = Math.max(d, 1 + mathDepth(n.kids)); break;
      case "frac": d = Math.max(d, 1 + mathDepth(n.num), 1 + mathDepth(n.den)); break;
      default: break;
    }
  }
  return d;
}

/** The tree for a written line, or null when it must be drawn plain. Never throws. */
export function parseMath(src: string): MNode[] | null {
  if (typeof src !== "string" || src.length > 400) return null;
  try {
    const nodes = new MathParser(src).seq(false);
    if (mathDepth(nodes) > LIMITS.mathDepth) return null;
    return nodes;
  } catch {
    return null;
  }
}

// -- Typesetting ---------------------------------------------------------------

/** Where a top-level node landed, for underline and highlight `text` targets. */
export type Span = { s0: number; s1: number; x0: number; x1: number; whole: boolean };

/** A typeset run: strokes relative to pen x 0 and baseline y 0. */
export type SetBox = {
  w: number;
  asc: number;
  desc: number;
  strokes: Stroke[];
  /** Holds a stacked fraction (a tall row). */
  tall: boolean;
  spans: Span[];
};

const r2 = (v: number) => Math.round(v * 100) / 100;

function text(x: number, y: number, size: number, s: string): TextStroke {
  return { t: "text", x: r2(x), y: r2(y), size: r2(size), text: s, ink: "ink", anchor: "start", w: textWidth(s, size) };
}

function path(points: [number, number][]): PathStroke {
  let d = "";
  let len = 0;
  points.forEach(([x, y], i) => {
    d += `${i === 0 ? "M" : " L"} ${r2(x)} ${r2(y)}`;
    if (i > 0) len += Math.hypot(x - points[i - 1][0], y - points[i - 1][1]);
  });
  return { t: "path", d, ink: "ink", weight: "normal", len: r2(len) };
}

function shift(s: Stroke, dx: number, dy: number): Stroke {
  if (s.t === "text") return { ...s, x: r2(s.x + dx), y: r2(s.y + dy) };
  if (s.t === "dot") return { ...s, cx: r2(s.cx + dx), cy: r2(s.cy + dy) };
  return { ...s, d: movePath(s.d, dx, dy) };
}

/** Translate an M/L path made here (pairs of numbers after each letter). */
export function movePath(d: string, dx: number, dy: number): string {
  const parts = d.split(" ");
  const out: string[] = [];
  let axis = 0;
  for (const p of parts) {
    if (p === "M" || p === "L" || p === "Q" || p === "C" || p === "Z") { out.push(p); axis = 0; continue; }
    const v = Number(p);
    out.push(String(r2(v + (axis % 2 === 0 ? dx : dy))));
    axis++;
  }
  return out.join(" ");
}

function setNodes(nodes: MNode[], size: number, top: boolean): SetBox {
  let x = 0;
  let asc = size * 0.8;
  let desc = size * 0.25;
  let tall = false;
  const strokes: Stroke[] = [];
  const spans: Span[] = [];
  const place = (b: SetBox, dy = 0) => {
    for (const s of b.strokes) strokes.push(shift(s, x, dy));
    asc = Math.max(asc, b.asc - dy);
    desc = Math.max(desc, b.desc + dy);
    tall = tall || b.tall;
  };
  // textWidth is deliberately wide, so a text drawn from its start ends short of
  // where the layout thinks it does. Before a raised power or a stacked
  // fraction that shortfall is a visible gap, so the text right before one is
  // anchored at its end instead: its real right edge is then exactly where the
  // power or the bar starts, in whatever face draws it, and the slack moves to
  // its left, where a space or an operator hides it.
  const glyph = (s: string, tight = false) => {
    const w = textWidth(s, size);
    strokes.push(tight ? { ...text(x + w, 0, size, s), anchor: "end" } : text(x, 0, size, s));
    x += w;
  };
  const tightBefore = (n: MNode | undefined) => !!n && (n.k === "sup" || n.k === "sub" || n.k === "frac");
  for (let ni = 0; ni < nodes.length; ni++) {
    const n = nodes[ni];
    const next = nodes[ni + 1];
    const x0 = x;
    switch (n.k) {
      case "text": {
        const d = n.chunks.map((c) => c.d).join("");
        glyph(d, tightBefore(next));
        if (top) {
          let cx = x0;
          for (const c of n.chunks) {
            const w = textWidth(c.d, size);
            spans.push({ s0: c.s0, s1: c.s1, x0: cx, x1: cx + w, whole: false });
            cx += w;
          }
        }
        continue;
      }
      case "space": glyph(" "); break;
      case "slash": glyph("/"); break;
      case "group": {
        glyph("(");
        const b = setNodes(n.kids, size, false);
        place(b);
        x += b.w;
        glyph(")", tightBefore(next));
        break;
      }
      case "sup": case "sub": {
        const b = setNodes(n.kids, size * 0.65, false);
        place(b, n.k === "sup" ? -size * 0.45 : size * 0.2);
        x += b.w + size * 0.04;
        break;
      }
      case "frac": {
        const cs = size * 0.8;
        const nb = setNodes(n.num, cs, false);
        const db = setNodes(n.den, cs, false);
        const pad = size * 0.12;
        // After a sign the bar starts right at the sign's end, as close as an inline minus one.
        const prev = nodes[ni - 1];
        if (prev && prev.k === "text" && SIGNS.includes(prev.chunks[prev.chunks.length - 1]?.d.slice(-1) ?? "")) x -= pad * 0.5;
        const w = Math.max(nb.w, db.w) + 2 * pad;
        const bar = -size * 0.3;
        const gap = size * 0.14;
        const nyb = bar - gap - nb.desc;
        const dyb = bar + gap + db.asc;
        // Numerator, bar, denominator: the order they are written in.
        place({ ...nb, strokes: nb.strokes.map((s) => shift(s, (w - nb.w) / 2, 0)) }, nyb);
        strokes.push(path([[x + pad * 0.5, bar], [x + w - pad * 0.5, bar]]));
        place({ ...db, strokes: db.strokes.map((s) => shift(s, (w - db.w) / 2, 0)) }, dyb);
        tall = true;
        x += w + size * 0.06;
        break;
      }
      case "sqrt": {
        const b = setNodes(n.kids, size, false);
        const lead = size * 0.55;
        const topY = -(b.asc + size * 0.12);
        const botY = b.desc;
        const midY = topY + (botY - topY) * 0.62;
        strokes.push(path([
          [x, midY], [x + size * 0.14, midY - size * 0.06], [x + size * 0.28, botY],
          [x + lead - size * 0.04, topY], [x + lead + b.w + size * 0.08, topY],
        ]));
        x += lead;
        place(b);
        x += b.w + size * 0.16;
        asc = Math.max(asc, -topY + 2);
        desc = Math.max(desc, botY + 2);
        break;
      }
    }
    if (top) spans.push({ s0: n.s0, s1: n.s1, x0, x1: x, whole: n.k !== "space" && n.k !== "slash" });
  }
  return { w: r2(x), asc: r2(asc), desc: r2(desc), strokes: mergeText(strokes), tall, spans };
}

/** Neighbouring text at one size on one baseline is one stroke: it is written in one go. */
function mergeText(strokes: Stroke[]): Stroke[] {
  const out: Stroke[] = [];
  for (const s of strokes) {
    const prev = out[out.length - 1];
    if (s.t === "text" && prev && prev.t === "text" && prev.anchor === "start" && s.anchor === "start" && prev.y === s.y && prev.size === s.size &&
        prev.ink === s.ink && Math.abs(prev.x + prev.w - s.x) < 0.05) {
      const joined = prev.text + s.text;
      out[out.length - 1] = { ...prev, text: joined, w: textWidth(joined, prev.size) };
    } else {
      out.push(s);
    }
  }
  // textWidth runs wide, so a run written up to a base pinned at its end (x in "= x^2") would leave all its
  // spare width in one gap before that base. Written word by word at the widths it was laid out with,
  // the spare width spreads over its spaces instead.
  const spread: Stroke[] = [];
  out.forEach((s, i) => {
    const next = out[i + 1];
    if (s.t !== "text" || s.anchor !== "start" || !s.text.includes(" ") || !next || next.t !== "text" || next.anchor !== "end" ||
        next.y !== s.y || next.size !== s.size || next.ink !== s.ink || Math.abs(s.x + s.w - (next.x - next.w)) >= 0.05) {
      spread.push(s);
      return;
    }
    for (const m of s.text.matchAll(/\S+/g)) {
      const word = m[0];
      spread.push({ ...s, text: word, x: r2(s.x + textWidth(s.text.slice(0, m.index), s.size)), w: textWidth(word, s.size) });
    }
  });
  // An operator left on its own, as in " = " between (x^2)^3 and x^6, is centred in its room: a renderer drops
  // the spaces around it, and textWidth's spare width then splits evenly on both sides instead of all after.
  return spread.map((s) => s.t === "text" && s.anchor === "start" && OPERATOR.test(s.text) ? { ...s, anchor: "middle", x: r2(s.x + s.w / 2) } : s);
}

/** A sign or two with spaces on both sides: " = ", " + ", " <= ". */
const OPERATOR = /^ +\S{1,2} +$/;

/** `src` as one line of plain text: what a line that cannot be typeset becomes. */
export function setPlain(src: string, size: number): SetBox {
  const w = textWidth(src, size);
  return {
    w, asc: r2(size * 0.8), desc: r2(size * 0.25), tall: false,
    strokes: src ? [text(0, 0, size, src)] : [],
    spans: [{ s0: 0, s1: src.length, x0: 0, x1: w, whole: false }],
  };
}

/** Typeset a parsed line (or a part of one) at `size`. */
export function setMath(nodes: MNode[], size: number): SetBox {
  return setNodes(nodes, size, true);
}

/** Parse and typeset `src` at `size`; plain when it cannot be read. */
export function typeset(src: string, size: number): SetBox {
  const nodes = parseMath(src);
  return nodes ? setMath(nodes, size) : setPlain(src, size);
}

/** The top-level nodes split into words at top-level spaces (spaces dropped). */
export function words(nodes: MNode[]): MNode[][] {
  const out: MNode[][] = [];
  let cur: MNode[] = [];
  for (const n of nodes) {
    if (n.k === "space") {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push(n);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Spaces back between words, with source positions, for a row of several words. */
export function joinWords(ws: MNode[][]): MNode[] {
  const out: MNode[] = [];
  ws.forEach((w, i) => {
    if (i > 0) {
      const at = w[0].s0 - 1;
      out.push({ k: "space", s0: at, s1: at + 1 });
    }
    out.push(...w);
  });
  return out;
}
