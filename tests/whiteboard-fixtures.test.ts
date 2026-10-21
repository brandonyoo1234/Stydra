/**
 * What each fixture board must show (SPEC section 8), read off the laid-out
 * strokes: the things a student looks at, checked one fixture at a time.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardFrom, validateBoard } from "../lib/whiteboard";
import type { LaidBoard, LaidPiece, LaidStep, Stroke } from "../lib/whiteboard";

const raw = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/whiteboard/${name}.json`, import.meta.url), "utf8"));
const board = (name: string): LaidBoard => {
  const b = boardFrom(raw(name));
  assert.ok(b, `${name} lays out`);
  return b;
};

type Path = Extract<Stroke, { t: "path" }>;
type Text = Extract<Stroke, { t: "text" }>;
type Dot = Extract<Stroke, { t: "dot" }>;
type Box = { x0: number; y0: number; x1: number; y1: number };

const MINUS = "\u2212";
const PI = "\u03c0";

const piece = (s: LaidStep, kind: string): LaidPiece => {
  const p = s.pieces.find((q) => q.kind === kind);
  assert.ok(p, `step ${s.n} has a ${kind}: ${s.pieces.map((q) => q.kind)}`);
  return p;
};
const pieces = (s: LaidStep, kind: string) => s.pieces.filter((q) => q.kind === kind);
const paths = (p: LaidPiece) => p.strokes.filter((k): k is Path => k.t === "path");
const texts = (p: LaidPiece) => p.strokes.filter((k): k is Text => k.t === "text");
const dots = (p: LaidPiece) => p.strokes.filter((k): k is Dot => k.t === "dot");
const allText = (s: LaidStep) => s.pieces.flatMap(texts).map((k) => k.text).join("|");

function pts(d: string): [number, number][] {
  const n = d.split(/[^-0-9.e]+/).filter(Boolean).map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
  return out;
}
const boxOf = (ps: [number, number][]): Box => ({
  x0: Math.min(...ps.map((p) => p[0])), y0: Math.min(...ps.map((p) => p[1])),
  x1: Math.max(...ps.map((p) => p[0])), y1: Math.max(...ps.map((p) => p[1])),
});
const textBox = (k: Text): Box => {
  const x0 = k.anchor === "start" ? k.x : k.anchor === "middle" ? k.x - k.w / 2 : k.x - k.w;
  return { x0, y0: k.y - k.size * 0.8, x1: x0 + k.w, y1: k.y + k.size * 0.25 };
};
const pieceBox = (p: LaidPiece): Box =>
  p.strokes.map((k) => (k.t === "text" ? textBox(k) : k.t === "dot" ? { x0: k.cx - k.r, y0: k.cy - k.r, x1: k.cx + k.r, y1: k.cy + k.r } : boxOf(pts(k.d))))
    .reduce((a, c) => ({ x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) }));
const contains = (outer: Box, inner: Box) => outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1;
const within = (b: Box, x: number, y: number, pad = 0) => x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad;
/** A stacked fraction: two texts with a level bar between them. */
const stacked = (p: LaidPiece, top: string, bottom: string) => {
  const t = texts(p).find((k) => k.text === top);
  const b = texts(p).find((k) => k.text === bottom && k !== t);
  const bar = paths(p).find((k) => { const q = pts(k.d); return q.length === 2 && q[0][1] === q[1][1]; });
  return !!(t && b && bar && t.y < pts(bar.d)[0][1] && b.y > pts(bar.d)[0][1]);
};
const len = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

test("algebra-linear: 4 lines, 15 underlined, x = 5 boxed, a stacked 15/3", () => {
  const b = board("algebra-linear");
  assert.equal(b.figure, null);
  assert.equal(b.steps.filter((s) => s.pieces.some((p) => p.kind === "write")).length, 4);
  const under = boxOf(pts(paths(piece(b.steps[1], "underline"))[0].d));
  const line2 = texts(piece(b.steps[1], "write"))[0];
  // "3x = 15": the underline starts past "3x = " and stays under the line.
  assert.ok(under.x0 > line2.x + 30 && under.x1 <= line2.x + line2.w + 3, JSON.stringify(under));
  assert.ok(under.y0 > line2.y);
  assert.ok(stacked(piece(b.steps[2], "write"), "15", "3"));
  assert.ok(contains(pieceBox(piece(b.steps[3], "box")), pieceBox(piece(b.steps[3], "write"))));
});

test("algebra-quadratic: a raised power, the formula stacked with a radical, b = -3 circled, tall rows, no shift, step 1 underlined", () => {
  const b = board("algebra-quadratic");
  assert.equal(b.figure, null);
  const w1 = texts(piece(b.steps[0], "write"));
  const sup = w1.find((k) => k.text === "2" && k.size < w1[0].size);
  assert.ok(sup && sup.y < w1[0].y, "the 2 of x^2 is small and raised");
  const w3 = piece(b.steps[2], "write");
  assert.ok(paths(w3).some((k) => pts(k.d).length === 5), "a radical's tick, rise and roof");
  assert.ok(paths(w3).some((k) => { const q = pts(k.d); return q.length === 2 && q[0][1] === q[1][1]; }), "a fraction bar");
  const ring = boxOf(pts(paths(piece(b.steps[1], "highlight"))[0].d));
  assert.ok(ring.x0 > 60 && ring.x1 < 160, `the ring is around b = -3 only: ${JSON.stringify(ring)}`);
  assert.ok(texts(piece(b.steps[1], "write"))[0].text.includes(`b = ${MINUS}3`));
  // Rows 1 and 2 are 34 apart; rows 3 to 5 hold fractions, 50 tall.
  const base = (n: number) => Math.max(...texts(piece(b.steps[n], "write")).map((k) => k.y));
  assert.ok(base(3) - base(2) > 40 && base(4) - base(3) > 40, "tall rows for fractions");
  assert.deepEqual(b.steps.map((s) => s.shift), [0, 0, 0, 0, 0, 0]);
  const u = boxOf(pts(paths(piece(b.steps[5], "underline"))[0].d));
  assert.ok(u.y0 > w1[0].y && u.y0 < w1[0].y + 15, "step 6 underlines step 1's line");
});

test("graph-parabola: to scale, roots circled at (-2, 0) and (2, 0), the vertex label clear of the curve", () => {
  const b = board("graph-parabola");
  assert.ok(b.figure);
  assert.equal(b.notToScale, false);
  const axes = paths(piece(b.steps[0], "axes"));
  const xAxisY = pts(axes[0].d)[0][1];
  const yAxisX = pts(axes[1].d)[0][0];
  const rings = pieces(b.steps[1], "highlight").map((p) => boxOf(pts(paths(p)[0].d)));
  assert.equal(rings.length, 2);
  const cx = rings.map((r) => (r.x0 + r.x1) / 2).sort((a, c) => a - c);
  for (const r of rings) assert.ok(Math.abs((r.y0 + r.y1) / 2 - xAxisY) < 0.5, "on the x axis");
  assert.ok(Math.abs(yAxisX - cx[0] - (cx[1] - yAxisX)) < 0.5, "symmetric about the y axis");
  const curve = paths(piece(b.steps[0], "plot")).flatMap((k) => pts(k.d));
  const label = texts(piece(b.steps[2], "label"))[0];
  assert.equal(label.text, "vertex");
  for (const [x, y] of curve) assert.ok(!within(textBox(label), x, y), `curve point ${x},${y} under the label`);
});

test("graph-tan-asymptotes: tan in 3 runs never joined across pi/2, dashed asymptotes, 1/(x-1) broken at x = 1", () => {
  const b = board("graph-tan-asymptotes");
  const tan = paths(piece(b.steps[0], "plot"));
  assert.equal(tan.length, 3, "3 runs");
  const dashed = pieces(b.steps[1], "line").map((p) => paths(p)[0]);
  assert.equal(dashed.length, 2);
  assert.ok(dashed.every((k) => k.dashed === true));
  const asym = dashed.map((k) => pts(k.d)[0][0]);
  for (const run of tan) {
    const xs = pts(run.d).map((p) => p[0]);
    for (const a of asym) assert.ok(!(Math.min(...xs) < a && Math.max(...xs) > a), `a run crosses x = ${a}`);
  }
  const recip = paths(piece(b.steps[2], "plot"));
  assert.equal(recip.length, 2, "its own break");
  const xs = recip.map((k) => pts(k.d).map((p) => p[0]));
  assert.ok(Math.max(...xs[0]) < Math.min(...xs[1]) || Math.max(...xs[1]) < Math.min(...xs[0]), "one run each side");
});

test("triangle-right-pythagoras: 3-4 legs to scale, the right-angle square at B, x on CA, CA circled, the answer boxed", () => {
  const b = board("triangle-right-pythagoras");
  assert.equal(b.notToScale, false);
  const tri = piece(b.steps[0], "triangle");
  const [A, B, C] = pts(paths(tri)[0].d);
  assert.ok(Math.abs(len(B, C) / len(A, B) - 3 / 4) < 0.01, "BC : AB is 3 : 4");
  assert.ok(Math.abs(len(C, A) / len(A, B) - 5 / 4) < 0.01, "CA : AB is 5 : 4");
  const square = pts(paths(piece(b.steps[0], "angle"))[0].d);
  assert.equal(square.length, 3, "a square corner, not an arc");
  for (const p of [square[0], square[2]]) assert.ok(len(p, B) < 20, "at B");
  const x = texts(tri).find((k) => k.text === "x");
  assert.ok(x, "x labels CA");
  const mid: [number, number] = [(C[0] + A[0]) / 2, (C[1] + A[1]) / 2];
  assert.ok(len([x.x + x.w / 2, x.y - 5], mid) < 30, "beside CA's middle");
  const ring = boxOf(pts(paths(piece(b.steps[1], "highlight"))[0].d));
  assert.ok(within(ring, ...C) && within(ring, ...A), "CA circled");
  assert.ok(contains(pieceBox(piece(b.steps[3], "box")), pieceBox(piece(b.steps[3], "write"))));
});

test("triangle-sas-angle: SAS solved with r about 5.8 to scale, a 40 degree arc at P, the 5.8 label clear of QR", () => {
  const b = board("triangle-sas-angle");
  assert.equal(b.notToScale, false);
  const [P, Q, R] = pts(paths(piece(b.steps[0], "triangle"))[0].d);
  const r = (len(Q, R) / len(P, Q)) * 9;
  assert.ok(Math.abs(r - 5.79) < 0.02, `QR is ${r}`);
  const angleAtP = (Math.acos(((Q[0] - P[0]) * (R[0] - P[0]) + (Q[1] - P[1]) * (R[1] - P[1])) / (len(P, Q) * len(P, R))) * 180) / Math.PI;
  assert.ok(Math.abs(angleAtP - 40) < 0.2, `angle P is ${angleAtP}`);
  const arc = piece(b.steps[0], "angle");
  assert.ok(paths(arc)[0].d.includes("C"), "an arc");
  assert.ok(pts(paths(arc)[0].d).every((p) => len(p, P) < 30), "at P");
  assert.equal(texts(arc)[0].text, "40\u00b0");
  const label = texts(piece(b.steps[3], "label"))[0];
  assert.ok(label.text.includes("5.8"));
  const lb = textBox(label);
  for (let i = 0; i <= 50; i++) {
    const t = i / 50;
    assert.ok(!within(lb, Q[0] + (R[0] - Q[0]) * t, Q[1] + (R[1] - Q[1]) * t), "the label does not sit on QR");
  }
  const m: [number, number] = [(Q[0] + R[0]) / 2, (Q[1] + R[1]) / 2];
  assert.ok(len([(lb.x0 + lb.x1) / 2, (lb.y0 + lb.y1) / 2], m) < 40, "but beside it");
});

test("numberline-inequality: an open dot at -2, a bold shade to the right with an arrowhead", () => {
  const nl = piece(board("numberline-inequality").steps[3], "numberline");
  const tick = texts(nl).find((k) => k.text === `${MINUS}2`);
  assert.ok(tick);
  const dot = dots(nl).find((d) => Math.abs(d.cx - tick.x) < 0.01);
  assert.ok(dot && dot.open, "open at -2");
  const shade = paths(nl).find((k) => k.ink === "accent" && k.weight === "bold");
  assert.ok(shade, "a bold shade");
  const sp = pts(shade.d);
  assert.equal(sp[0][0], dot.cx, "from the dot");
  assert.ok(sp.length >= 5, "with an arrowhead");
  assert.ok(Math.max(...sp.map((p) => p[0])) > Math.max(...texts(nl).map((k) => k.x)), "past the last tick, to the right");
});

test("numberline-fractions: ticks every 0.25, 1/2, 3/4 and 5/4 stacked and clear, 0.75 circled", () => {
  const b = board("numberline-fractions");
  const labels = [b.steps[1], b.steps[2], b.steps[3]].map((s) => piece(s, "label"));
  assert.ok(stacked(labels[0], "1", "2"));
  assert.ok(stacked(labels[1], "3", "4"));
  assert.ok(stacked(labels[2], "5", "4"));
  const boxes = labels.map(pieceBox);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const [p, q] = [boxes[i], boxes[j]];
    assert.ok(p.x1 + 3 <= q.x0 || q.x1 + 3 <= p.x0 || p.y1 + 3 <= q.y0 || q.y1 + 3 <= p.y0, "clear of each other");
  }
  const nl = piece(b.steps[0], "numberline");
  const t075 = texts(nl).find((k) => k.text === "0.75");
  assert.ok(t075, "a 0.75 tick label");
  const ring = boxOf(pts(paths(piece(b.steps[3], "highlight"))[0].d));
  assert.ok(Math.abs((ring.x0 + ring.x1) / 2 - t075.x) < 0.5, "0.75 circled");
});

test("forces-floor: W and N equal, P (20 N) and F (8 N) added in step 2, the answer boxed", () => {
  const b = board("forces-floor");
  assert.match(allText(b.steps[0]), /W = 49 N/);
  assert.match(allText(b.steps[0]), /N = 49 N/);
  const f2 = piece(b.steps[1], "forces");
  assert.match(allText(b.steps[1]), /P = 20 N/);
  assert.match(allText(b.steps[1]), /F = 8 N/);
  const shafts = paths(f2).filter((k) => pts(k.d).length === 2).map((k) => ({ d: pts(k.d), len: k.len }));
  const right = shafts.find((s) => s.d[1][0] > s.d[0][0]);
  const left = shafts.find((s) => s.d[1][0] < s.d[0][0]);
  assert.ok(right && left, "P right, F left");
  assert.ok(right.len > left.len, "the bigger force is the longer arrow");
  assert.ok(contains(pieceBox(piece(b.steps[2], "box")), pieceBox(piece(b.steps[2], "write"))));
});

test("forces-incline: a 30 degree slope, N normal to it, friction up the slope, W straight down", () => {
  const f = piece(board("forces-incline").steps[0], "forces");
  const [s0, s1, s2] = pts(paths(f)[0].d);
  const slope = Math.atan2(s1[1] - s2[1], s1[0] - s0[0]);
  assert.ok(Math.abs((slope * 180) / Math.PI - 30) < 0.1, `slope ${(slope * 180) / Math.PI}`);
  const shafts = paths(f).filter((k) => pts(k.d).length === 2).map((k) => pts(k.d));
  const dir = (s: [number, number][]) => { const l = len(s[0], s[1]); return [(s[1][0] - s[0][0]) / l, (s[1][1] - s[0][1]) / l]; };
  const up = [Math.cos(slope), -Math.sin(slope)];
  const ds = shafts.map(dir);
  assert.ok(ds.some(([x, y]) => Math.abs(x) < 1e-3 && y > 0.999), "W straight down");
  assert.ok(ds.some(([x, y]) => Math.abs(x * up[0] + y * up[1]) < 0.01 && y < 0), "N normal to the slope, away from it");
  assert.ok(ds.some(([x, y]) => x * up[0] + y * up[1] > 0.99), "friction up the slope");
});

test("circle-radius: a circle, centre O, the radius drawn and labelled, pi drawn as the letter", () => {
  const b = board("circle-radius");
  const c = piece(b.steps[0], "circle");
  const centre = dots(c)[0];
  assert.ok(centre && !centre.open);
  assert.ok(texts(c).some((k) => k.text === "O"));
  const radius = paths(c).find((k) => pts(k.d).length === 2);
  assert.ok(radius);
  const [a, z] = pts(radius.d);
  const ring = boxOf(pts(paths(c)[0].d));
  assert.ok(len(a, [centre.cx, centre.cy]) < 0.01);
  assert.ok(Math.abs(len(a, z) - (ring.x1 - ring.x0) / 2) < 0.5, "centre to the rim");
  assert.ok(texts(c).some((k) => k.text === "r = 5 cm"));
  assert.ok(allText(b.steps[1]).includes(PI) && !allText(b.steps[1]).includes("pi"));
  assert.ok(allText(b.steps[2]).includes(`25${PI}`));
});

test("invalid-steps: steps 2 to 6 plain text, steps 1 and 7 drawn", () => {
  const b = board("invalid-steps");
  assert.deepEqual(b.steps.map((s) => s.plain), [false, true, true, true, true, true, false]);
  for (const s of b.steps.slice(1, 6)) assert.ok(s.pieces.every((p) => p.layer === "lines" && (p.kind === "write" || p.kind === "note")), `step ${s.n}`);
  assert.equal(b.figure === null ? 0 : 1, b.steps[0].pieces.some((p) => p.layer === "figure") ? 1 : 0);
  assert.ok(contains(pieceBox(piece(b.steps[6], "box")), pieceBox(piece(b.steps[6], "write"))));
});

test("too-complex: 3 plots drawn, crowded labels moved to notes, steps 3 to 5 plain", () => {
  const b = board("too-complex");
  assert.equal(pieces(b.steps[0], "plot").length, 3);
  const checked = validateBoard(raw("too-complex"));
  assert.ok(checked);
  const asked = checked.steps[1].draw.length;
  const note = piece(b.steps[1], "note");
  const drawn = pieces(b.steps[1], "label").length;
  assert.equal(drawn + texts(note).length, asked, "every label is drawn or noted");
  assert.ok(texts(note).length >= 1);
  assert.ok(texts(note).every((k) => /^\(.*\): /.test(k.text)), "a note says where it belongs");
  assert.deepEqual(b.steps.map((s) => s.plain), [false, false, true, true, true]);
  assert.ok(b.steps[4].shift < 0, "the lines shift up as they run past the region");
});

test("plain-long-lines: 8 lines, wrapped and shrunk, (x^2)^3 nested, step 4 underlined from step 8", () => {
  const b = board("plain-long-lines");
  // SPEC section 4 wins over the old "lines shift up": a figureless board is
  // clamp(32 + rows, 160, 480) tall, so these 8 lines make it 370 and never shift.
  assert.equal(b.height, 370);
  assert.deepEqual(b.steps.map((s) => s.shift), [0, 0, 0, 0, 0, 0, 0, 0]);
  const w = b.steps.map((s) => piece(s, "write"));
  assert.equal(w.length, 8);
  const rows = (p: LaidPiece) => new Set(texts(p).filter((k) => k.size >= 15).map((k) => Math.round(k.y))).size;
  assert.ok(w.some((p) => rows(p) > 1), "a long line wraps");
  // Every line here fits by wrapping at 20; what shrinks is the stacked fraction of step 3.
  // Shrinking a whole line to 15 is in whiteboard-layout.test.ts.
  assert.ok(texts(w[2]).some((k) => k.size < 20), "the fraction's parts are set smaller");
  const first = texts(w[0]);
  assert.ok(!/[-\u2212=+]$/.test(first.filter((k) => k.y === first[0].y).map((k) => k.text).join("").trim()), "a wrapped row does not end on a sign");
  // (x^2)^3: the 2 raised inside the bracket, the 3 raised after it. The x and
  // the ")" are each their own text, set at their end so the power sits tight on them.
  const five = texts(w[4]);
  const at = (s: string) => five.findIndex((k) => k.text === s);
  const [open, two, close, three] = [at("x"), at("2"), at(")"), at("3")];
  assert.equal(five[open - 1]?.text, "(");
  assert.ok(open >= 0 && open < two && two < close && close < three, five.map((k) => k.text).join("|"));
  assert.ok(five[two].y < five[open].y && five[three].y < five[close].y, "both powers raised");
  assert.ok(five[two].x < five[close].x && five[close].x <= five[three].x, "the 3 starts where the bracket ends");
  const u = boxOf(pts(paths(piece(b.steps[7], "underline"))[0].d));
  const four = pieceBox(w[3]);
  assert.ok(u.y0 >= four.y0 && u.y0 <= four.y1 + 8, "under step 4's line");
});

// -- w67 board-polish: Session 76's four drawing defects ----------------------

/** A path as the curve it draws: each L, Q and C sampled, so control points do not count. */
function curve(d: string): [number, number][] {
  const tok = d.trim().split(/\s+/);
  const out: [number, number][] = [];
  let cur: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  for (let i = 0; i < tok.length;) {
    const c = tok[i++];
    const n = (k: number) => tok.slice(i, i + k).map(Number);
    if (c === "M" || c === "L") { const [x, y] = n(2); i += 2; cur = [x, y]; if (c === "M") start = cur; out.push(cur); }
    else if (c === "Q") {
      const [cx, cy, x, y] = n(4); i += 4;
      for (let t = 1 / 16; t <= 1 + 1e-9; t += 1 / 16) { const u = 1 - t; out.push([u * u * cur[0] + 2 * u * t * cx + t * t * x, u * u * cur[1] + 2 * u * t * cy + t * t * y]); }
      cur = [x, y];
    } else if (c === "C") {
      const [ax, ay, bx, by, x, y] = n(6); i += 6;
      for (let t = 1 / 16; t <= 1 + 1e-9; t += 1 / 16) {
        const u = 1 - t;
        out.push([u * u * u * cur[0] + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x, u * u * u * cur[1] + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y]);
      }
      cur = [x, y];
    } else if (c === "Z") { out.push(start); cur = start; }
    else throw new Error(`unexpected ${c} in ${d}`);
  }
  return out;
}
function inPoly(p: [number, number], poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Does the filled region `poly` touch box `b` (an edge inside it, or a corner of it inside the region)? */
function polyTouchesBox(poly: [number, number][], b: Box): boolean {
  if (poly.some((p) => within(b, ...p))) return true;
  const corners: [number, number][] = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
  if (corners.some((c) => inPoly(c, poly))) return true;
  for (let i = 1; i < poly.length; i++) {
    const [a, z] = [poly[i - 1], poly[i]];
    for (let t = 0; t <= 1; t += 0.05) if (within(b, a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t)) return true;
  }
  return false;
}

test("triangle-right-pythagoras: highlighting CA is a ring along CA, clear of B and of every label", () => {
  const b = board("triangle-right-pythagoras");
  const [A, B, C] = pts(paths(piece(b.steps[0], "triangle"))[0].d);
  const ring = paths(piece(b.steps[1], "highlight"))[0];
  assert.ok(/^[MLQCAZ0-9.\s-]+$/.test(ring.d), "only M L Q C A Z");
  const poly = curve(ring.d);
  // CA is the hypotenuse, so B is a corner of CA's own axis box: what keeps B out
  // is a ring that hugs the line CA, not one round the box.
  assert.ok(!inPoly(B, poly), "B is outside the ring");
  const off = (p: [number, number]) => Math.abs((C[0] - A[0]) * (p[1] - A[1]) - (C[1] - A[1]) * (p[0] - A[0])) / len(A, C);
  const widest = Math.max(...poly.map(off));
  assert.ok(widest <= 12.5, `the ring reaches ${widest} from CA, more than an ellipse 11 across would`);
  assert.ok(inPoly([(A[0] + C[0]) / 2, (A[1] + C[1]) / 2], poly), "CA's middle is inside");
  for (const v of [A, C]) assert.ok(poly.some((p) => len(p, v) < 25), "it reaches both ends of CA");
  const labels = b.steps.flatMap((s) => s.pieces.filter((p) => p.layer === "figure").flatMap(texts));
  assert.ok(labels.length >= 6, labels.map((k) => k.text).join("|"));
  for (const k of labels) assert.ok(!polyTouchesBox(poly, textBox(k)), `the ring crosses "${k.text}"`);
  // The same board twice is the same ring.
  assert.equal(paths(piece(board("triangle-right-pythagoras").steps[1], "highlight"))[0].d, ring.d);
});

test("forces-incline: the body's label m is clear of the tilted block, not written over it", () => {
  const f = piece(board("forces-incline").steps[0], "forces");
  // The block is the closed path with four corners (the wedge has three).
  const poly = paths(f).map((k) => k.d).filter((d) => /Z\s*$/.test(d)).map(pts).find((q) => q.length === 4);
  assert.ok(poly, "the block is drawn");
  const m = texts(f).find((k) => k.text === "m");
  assert.ok(m, "m is written");
  assert.ok(!polyTouchesBox([...poly, poly[0]], textBox(m)), `m ${JSON.stringify(textBox(m))} clears the block ${JSON.stringify(poly)}`);
});
