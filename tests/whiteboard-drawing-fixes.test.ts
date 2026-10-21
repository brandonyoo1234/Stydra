/**
 * What the w67 live test drew wrong, pinned on the boards the model sent
 * (tests/fixtures/whiteboard/w67-*.json, copied from the live calls) and on
 * the rows it wrote (w68, SPEC68 section B3):
 *
 *   - `W_parallel` was W, a subscript p, then "arallel";
 *   - "19.6" ended one row and "N" began the next;
 *   - `{"incline": 30}` without `surface` was a dot with a straight-up normal;
 *   - a book on a table had no normal force, and the weight arrow ran through its name;
 *   - tick numbers sat on the parabola;
 *   - a size of 50 (newtons) failed the whole step.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMath, type MNode } from "../lib/whiteboard/mathtext";
import { lineRows } from "../lib/whiteboard/layout";
import { boardFrom, validateBoard } from "../lib/whiteboard";
import type { LaidBoard, LaidPiece, Stroke } from "../lib/whiteboard";
import { BoardControls } from "../components/whiteboard/BoardControls";

const raw = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/whiteboard/${name}.json`, import.meta.url), "utf8"));
const board = (name: string): LaidBoard => {
  const b = boardFrom(raw(name));
  assert.ok(b, `${name} lays out`);
  return b;
};

type Text = Extract<Stroke, { t: "text" }>;
type Path = Extract<Stroke, { t: "path" }>;
type Box = { x0: number; y0: number; x1: number; y1: number };
type Seg = [number, number, number, number];

const texts = (p: LaidPiece) => p.strokes.filter((k): k is Text => k.t === "text");
const paths = (p: LaidPiece) => p.strokes.filter((k): k is Path => k.t === "path");
const textBox = (k: Text): Box => {
  const x0 = k.anchor === "start" ? k.x : k.anchor === "middle" ? k.x - k.w / 2 : k.x - k.w;
  return { x0, y0: k.y - k.size * 0.8, x1: x0 + k.w, y1: k.y + k.size * 0.25 };
};
/** The segments of an M/L path (curves and arrows; no arcs). */
function segs(d: string): Seg[] {
  const out: Seg[] = [];
  let at: [number, number] | null = null;
  for (const m of d.matchAll(/([ML])\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/g)) {
    const p: [number, number] = [Number(m[2]), Number(m[3])];
    if (m[1] === "L" && at) out.push([at[0], at[1], p[0], p[1]]);
    at = p;
  }
  return out;
}
/** Does the segment pass through the box? (sampled finely enough for board units) */
const hits = (s: Seg, b: Box) => {
  for (let i = 0; i <= 50; i++) {
    const x = s[0] + ((s[2] - s[0]) * i) / 50;
    const y = s[1] + ((s[3] - s[1]) * i) / 50;
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return true;
  }
  return false;
};
const rowText = (src: string) =>
  lineRows(src).map((r) => r.box.strokes.filter((k): k is Text => k.t === "text").map((k) => k.text).join(""));

/* ── subscripts take the word ───────────────────────────────────────── */

const sub = (nodes: MNode[] | null) => {
  assert.ok(nodes);
  return nodes.filter((n) => n.k === "sub").map((n) => (n.k === "sub" ? n.kids.map((k) => (k.k === "text" ? k.chunks.map((c) => c.d).join("") : k.k)).join("") : ""));
};

test("a subscript that starts with a letter is the rest of the word, a further _ a space", () => {
  const w = parseMath("W_parallel");
  assert.deepEqual(w?.map((n) => n.k), ["text", "sub"], "W_parallel was split after its first letter");
  assert.deepEqual(sub(w), ["parallel"]);
  assert.deepEqual(sub(parseMath("f_s_max = 18.4")), ["s max"]);
  assert.deepEqual(sub(parseMath("x_1 + x_2")), ["1", "2"], "x_1 is as it was");
  assert.deepEqual(parseMath("x_1 + x_2")?.map((n) => n.k), ["text", "sub", "space", "text", "space", "text", "sub"]);
  assert.deepEqual(sub(parseMath("a_(n+1)")), ["n+1"], "a bracketed subscript is as it was");
  assert.deepEqual(parseMath("x^2y")?.map((n) => n.k), ["text", "sup", "text"], "a power still takes one letter");
});

/* ── a unit stays with its number ───────────────────────────────────── */

test("a row never breaks between a number and its unit, nor after an operator (rows the w67 model wrote)", () => {
  // "Weight = mg = 2 × 9.8 = 19.6" then "N" on a row of its own, live.
  for (const src of [
    "Weight = mg = 2 × 9.8 = 19.6 N",
    "f_s_max = 0.2 × 92.1 = 18.4 N and that is the most friction can give",
    "W = mg = 5 × 10 = 50 N so the weight is 50 N straight down the page",
    "a = F/m = 25 / 5 = 5 m/s^2 and v = 3 m/s after 12 s at 30 ° on a 40 % slope",
  ]) {
    const rows = rowText(src);
    assert.ok(rows.length > 1, `${src} should wrap for this test to mean anything: ${rows}`);
    for (let i = 1; i < rows.length; i++) {
      assert.ok(!/^\s*(N|m\/s|s|°|%)\b/.test(rows[i]) || !/\d\s*$/.test(rows[i - 1]), `a unit was sent to the next row: ${JSON.stringify(rows)}`);
      assert.ok(!/[=+−×/]\s*$/.test(rows[i - 1]), `a row ends on an operator: ${JSON.stringify(rows)}`);
    }
  }
  assert.deepEqual(rowText("Weight = mg = 2 × 9.8 = 19.6 N").at(-1), "= 19.6 N");
});

test("a long line with a slash breaks before the slash, not after it", () => {
  const rows = rowText("50 / x 0.5 / y 0.25 / z 0.125 / w 0.0625 / v 0.03125 / u");
  for (const r of rows.slice(0, -1)) assert.ok(!/\/\s*$/.test(r), `a row ends on a slash: ${JSON.stringify(rows)}`);
});

/* ── the validator takes what the model meant ───────────────────────── */

const forcesStep = (piece: Record<string, unknown>) => validateBoard({ v: 1, steps: [{ say: "Forces.", draw: [{ kind: "forces", ...piece }] }] })?.steps[0];

test("quoted numbers are numbers; a word is still a bad number", () => {
  const s = validateBoard({ v: 1, steps: [{ say: "A graph.", draw: [{ kind: "axes", x: ["-4", "4"], y: [-6, " 4 "] }] }] })?.steps[0];
  assert.ok(s && !s.degraded, `quoted axis numbers failed: ${s?.degraded}`);
  assert.deepEqual(s.draw[0], { kind: "axes", x: [-4, 4], y: [-6, 4] });
  const f = forcesStep({ surface: "incline", incline: "30", forces: [{ name: "W", dir: "down", size: "2" }, { name: "P", dir: "45", size: 1 }] });
  assert.ok(f && !f.degraded, `quoted incline, size and angle failed: ${f?.degraded}`);
  assert.deepEqual(f.draw[0], { kind: "forces", surface: "incline", incline: 30, forces: [{ name: "W", dir: "down", size: 2 }, { name: "P", dir: 45, size: 1 }] });
  assert.equal(validateBoard({ v: 1, steps: [{ say: "A graph.", draw: [{ kind: "axes", x: ["minus four", "4"] }] }] })?.steps[0].degraded, "bad_number");
});

test("an incline with no surface is a slope (p1: the 5 kg box on 30 degrees)", () => {
  const v = validateBoard(raw("w67-incline-no-surface"));
  assert.deepEqual(v?.steps[0].draw[0], {
    kind: "forces", surface: "incline", incline: 30,
    forces: [{ name: "weight", dir: "down", size: 2 }, { name: "normal", dir: "normal", size: 1.7 }],
  });
  // Drawn as a wedge with its angle, not a dot.
  const step = board("w67-incline-no-surface").steps[0];
  const forces = step.pieces.find((p) => p.kind === "forces");
  assert.ok(forces);
  assert.ok(texts(forces).some((k) => k.text === "30°"), `no slope angle: ${texts(forces).map((k) => k.text)}`);
  assert.ok(!forces.strokes.some((k) => k.t === "dot"), "the box is still a dot");
  // No surface and no incline (or a zero one) is as before.
  assert.equal((forcesStep({ incline: 0, forces: [{ name: "W", dir: "down" }] })?.draw[0] as { surface?: string }).surface, undefined);
});

test("force sizes over 10 are newtons: the largest becomes 5 and the ratios stay", () => {
  const f = forcesStep({ surface: "floor", forces: [{ name: "W", dir: "down", size: 98 }, { name: "N", dir: "up", size: 98 }, { name: "F", dir: "left", size: 18.4 }] });
  assert.ok(f && !f.degraded, `newton sizes failed the step: ${f?.degraded}`);
  const sizes = (f.draw[0] as { forces: { size?: number }[] }).forces.map((x) => x.size);
  assert.deepEqual(sizes, [5, 5, 0.94]);
  // Up to 10 they are sizes, as sent.
  const g = forcesStep({ forces: [{ name: "W", dir: "down", size: 10 }, { name: "N", dir: "up", size: 2 }] });
  assert.deepEqual((g?.draw[0] as { forces: { size?: number }[] }).forces.map((x) => x.size), [10, 2]);
  assert.equal(forcesStep({ forces: [{ name: "W", dir: "down", size: 0 }] })?.degraded, "bad_number");
});

/* ── the normal force, and the body's name off the arrows ───────────── */

test("p3, the book on a table: the normal force is drawn from step 1 and the name sits clear of every arrow", () => {
  const b = board("w67-book-on-table");
  const s1 = b.steps[0].pieces.find((p) => p.kind === "forces");
  assert.ok(s1);
  const words = texts(s1).map((k) => k.text);
  assert.ok(words.includes("N"), `no normal force on the floor: ${words}`);
  // N points up from the block, as long as the weight.
  const lines = paths(s1).map((k) => segs(k.d)).filter((x) => x.length === 1).map((x) => x[0]);
  const vertical = lines.filter((l) => Math.abs(l[0] - l[2]) < 0.5 && Math.abs(l[1] - l[3]) > 20);
  const up = vertical.find((l) => l[3] < l[1]);
  const down = vertical.find((l) => l[3] > l[1]);
  assert.ok(up && down, "an up and a down arrow");
  assert.ok(Math.abs(Math.abs(up[3] - up[1]) - Math.abs(down[3] - down[1])) < 1, "N is the weight's length");
  // The body's name is not crossed by any arrow (live, the weight ran through "book on table").
  const name = texts(s1).filter((k) => /book|on|table/.test(k.text));
  assert.ok(name.length > 0, "the body is named");
  for (const k of name) for (const s of [up, down]) assert.ok(!hits(s, textBox(k)), `an arrow crosses "${k.text}"`);
});

test("on a slope the added normal is the weight's size times cos(incline); a given normal is not doubled", () => {
  const b = boardFrom({ v: 1, steps: [{ say: "A block on a slope.", draw: [{ kind: "forces", body: "block", surface: "incline", incline: 60, forces: [{ name: "W", dir: "down", size: 2 }] }] }] });
  assert.ok(b);
  const p = b.steps[0].pieces[0];
  const ns = texts(p).filter((k) => k.text === "N");
  assert.equal(ns.length, 1, `expected one added N: ${texts(p).map((k) => k.text)}`);
  const lens = paths(p).map((k) => segs(k.d)).filter((x) => x.length === 1).map(([s]) => Math.hypot(s[2] - s[0], s[3] - s[1])).sort((x, y) => x - y);
  // Two shafts: N = 2 cos 60 = 1, W = 2: lengths 30 + 60*size/max -> 60 and 90 before one shared scale.
  assert.equal(lens.length, 2);
  assert.ok(Math.abs(lens[0] / lens[1] - 60 / 90) < 0.02, `N is not cos(60) of W: ${lens}`);
  // A normal the model sent (by name or by direction) is not doubled.
  const ns1 = texts(board("forces-incline").steps[0].pieces[0]).filter((k) => k.text === "N");
  assert.equal(ns1.length, 1, "forces-incline: an N was added beside its own N");
  const all = board("w67-incline-no-surface").steps.flatMap((s) => s.pieces).flatMap(texts).map((k) => k.text);
  assert.ok(!all.includes("N"), `an N was added beside the given "normal": ${all}`);
  // In the air nothing is added.
  const air = boardFrom({ v: 1, steps: [{ say: "A ball in the air.", draw: [{ kind: "forces", forces: [{ name: "W", dir: "down" }] }] }] });
  assert.ok(air && !texts(air.steps[0].pieces[0]).some((k) => k.text === "N"));
});

/* ── tick numbers off the curve ─────────────────────────────────────── */

test("m4, y = x^2 - 4: no tick number sits on the curve, and both ends of each axis keep theirs", () => {
  const b = board("w67-parabola-ticks");
  const s1 = b.steps[0];
  const axes = s1.pieces.find((p) => p.kind === "axes");
  const plot = s1.pieces.find((p) => p.kind === "plot");
  assert.ok(axes && plot);
  const curve = paths(plot).flatMap((k) => segs(k.d));
  assert.ok(curve.length > 10);
  const ticks = texts(axes).filter((k) => /^−?\d+$/.test(k.text));
  for (const k of ticks) for (const s of curve) assert.ok(!hits(s, textBox(k)), `tick "${k.text}" sits on the curve`);
  const shown = ticks.map((k) => k.text);
  for (const end of ["−4", "4", "−6"]) assert.ok(shown.includes(end), `the end tick ${end} is gone: ${shown}`);
});

test("figure text is drawn on a halo of the board's paper; the lines layer is not", async () => {
  const { BoardSvg } = await import("../components/whiteboard/BoardSvg");
  const b = board("w67-parabola-ticks");
  const html = renderToStaticMarkup(createElement(BoardSvg, { board: b, current: 1, frame: null, reduced: true, uid: "t", label: "board" }));
  const figure = html.slice(html.indexOf('data-layer="figure"'), html.indexOf('data-layer="lines"'));
  const lines = html.slice(html.indexOf('data-layer="lines"'));
  assert.match(figure, /<text[^>]*stroke="var\(--surface\)"[^>]*paint-order="stroke"/);
  assert.ok(!/<text[^>]*paint-order/.test(lines), "the written lines got a halo");
});

/* ── the step counter on one line ───────────────────────────────────── */

test('"Step n of N" never breaks inside itself: it moves under the buttons whole', () => {
  const html = renderToStaticMarkup(createElement(BoardControls, { t: (k: string) => k, step: 3, total: 3, playing: false, onPress: () => {} }));
  assert.match(html, /data-board-controls[^>]*|class="[^"]*flex-wrap[^"]*"/);
  assert.match(html, /<div class="[^"]*\bflex-wrap\b[^"]*" data-board-controls/);
  assert.match(html, /<p class="[^"]*\bwhitespace-nowrap\b[^"]*"[^>]*>whiteboard\.stepOf<\/p>/);
});
