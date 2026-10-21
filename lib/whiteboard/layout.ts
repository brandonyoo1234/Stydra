/**
 * Layout (SPEC section 4): a checked board in, every coordinate out. Pure and
 * deterministic; it never throws (a step that fails is drawn as plain text).
 *
 * Two layers. The figure (axes and plots, a triangle, a number line, a force
 * diagram or a circle) is computed to scale from the names and values the
 * model sent; no coordinate comes from the model. The whole board's figure
 * pieces are read first, so the frame (the y range from every plot, the
 * largest force) is fixed before step 1 draws and never moves while the
 * board plays. The written lines sit below it, one row per line, and scroll
 * up by `shift` as the board fills.
 *
 * Every figure stroke is drawn before any label is placed, so a label from
 * step 1 also keeps clear of a curve that only arrives in step 3.
 */
import { autoRange, evalExpr, parseExpr, sampleExpr } from "./expr";
import type { Expr } from "./expr";
import { joinWords, parseMath, setMath, setPlain, typeset, words } from "./mathtext";
import type { SetBox } from "./mathtext";
import { Obstacles, placeBox } from "./place";
import type { Box } from "./place";
import { niceStep, niceTicks, ticksAt } from "./ticks";
import { sideIndex, solveTriangle, standInTriangle, trianglePoints, vertexIndex } from "./triangle";
import type { SolvedTriangle } from "./triangle";
import { graphPoint, lineValue } from "./validate";
import { BOARD, LIMITS, STROKE, textWidth } from "./types";
import type {
  AngleSpec, AxesIn, CheckedBoard, CheckedStep, CircleIn, Direction, ForceIn, ForcesIn, Ink,
  LaidBoard, LaidPiece, LaidStep, NumberLineIn, PathStroke, PieceIn, PieceKind, PlotIn, Rect,
  SideIn, Stroke, Target, TextStroke, Weight,
} from "./types";

export type Pt = [number, number];

export const MINUS = "\u2212";
const DEGREE = "\u00b0";

export const r2 = (v: number) => Math.round(v * 100) / 100;

/** A number as the board writes it: at most 2 decimals, a real minus sign. */
export function fmt(v: number): string {
  const r = Math.round(v * 100) / 100;
  const s = String(Math.abs(r));
  return r < 0 ? MINUS + s : s;
}

// -- Paths ---------------------------------------------------------------------

/** Builds a path from M, L, Q and C, keeping a polyline of it for length and clearance. */
export class PathB {
  private d: string[] = [];
  /** Polylines, one per M. */
  lines: Pt[][] = [];
  private cur: Pt = [0, 0];

  move(p: Pt): this {
    this.d.push(`M ${r2(p[0])} ${r2(p[1])}`);
    this.lines.push([p]);
    this.cur = p;
    return this;
  }

  line(p: Pt): this {
    this.d.push(`L ${r2(p[0])} ${r2(p[1])}`);
    this.lines[this.lines.length - 1].push(p);
    this.cur = p;
    return this;
  }

  quad(c: Pt, p: Pt): this {
    this.d.push(`Q ${r2(c[0])} ${r2(c[1])} ${r2(p[0])} ${r2(p[1])}`);
    const a = this.cur;
    const pl = this.lines[this.lines.length - 1];
    for (let i = 1; i <= 6; i++) {
      const t = i / 6;
      const u = 1 - t;
      pl.push([u * u * a[0] + 2 * u * t * c[0] + t * t * p[0], u * u * a[1] + 2 * u * t * c[1] + t * t * p[1]]);
    }
    this.cur = p;
    return this;
  }

  cubic(c1: Pt, c2: Pt, p: Pt): this {
    this.d.push(`C ${r2(c1[0])} ${r2(c1[1])} ${r2(c2[0])} ${r2(c2[1])} ${r2(p[0])} ${r2(p[1])}`);
    const a = this.cur;
    const pl = this.lines[this.lines.length - 1];
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const u = 1 - t;
      pl.push([
        u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p[0],
        u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p[1],
      ]);
    }
    this.cur = p;
    return this;
  }

  close(): this {
    this.d.push("Z");
    const pl = this.lines[this.lines.length - 1];
    if (pl.length) pl.push(pl[0]);
    return this;
  }

  /**
   * An elliptical arc from angle a0 through `sweep` radians (screen angles,
   * y down), as cubics split at every quarter so each one's control points
   * stay inside the ellipse's own box.
   */
  arc(c: Pt, rx: number, ry: number, a0: number, sweep: number, moveFirst = true, rot = 0): this {
    // An ellipse turned by `rot` is the same cubics turned: a rotation keeps a Bezier a Bezier.
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const turn = (dx: number, dy: number): Pt => [c[0] + dx * cr - dy * sr, c[1] + dx * sr + dy * cr];
    const at = (a: number): Pt => turn(rx * Math.cos(a), ry * Math.sin(a));
    const cuts: number[] = [a0];
    const end = a0 + sweep;
    const q = Math.PI / 2;
    if (sweep > 0) {
      for (let k = Math.floor(a0 / q) + 1; k * q < end - 1e-9; k++) cuts.push(k * q);
    } else {
      for (let k = Math.ceil(a0 / q) - 1; k * q > end + 1e-9; k--) cuts.push(k * q);
    }
    cuts.push(end);
    if (moveFirst) this.move(at(a0));
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1];
      const b = cuts[i];
      const k = (4 / 3) * Math.tan((b - a) / 4);
      const p3 = at(b);
      const c1 = turn(rx * Math.cos(a) - k * rx * Math.sin(a), ry * Math.sin(a) + k * ry * Math.cos(a));
      const c2 = turn(rx * Math.cos(b) + k * rx * Math.sin(b), ry * Math.sin(b) - k * ry * Math.cos(b));
      this.cubic(c1, c2, p3);
    }
    return this;
  }

  get len(): number {
    let n = 0;
    for (const pl of this.lines) for (let i = 1; i < pl.length; i++) n += Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]);
    return r2(n);
  }

  stroke(ink: Ink, weight: Weight, extra: { dashed?: boolean; fill?: "none" | "tint" } = {}): PathStroke {
    const s: PathStroke = { t: "path", d: this.d.join(" "), ink, weight, len: this.len };
    if (extra.dashed) s.dashed = true;
    if (extra.fill) s.fill = extra.fill;
    return s;
  }
}

export function seg(a: Pt, b: Pt): PathB {
  return new PathB().move(a).line(b);
}

export function textAt(x: number, y: number, size: number, text: string, ink: Ink, anchor: TextStroke["anchor"]): TextStroke {
  return { t: "text", x: r2(x), y: r2(y), size, text, ink, anchor, w: textWidth(text, size) };
}

/** The box a text stroke covers. */
export function textBox(s: TextStroke): Box {
  const x0 = s.anchor === "start" ? s.x : s.anchor === "middle" ? s.x - s.w / 2 : s.x - s.w;
  return { x0, y0: s.y - s.size * 0.8, x1: x0 + s.w, y1: s.y + s.size * 0.25 };
}

/** A box the size of a ring round `b`, inside `R`: what a highlight draws. */
export function ellipseRound(b: Box, R: Box, padX = 10, padY = 7): PathB | null {
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const lim = STROKE.normal;
  const rx = Math.min((b.x1 - b.x0) / 2 + padX, cx - R.x0 - lim, R.x1 - cx - lim);
  const ry = Math.min((b.y1 - b.y0) / 2 + padY, cy - R.y0 - lim, R.y1 - cy - lim);
  if (!(rx > 2 && ry > 2)) return null;
  // A loose loop that overshoots its start by a tenth, the way a pen circles.
  return new PathB().arc([cx, cy], rx, ry, -2.2, Math.PI * 2 * 1.1);
}

/**
 * A ring along the segment a-b (a triangle's side): an ellipse turned to the
 * side, centred on its middle, half as long as the side and a tenth, 11 across
 * at most. It narrows (to 6) and then shortens (to the side itself) until it
 * crosses none of `avoid` (the figure's labels), and stays inside `R`. Null
 * when even the smallest ring leaves `R`.
 */
export function ringAlong(a: Pt, b: Pt, R: Box, avoid: Box[]): PathB | null {
  const c: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const half = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
  if (half < 4) return null;
  const rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const lim = STROKE.normal;
  const sample = (rx: number, ry: number): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i < 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const x = rx * Math.cos(t);
      const y = ry * Math.sin(t);
      out.push([c[0] + x * Math.cos(rot) - y * Math.sin(rot), c[1] + x * Math.sin(rot) + y * Math.cos(rot)]);
    }
    return out;
  };
  const inR = (ps: Pt[]) => ps.every((p) => p[0] >= R.x0 + lim && p[0] <= R.x1 - lim && p[1] >= R.y0 + lim && p[1] <= R.y1 - lim);
  const hits = (ps: Pt[], o: Box) => {
    const g = { x0: o.x0 - 1, y0: o.y0 - 1, x1: o.x1 + 1, y1: o.y1 + 1 };
    const inBox = (p: Pt) => p[0] >= g.x0 && p[0] <= g.x1 && p[1] >= g.y0 && p[1] <= g.y1;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      const q = ps[(i + 1) % ps.length];
      for (let k = 0; k < 4; k++) if (inBox([p[0] + ((q[0] - p[0]) * k) / 4, p[1] + ((q[1] - p[1]) * k) / 4])) return true;
    }
    // The box wholly inside the ring.
    const dx = (g.x0 + g.x1) / 2 - c[0];
    const dy = (g.y0 + g.y1) / 2 - c[1];
    const u = dx * Math.cos(rot) + dy * Math.sin(rot);
    const v = -dx * Math.sin(rot) + dy * Math.cos(rot);
    const rx = Math.hypot(ps[0][0] - c[0], ps[0][1] - c[1]);
    const ry = Math.hypot(ps[12][0] - c[0], ps[12][1] - c[1]);
    return (u / rx) ** 2 + (v / ry) ** 2 < 1;
  };
  const tries: [number, number][] = [];
  for (let ry = 11; ry >= 6; ry--) tries.push([half * 1.1, ry]);
  for (const f of [1.07, 1.04, 1.0]) tries.push([half * f, 6]);
  const ring = ([rx, ry]: [number, number]) => new PathB().arc(c, rx, ry, -2.2, Math.PI * 2 * 1.1, true, rot);
  let smallest: [number, number] | null = null;
  for (const t of tries) {
    const ps = sample(t[0], t[1]);
    if (!inR(ps)) continue;
    smallest = t;
    if (!avoid.some((o) => hits(ps, o))) return ring(t);
  }
  // Nothing clears every label: the smallest ring that fits still marks the side.
  return smallest ? ring(smallest) : null;
}

export function rectRound(b: Box, R: Box, pad = 5): PathB | null {
  const lim = STROKE.bold;
  const x0 = Math.max(b.x0 - pad, R.x0 + lim);
  const y0 = Math.max(b.y0 - pad, R.y0 + lim);
  const x1 = Math.min(b.x1 + pad, R.x1 - lim);
  const y1 = Math.min(b.y1 + pad, R.y1 - lim);
  if (!(x1 > x0 && y1 > y0)) return null;
  return new PathB().move([x0, y0]).line([x1, y0]).line([x1, y1]).line([x0, y1]).close();
}

export function underlineBelow(b: Box, R: Box, y: number): PathB | null {
  const lim = STROKE.normal;
  const x0 = Math.max(b.x0 - 2, R.x0 + lim);
  const x1 = Math.min(b.x1 + 2, R.x1 - lim);
  const yy = Math.min(y, R.y1 - lim - 2);
  if (!(x1 > x0)) return null;
  return new PathB().move([x0, yy]).quad([(x0 + x1) / 2, yy + 2], [x1, yy - 0.5]);
}

// -- What a figure piece hands back --------------------------------------------

/** Text the label placer finds a spot for, after every figure stroke is known. */
export type LabelReq = {
  t: "label";
  text: string;
  anchor: Pt;
  prefer: Pt;
  /** What the note says it belonged to, when it has to leave the figure. */
  of: string;
  ink: Ink;
};

/** A ring along a triangle's side, drawn once every label is placed so it can keep clear of them. */
export type RingReq = { t: "ring"; a: Pt; b: Pt };

export type Entry = Stroke | LabelReq | RingReq;

/** Where a ref is: a point, the box round it, and the side a label prefers. */
export type Spot = { pt: Pt; box: Box; prefer: Pt };

const ptBox = (p: Pt, r = 5): Box => ({ x0: p[0] - r, y0: p[1] - r, x1: p[0] + r, y1: p[1] + r });

const norm = (v: Pt): Pt => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

type PlotPlan = {
  piece: PlotIn;
  runs: Pt[][];
  anchor: Pt | null;
  marks: Pt[];
  newest: boolean;
};

type ForcePlan = { force: ForceIn; from: Pt; tip: Pt; dir: Pt };

type Kind = "axes" | "triangle" | "numberline" | "forces" | "circle";

const kindOf = (p: PieceIn): Kind | null => {
  switch (p.kind) {
    case "axes": case "plot": return "axes";
    case "triangle": return "triangle";
    case "numberline": return "numberline";
    case "forces": return "forces";
    case "circle": return "circle";
    default: return null;
  }
};

/** Does the board have a figure (an accepted figure piece in any step)? */
export function hasFigure(b: CheckedBoard): boolean {
  return b.steps.some((s) => !s.degraded && s.draw.some((p) => kindOf(p) !== null));
}

/**
 * The figure, planned from every accepted piece on the board. `draw` emits
 * one piece's strokes and label requests; `spot` finds a ref.
 */
export class Figure {
  kind: Kind | null = null;
  notToScale = false;
  R: Rect;
  private Rb: Box;
  /** Geometry strokes so far (not labels): what labels keep clear of. */
  obs = new Obstacles();

  // axes
  private xr: [number, number] = [-5, 5];
  private yr: [number, number] = [-5, 5];
  private P: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private axesPiece: AxesIn | null = null;
  private plots = new Map<PlotIn, PlotPlan>();
  private plotByLabel = new Map<string, PlotPlan>();
  private axesDrawn = false;

  // triangle
  private triDrawn = false;
  private tri: { vs: [string, string, string]; pts: [Pt, Pt, Pt]; solved: SolvedTriangle; specs: AngleSpec[] } | null = null;

  // number line
  private nl: { from: number; to: number; y: number; x0: number; x1: number; ticks: number[]; names: Map<string, number> } | null = null;
  private nlDrawn = false;

  // forces
  private fz: { surface: "none" | "floor" | "incline"; incline: number; body?: string; c: Pt; plans: Map<ForceIn, ForcePlan>; byName: Map<string, ForcePlan>; up: Pt; normal: Pt; extra: ForceIn[] } | null = null;
  private fzDrawn = false;

  // circle
  private ci: { c: Pt; r: number; center?: string } | null = null;
  private ciDrawn = false;

  constructor(board: CheckedBoard, R: Rect) {
    this.R = R;
    this.Rb = { x0: R.x, y0: R.y, x1: R.x + R.w, y1: R.y + R.h };
    const pieces: PieceIn[] = [];
    for (const s of board.steps) if (!s.degraded) for (const p of s.draw) pieces.push(p);
    for (const p of pieces) {
      const k = kindOf(p);
      if (k && !this.kind) this.kind = k;
    }
    switch (this.kind) {
      case "axes": this.planAxes(pieces); break;
      case "triangle": this.planTriangle(pieces); break;
      case "numberline": this.planNumberLine(pieces); break;
      case "forces": this.planForces(pieces); break;
      case "circle": this.planCircle(pieces); break;
      default: break;
    }
  }

  snapshot(): () => void {
    const a = this.axesDrawn, n = this.nlDrawn, f = this.fzDrawn, c = this.ciDrawn, t = this.triDrawn;
    const boxes = this.obs.boxes.length, segs = this.obs.segs.length;
    return () => {
      this.axesDrawn = a; this.nlDrawn = n; this.fzDrawn = f; this.ciDrawn = c; this.triDrawn = t;
      this.obs.boxes.length = boxes; this.obs.segs.length = segs;
    };
  }

  private push(out: Entry[], p: PathB, ink: Ink, weight: Weight, extra: { dashed?: boolean } = {}) {
    out.push(p.stroke(ink, weight, extra));
    for (const pl of p.lines) this.obs.addPolyline(pl);
  }

  private pushText(out: Entry[], t: TextStroke) {
    out.push(t);
    this.obs.addBox(textBox(t));
  }

  // -- axes and plots ------------------------------------------------------------

  private sx = (x: number) => this.P.x + ((x - this.xr[0]) / (this.xr[1] - this.xr[0])) * this.P.w;
  private sy = (y: number) => this.P.y + this.P.h - ((y - this.yr[0]) / (this.yr[1] - this.yr[0])) * this.P.h;

  private planAxes(pieces: PieceIn[]) {
    const axes = pieces.find((p): p is AxesIn => p.kind === "axes") ?? null;
    const plots = pieces.filter((p): p is PlotIn => p.kind === "plot").slice(0, LIMITS.plotsPerBoard);
    this.axesPiece = axes;
    if (axes) this.xr = axes.x;
    else {
      const xs = plots.filter((p) => p.x).map((p) => p.x as [number, number]);
      this.xr = xs.length ? [Math.min(...xs.map((r) => r[0])), Math.max(...xs.map((r) => r[1]))] : [-5, 5];
    }
    const exprs = new Map<PlotIn, Expr>();
    for (const p of plots) {
      const e = parseExpr(p.fn);
      if (e) exprs.set(p, e);
    }
    const span = (p: PlotIn): [number, number] | null => {
      const a = Math.max(this.xr[0], p.x ? p.x[0] : this.xr[0]);
      const b = Math.min(this.xr[1], p.x ? p.x[1] : this.xr[1]);
      return b > a ? [a, b] : null;
    };
    if (axes && axes.y) this.yr = axes.y;
    else {
      const ys: number[] = [];
      for (const [p, e] of exprs) {
        const sp = span(p);
        if (!sp) continue;
        for (let i = 0; i < LIMITS.samples; i++) {
          const x = sp[0] + ((sp[1] - sp[0]) * i) / (LIMITS.samples - 1);
          const y = evalSafe(e, x);
          if (Number.isFinite(y)) ys.push(y);
        }
      }
      this.yr = autoRange(ys) ?? [-5, 5];
    }
    // Room for tick numbers left of the plot area and below it.
    const yTicks = niceTicks(this.yr[0], this.yr[1]);
    const labW = Math.max(12, ...yTicks.map((v) => textWidth(fmt(v), BOARD.tickSize)));
    const R = this.R;
    this.P = { x: R.x + labW + 8, y: R.y + 10, w: R.w - labW - 8 - 12, h: R.h - 10 - 20 };
    plots.forEach((p, i) => {
      const e = exprs.get(p);
      const sp = span(p);
      const runs: Pt[][] = [];
      if (e && sp) {
        for (const run of sampleExpr(e, sp[0], sp[1], LIMITS.samples, this.yr)) {
          for (const r of clipRun(run, this.yr[0], this.yr[1])) runs.push(r.map(([x, y]) => [this.sx(x), this.sy(y)]));
        }
      }
      let anchor: Pt | null = null;
      let best = 0;
      for (const r of runs) {
        const l = polyLen(r);
        if (l > best) { best = l; anchor = r[r.length - 1]; }
      }
      const marks: Pt[] = [];
      if (e) {
        for (const m of p.mark ?? []) {
          const y = evalSafe(e, m);
          if (Number.isFinite(y) && m >= this.xr[0] && m <= this.xr[1] && y >= this.yr[0] && y <= this.yr[1]) marks.push([this.sx(m), this.sy(y)]);
        }
      }
      const plan: PlotPlan = { piece: p, runs, anchor, marks, newest: i === plots.length - 1 };
      this.plots.set(p, plan);
      if (p.label) this.plotByLabel.set(p.label, plan);
    });
  }

  private origin(): Pt {
    const x = this.xr[0] <= 0 && this.xr[1] >= 0 ? this.sx(0) : this.P.x;
    const y = this.yr[0] <= 0 && this.yr[1] >= 0 ? this.sy(0) : this.P.y + this.P.h;
    return [x, y];
  }

  private drawAxes(out: Entry[]) {
    if (this.axesDrawn) return;
    this.axesDrawn = true;
    const P = this.P;
    const [ox, oy] = this.origin();
    const xt = niceTicks(this.xr[0], this.xr[1]);
    const yt = niceTicks(this.yr[0], this.yr[1]);
    const ax = this.axesPiece;
    if (ax && ax.grid) {
      const g = new PathB();
      for (const v of xt) g.move([this.sx(v), P.y]).line([this.sx(v), P.y + P.h]);
      for (const v of yt) g.move([P.x, this.sy(v)]).line([P.x + P.w, this.sy(v)]);
      // The grid is faint and labels may sit on it, so it is not an obstacle.
      if (xt.length || yt.length) out.push(g.stroke("soft", "fine"));
    }
    this.push(out, seg([P.x, oy], [P.x + P.w, oy]), "ink", "normal");
    this.push(out, seg([ox, P.y], [ox, P.y + P.h]), "ink", "normal");
    const ticks = new PathB();
    for (const v of xt) ticks.move([this.sx(v), oy - 4]).line([this.sx(v), oy + 4]);
    for (const v of yt) ticks.move([ox - 4, this.sy(v)]).line([ox + 4, this.sy(v)]);
    if (xt.length || yt.length) this.push(out, ticks, "soft", "fine");
    const crossing = this.xr[0] < 0 && this.xr[1] > 0 && this.yr[0] < 0 && this.yr[1] > 0;
    // Every curve this board will draw, so a tick number never sits on one: it
    // goes to the other side of its axis, or, in the middle of an axis, is left out.
    const curves = new Obstacles();
    for (const plan of this.plots.values()) for (const run of plan.runs) curves.addPolyline(run);
    const tick = (sides: TextStroke[], end: boolean) => {
      const t = sides.find((c) => curves.clear(textBox(c))) ?? (end ? sides[0] : null);
      if (t) this.pushText(out, t);
    };
    xt.forEach((v, i) => {
      if (crossing && v === 0) return;
      const x = this.sx(v);
      tick([
        textAt(x, oy + 6 + BOARD.tickSize * 0.8, BOARD.tickSize, fmt(v), "soft", "middle"),
        textAt(x, oy - 8, BOARD.tickSize, fmt(v), "soft", "middle"),
      ], i === 0 || i === xt.length - 1);
    });
    yt.forEach((v, i) => {
      if (crossing && v === 0) return;
      if (Math.abs(this.sy(v) - oy) < 4) return;
      const y = this.sy(v) + BOARD.tickSize * 0.3;
      tick([
        textAt(ox - 6, y, BOARD.tickSize, fmt(v), "soft", "end"),
        textAt(ox + 6, y, BOARD.tickSize, fmt(v), "soft", "start"),
      ], i === 0 || i === yt.length - 1);
    });
    if (ax && ax.xLabel) out.push({ t: "label", text: ax.xLabel, anchor: [P.x + P.w, oy], prefer: [-0.3, -1], of: "x", ink: "ink" });
    if (ax && ax.yLabel) out.push({ t: "label", text: ax.yLabel, anchor: [ox, P.y], prefer: [1, 0.2], of: "y", ink: "ink" });
  }

  private drawPlot(p: PlotIn, out: Entry[], notes: string[]) {
    this.drawAxes(out);
    const plan = this.plots.get(p);
    if (!plan || plan.runs.length === 0) {
      notes.push(`${p.label ?? "y"} = ${p.fn}`);
      return;
    }
    for (const run of plan.runs) {
      const b = new PathB().move(run[0]);
      for (let i = 1; i < run.length; i++) b.line(run[i]);
      this.push(out, b, plan.newest ? "accent" : "ink", "normal");
    }
    for (const m of plan.marks) {
      out.push({ t: "dot", cx: r2(m[0]), cy: r2(m[1]), r: 3.5, ink: "ink", open: false });
      this.obs.addBox(ptBox(m, 3.5));
    }
    if (p.label && plan.anchor) out.push({ t: "label", text: p.label, anchor: plan.anchor, prefer: [1, -1], of: p.label, ink: "ink" });
  }

  // -- triangle ----------------------------------------------------------------

  private planTriangle(pieces: PieceIn[]) {
    const tris = pieces.filter((p) => p.kind === "triangle");
    const first = tris[0];
    if (!first || first.kind !== "triangle") return;
    const sides: SideIn[] = [];
    const angles: AngleSpec[] = [];
    for (const t of tris) {
      if (t.kind !== "triangle") continue;
      sides.push(...(t.sides ?? []));
      angles.push(...(t.angles ?? []));
    }
    const merged = { kind: "triangle" as const, vertices: first.vertices, sides, angles };
    const sol = solveTriangle(merged);
    let solved: SolvedTriangle;
    if (typeof sol === "string") {
      const right = angles.find((a) => a.deg !== undefined && Math.abs(a.deg - 90) < 0.5);
      solved = standInTriangle(right ? vertexIndex(first.vertices, right.at) : -1);
      this.notToScale = true;
    } else solved = sol;
    const raw = trianglePoints(solved);
    const xs = raw.map((p) => p[0]);
    const ys = raw.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    const R = this.R;
    const pad = 34;
    const k = Math.min((R.w - 2 * pad) / (w || 1), (R.h - 2 * pad) / (h || 1));
    const mx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const my = (Math.max(...ys) + Math.min(...ys)) / 2;
    const cx = R.x + R.w / 2;
    const cy = R.y + R.h / 2;
    const pts = raw.map(([x, y]) => [cx + (x - mx) * k, cy - (y - my) * k] as Pt) as [Pt, Pt, Pt];
    this.tri = { vs: first.vertices, pts, solved, specs: angles };
  }

  private centroid(): Pt {
    const p = this.tri ? this.tri.pts : [[0, 0], [0, 0], [0, 0]];
    return [(p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3];
  }

  private sideLabel(s: SideIn, out: Entry[]) {
    if (!this.tri) return;
    const i = sideIndex(this.tri.vs, s.side);
    if (i < 0) return;
    const text = s.label ?? (s.length !== undefined ? fmt(s.length) : "");
    if (!text) return;
    const a = this.tri.pts[(i + 1) % 3];
    const b = this.tri.pts[(i + 2) % 3];
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const c = this.centroid();
    out.push({ t: "label", text, anchor: mid, prefer: norm([mid[0] - c[0], mid[1] - c[1]]), of: s.side, ink: "ink" });
  }

  private drawTriangle(t: PieceIn, out: Entry[]) {
    if (!this.tri || t.kind !== "triangle") return;
    if (!this.triDrawn) {
      this.triDrawn = true;
      const [a, b, c] = this.tri.pts;
      this.push(out, new PathB().move(a).line(b).line(c).close(), "ink", "normal");
      const g = this.centroid();
      this.tri.vs.forEach((v, i) => {
        const p = this.tri ? this.tri.pts[i] : [0, 0] as Pt;
        out.push({ t: "label", text: v, anchor: p, prefer: norm([p[0] - g[0], p[1] - g[1]]), of: v, ink: "ink" });
      });
    }
    for (const s of t.sides ?? []) this.sideLabel(s, out);
  }

  private drawAngle(at: string, label: string | undefined, out: Entry[]) {
    if (!this.tri) return;
    const i = vertexIndex(this.tri.vs, at);
    if (i < 0) return;
    const V = this.tri.pts[i];
    const A = this.tri.pts[(i + 1) % 3];
    const B = this.tri.pts[(i + 2) % 3];
    const u = norm([A[0] - V[0], A[1] - V[1]]);
    const v = norm([B[0] - V[0], B[1] - V[1]]);
    const short = Math.min(Math.hypot(A[0] - V[0], A[1] - V[1]), Math.hypot(B[0] - V[0], B[1] - V[1]));
    const deg = this.tri.solved.deg[i];
    const bis = norm([u[0] + v[0], u[1] + v[1]]);
    let reach: number;
    if (Math.abs(deg - 90) < 0.5) {
      const s = Math.min(13, short * 0.25);
      const p1: Pt = [V[0] + u[0] * s, V[1] + u[1] * s];
      const p2: Pt = [p1[0] + v[0] * s, p1[1] + v[1] * s];
      const p3: Pt = [V[0] + v[0] * s, V[1] + v[1] * s];
      this.push(out, new PathB().move(p1).line(p2).line(p3), "ink", "normal");
      reach = s * 1.5;
    } else {
      const r = Math.min(24, short * 0.3);
      const a0 = Math.atan2(u[1], u[0]);
      let sweep = Math.atan2(v[1], v[0]) - a0;
      while (sweep > Math.PI) sweep -= 2 * Math.PI;
      while (sweep < -Math.PI) sweep += 2 * Math.PI;
      this.push(out, new PathB().arc(V, r, r, a0, sweep), "ink", "normal");
      reach = r;
    }
    const spec = this.tri.specs.find((s) => s.at === at);
    const text = label ?? spec?.label ?? (spec && spec.deg !== undefined && Math.abs(spec.deg - 90) >= 0.5 ? fmt(spec.deg) + DEGREE : undefined);
    if (text) out.push({ t: "label", text, anchor: [V[0] + bis[0] * (reach + 2), V[1] + bis[1] * (reach + 2)], prefer: bis, of: at, ink: "ink" });
  }

  // -- number line -------------------------------------------------------------

  private planNumberLine(pieces: PieceIn[]) {
    const lines = pieces.filter((p): p is NumberLineIn => p.kind === "numberline");
    const first = lines[0];
    if (!first) return;
    const given = lines.find((l) => l.step !== undefined)?.step;
    let ticks = given ? ticksAt(first.from, first.to, given, 61) : [];
    if (!ticks.length) ticks = ticksAt(first.from, first.to, niceStep(first.from, first.to));
    const R = this.R;
    const names = new Map<string, number>();
    for (const l of lines) for (const p of l.points ?? []) if (p.label) names.set(p.label, p.value);
    this.nl = { from: first.from, to: first.to, y: R.y + R.h / 2, x0: R.x + 16, x1: R.x + R.w - 16, ticks, names };
  }

  private nx(v: number): number {
    const n = this.nl;
    if (!n) return 0;
    return n.x0 + ((v - n.from) / (n.to - n.from)) * (n.x1 - n.x0);
  }

  private drawNumberLine(l: NumberLineIn, out: Entry[]) {
    const n = this.nl;
    if (!n) return;
    if (!this.nlDrawn) {
      this.nlDrawn = true;
      this.push(out, seg([n.x0 - 8, n.y], [n.x1 + 8, n.y]), "ink", "normal");
      const t = new PathB();
      for (const v of n.ticks) t.move([this.nx(v), n.y - 6]).line([this.nx(v), n.y + 6]);
      if (n.ticks.length) this.push(out, t, "soft", "fine");
      const every = Math.max(1, Math.ceil(n.ticks.length / 12));
      n.ticks.forEach((v, i) => {
        if (i % every !== 0) return;
        this.pushText(out, textAt(this.nx(v), n.y + 12 + BOARD.tickSize * 0.8, BOARD.tickSize, fmt(v), "soft", "middle"));
      });
    }
    if (l.shade) {
      const a = l.shade.from === undefined ? n.x1 + 8 : this.nx(l.shade.from);
      const b = l.shade.to === undefined ? n.x1 + 8 : this.nx(l.shade.to);
      const lo = l.shade.from === undefined ? n.x0 - 8 : a;
      const hi = l.shade.to === undefined ? n.x1 + 8 : b;
      const y = n.y;
      const p = seg([lo, y], [hi, y]);
      if (l.shade.to === undefined) p.move([hi - 8, y - 6]).line([hi, y]).line([hi - 8, y + 6]);
      if (l.shade.from === undefined) p.move([lo + 8, y - 6]).line([lo, y]).line([lo + 8, y + 6]);
      this.push(out, p, "accent", "bold");
    }
    for (const p of l.points ?? []) {
      const x = this.nx(p.value);
      out.push({ t: "dot", cx: r2(x), cy: r2(n.y), r: 5, ink: "ink", open: !!p.open });
      this.obs.addBox(ptBox([x, n.y], 5));
      if (p.label) out.push({ t: "label", text: p.label, anchor: [x, n.y - 5], prefer: [0, -1], of: p.label, ink: "ink" });
    }
  }

  // -- forces --------------------------------------------------------------------

  private planForces(pieces: PieceIn[]) {
    const fs = pieces.filter((p): p is ForcesIn => p.kind === "forces");
    if (!fs.length) return;
    const surface = fs.find((f) => f.surface)?.surface ?? "none";
    const incline = surface === "incline" ? fs.find((f) => f.incline !== undefined)?.incline ?? 30 : 0;
    const body = fs.find((f) => f.body)?.body;
    const R = this.R;
    let c: Pt = [R.x + R.w / 2, R.y + R.h / 2];
    let up: Pt = [1, 0];
    let normal: Pt = [0, -1];
    if (surface === "incline") {
      const th = (incline * Math.PI) / 180;
      up = [Math.cos(th), -Math.sin(th)];
      normal = [-Math.sin(th), -Math.cos(th)];
      const wedge = this.wedge(incline);
      const mid: Pt = [(wedge[0][0] + wedge[2][0]) / 2, (wedge[0][1] + wedge[2][1]) / 2];
      c = [mid[0] + normal[0] * 20, mid[1] + normal[1] * 20];
    }
    const all = fs.flatMap((f) => f.forces);
    const dirOf = (d: Direction | number): Pt => {
      if (typeof d === "number") {
        const a = (d * Math.PI) / 180;
        return [Math.cos(a), -Math.sin(a)];
      }
      switch (d) {
        case "up": return [0, -1];
        case "down": return [0, 1];
        case "left": return [-1, 0];
        case "right": return [1, 0];
        case "normal": return surface === "incline" ? normal : [0, -1];
        case "upslope": return surface === "incline" ? up : [1, 0];
        case "downslope": return surface === "incline" ? [-up[0], -up[1]] : [-1, 0];
      }
      return [0, -1];
    };
    // On a floor or a slope the normal force is always drawn: when the model sent
    // none, an `N` the weight's size (times cos of the slope) is added.
    const extra: ForceIn[] = [];
    if (surface !== "none") {
      const along = (f: ForceIn, v: Pt) => { const d = dirOf(f.dir); return d[0] * v[0] + d[1] * v[1] > 0.98; };
      const hasNormal = all.some((f) => along(f, normal) || /^(n|normal|normal force|f_?n|r)$/i.test(f.name));
      if (!hasNormal) {
        const weight = all.find((f) => along(f, [0, 1]));
        const size = (weight?.size ?? 1) * Math.cos((incline * Math.PI) / 180);
        extra.push({ name: "N", dir: "normal", size: Math.round(size * 100) / 100 });
        all.push(...extra);
      }
    }
    const max = Math.max(...all.map((f) => f.size ?? 1));
    // Two forces the same way sit side by side rather than on top of each other.
    const groups = new Map<string, ForceIn[]>();
    for (const f of all) {
      const d = dirOf(f.dir);
      const key = `${Math.round(d[0] * 100)},${Math.round(d[1] * 100)}`;
      const g = groups.get(key) ?? [];
      g.push(f);
      groups.set(key, g);
    }
    const raw: { force: ForceIn; from: Pt; dir: Pt; len: number }[] = [];
    for (const g of groups.values()) {
      g.forEach((f, i) => {
        const d = dirOf(f.dir);
        const off = (i - (g.length - 1) / 2) * 12;
        raw.push({ force: f, from: [c[0] - d[1] * off, c[1] + d[0] * off], dir: d, len: 30 + (60 * (f.size ?? 1)) / max });
      });
    }
    // One scale for every arrow, so equal sizes stay equal and every tip stays in.
    const m = 20;
    let k = 1;
    for (const r of raw) {
      for (const [p, d, lo, hi] of [[r.from[0], r.dir[0], R.x + m, R.x + R.w - m], [r.from[1], r.dir[1], R.y + m, R.y + R.h - m]] as const) {
        if (d > 1e-9) k = Math.min(k, (hi - p) / (d * r.len));
        if (d < -1e-9) k = Math.min(k, (lo - p) / (d * r.len));
      }
    }
    k = Math.max(0.2, k);
    const plans = new Map<ForceIn, ForcePlan>();
    const byName = new Map<string, ForcePlan>();
    for (const r of raw) {
      const tip: Pt = [r.from[0] + r.dir[0] * r.len * k, r.from[1] + r.dir[1] * r.len * k];
      const plan = { force: r.force, from: r.from, tip, dir: r.dir };
      plans.set(r.force, plan);
      byName.set(r.force.name, plan);
    }
    this.fz = { surface, incline, body, c, plans, byName, up, normal, extra };
  }

  /** The incline's wedge: bottom left, bottom right, top right. */
  private wedge(deg: number): [Pt, Pt, Pt] {
    const R = this.R;
    const t = Math.tan((deg * Math.PI) / 180);
    let base = R.w - 40;
    let h = base * t;
    if (h > R.h - 24) { h = R.h - 24; base = h / t; }
    const by = R.y + R.h - 8;
    const bx0 = R.x + (R.w - base) / 2;
    return [[bx0, by], [bx0 + base, by], [bx0 + base, by - h]];
  }

  private drawForces(p: ForcesIn, out: Entry[]) {
    const z = this.fz;
    if (!z) return;
    const first = !this.fzDrawn;
    if (first) {
      this.fzDrawn = true;
      const [cx, cy] = z.c;
      const bw = z.surface === "floor" ? 64 : Math.max(56, z.body ? textWidth(z.body, BOARD.labelSize) + 14 : 0);
      // Every arrow this board will draw is in the way from the start, so the
      // body's name (and any label before a later arrow) is placed clear of them all.
      for (const plan of z.plans.values()) this.obs.addPolyline([plan.from, plan.tip]);
      if (z.surface === "floor") {
        this.push(out, seg([this.R.x + 20, cy + 20], [this.R.x + this.R.w - 20, cy + 20]), "ink", "normal");
        const block: Pt[] = [[cx - bw / 2, cy + 20], [cx - bw / 2, cy - 20], [cx + bw / 2, cy - 20], [cx + bw / 2, cy + 20]];
        this.push(out, new PathB().move(block[0]).line(block[1]).line(block[2]).line(block[3]).close(), "ink", "normal");
        this.obs.addPolygon(block);
        // The arrows start from the block's middle, so its name goes outside, off its top corner.
        if (z.body) out.push({ t: "label", text: z.body, anchor: block[1], prefer: [-1, -1], of: "body", ink: "ink" });
      } else if (z.surface === "incline") {
        const [a, b, c] = this.wedge(z.incline);
        this.push(out, new PathB().move(a).line(b).line(c).close(), "ink", "normal");
        const th = (z.incline * Math.PI) / 180;
        this.push(out, new PathB().arc(a, 30, 30, 0, -th), "ink", "fine");
        out.push({ t: "label", text: fmt(z.incline) + DEGREE, anchor: [a[0] + 34 * Math.cos(th / 2), a[1] - 34 * Math.sin(th / 2)], prefer: [1, -0.2], of: "slope", ink: "ink" });
        const u = z.up, n = z.normal, hw = bw / 2;
        const corner = (su: number, sn: number): Pt => [cx + u[0] * hw * su + n[0] * 20 * sn, cy + u[1] * hw * su + n[1] * 20 * sn];
        const block = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
        this.push(out, new PathB().move(block[0]).line(block[1]).line(block[2]).line(block[3]).close(), "ink", "normal");
        this.obs.addPolygon(block);
        // The forces start from the tilted block's middle, so its name goes
        // outside it, off the top corner down the slope, clear of its true outline.
        if (z.body) out.push({ t: "label", text: z.body, anchor: corner(-1, 1), prefer: norm([n[0] - u[0], n[1] - u[1]]), of: "body", ink: "ink" });
      } else {
        out.push({ t: "dot", cx: r2(cx), cy: r2(cy), r: 5, ink: "ink", open: false });
        this.obs.addBox(ptBox(z.c, 5));
      }
      if (z.body && z.surface === "none") out.push({ t: "label", text: z.body, anchor: z.c, prefer: [-1, 1], of: "body", ink: "ink" });
    }
    const drawn = first ? [...p.forces, ...z.extra] : p.forces;
    for (const f of drawn) {
      const plan = z.plans.get(f);
      if (!plan) continue;
      const { from, tip, dir } = plan;
      this.push(out, seg(from, tip), "ink", "normal");
      const back: Pt = [tip[0] - dir[0] * 9, tip[1] - dir[1] * 9];
      const side: Pt = [-dir[1] * 5, dir[0] * 5];
      this.push(out, new PathB().move([back[0] + side[0], back[1] + side[1]]).line(tip).line([back[0] - side[0], back[1] - side[1]]), "ink", "normal");
      out.push({ t: "label", text: f.label ?? f.name, anchor: tip, prefer: dir, of: f.name, ink: "ink" });
    }
  }

  // -- circle --------------------------------------------------------------------

  private planCircle(pieces: PieceIn[]) {
    const first = pieces.find((p): p is CircleIn => p.kind === "circle");
    if (!first) return;
    const R = this.R;
    this.ci = { c: [R.x + R.w / 2, R.y + R.h / 2], r: 0.4 * Math.min(R.w, R.h), center: first.center };
  }

  private drawCircle(p: CircleIn, out: Entry[]) {
    const z = this.ci;
    if (!z) return;
    const [cx, cy] = z.c;
    if (!this.ciDrawn) {
      this.ciDrawn = true;
      this.push(out, new PathB().arc(z.c, z.r, z.r, 0, Math.PI * 2).close(), "ink", "normal");
      out.push({ t: "dot", cx: r2(cx), cy: r2(cy), r: 3, ink: "ink", open: false });
      this.obs.addBox(ptBox(z.c, 3));
      if (z.center) out.push({ t: "label", text: z.center, anchor: z.c, prefer: [-0.6, 1], of: z.center, ink: "ink" });
    }
    const a = (-35 * Math.PI) / 180;
    const v: Pt = [Math.cos(a), Math.sin(a)];
    let s: Pt = z.c;
    const e: Pt = [cx + v[0] * z.r, cy + v[1] * z.r];
    if (p.show === "diameter") s = [cx - v[0] * z.r, cy - v[1] * z.r];
    this.push(out, seg(s, e), "ink", "normal");
    if (p.label) {
      const mid: Pt = p.show === "diameter" ? [(z.c[0] + e[0]) / 2, (z.c[1] + e[1]) / 2] : [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
      out.push({ t: "label", text: p.label, anchor: mid, prefer: [v[1], -v[0]], of: p.label, ink: "ink" });
    }
  }

  // -- refs, and the pieces drawn between them ---------------------------------------

  /** Where `ref` is on the figure, or null. */
  spot(ref: string): Spot | null {
    if (this.kind === "axes") {
      if (ref === "O") { const o = this.origin(); return { pt: o, box: ptBox(o), prefer: [1, 1] }; }
      const plan = this.plotByLabel.get(ref);
      if (plan) return plan.anchor ? { pt: plan.anchor, box: ptBox(plan.anchor), prefer: [1, -1] } : null;
      const g = graphPoint(ref);
      if (g) {
        const P = this.P;
        const pt: Pt = [
          Math.min(P.x + P.w, Math.max(P.x, this.sx(g[0]))),
          Math.min(P.y + P.h, Math.max(P.y, this.sy(g[1]))),
        ];
        return { pt, box: ptBox(pt), prefer: [1, -1] };
      }
      return null;
    }
    if (this.kind === "triangle" && this.tri) {
      const vi = vertexIndex(this.tri.vs, ref);
      const g = this.centroid();
      if (vi >= 0) {
        const p = this.tri.pts[vi];
        return { pt: p, box: ptBox(p), prefer: norm([p[0] - g[0], p[1] - g[1]]) };
      }
      const si = sideIndex(this.tri.vs, ref);
      if (si >= 0) {
        const a = this.tri.pts[(si + 1) % 3];
        const b = this.tri.pts[(si + 2) % 3];
        const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return {
          pt: mid,
          box: { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) },
          prefer: norm([mid[0] - g[0], mid[1] - g[1]]),
        };
      }
      return null;
    }
    if (this.kind === "numberline" && this.nl) {
      const named = this.nl.names.get(ref);
      const v = named !== undefined ? named : lineValue(ref);
      if (v === null || v < this.nl.from || v > this.nl.to) return null;
      const pt: Pt = [this.nx(v), this.nl.y];
      return { pt, box: ptBox(pt), prefer: [0, -1] };
    }
    if (this.kind === "forces" && this.fz) {
      const f = this.fz.byName.get(ref);
      if (f) {
        return {
          pt: f.tip,
          box: { x0: Math.min(f.from[0], f.tip[0]) - 3, y0: Math.min(f.from[1], f.tip[1]) - 3, x1: Math.max(f.from[0], f.tip[0]) + 3, y1: Math.max(f.from[1], f.tip[1]) + 3 },
          prefer: f.dir,
        };
      }
      return null;
    }
    if (this.kind === "circle" && this.ci) {
      if (this.ci.center && ref === this.ci.center) return { pt: this.ci.c, box: ptBox(this.ci.c), prefer: [-0.6, 1] };
      return null;
    }
    return null;
  }

  /** One accepted piece's strokes and label requests. Line-layer targets are not handled here. */
  draw(p: PieceIn, out: Entry[], notes: string[]): void {
    switch (p.kind) {
      case "axes": this.drawAxes(out); return;
      case "plot": this.drawPlot(p, out, notes); return;
      case "triangle": this.drawTriangle(p, out); return;
      case "angle": this.drawAngle(p.at, p.label, out); return;
      case "numberline": this.drawNumberLine(p, out); return;
      case "forces": this.drawForces(p, out); return;
      case "circle": this.drawCircle(p, out); return;
      case "line": case "arrow": {
        const a = this.spot(p.from);
        const b = this.spot(p.to);
        if (!a || !b) return;
        const d: Pt = [b.pt[0] - a.pt[0], b.pt[1] - a.pt[1]];
        const l = Math.hypot(d[0], d[1]);
        if (l < 1) return;
        this.push(out, seg(a.pt, b.pt), "ink", "normal", { dashed: p.kind === "line" && !!p.dashed });
        if (p.kind === "arrow") {
          const u: Pt = [d[0] / l, d[1] / l];
          const back: Pt = [b.pt[0] - u[0] * 9, b.pt[1] - u[1] * 9];
          this.push(out, new PathB().move([back[0] - u[1] * 5, back[1] + u[0] * 5]).line(b.pt).line([back[0] + u[1] * 5, back[1] - u[0] * 5]), "ink", "normal");
        }
        if (p.label) {
          out.push({ t: "label", text: p.label, anchor: [(a.pt[0] + b.pt[0]) / 2, (a.pt[1] + b.pt[1]) / 2], prefer: [-d[1] / l, d[0] / l], of: `${p.from}${p.to}`, ink: "ink" });
        }
        return;
      }
      case "label": {
        const s = this.spot(p.at);
        if (!s) { notes.push(`${p.at}: ${p.text}`); return; }
        out.push({ t: "label", text: p.text, anchor: s.pt, prefer: s.prefer, of: p.at, ink: "ink" });
        return;
      }
      case "highlight": case "underline": case "box": {
        if (!p.target || !("ref" in p.target)) return;
        const side = p.kind === "highlight" && this.tri ? sideIndex(this.tri.vs, p.target.ref) : -1;
        if (side >= 0 && this.tri) {
          out.push({ t: "ring", a: this.tri.pts[(side + 1) % 3], b: this.tri.pts[(side + 2) % 3] });
          return;
        }
        const s = this.spot(p.target.ref);
        if (!s) return;
        const Rb = this.Rb;
        const path = p.kind === "highlight" ? ellipseRound(s.box, Rb)
          : p.kind === "box" ? rectRound(s.box, Rb)
          : underlineBelow(s.box, Rb, s.box.y1 + 5);
        if (!path) return;
        out.push(path.stroke("accent", p.kind === "box" ? "bold" : "normal", p.kind === "highlight" ? { fill: "tint" } : {}));
        return;
      }
    }
  }
}

function evalSafe(e: Expr, x: number): number {
  try {
    return evalExpr(e, x);
  } catch {
    return NaN;
  }
}

const polyLen = (r: Pt[]) => {
  let n = 0;
  for (let i = 1; i < r.length; i++) n += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
  return n;
};

/** A run cut to lo <= y <= hi, with the crossing points put in, as one or more runs. */
export function clipRun(run: [number, number][], lo: number, hi: number): [number, number][][] {
  const out: [number, number][][] = [];
  let cur: [number, number][] = [];
  const flush = () => { if (cur.length >= 2) out.push(cur); cur = []; };
  const inside = (y: number) => y >= lo && y <= hi;
  if (run.length === 1 && inside(run[0][1])) return [];
  for (let i = 1; i < run.length; i++) {
    const [x0, y0] = run[i - 1];
    const [x1, y1] = run[i];
    let t0 = 0;
    let t1 = 1;
    const dy = y1 - y0;
    if (Math.abs(dy) < 1e-12) {
      if (!inside(y0)) { flush(); continue; }
    } else {
      const ta = (lo - y0) / dy;
      const tb = (hi - y0) / dy;
      t0 = Math.max(t0, Math.min(ta, tb));
      t1 = Math.min(t1, Math.max(ta, tb));
      if (t0 > t1) { flush(); continue; }
    }
    const a: [number, number] = [x0 + (x1 - x0) * t0, y0 + dy * t0];
    const b: [number, number] = [x0 + (x1 - x0) * t1, y0 + dy * t1];
    if (t0 > 0 || cur.length === 0) { flush(); cur.push(a); }
    cur.push(b);
    if (t1 < 1) flush();
  }
  flush();
  return out;
}


// -- Written lines -------------------------------------------------------------

/** One row of the lines layer, its strokes relative to pen x 0 and baseline 0. */
type Row = { box: SetBox; h: number };

/** A row placed: where its baseline is, in board units, before any shift. */
type PlacedRow = Row & { x: number; base: number; top: number };

const W_LINES = BOARD.width - 2 * BOARD.margin;

/**
 * Rows sit this far in from each side of the lines region, so the box round a
 * row (5 out, plus half a bold stroke) stays inside the region without
 * crossing the row's first or last letter. Rows wrap at what is left.
 */
const ROW_INSET = 9;
const W_ROW = W_LINES - 2 * ROW_INSET;

const rowOf = (box: SetBox): Row => ({ box, h: box.tall ? BOARD.tallLineHeight : BOARD.lineHeight });

type Words = ReturnType<typeof words>;

/** Signs a row should not end on: plus, minus, equals, plus-minus, times, compare. */
const SIGNS = new Set(["+", "-", "\u2212", "=", "\u00b1", "\u00d7", "<", ">", "\u2264", "\u2265", "\u2260", "\u2248"]);

function isSign(w: Words[number]): boolean {
  if (w.length !== 1) return false;
  const n = w[0];
  if (n.k === "slash") return true;
  return n.k === "text" && n.chunks.length === 1 && SIGNS.has(n.chunks[0].d);
}

/** A unit after a number: 1 to 5 letters, a degree or per cent sign, or m/s^2 and the like. */
const UNIT = /^(?:[A-Za-z\u03a9\u00b5]{1,5}|\u00b0[CF]?|%|[A-Za-z]{1,3}\/[A-Za-z]{1,3}(?:\^?[0-9\u00b2\u00b3])?)$/;
/** Ends in a number (19.6, =50, 2pi is not one). */
const NUMBER_END = /[0-9]$/;

/** Is `word` a unit that must stay on the row of the number before it? */
export function isUnitAfter(prev: string, word: string): boolean {
  return NUMBER_END.test(prev) && UNIT.test(word);
}

const wordSrc = (src: string, w: Words[number]) => src.slice(w[0].s0, w[w.length - 1].s1);

/** Greedy wrap of `ws` at `size`; null past `maxRows` rows or when one word alone is too wide. */
function wrapMath(ws: Words, size: number, maxRows: number, src: string): SetBox[] | null {
  const rows: SetBox[] = [];
  let cur: Words = [];
  // A lone sign breaks with the word after it, so a row never ends on "-" or "=";
  // and a unit stays with its number, so "19.6" and "N" are never split.
  const units: Words[] = [];
  let pending: Words = [];
  for (const w of ws) {
    const last = units[units.length - 1];
    if (!pending.length && last && isUnitAfter(wordSrc(src, last[last.length - 1]), wordSrc(src, w))) {
      last.push(w);
      continue;
    }
    pending.push(w);
    if (!isSign(w)) { units.push(pending); pending = []; }
  }
  if (pending.length) units.push(pending);
  for (const unit of units) {
    const next = [...cur, ...unit];
    const b = setMath(joinWords(next), size);
    if (b.w <= W_ROW) { cur = next; continue; }
    if (cur.length === 0) return null;
    rows.push(setMath(joinWords(cur), size));
    cur = [...unit];
    if (setMath(joinWords(cur), size).w > W_ROW) return null;
  }
  if (cur.length) rows.push(setMath(joinWords(cur), size));
  return rows.length <= maxRows ? rows : null;
}

/** Plain text in rows that fit: broken at spaces, and between characters inside a word too wide alone. */
function wrapPlain(src: string, size: number): SetBox[] {
  const parts: string[] = [];
  for (const word of src.split(" ")) {
    if (!word) continue;
    const prev = parts[parts.length - 1];
    if (prev !== undefined && isUnitAfter(prev, word) && textWidth(`${prev} ${word}`, size) <= W_ROW) {
      parts[parts.length - 1] = `${prev} ${word}`;
      continue;
    }
    if (textWidth(word, size) <= W_ROW) { parts.push(word); continue; }
    let part = "";
    for (const ch of word) {
      if (part && textWidth(part + ch, size) > W_ROW) { parts.push(part); part = ""; }
      part += ch;
    }
    if (part) parts.push(part);
  }
  const rows: SetBox[] = [];
  let cur = "";
  for (const p of parts) {
    const next = cur ? `${cur} ${p}` : p;
    if (cur && textWidth(next, size) > W_ROW) { rows.push(setPlain(cur, size)); cur = p; }
    else cur = next;
  }
  if (cur) rows.push(setPlain(cur, size));
  return rows;
}

/**
 * A written line as rows: one row at 20; else wrapped at top-level spaces
 * into at most 3 rows; else the same at 15; else plain text at 15.
 */
export function lineRows(src: string): Row[] {
  const nodes = parseMath(src);
  if (nodes) {
    const ws = words(nodes);
    for (const size of [BOARD.textSize, BOARD.minTextSize]) {
      const one = setMath(nodes, size);
      if (one.w <= W_ROW) return [rowOf(one)];
      const rows = wrapMath(ws, size, 3, src);
      if (rows) return rows.map(rowOf);
    }
  }
  return wrapPlain(src, BOARD.minTextSize).map(rowOf);
}

/** A note at label size: one maths row when it fits, else plain rows. */
function noteRows(src: string): Row[] {
  const one = typeset(src, BOARD.labelSize);
  if (one.w <= W_ROW) return [rowOf(one)];
  return wrapPlain(src, BOARD.labelSize).map(rowOf);
}

const PATH_LETTERS = new Set(["M", "L", "Q", "C", "Z"]);

/** Translate path data made here (M L Q C Z, numbers in x y pairs). */
function moveD(d: string, dx: number, dy: number): string {
  let axis = 0;
  return d.split(" ").map((p) => {
    if (PATH_LETTERS.has(p)) { axis = 0; return p; }
    const v = Number(p) + (axis % 2 === 0 ? dx : dy);
    axis++;
    return String(r2(v));
  }).join(" ");
}

function moveStroke(s: Stroke, dx: number, dy: number): Stroke {
  if (s.t === "text") return { ...s, x: r2(s.x + dx), y: r2(s.y + dy) };
  if (s.t === "dot") return { ...s, cx: r2(s.cx + dx), cy: r2(s.cy + dy) };
  return { ...s, d: moveD(s.d, dx, dy) };
}

const rowStrokes = (r: PlacedRow): Stroke[] => r.box.strokes.map((s) => moveStroke(s, r.x, r.base));

const rowBox = (r: PlacedRow, x0 = 0, x1 = r.box.w): Box => ({
  x0: r.x + x0, x1: r.x + x1, y0: r.base - r.box.asc, y1: r.base + r.box.desc,
});

const union = (bs: Box[]): Box => ({
  x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)),
  x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)),
});

/** What a line target covers: the whole line, or the run equal to `text` (its first occurrence). */
function lineTargetBox(rows: PlacedRow[], src: string, text: string | undefined): Box | null {
  if (!rows.length) return null;
  const whole = union(rows.map((r) => rowBox(r)));
  if (!text) return whole;
  const s0 = src.indexOf(text);
  if (s0 < 0) return whole;
  const s1 = s0 + text.length;
  const hits: { row: number; box: Box }[] = [];
  rows.forEach((r, ri) => {
    for (const sp of r.box.spans) {
      if (sp.s1 <= s0 || sp.s0 >= s1) continue;
      if (sp.whole) {
        // A run inside a fraction, a group or a root falls back to the whole line.
        if (sp.s0 < s0 || sp.s1 > s1) { hits.length = 0; hits.push({ row: -1, box: whole }); return; }
        hits.push({ row: ri, box: rowBox(r, sp.x0, sp.x1) });
      } else {
        // Part of one run of letters and digits: as far as its characters go.
        const n = sp.s1 - sp.s0 || 1;
        const k = (sp.x1 - sp.x0) / n;
        const a = Math.max(sp.s0, s0) - sp.s0;
        const b = Math.min(sp.s1, s1) - sp.s0;
        hits.push({ row: ri, box: rowBox(r, sp.x0 + a * k, sp.x0 + b * k) });
      }
    }
  });
  if (!hits.length || hits.some((h) => h.row === -1)) return whole;
  if (new Set(hits.map((h) => h.row)).size > 1) return whole;
  return union(hits.map((h) => h.box));
}

// -- The board -------------------------------------------------------------------

type WorkPiece = {
  id: string;
  kind: PieceKind | "write";
  layer: "figure" | "lines";
  entries: Entry[];
  /** A line-layer target, laid out once the rows are placed. */
  target?: PieceIn;
};

type StepWork = {
  n: number;
  say: string;
  plain: boolean;
  writeRows: Row[];
  pieces: WorkPiece[];
  notes: string[];
};

const LABEL_FALLBACK_SIZE = 12;

const isLineTarget = (p: PieceIn): boolean =>
  (p.kind === "highlight" || p.kind === "underline" || p.kind === "box") && !(p.target && "ref" in p.target);

/** A step that is plain text: its written line, or what is said when it writes none. */
function toPlain(w: StepWork, s: CheckedStep) {
  w.plain = true;
  w.notes = [];
  w.writeRows = s.write ? lineRows(s.write) : wrapPlain(s.say, BOARD.minTextSize).map(rowOf);
  w.pieces = w.writeRows.length ? [{ id: `s${w.n}w`, kind: "write", layer: "lines", entries: [] }] : [];
}

function stepGeometry(s: CheckedStep, n: number, fig: Figure | null): StepWork {
  const w: StepWork = { n, say: s.say, plain: false, writeRows: [], pieces: [], notes: [] };
  if (s.degraded) {
    toPlain(w, s);
    return w;
  }
  const restore = fig ? fig.snapshot() : null;
  try {
    if (s.write) {
      w.writeRows = lineRows(s.write);
      w.pieces.push({ id: `s${n}w`, kind: "write", layer: "lines", entries: [] });
    }
    s.draw.forEach((p, i) => {
      const id = `s${n}p${i + 1}`;
      if (isLineTarget(p)) {
        w.pieces.push({ id, kind: p.kind, layer: "lines", entries: [], target: p });
        return;
      }
      const entries: Entry[] = [];
      if (fig) fig.draw(p, entries, w.notes);
      w.pieces.push({ id, kind: p.kind, layer: "figure", entries });
    });
  } catch {
    if (restore) restore();
    toPlain(w, s);
  }
  return w;
}

/** Each label request becomes text placed clear of everything (at 15, then 12), or a note. */
function placeLabels(w: StepWork, fig: Figure, R: Rect) {
  for (const p of w.pieces) {
    if (p.layer !== "figure") continue;
    const out: Entry[] = [];
    for (const e of p.entries) {
      if (e.t !== "label") { out.push(e); continue; }
      let placed = false;
      for (const size of [BOARD.labelSize, LABEL_FALLBACK_SIZE]) {
        const box = typeset(e.text, size);
        const h = box.asc + box.desc;
        const at = placeBox(fig.obs, R, e.anchor[0], e.anchor[1], box.w, h, e.prefer);
        if (!at) continue;
        for (const s of box.strokes) {
          const m = moveStroke(s, at.x, at.y + box.asc);
          out.push(m.t === "dot" ? m : { ...m, ink: e.ink });
        }
        fig.obs.addBox({ x0: at.x, y0: at.y, x1: at.x + box.w, y1: at.y + h });
        placed = true;
        break;
      }
      if (!placed) w.notes.push(`${e.of}: ${e.text}`);
    }
    p.entries = out;
  }
}

/** An underline, highlight or box round a written line, this step's or an earlier one's. */
function lineTargetStroke(
  p: PieceIn, n: number, placed: Map<number, PlacedRow[]>, steps: CheckedStep[], visible: Box,
): PathStroke | null {
  if (p.kind !== "highlight" && p.kind !== "underline" && p.kind !== "box") return null;
  const t: Target = p.target ?? {};
  if ("ref" in t) return null;
  const k = t.step ?? n;
  const rows = placed.get(k);
  const src = steps[k - 1]?.write;
  if (!rows || !rows.length || src === undefined) return null;
  const b = lineTargetBox(rows, src, t.text);
  // Only what is on the board while this step is current can be marked.
  if (!b || b.y0 < visible.y0 || b.y1 > visible.y1) return null;
  const path = p.kind === "highlight" ? ellipseRound(b, visible, 8, 5)
    : p.kind === "box" ? rectRound(b, visible, 5)
    : underlineBelow(b, visible, b.y1 + 3);
  if (!path) return null;
  return path.stroke("accent", p.kind === "box" ? "bold" : "normal", p.kind === "highlight" ? { fill: "tint" } : {});
}

/** Lay out a checked board: every coordinate, fixed for the life of the board. Never throws. */
export function layoutBoard(b: CheckedBoard): LaidBoard {
  const withFigure = hasFigure(b);
  const figR: Rect | null = withFigure
    ? { x: BOARD.margin, y: BOARD.margin, w: W_LINES, h: BOARD.figureHeight }
    : null;
  let fig: Figure | null = null;
  if (figR) {
    try {
      fig = new Figure(b, figR);
    } catch {
      fig = null;
    }
  }

  // Every step's figure geometry first, in board order...
  const work = b.steps.map((s, i) => stepGeometry(s, i + 1, fig));
  // ...then every label, in board order, clear of all of it.
  if (fig && figR) {
    for (const w of work) {
      if (w.plain) continue;
      try {
        placeLabels(w, fig, figR);
      } catch {
        toPlain(w, b.steps[w.n - 1]);
      }
    }
  }
  // ...then every side's ring, clear of every label on the board.
  if (fig && figR) {
    const R: Box = { x0: figR.x, y0: figR.y, x1: figR.x + figR.w, y1: figR.y + figR.h };
    const avoid = fig.obs.boxes;
    for (const w of work) {
      for (const p of w.pieces) {
        p.entries = p.entries.flatMap((e): Entry[] => {
          if (e.t !== "ring") return [e];
          const ring = ringAlong(e.a, e.b, R, avoid);
          return ring ? [ring.stroke("accent", "normal", { fill: "tint" })] : [];
        });
      }
    }
  }
  const notes = work.map((w) => w.notes.flatMap(noteRows));

  const rowsH = (rows: Row[]) => rows.reduce((h, r) => h + r.h, 0);
  const total = work.reduce((h, w, i) => h + rowsH(w.writeRows) + rowsH(notes[i]), 0);
  const height = withFigure
    ? BOARD.maxHeight
    : Math.min(BOARD.maxHeight, Math.max(BOARD.minHeight, 2 * BOARD.margin + total));
  const lines: Rect = withFigure
    ? {
        x: BOARD.margin,
        y: BOARD.margin + BOARD.figureHeight + BOARD.gap,
        w: W_LINES,
        h: BOARD.maxHeight - 2 * BOARD.margin - BOARD.figureHeight - BOARD.gap,
      }
    : { x: BOARD.margin, y: BOARD.margin, w: W_LINES, h: height - 2 * BOARD.margin };

  let y = lines.y;
  let lastBottom = lines.y;
  const placeRows = (rows: Row[]): PlacedRow[] => rows.map((r) => {
    const top = y;
    y += r.h;
    return { ...r, x: lines.x + ROW_INSET, base: r2(top + (r.h - (r.box.asc + r.box.desc)) / 2 + r.box.asc), top };
  });
  const written = new Map<number, PlacedRow[]>();
  const steps: LaidStep[] = work.map((w, i) => {
    const pw = placeRows(w.writeRows);
    const pn = placeRows(notes[i]);
    written.set(w.n, pw);
    if (pw.length || pn.length) lastBottom = y;
    const shift = r2(Math.min(0, lines.y + lines.h - lastBottom));
    const visible: Box = { x0: lines.x, y0: lines.y - shift, x1: lines.x + lines.w, y1: lines.y + lines.h - shift };
    const pieces: LaidPiece[] = [];
    for (const p of w.pieces) {
      let strokes: Stroke[];
      if (p.kind === "write") strokes = pw.flatMap(rowStrokes);
      else if (p.target) {
        const s = lineTargetStroke(p.target, w.n, written, b.steps, visible);
        strokes = s ? [s] : [];
      } else strokes = p.entries.filter((e): e is Stroke => e.t !== "label" && e.t !== "ring");
      if (strokes.length) pieces.push({ id: p.id, kind: p.kind, layer: p.layer, strokes });
    }
    if (pn.length) pieces.push({ id: `s${w.n}n`, kind: "note", layer: "lines", strokes: pn.flatMap(rowStrokes) });
    return { n: w.n, say: w.say, plain: w.plain, shift, pieces };
  });

  return {
    v: 1,
    width: BOARD.width,
    height,
    figure: figR,
    lines,
    notToScale: !!fig && fig.notToScale,
    steps,
  };
}
