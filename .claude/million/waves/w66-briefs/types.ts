/**
 * The tutor whiteboard's contract (w66): what the model sends, what the layout
 * hands the renderer, and the few numbers and estimates both ends must share.
 *
 * Copied byte for byte to lib/whiteboard/types.ts by both the engine and the
 * renderer, so it imports nothing and compiles on its own. The spec beside the
 * wave script (SPEC.md) says what every field means; this file is the shape.
 *
 * Two halves, and neither leaks into the other:
 *
 *   BoardIn ... the model's JSON. Names and values only: a function and its x
 *               range, a triangle's side lengths and angles, a number line's
 *               range. NEVER a coordinate on the board.
 *   LaidBoard . what lib/whiteboard/layout.ts makes of it after
 *               lib/whiteboard/validate.ts: every coordinate in board units
 *               inside one fixed-width viewBox. The renderer draws only this.
 *
 * ASCII only, so no source-scanning test has to learn this file: a character
 * the board draws is written as an escape.
 */

// -- Sizes, in board units ---------------------------------------------------

/** The viewBox is `0 0 BOARD.width height`; one unit is about one CSS pixel on a 360px phone. */
export const BOARD = {
  width: 360,
  /** The tallest a board may be; a board with a figure is always this tall. */
  maxHeight: 480,
  /** The shortest a figureless board may be. */
  minHeight: 160,
  /** Even margin on every side, and the inset of the figure's own frame. */
  margin: 16,
  /** Height of the figure region when a board has one: y = margin .. margin + figureHeight. */
  figureHeight: 232,
  /** Space between the figure region and the written lines below it. */
  gap: 12,
  /** Distance between the baselines of two written rows. */
  lineHeight: 34,
  /** A row holding a stacked fraction, or a radical over one. */
  tallLineHeight: 50,
  /** A written line's text size, and the smallest it may shrink to before it wraps. */
  textSize: 20,
  minTextSize: 15,
  /** Labels on the figure (vertex names, side lengths, force names, point labels). */
  labelSize: 15,
  /** Axis and number-line tick numbers. */
  tickSize: 12,
  /** Smallest clear space kept between two placed labels, and between a label and a stroke. */
  clearance: 3,
} as const;

/** Stroke widths in board units. The renderer uses round caps and joins on every path. */
export const STROKE = {
  fine: 1.25,
  normal: 2.25,
  bold: 3.25,
} as const;

/** What the validator allows. Anything past these makes that one step plain text. */
export const LIMITS = {
  steps: 8,
  piecesPerStep: 6,
  piecesTotal: 24,
  sayChars: 280,
  writeChars: 80,
  labelChars: 24,
  /** A vertex, force or point name: "A", "N", "F1", "P". */
  nameChars: 12,
  exprChars: 120,
  exprNodes: 200,
  /** Nesting of fractions, powers and roots inside one written line. */
  mathDepth: 3,
  plotsPerBoard: 3,
  forces: 6,
  numberLinePoints: 8,
  /** |value| for every number the model sends (lengths, ranges, values). */
  absValue: 1e6,
  /** Samples a plotted function is evaluated at across its x range. */
  samples: 400,
} as const;

/** How long drawing takes. Exported so the renderer and w67's speech sync agree. */
export const TIMING = {
  /** Pen speed for a path: board units per millisecond. */
  unitsPerMs: 0.45,
  /** Writing speed for text. */
  msPerChar: 55,
  minStrokeMs: 140,
  maxStrokeMs: 1100,
  /** Pause after each stroke, and after each piece. */
  strokeGapMs: 90,
  pieceGapMs: 220,
  /** A dot appears in this long. */
  dotMs: 120,
} as const;

/**
 * The board's handwriting: system faces only, never a font fetch. Chalkboard
 * SE (macOS, iOS), Segoe Print and Ink Free (Windows); everything else falls
 * to the app's already-loaded display and sans faces and the reader's CJK.
 * The CSS variables are the ones app/layout.tsx and globals.css define.
 */
export const BOARD_FONT =
  '"Chalkboard SE", "Segoe Print", "Ink Free", var(--font-display), var(--font-geist-sans), var(--font-sinhala), var(--font-devanagari), var(--font-jp), var(--font-sc), var(--font-kr), sans-serif';

// -- What the model sends ----------------------------------------------------

export type BoardIn = {
  v: 1;
  steps: StepIn[];
};

export type StepIn = {
  /** What is said while this step draws. Plain sentences; spoken by lib/speech.ts in w67. */
  say: string;
  /** The line written on the board, in board maths (SPEC.md, "Written maths"). */
  write?: string;
  /** Pieces drawn in this step, in order. */
  draw?: PieceIn[];
};

/**
 * A thing on the figure, by name. One of:
 * - a name the figure defines: a triangle vertex ("A") or side ("AB"), a
 *   circle's centre, a force ("W"), a plot's label ("f"), a number-line
 *   point's label;
 * - "O", the origin of the axes;
 * - a graph point "(2, -1)" in the axes' own values, when the board has axes;
 * - a plain number "3" on a number line.
 */
export type Ref = string;

/**
 * What an underline, highlight or box goes around.
 * Omitted: this step's own written line.
 * `step`: an earlier (or this) step's written line, 1-based.
 * `text`: only the run of that line equal to `text` (first occurrence).
 * `ref`: a thing on the figure.
 */
export type Target =
  | { step?: number; text?: string }
  | { ref: Ref };

export type LineIn = { kind: "line"; from: Ref; to: Ref; dashed?: boolean; label?: string };
export type ArrowIn = { kind: "arrow"; from: Ref; to: Ref; label?: string };
/** A geometric circle as the figure. `radius` is a value, drawn to fill the figure. */
export type CircleIn = { kind: "circle"; radius: number; center?: string; label?: string; show?: "radius" | "diameter" };
/** A box drawn round a target: the final answer, usually. */
export type BoxIn = { kind: "box"; target?: Target };
export type SideIn = {
  /** Two of the triangle's vertex names, in either order: "AB". */
  side: string;
  length?: number;
  /** What is written on the side; defaults to the length. "x" for an unknown. */
  label?: string;
};
export type AngleSpec = {
  /** A vertex name. */
  at: string;
  deg?: number;
  /** What is written in the angle; defaults to the degrees. */
  label?: string;
};
export type TriangleIn = {
  kind: "triangle";
  /** Base left, base right, apex. Distinct names. */
  vertices: [string, string, string];
  sides?: SideIn[];
  angles?: AngleSpec[];
};
/** Marks an angle of the triangle already drawn; a 90 degree angle is a small square. */
export type AngleIn = { kind: "angle"; at: string; label?: string };
export type LabelIn = { kind: "label"; at: Ref; text: string };
/** Circle-this: a loose ellipse round the target. */
export type HighlightIn = { kind: "highlight"; target?: Target };
export type UnderlineIn = { kind: "underline"; target?: Target };
export type AxesIn = {
  kind: "axes";
  x: [number, number];
  /** Omitted: chosen from the plots on these axes. */
  y?: [number, number];
  xLabel?: string;
  yLabel?: string;
  grid?: boolean;
};
export type PlotIn = {
  kind: "plot";
  /** In the safe expression grammar (SPEC.md, "Expressions"), in x. */
  fn: string;
  /** Omitted: the axes' x range. */
  x?: [number, number];
  label?: string;
  /** x values to put a dot on the curve at. */
  mark?: number[];
};
export type NumberPointIn = { value: number; label?: string; open?: boolean };
/** At least one end. A missing end runs off the line with an arrowhead. */
export type ShadeIn = { from?: number; to?: number; fromOpen?: boolean; toOpen?: boolean };
export type NumberLineIn = {
  kind: "numberline";
  from: number;
  to: number;
  /** Tick spacing; omitted: a tidy one. */
  step?: number;
  points?: NumberPointIn[];
  shade?: ShadeIn;
};
/** Along or across an incline, when the force diagram has one; otherwise compass words. */
export type Direction = "up" | "down" | "left" | "right" | "upslope" | "downslope" | "normal";
export type ForceIn = {
  name: string;
  /** A word, or degrees anticlockwise from pointing right. */
  dir: Direction | number;
  /** Relative size; equal sizes draw equal. Default 1, allowed 0.1 to 10. */
  size?: number;
  /** What is written at the arrow's tip; defaults to the name. "W = 20 N". */
  label?: string;
};
export type ForcesIn = {
  kind: "forces";
  /** Written on the body. */
  body?: string;
  surface?: "none" | "floor" | "incline";
  /** Incline angle in degrees, 5 to 75, when surface is "incline". */
  incline?: number;
  forces: ForceIn[];
};

export type PieceIn =
  | LineIn
  | ArrowIn
  | CircleIn
  | BoxIn
  | TriangleIn
  | AngleIn
  | LabelIn
  | HighlightIn
  | UnderlineIn
  | AxesIn
  | PlotIn
  | NumberLineIn
  | ForcesIn;

export type PieceKind = PieceIn["kind"];

/** The fixed set, as a list: anything else is an unknown piece. */
export const PIECE_KINDS: readonly PieceKind[] = [
  "line", "arrow", "circle", "box", "triangle", "angle", "label",
  "highlight", "underline", "axes", "plot", "numberline", "forces",
];

// -- What validation hands layout --------------------------------------------

export type IssueReason =
  | "unknown_piece"
  | "missing_field"
  | "bad_number"
  | "too_long"
  | "too_many_pieces"
  | "impossible_triangle"
  | "bad_expression"
  | "bad_ref"
  | "second_figure"
  | "too_complex";

/** A step after validation. `degraded` set: its `draw` was dropped and it is plain text. */
export type CheckedStep = {
  say: string;
  write?: string;
  draw: PieceIn[];
  degraded?: IssueReason;
};

export type CheckedBoard = { steps: CheckedStep[] };

// -- What layout hands the renderer ------------------------------------------

/** Ink is the theme's text colour, accent its accent, soft its muted colour. */
export type Ink = "ink" | "accent" | "soft";
export type Weight = keyof typeof STROKE;
export type Layer = "figure" | "lines";
export type Rect = { x: number; y: number; w: number; h: number };

export type PathStroke = {
  t: "path";
  /** SVG path data in board units: M, L, Q, C, A and Z only. */
  d: string;
  ink: Ink;
  weight: Weight;
  /** Path length in board units, for timing. */
  len: number;
  dashed?: boolean;
  /** "tint": filled with the accent at low opacity (a highlight's wash). */
  fill?: "none" | "tint";
};

export type TextStroke = {
  t: "text";
  /** Baseline position. */
  x: number;
  y: number;
  size: number;
  text: string;
  ink: Ink;
  anchor: "start" | "middle" | "end";
  /** Estimated width (textWidth below), for the writing wipe. */
  w: number;
};

export type DotStroke = { t: "dot"; cx: number; cy: number; r: number; ink: Ink; open: boolean };

export type Stroke = PathStroke | TextStroke | DotStroke;

export type LaidPiece = {
  /** Unique in the board: "s2p1", "s2w" (a written line), "s3n" (a note). */
  id: string;
  /** "write": a step's written line. "note": text a piece degraded to. */
  kind: PieceKind | "write" | "note";
  layer: Layer;
  /** Drawn in this order. A fraction is numerator, bar, denominator. */
  strokes: Stroke[];
};

export type LaidStep = {
  /** 1-based. */
  n: number;
  say: string;
  /** This step was degraded to text (CheckedStep.degraded was set). */
  plain: boolean;
  /** translateY for the lines layer while this step is current: 0 or negative. */
  shift: number;
  pieces: LaidPiece[];
};

export type LaidBoard = {
  v: 1;
  /** Always BOARD.width. */
  width: number;
  /** Fixed for the life of the board: never changes between steps. */
  height: number;
  /** The figure region, or null for a board of written lines only. */
  figure: Rect | null;
  /** The written lines region; the lines layer is clipped to it. */
  lines: Rect;
  /** Some part of the figure could not be drawn to scale. */
  notToScale: boolean;
  steps: LaidStep[];
};

// -- Shared estimates --------------------------------------------------------

/**
 * A conservative width for `text` at `size`, without a DOM. Layout places by
 * it and the renderer wipes by it, so both must use this one. It overestimates
 * on purpose: the handwriting faces are wide, and a label that is narrower
 * than its box collides with nothing.
 */
export function textWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 32) em += 0.32;
    else if ("il.,:;'|!()[]".includes(ch)) em += 0.34;
    else if (c >= 0x2e80) em += 1.0;
    else if (c >= 0x0d80 && c <= 0x0dff) em += 0.78;
    else if (c >= 0x0900 && c <= 0x097f) em += 0.7;
    else if ("mwMW".includes(ch)) em += 0.9;
    else if (c >= 65 && c <= 90) em += 0.7;
    else em += 0.62;
  }
  return Math.round(em * size * 100) / 100;
}

/** How long one stroke takes to draw, before any speech scaling. */
export function strokeMs(s: Stroke): number {
  const clamp = (ms: number) => Math.min(TIMING.maxStrokeMs, Math.max(TIMING.minStrokeMs, ms));
  if (s.t === "dot") return TIMING.dotMs;
  if (s.t === "text") return clamp([...s.text].length * TIMING.msPerChar);
  return clamp(s.len / TIMING.unitsPerMs);
}

/** A piece's drawing time: its strokes and the gaps between them. */
export function pieceMs(p: LaidPiece): number {
  return p.strokes.reduce((ms, s, i) => ms + strokeMs(s) + (i > 0 ? TIMING.strokeGapMs : 0), 0);
}

/** A step's drawing time: its pieces and the gaps between them. */
export function stepMs(s: LaidStep): number {
  return s.pieces.reduce((ms, p, i) => ms + pieceMs(p) + (i > 0 ? TIMING.pieceGapMs : 0), 0);
}

// -- How a screen drives the board (w67 wires speech to this) ----------------

/**
 * Hand the board one of these and it stops keeping its own time: it shows
 * step `step` (1-based) and stretches that step's drawing to `durationMs`
 * (scaled within 0.6x to 2.5x of stepMs). `fraction` is how far the speech
 * for the step has got, 0 to 1, at chunk resolution (lib/speech.ts
 * onProgress); the drawing never lags behind it.
 */
export type BoardDrive = {
  step: number;
  durationMs?: number;
  fraction?: number;
  playing: boolean;
};

export type WhiteboardProps = {
  board: LaidBoard;
  /** Absent: the board plays itself from step 1 on its own clock. */
  drive?: BoardDrive;
  /** The step shown first, 1-based, when not driven. Default 1. */
  initialStep?: number;
  /** Start playing on mount (not driven). Default false: the student presses play. */
  autoPlay?: boolean;
  /** A step finished drawing. */
  onStepEnd?: (n: number) => void;
  /** The student pressed previous, next, replay, play or pause. A driven board reports and waits. */
  onControl?: (control: "previous" | "next" | "replay" | "play" | "pause", step: number) => void;
};
