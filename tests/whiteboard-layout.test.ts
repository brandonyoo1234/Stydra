/**
 * Where the whiteboard puts things (SPEC sections 3 to 5), checked on every
 * fixture: each stroke inside its region, figure labels clear of each other,
 * a height that never changes, unique ids, and the same board for the same
 * input. Then the few numbers a student would notice if they were wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { BOARD, boardFrom } from "../lib/whiteboard";
import { lineRows } from "../lib/whiteboard/layout";
import { typeset } from "../lib/whiteboard/mathtext";
import { textWidth } from "../lib/whiteboard/types";
import { Obstacles } from "../lib/whiteboard/place";
import type { LaidBoard, LaidPiece, Rect, Stroke } from "../lib/whiteboard";

const DIR = new URL("./fixtures/whiteboard/", import.meta.url);
const NAMES = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();
const raw = (name: string): unknown => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), "utf8"));
const board = (name: string): LaidBoard => {
  const b = boardFrom(raw(name));
  assert.ok(b, `${name} lays out`);
  return b;
};

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Every coordinate pair in a path (M, L, Q, C carry pairs; Z carries none). */
function pathPoints(d: string): [number, number][] {
  const nums = d.split(/[^-0-9.e]+/).filter(Boolean).map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
}

function strokeBox(s: Stroke): Box {
  if (s.t === "dot") return { x0: s.cx - s.r, y0: s.cy - s.r, x1: s.cx + s.r, y1: s.cy + s.r };
  if (s.t === "text") {
    const x0 = s.anchor === "start" ? s.x : s.anchor === "middle" ? s.x - s.w / 2 : s.x - s.w;
    return { x0, y0: s.y - s.size * 0.8, x1: x0 + s.w, y1: s.y + s.size * 0.25 };
  }
  const pts = pathPoints(s.d);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const inside = (b: Box, r: Rect, dy = 0, slack = 1) =>
  b.x0 >= r.x - slack && b.x1 <= r.x + r.w + slack && b.y0 + dy >= r.y - slack && b.y1 + dy <= r.y + r.h + slack;

const overlap = (a: Box, b: Box, gap: number) =>
  a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;

/** A piece's figure text, one box per label: a stacked fraction's parts share a centre x. */
function labelBoxes(p: LaidPiece): Box[] {
  const groups = new Map<string, Box>();
  for (const s of p.strokes) {
    if (s.t !== "text") continue;
    const b = strokeBox(s);
    const key = String(Math.round((b.x0 + b.x1)));
    const g = groups.get(key);
    // Parts of one label sit within a fraction's height of each other.
    if (g && Math.abs(b.y0 - g.y1) < s.size * 1.5) groups.set(key, { x0: Math.min(g.x0, b.x0), y0: Math.min(g.y0, b.y0), x1: Math.max(g.x1, b.x1), y1: Math.max(g.y1, b.y1) });
    else groups.set(key + ":" + groups.size, b);
  }
  return [...groups.values()];
}

/** Text on the figure layer that is a placed label, not an axis or tick number. */
const placed = (p: LaidPiece) => p.layer === "figure" && !["axes", "numberline"].includes(p.kind);

test("every fixture lays out, with steps one-for-one with the checked board", () => {
  assert.equal(NAMES.length, 18);
  for (const name of NAMES) {
    const b = board(name);
    assert.equal(b.v, 1);
    assert.equal(b.width, BOARD.width);
    assert.ok(b.steps.length >= 1);
    b.steps.forEach((s, i) => assert.equal(s.n, i + 1, `${name}: step numbers`));
  }
});

test("the height is fixed: 480 with a figure, else 160 to 480", () => {
  for (const name of NAMES) {
    const b = board(name);
    if (b.figure) assert.equal(b.height, BOARD.maxHeight, name);
    else {
      assert.ok(b.height >= BOARD.minHeight && b.height <= BOARD.maxHeight, `${name}: ${b.height}`);
      assert.ok(b.lines.y + b.lines.h <= b.height, name);
    }
  }
});

test("ids are unique across the board", () => {
  for (const name of NAMES) {
    const ids = board(name).steps.flatMap((s) => s.pieces.map((p) => p.id));
    assert.equal(new Set(ids).size, ids.length, name);
    for (const id of ids) assert.match(id, /^s[1-8](w|n|p[1-6])$/, `${name}: ${id}`);
  }
});

test("every stroke is inside its region: figure in the figure, a step's lines in the window its shift shows", () => {
  for (const name of NAMES) {
    const b = board(name);
    for (const s of b.steps) {
      assert.ok(s.shift <= 0, `${name}: shift is 0 or negative`);
      for (const p of s.pieces) {
        assert.ok(p.strokes.length > 0, `${name} ${p.id}: no empty pieces`);
        for (const k of p.strokes) {
          const box = strokeBox(k);
          if (p.layer === "figure") {
            assert.ok(b.figure, `${name}: a figure piece needs a figure`);
            assert.ok(inside(box, b.figure), `${name} ${p.id}: ${JSON.stringify(box)} outside the figure`);
          } else {
            assert.ok(inside(box, b.lines, s.shift), `${name} ${p.id}: ${JSON.stringify(box)} outside the lines at shift ${s.shift}`);
          }
        }
      }
    }
  }
});

test("placed figure labels never overlap each other, with 3 units clear", () => {
  for (const name of NAMES) {
    const boxes: { id: string; b: Box }[] = [];
    for (const s of board(name).steps) for (const p of s.pieces) if (placed(p)) for (const b of labelBoxes(p)) boxes.push({ id: p.id, b });
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        assert.ok(!overlap(boxes[i].b, boxes[j].b, 3 - 0.01), `${name}: ${boxes[i].id} ${JSON.stringify(boxes[i].b)} meets ${boxes[j].id} ${JSON.stringify(boxes[j].b)}`);
      }
    }
  }
});

test("the same input twice is the same board", () => {
  for (const name of NAMES) assert.deepEqual(boardFrom(raw(name)), boardFrom(raw(name)), name);
});

test("numberline-fractions: a tick every 0.25 from 0 to 2", () => {
  const b = board("numberline-fractions");
  const line = b.steps[0].pieces.find((p) => p.kind === "numberline");
  assert.ok(line);
  const ticks = line.strokes
    .filter((k): k is Extract<Stroke, { t: "path" }> => k.t === "path")
    // Ticks may share one path, one `M x y L x y` per tick.
    .flatMap((k) => k.d.split("M").filter((sub) => sub.trim()).map((sub) => pathPoints(sub)))
    .filter((pts) => pts.length === 2 && pts[0][0] === pts[1][0])
    .map((pts) => pts[0][0]);
  const xs = [...new Set(ticks)].sort((a, c) => a - c);
  assert.equal(xs.length, 9, `ticks at ${xs}`);
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  for (const g of gaps) assert.ok(Math.abs(g - gaps[0]) < 0.02, `even spacing: ${gaps}`);
});

test("forces-floor: W and N are drawn the same length", () => {
  const b = board("forces-floor");
  const f = b.steps[0].pieces.find((p) => p.kind === "forces");
  assert.ok(f);
  const vertical = f.strokes
    .filter((k): k is Extract<Stroke, { t: "path" }> => k.t === "path")
    .map((k) => ({ pts: pathPoints(k.d), len: k.len }))
    .filter(({ pts }) => pts.length === 2 && pts[0][0] === pts[1][0] && pts[0][1] !== pts[1][1]);
  const down = vertical.filter(({ pts }) => pts[1][1] > pts[0][1]);
  const up = vertical.filter(({ pts }) => pts[1][1] < pts[0][1]);
  assert.equal(down.length, 1, "one shaft down, W");
  assert.equal(up.length, 1, "one shaft up, N");
  assert.equal(down[0].len, up[0].len);
});

test("algebra-linear: row 3 holds the stacked 15/3, with a bar between", () => {
  const w = board("algebra-linear").steps[2].pieces.find((p) => p.kind === "write");
  assert.ok(w);
  const texts = w.strokes.filter((k) => k.t === "text").map((k) => (k.t === "text" ? k.text : ""));
  assert.ok(texts.includes("15") && texts.includes("3"), `${texts}`);
  const bar = w.strokes.find((k) => k.t === "path" && /^M [-0-9.]+ ([-0-9.]+) L [-0-9.]+ \1$/.test(k.d));
  assert.ok(bar, "a level bar path");
  const ys = Object.fromEntries(w.strokes.filter((k) => k.t === "text").map((k) => [k.t === "text" ? k.text : "", k.t === "text" ? k.y : 0]));
  const barY = pathPoints(bar.t === "path" ? bar.d : "")[0][1];
  assert.ok(ys["15"] < barY && ys["3"] > barY, "numerator above, denominator below");
});

test("a board with a figure and more lines than fit shifts its lines up, and only as far as needed", () => {
  const steps = Array.from({ length: 8 }, (_, i) => ({
    say: `Step ${i + 1}.`,
    write: `${i + 1}x + ${i} = ${2 * i + 1}`,
    ...(i === 0 ? { draw: [{ kind: "circle", radius: 2, center: "O" }] } : {}),
    ...(i === 7 ? { draw: [{ kind: "underline", target: { step: 1 } }] } : {}),
  }));
  const b = boardFrom({ v: 1, steps });
  assert.ok(b && b.figure);
  const shifts = b.steps.map((s) => s.shift);
  assert.equal(shifts[0], 0);
  assert.ok(shifts[7] < 0, `shifts ${shifts}`);
  for (let i = 1; i < 8; i++) assert.ok(shifts[i] <= shifts[i - 1], `never moves back down: ${shifts}`);
  // Each step's line is the bottom row visible at its own shift.
  for (const s of b.steps) {
    const w = s.pieces.find((p) => p.kind === "write");
    assert.ok(w);
    for (const k of w.strokes) assert.ok(inside(strokeBox(k), b.lines, s.shift), `step ${s.n} at ${s.shift}`);
  }
  // Step 1 has scrolled out of the window by step 8, so underlining it draws nothing.
  assert.equal(b.steps[7].pieces.some((p) => p.kind === "underline"), false);
});

test("a written line wraps at 20, then wraps at 15, then is plain text at 15, never past 3 rows unless plain", () => {
  const sizes = (src: string) => lineRows(src).map((r) => [...new Set(r.box.strokes.flatMap((k) => (k.t === "text" ? [k.size] : [])))]);
  assert.deepEqual(sizes("x + 1 = 2"), [[20]]);
  assert.deepEqual(sizes("x + ".repeat(20) + "1"), [[20], [20], [20]]);
  assert.deepEqual(sizes("WWW + MMM = ".repeat(6) + "0"), [[15], [15], [15]]);
  assert.deepEqual(sizes("abcdefghij".repeat(8)), [[15], [15], [15]], "one word too wide: broken between letters");
  for (const src of ["x + ".repeat(20) + "1", "WWW + MMM = ".repeat(6) + "0", "abcdefghij".repeat(8)]) {
    for (const r of lineRows(src)) assert.ok(r.box.w <= BOARD.width - 2 * BOARD.margin, `${src}: ${r.box.w}`);
  }
});

test("a boxed line's frame stays clear of its first and last letters", () => {
  const b = boardFrom({ v: 1, steps: [{ say: "s", write: "x = 5", draw: [{ kind: "box" }] }, { say: "t", write: "WWW + MMM = WWW + MMM = WWW + MMM = WW", draw: [{ kind: "box" }] }] });
  assert.ok(b);
  for (const s of b.steps) {
    const w = s.pieces.find((p) => p.kind === "write");
    const box = s.pieces.find((p) => p.kind === "box");
    assert.ok(w && box);
    const frame = strokeBox(box.strokes[0]);
    for (const k of w.strokes) {
      const t = strokeBox(k);
      assert.ok(frame.x0 < t.x0 && t.x1 < frame.x1 && frame.y0 < t.y0 && t.y1 < frame.y1, `step ${s.n}: ${JSON.stringify(t)} in ${JSON.stringify(frame)}`);
    }
  }
});

test("plain-long-lines: every line fits without a shift, because a board with no figure grows instead", () => {
  // SPEC section 4 sizes a figureless board to its rows (at most 448 of the
  // 480), so it never runs out of room; section 8 now says the same.
  const b = board("plain-long-lines");
  assert.equal(b.figure, null);
  assert.deepEqual(b.steps.map((s) => s.shift), [0, 0, 0, 0, 0, 0, 0, 0]);
  const u = b.steps[7].pieces.find((p) => p.kind === "underline");
  assert.ok(u, "step 4 underlined from step 8");
  const four = b.steps[3].pieces.find((p) => p.kind === "write");
  assert.ok(four);
  const ub = strokeBox(u.strokes[0]);
  const fb = four.strokes.map(strokeBox).reduce((a, c) => ({ x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) }));
  assert.ok(ub.y0 >= fb.y0 && ub.y0 <= fb.y1 + 8, "under step 4's line");
});

// -- w67 board-polish: a raised power and a stacked fraction sit tight on what is before them

type T = Extract<Stroke, { t: "text" }>;
const textsOf = (src: string, size = 20): T[] =>
  typeset(src, size).strokes.filter((k): k is T => k.t === "text");
/** The right edge of a text that holds in any face: only an end-anchored text's right edge is where the layout says. */
const fixedEnd = (k: T): number | null => (k.anchor === "end" ? k.x : null);

test("a raised power starts where its base ends, in any handwriting face (3^2 + 4^2, x^2 - 3x)", () => {
  const cases: [string, string][] = [["x^2 = 3^2 + 4^2", "3"], ["x^2 = 3^2 + 4^2", "4"], ["x^2 - 3x", "x"], ["2x^2 - 3x - 2 = 0", "2x"], ["(x^2)^3", ")"]];
  for (const [src, base] of cases) {
    const ks = textsOf(src);
    const i = ks.findIndex((k, j) => k.size === 20 && k.text.endsWith(base) && ks[j + 1] && ks[j + 1].size < 20);
    assert.ok(i >= 0, `${src}: ${ks.map((k) => k.text).join("|")}`);
    const end = fixedEnd(ks[i]);
    assert.ok(end !== null, `${src}: "${ks[i].text}" is anchored at its end, so the face's real width cannot open a gap`);
    const gap = ks[i + 1].x - end;
    assert.ok(gap >= 0 && gap <= 1.5, `${src}: the power is ${gap} after its base`);
  }
});

test("a minus before a stacked fraction is as close as an inline minus (x = -1/2)", () => {
  const set = typeset("x = 2 or x = -1/2", 20);
  const ks = set.strokes.filter((k): k is T => k.t === "text");
  const minus = ks.find((k) => k.text.endsWith("−"));
  assert.ok(minus, ks.map((k) => k.text).join("|"));
  const end = fixedEnd(minus);
  assert.ok(end !== null, `"${minus.text}" is anchored at its end`);
  const bar = set.strokes.find((k) => k.t === "path");
  assert.ok(bar && bar.t === "path");
  const barX = Number(bar.d.split(" ")[1]);
  // Inline "-1" is one text: the gap between its minus and its 1 is the face's own, 0 in layout terms.
  const inline = textsOf("x = -1");
  assert.ok(inline.some((k) => k.text.endsWith("−1")), inline.map((k) => k.text).join("|"));
  const gap = barX - end;
  assert.ok(gap >= -0.01 && gap <= 1, `the fraction starts ${gap} after the minus`);
});

test("a filled shape is an obstacle inside as well as along its edge (a label is never written on the block)", () => {
  const o = new Obstacles();
  o.addPolygon([[0, 0], [100, 30], [70, 130], [-30, 100]]);
  assert.equal(o.clear({ x0: 30, y0: 50, x1: 45, y1: 62 }), false, "a label wholly inside the tilted square");
  assert.equal(o.clear({ x0: 200, y0: 200, x1: 215, y1: 212 }), true, "a label well outside it");
});

test("the run before a pinned base is written word by word, so its spare width is not one gap before the base", () => {
  for (const src of ["(x + 3)(x - 2) = x^2", "x = 2 or x = -1/2", "a = 2x^2"]) {
    const ks = typeset(src, 20).strokes.filter((k): k is T => k.t === "text");
    const pinned = ks.findIndex((k) => k.anchor === "end");
    assert.ok(pinned > 0, `${src}: ${ks.map((k) => k.text).join("|")}`);
    const before = ks[pinned - 1];
    assert.ok(!before.text.trim().includes(" "), `${src}: "${before.text}" runs into "${ks[pinned].text}" as one text`);
    // Each word sits where the line was laid out: the word before the base ends at most a space short of it.
    assert.ok(fixedEnd(ks[pinned])! - ks[pinned].w - (before.x + before.w) <= textWidth(" ", 20) + 0.01, `${src}: "${before.text}" is not next to "${ks[pinned].text}"`);
  }
});
