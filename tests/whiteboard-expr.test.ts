/**
 * The whiteboard's arithmetic, none of which a type check can see: the safe
 * function grammar a `plot` is written in, how a curve is sampled and cut at
 * its asymptotes, the triangle the model names solved from what it gave, and
 * the tidy ticks an axis is numbered with.
 *
 * A plotted tan(x) that is joined across pi/2 draws a vertical line the
 * student reads as part of the graph; a 1-2-10 triangle drawn anyway teaches
 * a shape that cannot exist. Those are the two lines mutated by hand when
 * this file was written, and the tests that caught them are marked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { evalExpr, niceTicks, parseExpr, sampleExpr, solveTriangle } from "../lib/whiteboard";
import type { Expr, TriangleIn } from "../lib/whiteboard";

const parse = (src: string): Expr => {
  const e = parseExpr(src);
  assert.ok(e, `parses: ${src}`);
  return e;
};
const at = (src: string, x: number) => evalExpr(parse(src), x);
const close = (a: number, b: number, tol = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

// -- Grammar -------------------------------------------------------------------

test("precedence: * and / before + and -, ^ before both, ^ right to left", () => {
  close(at("1 + 2 * 3", 0), 7);
  close(at("8 / 4 / 2", 0), 1);
  close(at("10 - 4 - 3", 0), 3);
  close(at("2 ^ 3 ^ 2", 0), 512);
  close(at("2 * 3 ^ 2", 0), 18);
  close(at("(1 + 2) * 3", 0), 9);
});

test("a minus before a power negates the power: -x^2 is -(x^2)", () => {
  close(at("-x^2", 3), -9);
  close(at("-x^2", -3), -9);
  close(at("2^-1", 0), 0.5);
  close(at("--x", 4), 4);
});

test("implicit multiplication: 3x, 2(x + 1), x sin(x), 2pi, (x)(x)", () => {
  close(at("3x", 2), 6);
  close(at("2(x + 1)", 2), 6);
  close(at("x sin(x)", 1), Math.sin(1));
  close(at("2pi", 0), 2 * Math.PI);
  close(at("(x + 1)(x - 1)", 3), 8);
  close(at("3x^2", 2), 12);
});

test("every call and constant, against Math", () => {
  close(at("sin(x)", 0.7), Math.sin(0.7));
  close(at("cos(x)", 0.7), Math.cos(0.7));
  close(at("tan(x)", 0.7), Math.tan(0.7));
  close(at("sqrt(x)", 9), 3);
  close(at("abs(x)", -2.5), 2.5);
  close(at("log(x)", 1000), 3);
  close(at("exp(x)", 1), Math.E);
  close(at("e", 0), Math.E);
  close(at("pi", 0), Math.PI);
  close(at("SIN(X)", 0.3), Math.sin(0.3));
  close(at(".5x + 1e1", 2), 11);
});

test("evalExpr agrees with Math at 20 values of x", () => {
  const src = "x^3 - 2x^2 + sqrt(abs(x)) - 3sin(2x)/(1 + x^2) + exp(-x/4) + log(x^2 + 1)";
  const e = parse(src);
  for (let i = 0; i < 20; i++) {
    const x = -4.75 + i * 0.5;
    const want = x ** 3 - 2 * x ** 2 + Math.sqrt(Math.abs(x)) - (3 * Math.sin(2 * x)) / (1 + x ** 2) +
      Math.exp(-x / 4) + Math.log10(x ** 2 + 1);
    close(evalExpr(e, x), want, 1e-12);
  }
});

test("outside the grammar is null, never thrown and never run", () => {
  const bad = [
    "", " ", "constructor", "__proto__", "toString", "alert(1)", "x;1", "x = 1", "y", "xx2",
    "sin x", "sin()", "(x", "x)", "2 3", "1..2", "x +", "* x", "x ** 2", "Math.sin(x)",
    "constructor.constructor('alert(1)')()", "this", "x[0]", "x,1", "`x`", "x\u00b2", "\u221ax",
    "a", "ln(x)", "sec(x)", "e e e e e e (",
  ];
  for (const s of bad) assert.equal(parseExpr(s), null, JSON.stringify(s));
  assert.equal(parseExpr(undefined as unknown as string), null);
  assert.equal(parseExpr(12 as unknown as string), null);
});

test("caps: 120 characters, 200 nodes, 200 nested parens", () => {
  assert.ok(parseExpr("x+".repeat(59) + "x"), "119 characters parse");
  assert.equal(parseExpr("x+".repeat(60) + "x"), null, "121 characters do not");
  assert.equal(parseExpr("(".repeat(200) + "x" + ")".repeat(200)), null);
  assert.equal(parseExpr("x".repeat(10000)), null);
  // 1+1+...: under 120 characters but over 200 nodes is impossible, so nest calls instead.
  const deep = "sin(".repeat(30) + "x" + ")".repeat(30);
  assert.equal(parseExpr(deep), null, "past the length cap");
  assert.ok(parseExpr("sin(".repeat(14) + "x" + ")".repeat(14)));
});

// -- Sampling ------------------------------------------------------------------

test("tan(x) on [-pi, pi] is 3 runs, never joined across pi/2 [mutant: the asymptote cut]", () => {
  const runs = sampleExpr(parse("tan(x)"), -Math.PI, Math.PI, 400, [-6, 6]);
  assert.equal(runs.length, 3);
  for (const r of runs) {
    for (let i = 1; i < r.length; i++) {
      const mid = (r[i - 1][0] + r[i][0]) / 2;
      assert.ok(Math.abs(Math.cos(mid)) > 1e-6, "no segment spans an asymptote");
      assert.ok(Math.sign(r[i][1] - r[i - 1][1]) >= 0, "tan only rises inside a run");
    }
  }
  // With the view chosen automatically too.
  assert.equal(sampleExpr(parse("tan(x)"), -Math.PI, Math.PI, 400).length, 3);
});

test("sampled coarsely, a jump across the view between two in-view neighbours is still cut [mutant: the asymptote cut]", () => {
  // At 20 samples the points either side of pi/2 are about 3.9 and -12.1:
  // neither is past the view by its own span, so only the jump can cut them.
  const runs = sampleExpr(parse("tan(x)"), -Math.PI, Math.PI, 20, [-5, 5]);
  for (const r of runs) {
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1][1], r[i][1]];
      assert.ok(!(a * b < 0 && Math.abs(b - a) > 10), `joined ${a} to ${b}`);
    }
  }
  assert.equal(runs.length, 3);
  const rec = sampleExpr(parse("1/(x - 1)"), -3, 3, 20, [-4, 4]);
  assert.equal(rec.length, 2);
  assert.ok(rec[0].every(([x]) => x < 1) && rec[1].every(([x]) => x > 1));
});

test("1/(x - 1) is two runs, one each side of 1 [mutant: the asymptote cut]", () => {
  const runs = sampleExpr(parse("1/(x - 1)"), -3, 3, 400);
  assert.equal(runs.length, 2);
  assert.ok(runs[0].every(([x]) => x < 1));
  assert.ok(runs[1].every(([x]) => x > 1));
});

test("sqrt(x) on [-2, 2] starts at 0, found by bisection", () => {
  const runs = sampleExpr(parse("sqrt(x)"), -2, 2, 400);
  assert.equal(runs.length, 1);
  const [x0, y0] = runs[0][0];
  assert.ok(Math.abs(x0) < 1e-9 && Math.abs(y0) < 1e-4, `starts at (${x0}, ${y0})`);
  assert.ok(runs[0].every(([x]) => x >= 0));
});

test("log(x) drops every x <= 0", () => {
  const runs = sampleExpr(parse("log(x)"), -2, 4, 400);
  assert.ok(runs.length >= 1);
  for (const r of runs) for (const [x, y] of r) assert.ok(x > 0 && Number.isFinite(y));
});

test("a constant and a plain line are one run; a function with no value anywhere is none", () => {
  assert.equal(sampleExpr(parse("3"), -1, 1, 50).length, 1);
  assert.equal(sampleExpr(parse("2x + 1"), -5, 5, 400).length, 1);
  assert.equal(sampleExpr(parse("sqrt(-1 - x^2)"), -5, 5, 400).length, 0);
  assert.equal(sampleExpr(parse("x"), 1, 1, 400).length, 0);
});

// -- Triangle ------------------------------------------------------------------

const tri = (sides: [string, number][], angles: [string, number][] = []): TriangleIn => ({
  kind: "triangle",
  vertices: ["A", "B", "C"],
  sides: sides.map(([side, length]) => ({ side, length })),
  angles: angles.map(([at, deg]) => ({ at, deg })),
});

const solved = (t: TriangleIn) => {
  const s = solveTriangle(t);
  assert.ok(typeof s === "object", `solves: ${JSON.stringify(t)}`);
  return s;
};

// Side i is opposite vertex i: a = BC, b = CA, c = AB.

test("SSS: 3-4-5 has its right angle at the vertex opposite the 5", () => {
  const s = solved(tri([["AB", 3], ["BC", 4], ["CA", 5]]));
  close(s.deg[1], 90, 1e-9);
  close(s.deg[0] + s.deg[1] + s.deg[2], 180, 1e-9);
  const t = solved(tri([["AB", 4], ["BC", 3], ["CA", 5]]));
  close(t.deg[1], 90, 1e-9);
  const u = solved(tri([["AB", 5], ["BC", 3], ["CA", 4]]));
  close(u.deg[2], 90, 1e-9);
});

test("SSS 1-2-10 is impossible, and so is a degenerate 1-2-3 [mutant: the triangle inequality]", () => {
  assert.equal(solveTriangle(tri([["AB", 1], ["BC", 2], ["CA", 10]])), "impossible");
  assert.equal(solveTriangle(tri([["AB", 1], ["BC", 2], ["CA", 3]])), "impossible");
  assert.equal(solveTriangle(tri([["AB", 10], ["BC", 2], ["CA", 1]])), "impossible");
});

test("SAS: 7 and 9 with 40 degrees between them gives 5.79 opposite", () => {
  const s = solved({ kind: "triangle", vertices: ["P", "Q", "R"], sides: [{ side: "PQ", length: 9 }, { side: "PR", length: 7 }], angles: [{ at: "P", deg: 40 }] });
  assert.ok(Math.abs(s.s[0] - 5.79) <= 0.01, `QR = ${s.s[0]}`);
  close(s.deg[0], 40, 1e-9);
});

test("ASA and AAS: two angles and a side", () => {
  const asa = solved(tri([["AB", 10]], [["A", 30], ["B", 60]]));
  close(asa.deg[2], 90, 1e-9);
  close(asa.s[0], 5, 1e-9);
  const aas = solved(tri([["BC", 5]], [["A", 30], ["B", 60]]));
  close(aas.s[2], 10, 1e-9);
});

test("a right angle and two sides (RHS)", () => {
  const s = solved(tri([["CA", 5], ["AB", 3]], [["B", 90]]));
  close(s.s[0], 4, 1e-9);
});

test("SSA takes the acute solution, and has none when the side cannot reach", () => {
  const s = solved(tri([["BC", 8], ["CA", 10]], [["A", 30]]));
  assert.ok(s.deg[1] < 90, `B = ${s.deg[1]}`);
  close(Math.sin(s.deg[1] * Math.PI / 180), 10 * Math.sin(Math.PI / 6) / 8, 1e-9);
  assert.equal(solveTriangle(tri([["BC", 2], ["CA", 10]], [["A", 30]])), "impossible");
});

test("three angles: the shape only, and they must sum to 180", () => {
  const s = solved(tri([], [["A", 50], ["B", 60], ["C", 70]]));
  assert.equal(s.shapeOnly, true);
  assert.equal(solveTriangle(tri([], [["A", 50], ["B", 60], ["C", 80]])), "impossible");
  assert.equal(solveTriangle(tri([], [["A", 100], ["B", 90]])), "impossible");
});

test("given values that disagree by over 1% are impossible; within 1% they stand", () => {
  assert.equal(solveTriangle(tri([["AB", 3], ["BC", 4], ["CA", 5]], [["B", 80]])), "impossible");
  assert.ok(typeof solveTriangle(tri([["AB", 3], ["BC", 4], ["CA", 5]], [["B", 90.5]])) === "object");
  assert.equal(solveTriangle(tri([["AB", 3], ["AB", 4], ["CA", 5]])), "impossible");
});

test("too little is underdetermined, not impossible", () => {
  assert.equal(solveTriangle(tri([["AB", 3]])), "underdetermined");
  assert.equal(solveTriangle(tri([["AB", 3], ["BC", 4]])), "underdetermined");
  assert.equal(solveTriangle(tri([], [["B", 90]])), "underdetermined");
});

// -- Ticks ---------------------------------------------------------------------

test("tidy ticks: 1, 2 or 5 x 10^k, 4 to 8 of them, never 0.30000000000000004", () => {
  const cases: [number, number][] = [[-5, 5], [0, 1], [-4, 4], [-5, 12], [0, 2], [-3.2, 7.9], [0, 1000], [-0.03, 0.07], [1, 1.5]];
  for (const [lo, hi] of cases) {
    const t = niceTicks(lo, hi);
    assert.ok(t.length >= 4 && t.length <= 8, `${lo}..${hi}: ${t.join(" ")}`);
    const step = t[1] - t[0];
    const k = Math.floor(Math.log10(step) + 1e-9);
    const m = Math.round(step / 10 ** k);
    assert.ok([1, 2, 5, 10].includes(m), `step ${step}`);
    for (const v of t) {
      assert.ok(v >= lo - 1e-9 && v <= hi + 1e-9);
      assert.ok(String(v).length <= 8, `untidy ${v}`);
    }
  }
  assert.deepEqual(niceTicks(-5, 5), [-4, -2, 0, 2, 4]);
  assert.deepEqual(niceTicks(5, 5), []);
  assert.deepEqual(niceTicks(NaN, 5), []);
});
