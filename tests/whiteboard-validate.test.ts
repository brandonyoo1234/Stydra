/**
 * What the whiteboard does with the model's JSON before anything is drawn
 * (SPEC section 2). A step with anything wrong in its `draw` loses the whole
 * draw and is marked with the reason; the board goes on. One test per
 * reason, using the two fixtures built for it where they cover it.
 *
 * And the model's text is never code: every entry point is fed the strings
 * that would matter if it were (`constructor`, `__proto__`, `alert(1)`, 200
 * nested parens, 10,000 characters) and must come back null or plain.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardFrom, evalExpr, layoutBoard, niceTicks, parseExpr, sampleExpr, solveTriangle, validateBoard } from "../lib/whiteboard";
import type { CheckedBoard, IssueReason } from "../lib/whiteboard";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/whiteboard/${name}.json`, import.meta.url), "utf8"));

const check = (raw: unknown): CheckedBoard => {
  const b = validateBoard(raw);
  assert.ok(b, "a board");
  return b;
};

const degradedOf = (raw: unknown) => check(raw).steps.map((s) => s.degraded);

/** A two-step board whose second step draws `draw` after a first that sets up `first`. */
const after = (first: unknown[], draw: unknown[], write?: string) => ({
  v: 1,
  steps: [
    { say: "First.", write: "a = 1", draw: first },
    { say: "Second.", ...(write ? { write } : {}), draw },
  ],
});

const reasonOf = (first: unknown[], draw: unknown[], write?: string): IssueReason | undefined => {
  const steps = check(after(first, draw, write)).steps;
  assert.equal(steps[0].degraded, undefined, "the first step is fine");
  return steps[1].degraded;
};

const tri = { kind: "triangle", vertices: ["A", "B", "C"], sides: [{ side: "AB", length: 3 }, { side: "BC", length: 4 }, { side: "CA", length: 5 }] };

test("invalid-steps: steps 2 to 6 degrade, each for its own reason; 1 and 7 draw", () => {
  assert.deepEqual(degradedOf(fixture("invalid-steps")), [
    undefined, "unknown_piece", "bad_number", "impossible_triangle", "bad_expression", "missing_field", undefined,
  ]);
  const b = check(fixture("invalid-steps"));
  for (const i of [1, 2, 3, 4, 5]) assert.deepEqual(b.steps[i].draw, [], `step ${i + 1} draws nothing`);
  assert.deepEqual(b.steps[6].draw, [{ kind: "box" }]);
  assert.equal(b.steps[6].write, "x = 3");
});

test("too-complex: a fourth plot, seven pieces, and a second figure", () => {
  assert.deepEqual(degradedOf(fixture("too-complex")), [
    undefined, undefined, "too_complex", "too_many_pieces", "second_figure",
  ]);
  assert.equal(check(fixture("too-complex")).steps[0].draw.length, 4);
});

test("unknown_piece: a kind outside the fixed set, or not an object", () => {
  assert.equal(reasonOf([], [{ kind: "hexagon" }]), "unknown_piece");
  assert.equal(reasonOf([], ["box"]), "unknown_piece");
  assert.equal(reasonOf([], [{ kind: "toString" }]), "unknown_piece");
  assert.equal(reasonOf([], [{ kind: "constructor" }]), "unknown_piece");
  assert.equal(reasonOf([], [null]), "unknown_piece");
});

test("missing_field: a required field absent or the wrong shape", () => {
  assert.equal(reasonOf([tri], [{ kind: "arrow", from: "A" }]), "missing_field");
  assert.equal(reasonOf([], [{ kind: "plot" }]), "missing_field");
  assert.equal(reasonOf([], [{ kind: "numberline", to: 5 }]), "missing_field");
  assert.equal(reasonOf([], [{ kind: "forces", forces: [{ name: "W" }] }]), "missing_field");
  assert.equal(check({ v: 1, steps: [{ say: "x", draw: "box" }] }).steps[0].degraded, "missing_field");
});

test("bad_number: a value that is not a finite number in range", () => {
  assert.equal(reasonOf([], [{ kind: "numberline", from: "zero", to: 5 }]), "bad_number");
  assert.equal(reasonOf([], [{ kind: "numberline", from: 5, to: 1 }]), "bad_number");
  assert.equal(reasonOf([], [{ kind: "circle", radius: 1e9 }]), "bad_number");
  assert.equal(reasonOf([], [{ kind: "circle", radius: -1 }]), "bad_number");
  assert.equal(reasonOf([], [{ kind: "axes", x: [3, 3] }]), "bad_number");
  assert.equal(reasonOf([], [{ kind: "forces", surface: "incline", incline: 80, forces: [{ name: "W", dir: "down" }] }]), "bad_number");
});

test("too_long: a label or name past its limit", () => {
  assert.equal(reasonOf([tri], [{ kind: "label", at: "A", text: "x".repeat(25) }]), "too_long");
  assert.equal(reasonOf([], [{ kind: "triangle", vertices: ["A".repeat(13), "B", "C"] }]), "too_long");
  // `say` and `write` are cut at a word instead; they are never a reason.
  const b = check({ v: 1, steps: [{ say: "word ".repeat(100), write: "x + ".repeat(40) + "1" }] });
  assert.ok([...b.steps[0].say].length <= 280);
  assert.ok([...(b.steps[0].write ?? "")].length <= 80);
  assert.equal(b.steps[0].degraded, undefined);
});

test("too_many_pieces: past 6 in a step or 24 on the board", () => {
  assert.equal(reasonOf([], Array.from({ length: 7 }, () => ({ kind: "box" })), "x"), "too_many_pieces");
  const four = { say: "s", write: "x", draw: Array.from({ length: 6 }, () => ({ kind: "underline" })) };
  const steps = check({ v: 1, steps: [four, four, four, four, { say: "s", write: "x", draw: [{ kind: "box" }] }] }).steps;
  assert.deepEqual(steps.map((s) => s.degraded), [undefined, undefined, undefined, undefined, "too_many_pieces"]);
});

test("impossible_triangle: 1-2-10, angles 100 and 90, and lengths that disagree", () => {
  const t = (sides: unknown[], angles: unknown[] = []) => ({ kind: "triangle", vertices: ["A", "B", "C"], sides, angles });
  assert.equal(reasonOf([], [t([{ side: "AB", length: 1 }, { side: "BC", length: 2 }, { side: "CA", length: 10 }])]), "impossible_triangle");
  assert.equal(reasonOf([], [t([], [{ at: "A", deg: 100 }, { at: "B", deg: 90 }])]), "impossible_triangle");
  // Extending the first step's 3-4-5 with an angle it does not have.
  assert.equal(reasonOf([tri], [t([], [{ at: "B", deg: 60 }])]), "impossible_triangle");
});

test("bad_expression: a function outside the grammar, which is never run", () => {
  assert.equal(reasonOf([], [{ kind: "plot", fn: "constructor.constructor('alert(1)')()" }]), "bad_expression");
  assert.equal(reasonOf([], [{ kind: "plot", fn: "x;1" }]), "bad_expression");
  assert.equal(reasonOf([], [{ kind: "plot", fn: "" }]), "bad_expression");
});

test("bad_ref: a name the figure does not have, or a line target with no line", () => {
  assert.equal(reasonOf([tri], [{ kind: "label", at: "D", text: "d" }]), "bad_ref");
  assert.equal(reasonOf([tri], [{ kind: "angle", at: "Q" }]), "bad_ref");
  assert.equal(reasonOf([tri], [{ kind: "triangle", vertices: ["A", "B", "C"], sides: [{ side: "AD", length: 2 }] }]), "bad_ref");
  assert.equal(reasonOf([{ kind: "axes", x: [-4, 4], y: [-4, 4] }], [{ kind: "highlight", target: { ref: "(9, 0)" } }]), "bad_ref");
  assert.equal(reasonOf([tri], [{ kind: "box" }]), "bad_ref", "no line to box in this step");
  assert.equal(reasonOf([tri], [{ kind: "underline", target: { step: 3 } }], "y"), "bad_ref", "a step not yet reached");
  assert.equal(reasonOf([tri], [{ kind: "underline", target: { step: 1, text: "zzz" } }], "y"), "bad_ref");
  assert.equal(reasonOf([tri], [{ kind: "underline", target: { step: 1, text: "1" } }], "y"), undefined);
});

test("second_figure: a different figure, or a different triangle or number line", () => {
  assert.equal(reasonOf([tri], [{ kind: "circle", radius: 2 }]), "second_figure");
  assert.equal(reasonOf([tri], [{ kind: "triangle", vertices: ["P", "Q", "R"] }]), "second_figure");
  assert.equal(reasonOf([{ kind: "numberline", from: 0, to: 4 }], [{ kind: "numberline", from: 0, to: 5 }]), "second_figure");
  assert.equal(reasonOf([], [{ kind: "axes", x: [0, 1] }, { kind: "forces", forces: [{ name: "W", dir: "down" }] }]), "second_figure");
});

test("too_complex: past 3 plots, 6 forces or 8 number-line points", () => {
  const plot = { kind: "plot", fn: "x" };
  assert.equal(reasonOf([plot, plot, plot], [plot]), "too_complex");
  const force = (name: string) => ({ name, dir: "up" });
  assert.equal(reasonOf([], [{ kind: "forces", forces: ["A", "B", "C", "D", "E", "F", "G"].map(force) }]), "too_complex");
  const points = Array.from({ length: 9 }, (_, i) => ({ value: i }));
  assert.equal(reasonOf([], [{ kind: "numberline", from: 0, to: 10, points }]), "too_complex");
});

test("a degraded step keeps the figure as it was: its names do not count later", () => {
  const b = check({
    v: 1,
    steps: [
      { say: "A bad triangle.", draw: [{ kind: "triangle", vertices: ["A", "B", "C"], sides: [{ side: "AB", length: 1 }, { side: "BC", length: 1 }, { side: "CA", length: 9 }] }] },
      { say: "So A is not a name yet.", draw: [{ kind: "label", at: "A", text: "a" }] },
      { say: "And a circle is still allowed.", draw: [{ kind: "circle", radius: 1, center: "O" }] },
    ],
  });
  assert.deepEqual(b.steps.map((s) => s.degraded), ["impossible_triangle", "bad_ref", undefined]);
});

test("not a board: null; steps past 8 and steps with nothing to say are dropped", () => {
  for (const raw of [null, undefined, 1, "board", [], {}, { v: 2, steps: [] }, { v: 1 }, { v: 1, steps: {} }, { v: 1, steps: [] }, { v: 1, steps: [{ say: "" }] }]) {
    assert.equal(validateBoard(raw), null, JSON.stringify(raw));
    assert.equal(boardFrom(raw), null);
  }
  const many = { v: 1, steps: Array.from({ length: 12 }, (_, i) => ({ say: `Step ${i + 1}.` })) };
  assert.equal(check(many).steps.length, 8);
  const gaps = check({ v: 1, steps: [{ say: "One." }, { write: "no say" }, 7, { say: "Two." }] });
  assert.deepEqual(gaps.steps.map((s) => s.say), ["One.", "Two."]);
});

// -- The model's text is never code ---------------------------------------------

const HOSTILE: string[] = [
  "constructor", "__proto__", "prototype", "toString", "valueOf", "hasOwnProperty",
  "alert(1)", "x;1", "constructor.constructor('alert(1)')()", "this", "globalThis",
  "(".repeat(200) + "x" + ")".repeat(200), "x".repeat(10000), "a/b/".repeat(2500),
  "^".repeat(300), "sqrt(".repeat(200), "\u221a".repeat(500), "${1}", "`x`", "<script>",
];

test("hostile strings in every field and every entry point come back null or plain", () => {
  const before = Object.getOwnPropertyNames(Object.prototype).sort();
  for (const s of HOSTILE) {
    assert.equal(parseExpr(s), null, `parseExpr ${s.slice(0, 30)}`);
    assert.equal(niceTicks(Number(s), 5).length, 0);
    const t = solveTriangle({ kind: "triangle", vertices: [s, "B", "C"], sides: [{ side: s, length: 3 }] });
    assert.ok(t === "underdetermined" || t === "impossible");
    const raw = {
      v: 1,
      steps: [
        { say: s, write: s, draw: [{ kind: s }] },
        { say: s, write: s, draw: [{ kind: "plot", fn: s, label: s }] },
        { say: s, draw: [{ kind: "triangle", vertices: [s, "B", "C"], sides: [{ side: s, length: 3 }] }] },
        { say: s, draw: [{ kind: "label", at: s, text: s }] },
        { say: s, draw: [{ kind: "forces", body: s, forces: [{ name: s, dir: s }] }] },
        { say: s, write: "x", draw: [{ kind: "underline", target: { text: s } }, { kind: "box", target: { ref: s } }] },
        { say: s, draw: [{ kind: "numberline", from: 0, to: 1, points: [{ value: 0, label: s }] }] },
        { say: s, draw: [{ kind: "circle", radius: 1, center: s, label: s }] },
      ],
    };
    const b = boardFrom(raw);
    assert.ok(b, "a board, even so");
    // Every string drawn is one the model sent, cut or wrapped: nothing came from running it.
    for (const st of b.steps) for (const p of st.pieces) for (const k of p.strokes) {
      if (k.t === "text") assert.equal(typeof k.text, "string");
    }
  }
  // JSON's own "__proto__" key is an ordinary field, read only as its own property.
  const proto = JSON.parse('{"v": 1, "__proto__": {"steps": [{"say": "inherited"}]}}');
  assert.equal(validateBoard(proto), null);
  const step = JSON.parse('{"v": 1, "steps": [{"say": "s", "__proto__": {"draw": [{"kind": "circle", "radius": 1}]}}]}');
  assert.deepEqual(check(step).steps[0].draw, []);
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).sort(), before, "Object.prototype untouched");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("nothing in the engine evaluates text, builds a RegExp from it or indexes by it", () => {
  const files = ["types", "validate", "layout", "expr", "mathtext", "triangle", "ticks", "place", "index"];
  for (const f of files) {
    const src = readFileSync(new URL(`../lib/whiteboard/${f}.ts`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /\beval\s*\(/, `${f}: eval`);
    assert.doesNotMatch(src, /new\s+Function\b/, `${f}: new Function`);
    assert.doesNotMatch(src, /new\s+RegExp\b/, `${f}: new RegExp`);
    assert.doesNotMatch(src, /[^\x00-\x7f]/, `${f}: ASCII source, drawn characters as escapes`);
  }
});

test("a hostile expression that does parse is only arithmetic", () => {
  const e = parseExpr("e^x^x^x");
  assert.ok(e);
  assert.ok(sampleExpr(e, -2, 2, 400).length >= 1);
  assert.equal(typeof evalExpr(e, 1), "number");
  const b = layoutBoard({ steps: [{ say: "s", draw: [{ kind: "plot", fn: "e^x^x^x" }] }] });
  assert.ok(b.steps[0].pieces.length >= 1);
});
