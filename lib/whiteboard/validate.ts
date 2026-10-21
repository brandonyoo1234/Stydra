/**
 * The board the model sends, checked step by step (SPEC section 2). A step
 * with anything wrong in its `draw` loses the whole `draw` and is marked
 * `degraded`: it becomes plain text, and the board goes on.
 *
 * Nothing here evaluates model text, builds a RegExp from it, or looks a
 * model string up on an ordinary object: fields are read by fixed names
 * through `own`, and every name the figure defines lives in a Set.
 */
import { parseExpr } from "./expr";
import { sideIndex, solveTriangle, vertexIndex } from "./triangle";
import { LIMITS, PIECE_KINDS } from "./types";
import type {
  AngleSpec, CheckedBoard, CheckedStep, Direction, ForceIn, IssueReason, NumberPointIn,
  PieceIn, ShadeIn, SideIn, Target, TriangleIn,
} from "./types";

/** A field of `o` by a fixed name, own properties only. */
function own(o: unknown, key: string): unknown {
  if (o === null || typeof o !== "object" || Array.isArray(o)) return undefined;
  return Object.prototype.hasOwnProperty.call(o, key) ? (o as Record<string, unknown>)[key] : undefined;
}

const isObj = (o: unknown): o is object => o !== null && typeof o === "object" && !Array.isArray(o);
const chars = (s: string) => [...s].length;

/** `s` cut to `max` characters at a word boundary. */
export function cutAtWord(s: string, max: number): string {
  const cps = [...s];
  if (cps.length <= max) return s;
  const head = cps.slice(0, max).join("");
  const sp = head.lastIndexOf(" ");
  return (sp > max / 2 ? head.slice(0, sp) : head).trimEnd();
}

class Issue extends Error {
  constructor(public reason: IssueReason) { super(reason); }
}
const fail = (r: IssueReason): never => { throw new Issue(r); };

// -- Field readers: each one fails the step with the reason SPEC names ------------

function num(o: unknown, key: string, required: true): number;
function num(o: unknown, key: string, required: false): number | undefined;
function num(o: unknown, key: string, required: boolean): number | undefined {
  const v = own(o, key);
  if (v === undefined) return required ? fail("missing_field") : undefined;
  return checkNum(v);
}

/** A number the model quoted ("30", " -2.5 ") is that number; anything else stays as sent. */
const NUMERIC = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
function unquote(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  return NUMERIC.test(t) ? Number(t) : v;
}

function checkNum(raw: unknown): number {
  const v = unquote(raw);
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > LIMITS.absValue) return fail("bad_number");
  return v;
}

function str(o: unknown, key: string, required: true, limit: number): string;
function str(o: unknown, key: string, required: false, limit: number): string | undefined;
function str(o: unknown, key: string, required: boolean, limit: number): string | undefined {
  const v = own(o, key);
  if (v === undefined) return required ? fail("missing_field") : undefined;
  if (typeof v !== "string") return fail("missing_field");
  const s = v.trim();
  if (!s) return required ? fail("missing_field") : undefined;
  if (chars(s) > limit) return fail("too_long");
  return s;
}

const label = (o: unknown, key = "label") => str(o, key, false, LIMITS.labelChars);
const name = (o: unknown, key: string) => str(o, key, true, LIMITS.nameChars);

function range(o: unknown, key: string, required: boolean): [number, number] | undefined {
  const v = own(o, key);
  if (v === undefined) return required ? fail("missing_field") : undefined;
  if (!Array.isArray(v) || v.length !== 2) return fail(typeof v === "string" ? "bad_number" : "missing_field");
  const a = checkNum(v[0]);
  const b = checkNum(v[1]);
  if (!(b > a)) return fail("bad_number");
  return [a, b];
}

function bool(o: unknown, key: string): boolean | undefined {
  const v = own(o, key);
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") return fail("missing_field");
  return v;
}

function list(o: unknown, key: string, required: boolean): unknown[] | undefined {
  const v = own(o, key);
  if (v === undefined) return required ? fail("missing_field") : undefined;
  if (!Array.isArray(v)) return fail("missing_field");
  return v;
}

/** A graph point "(2, -1)": the pattern is fixed here, never built from model text. */
const POINT = /^\(\s*(-?\d+(?:\.\d+)?|-?\.\d+)\s*,\s*(-?\d+(?:\.\d+)?|-?\.\d+)\s*\)$/;
const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;

export function graphPoint(ref: string): [number, number] | null {
  const m = POINT.exec(ref);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

export function lineValue(ref: string): number | null {
  if (!NUMBER.test(ref)) return null;
  const v = Number(ref);
  return Number.isFinite(v) ? v : null;
}

const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right", "upslope", "downslope", "normal"];

// -- The figure as it stands -------------------------------------------------------

type FigureKind = "axes" | "triangle" | "numberline" | "forces" | "circle";


type Figure = {
  kind: FigureKind | null;
  /** Names a ref may use: vertices, sides, forces, plot labels, centre, point labels. */
  names: Set<string>;
  x?: [number, number];
  y?: [number, number];
  /** An axes piece has set the ranges (a plot alone only guesses x). */
  axesGiven?: boolean;
  plots: number;
  forces: number;
  points: number;
  line?: [number, number];
  vertices?: [string, string, string];
  sides: SideIn[];
  angles: AngleSpec[];
};

const fresh = (): Figure => ({ kind: null, names: new Set(), plots: 0, forces: 0, points: 0, sides: [], angles: [] });

function copyFigure(f: Figure): Figure {
  return { ...f, names: new Set(f.names), sides: f.sides.slice(), angles: f.angles.slice() };
}

/** Does `ref` name something the figure has? */
function refOk(f: Figure, ref: string): boolean {
  if (f.names.has(ref)) return true;
  if (f.kind === "axes") {
    if (ref === "O") return true;
    const p = graphPoint(ref);
    if (p && f.x) {
      const [x, y] = p;
      const inY = f.y ? y >= f.y[0] && y <= f.y[1] : Math.abs(y) <= LIMITS.absValue;
      return x >= f.x[0] && x <= f.x[1] && inY;
    }
    return false;
  }
  if (f.kind === "numberline" && f.line) {
    const v = lineValue(ref);
    return v !== null && v >= f.line[0] && v <= f.line[1];
  }
  return false;
}

function ref(o: unknown, key: string, f: Figure): string {
  const v = own(o, key);
  if (typeof v !== "string" || !v.trim()) return fail("missing_field");
  const s = v.trim();
  if (chars(s) > LIMITS.labelChars) return fail("too_long");
  if (!refOk(f, s)) return fail("bad_ref");
  return s;
}

type Ctx = {
  /** The steps accepted so far: their written lines, 1-based by position. */
  writes: (string | undefined)[];
  /** This step, 1-based. */
  n: number;
  write: string | undefined;
};

function target(o: unknown, f: Figure, ctx: Ctx): Target | undefined {
  const t = own(o, "target");
  if (t === undefined) {
    if (!ctx.write) fail("bad_ref");
    return undefined;
  }
  if (!isObj(t)) return fail("missing_field");
  if (own(t, "ref") !== undefined) return { ref: ref(t, "ref", f) };
  const stepV = own(t, "step");
  let step: number | undefined;
  if (stepV !== undefined) {
    if (typeof stepV !== "number" || !Number.isInteger(stepV)) fail("bad_number");
    step = stepV as number;
    if (step < 1 || step > ctx.n) fail("bad_ref");
  }
  const line = step === undefined || step === ctx.n ? ctx.write : ctx.writes[step - 1];
  if (!line) fail("bad_ref");
  const text = str(t, "text", false, LIMITS.writeChars);
  if (text !== undefined && !(line as string).includes(text)) fail("bad_ref");
  const out: { step?: number; text?: string } = {};
  if (step !== undefined) out.step = step;
  if (text !== undefined) out.text = text;
  return out;
}

function setKind(f: Figure, kind: FigureKind) {
  if (f.kind && f.kind !== kind) fail("second_figure");
  f.kind = kind;
}

// -- Pieces ------------------------------------------------------------------------

function checkTriangle(p: unknown, f: Figure): TriangleIn {
  const vsRaw = list(p, "vertices", true) as unknown[];
  if (vsRaw.length !== 3 || vsRaw.some((v) => typeof v !== "string" || !v.trim())) fail("missing_field");
  const vs = vsRaw.map((v) => (v as string).trim());
  if (vs.some((v) => chars(v) > LIMITS.nameChars)) fail("too_long");
  if (new Set(vs).size !== 3) fail("missing_field");
  const vertices = vs as [string, string, string];
  const sides: SideIn[] = [];
  for (const s of list(p, "sides", false) ?? []) {
    if (!isObj(s)) fail("missing_field");
    const side = str(s, "side", true, LIMITS.nameChars * 2);
    const length = num(s, "length", false);
    if (length !== undefined && !(length > 0)) fail("bad_number");
    const lab = label(s);
    if (sideIndex(vertices, side) < 0) fail("bad_ref");
    const out: SideIn = { side };
    if (length !== undefined) out.length = length;
    if (lab !== undefined) out.label = lab;
    sides.push(out);
  }
  const angles: AngleSpec[] = [];
  for (const a of list(p, "angles", false) ?? []) {
    if (!isObj(a)) fail("missing_field");
    const at = name(a, "at");
    const deg = num(a, "deg", false);
    if (deg !== undefined && !(deg > 0 && deg < 180)) fail("bad_number");
    const lab = label(a);
    if (vertexIndex(vertices, at) < 0) fail("bad_ref");
    const out: AngleSpec = { at };
    if (deg !== undefined) out.deg = deg;
    if (lab !== undefined) out.label = lab;
    angles.push(out);
  }
  setKind(f, "triangle");
  if (f.vertices) {
    const same = vertices.every((v) => (f.vertices as string[]).includes(v));
    if (!same) fail("second_figure");
  }
  const merged: TriangleIn = {
    kind: "triangle", vertices: f.vertices ?? vertices,
    sides: f.sides.concat(sides), angles: f.angles.concat(angles),
  };
  if (solveTriangle(merged) === "impossible") fail("impossible_triangle");
  if (!f.vertices) {
    f.vertices = vertices;
    for (const v of vertices) f.names.add(v);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) f.names.add(vertices[i] + vertices[j]);
  }
  f.sides = merged.sides ?? [];
  f.angles = merged.angles ?? [];
  const out: TriangleIn = { kind: "triangle", vertices };
  if (sides.length) out.sides = sides;
  if (angles.length) out.angles = angles;
  return out;
}

function checkForces(p: unknown, f: Figure): PieceIn {
  const body = label(p, "body");
  const surfaceV = own(p, "surface");
  let surface: "none" | "floor" | "incline" | undefined;
  if (surfaceV !== undefined) {
    if (surfaceV !== "none" && surfaceV !== "floor" && surfaceV !== "incline") fail("missing_field");
    surface = surfaceV as "none" | "floor" | "incline";
  }
  let incline = num(p, "incline", false);
  // An angle with no surface is a slope: {"incline": 30} alone was a dot with a straight-up normal.
  if (surface === undefined && incline !== undefined && incline > 0) surface = "incline";
  if (surface === "incline") {
    if (incline === undefined) fail("missing_field");
    if (!((incline as number) >= 5 && (incline as number) <= 75)) fail("bad_number");
  } else incline = undefined;
  const raw = list(p, "forces", true) as unknown[];
  if (raw.length === 0) fail("missing_field");
  const forces: ForceIn[] = [];
  const seen = new Set<string>();
  for (const fo of raw) {
    if (!isObj(fo)) fail("missing_field");
    const nm = name(fo, "name");
    const dirV = unquote(own(fo, "dir"));
    let dir: Direction | number;
    if (typeof dirV === "string") {
      const d = DIRECTIONS.find((w) => w === dirV);
      if (!d) return fail("missing_field");
      dir = d;
    } else if (dirV === undefined) {
      return fail("missing_field");
    } else {
      dir = checkNum(dirV);
    }
    const size = num(fo, "size", false);
    if (size !== undefined && !(size > 0)) fail("bad_number");
    const lab = label(fo);
    if (seen.has(nm) || f.names.has(nm)) fail("missing_field");
    seen.add(nm);
    const out: ForceIn = { name: nm, dir };
    if (size !== undefined) out.size = size;
    if (lab !== undefined) out.label = lab;
    forces.push(out);
  }
  // Sizes are relative; past 10 they are newtons, so the largest becomes 5 and the rest keep their ratio.
  const biggest = Math.max(0, ...forces.map((fo) => fo.size ?? 0));
  if (biggest > 10) {
    for (const fo of forces) if (fo.size !== undefined) fo.size = Math.max(0.1, Math.round((fo.size * 5 * 100) / biggest) / 100);
  }
  if (forces.some((fo) => fo.size !== undefined && fo.size < 0.1)) fail("bad_number");
  setKind(f, "forces");
  if (f.forces + forces.length > LIMITS.forces) fail("too_complex");
  f.forces += forces.length;
  for (const fo of forces) f.names.add(fo.name);
  const out: PieceIn = { kind: "forces", forces };
  if (body !== undefined) out.body = body;
  if (surface !== undefined) out.surface = surface;
  if (incline !== undefined) out.incline = incline;
  return out;
}

function checkNumberLine(p: unknown, f: Figure): PieceIn {
  const from = num(p, "from", true);
  const to = num(p, "to", true);
  if (!(to > from)) fail("bad_number");
  const step = num(p, "step", false);
  if (step !== undefined && (!(step > 0) || (to - from) / step > 60)) fail("bad_number");
  const points: NumberPointIn[] = [];
  for (const pt of list(p, "points", false) ?? []) {
    if (!isObj(pt)) fail("missing_field");
    const value = num(pt, "value", true);
    if (value < from || value > to) fail("bad_number");
    const lab = str(pt, "label", false, LIMITS.nameChars);
    const open = bool(pt, "open");
    const out: NumberPointIn = { value };
    if (lab !== undefined) out.label = lab;
    if (open !== undefined) out.open = open;
    points.push(out);
  }
  let shade: ShadeIn | undefined;
  const sh = own(p, "shade");
  if (sh !== undefined) {
    if (!isObj(sh)) fail("missing_field");
    const a = num(sh, "from", false);
    const b = num(sh, "to", false);
    if (a === undefined && b === undefined) fail("missing_field");
    if ((a !== undefined && (a < from || a > to)) || (b !== undefined && (b < from || b > to))) fail("bad_number");
    if (a !== undefined && b !== undefined && !(b > a)) fail("bad_number");
    const fo = bool(sh, "fromOpen");
    const tot = bool(sh, "toOpen");
    shade = {};
    if (a !== undefined) shade.from = a;
    if (b !== undefined) shade.to = b;
    if (fo !== undefined) shade.fromOpen = fo;
    if (tot !== undefined) shade.toOpen = tot;
  }
  setKind(f, "numberline");
  if (f.line && (f.line[0] !== from || f.line[1] !== to)) fail("second_figure");
  if (f.points + points.length > LIMITS.numberLinePoints) fail("too_complex");
  f.points += points.length;
  f.line = [from, to];
  for (const pt of points) if (pt.label) f.names.add(pt.label);
  const out: PieceIn = { kind: "numberline", from, to };
  if (step !== undefined) out.step = step;
  if (points.length) out.points = points;
  if (shade) out.shade = shade;
  return out;
}

function checkPiece(p: unknown, f: Figure, ctx: Ctx): PieceIn {
  if (!isObj(p)) return fail("unknown_piece");
  const kindV = own(p, "kind");
  const kind = PIECE_KINDS.find((k) => k === kindV);
  if (!kind) return fail("unknown_piece");
  switch (kind) {
    case "axes": {
      const x = range(p, "x", true) as [number, number];
      const y = range(p, "y", false);
      const xLabel = label(p, "xLabel");
      const yLabel = label(p, "yLabel");
      const grid = bool(p, "grid");
      setKind(f, "axes");
      if (!f.axesGiven) {
        f.x = x;
        if (y) f.y = y;
        f.axesGiven = true;
      }
      const out: PieceIn = { kind: "axes", x };
      if (y) out.y = y;
      if (xLabel !== undefined) out.xLabel = xLabel;
      if (yLabel !== undefined) out.yLabel = yLabel;
      if (grid !== undefined) out.grid = grid;
      return out;
    }
    case "plot": {
      const fnV = own(p, "fn");
      if (fnV === undefined) return fail("missing_field");
      if (typeof fnV !== "string") return fail("missing_field");
      const fn = fnV.trim();
      if (!fn || parseExpr(fn) === null) return fail("bad_expression");
      const x = range(p, "x", false);
      const lab = label(p);
      const marks: number[] = [];
      for (const m of list(p, "mark", false) ?? []) marks.push(checkNum(m));
      if (marks.length > LIMITS.numberLinePoints) fail("too_complex");
      setKind(f, "axes");
      if (f.plots + 1 > LIMITS.plotsPerBoard) fail("too_complex");
      f.plots++;
      if (!f.x) f.x = x ?? [-5, 5];
      if (lab) f.names.add(lab);
      const out: PieceIn = { kind: "plot", fn };
      if (x) out.x = x;
      if (lab !== undefined) out.label = lab;
      if (marks.length) out.mark = marks;
      return out;
    }
    case "triangle": return checkTriangle(p, f);
    case "numberline": return checkNumberLine(p, f);
    case "forces": return checkForces(p, f);
    case "circle": {
      const radius = num(p, "radius", true);
      if (!(radius > 0)) fail("bad_number");
      const center = str(p, "center", false, LIMITS.nameChars);
      const lab = label(p);
      const showV = own(p, "show");
      if (showV !== undefined && showV !== "radius" && showV !== "diameter") fail("missing_field");
      setKind(f, "circle");
      if (center) f.names.add(center);
      const out: PieceIn = { kind: "circle", radius };
      if (center !== undefined) out.center = center;
      if (lab !== undefined) out.label = lab;
      if (showV !== undefined) out.show = showV as "radius" | "diameter";
      return out;
    }
    case "angle": {
      const at = name(p, "at");
      const lab = label(p);
      if (f.kind !== "triangle" || !f.vertices || vertexIndex(f.vertices, at) < 0) fail("bad_ref");
      const out: PieceIn = { kind: "angle", at };
      if (lab !== undefined) out.label = lab;
      return out;
    }
    case "line": case "arrow": {
      const fromV = own(p, "from");
      const toV = own(p, "to");
      if (typeof fromV !== "string" || typeof toV !== "string") return fail("missing_field");
      const dashed = kind === "line" ? bool(p, "dashed") : undefined;
      const lab = label(p);
      const from = ref(p, "from", f);
      const to = ref(p, "to", f);
      if (kind === "arrow") {
        const out: PieceIn = { kind: "arrow", from, to };
        if (lab !== undefined) out.label = lab;
        return out;
      }
      const out: PieceIn = { kind: "line", from, to };
      if (dashed !== undefined) out.dashed = dashed;
      if (lab !== undefined) out.label = lab;
      return out;
    }
    case "label": {
      const text = str(p, "text", true, LIMITS.labelChars);
      if (own(p, "at") === undefined) return fail("missing_field");
      const at = ref(p, "at", f);
      return { kind: "label", at, text };
    }
    case "highlight": case "underline": case "box": {
      const t = target(p, f, ctx);
      return t === undefined ? { kind } : { kind, target: t };
    }
  }
  return fail("unknown_piece");
}

/**
 * The model's board, checked. Null only when it is not `{ v: 1, steps }` with
 * at least one step that says something; then the reply shows as it does today.
 */
export function validateBoard(raw: unknown): CheckedBoard | null {
  try {
    if (own(raw, "v") !== 1) return null;
    const stepsV = own(raw, "steps");
    if (!Array.isArray(stepsV)) return null;
    const steps: CheckedStep[] = [];
    const writes: (string | undefined)[] = [];
    let fig = fresh();
    let total = 0;
    for (const s of stepsV.slice(0, LIMITS.steps)) {
      const sayV = own(s, "say");
      if (typeof sayV !== "string" || !sayV.trim()) continue;
      const say = cutAtWord(sayV.trim(), LIMITS.sayChars);
      const writeV = own(s, "write");
      const write = typeof writeV === "string" && writeV.trim()
        ? cutAtWord(writeV.trim(), LIMITS.writeChars) : undefined;
      const step: CheckedStep = { say, draw: [] };
      if (write !== undefined) step.write = write;
      const ctx: Ctx = { writes, n: steps.length + 1, write };
      const drawV = own(s, "draw");
      if (drawV !== undefined) {
        try {
          if (!Array.isArray(drawV)) fail("missing_field");
          const pieces = drawV as unknown[];
          if (pieces.length > LIMITS.piecesPerStep || total + pieces.length > LIMITS.piecesTotal) fail("too_many_pieces");
          const next = copyFigure(fig);
          const draw = pieces.map((p) => checkPiece(p, next, ctx));
          fig = next;
          total += draw.length;
          step.draw = draw;
        } catch (e) {
          step.draw = [];
          step.degraded = e instanceof Issue ? e.reason : "missing_field";
        }
      }
      steps.push(step);
      writes.push(write);
    }
    return steps.length ? { steps } : null;
  } catch {
    return null;
  }
}
