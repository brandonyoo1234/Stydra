/**
 * The whiteboard's drawing (w66): a laid-out board as one SVG, with the
 * current step part-drawn.
 *
 * It draws only what lib/whiteboard/layout.ts placed. Every coordinate, size
 * and anchor is the layout's; this file decides how a stroke looks and how
 * much of it is showing, nothing about where it goes. Stacked fractions,
 * raised powers and radicals arrive already typeset as text at their own
 * sizes plus path strokes for the bars, so "clean maths" here is drawing those
 * exactly where they were put, crisply, with nothing snapped or nudged.
 *
 * How a stroke is revealed (SPEC 6):
 * - a solid path by `stroke-dashoffset` over `pathLength="1"`, so one dash
 *   the length of the whole path slides into view whatever its real length;
 * - a dashed path cannot use its own dash array for that, so its dashes stay
 *   as they are and a mask holding a solid copy is what draws;
 * - text by a clip rectangle widening left to right to the estimated `w`;
 * - a dot by popping its radius.
 * A stroke at 0 is not in the markup at all, so nothing half-hidden can show
 * through a round cap; a stroke at 1 carries no reveal attributes.
 *
 * Colours are theme variables only, so all five themes draw it with nothing
 * per theme here. (The mask's white is luminance for the mask, not ink.)
 */
import type { ReactNode } from "react";
import {
  BOARD_FONT,
  STROKE,
  type Ink,
  type LaidBoard,
  type LaidPiece,
  type PathStroke,
  type Stroke,
  type TextStroke,
  type DotStroke,
} from "@/lib/whiteboard/types";

export const INK: Record<Ink, string> = {
  ink: "var(--text)",
  accent: "var(--accent)",
  soft: "var(--muted)",
};

/** The highlight wash: the accent at 12%. */
export const TINT_OPACITY = 0.12;

/** A dashed path's own pattern, in board units, as multiples of its width. */
const DASH = 2.6;

const round = (v: number) => Math.round(v * 1000) / 1000;

function pathStroke(s: PathStroke, p: number, id: string, height: number, width: number): ReactNode {
  const w = STROKE[s.weight];
  const tint = s.fill === "tint";
  const common = {
    d: s.d,
    fill: tint ? INK.accent : "none",
    fillOpacity: tint ? round(TINT_OPACITY * p) : undefined,
    stroke: INK[s.ink],
    strokeWidth: w,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (s.dashed) {
    const dash = `${round(w * DASH)} ${round(w * DASH)}`;
    if (p >= 1) return <path key={id} {...common} strokeDasharray={dash} />;
    const mask = `${id}-m`;
    return (
      <g key={id}>
        <mask id={mask} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
          <path
            d={s.d}
            fill="none"
            stroke="white"
            strokeWidth={w + 4}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={round(1 - p)}
          />
        </mask>
        <path {...common} strokeDasharray={dash} mask={`url(#${mask})`} />
      </g>
    );
  }
  return (
    <path
      key={id}
      {...common}
      pathLength={1}
      strokeDasharray={p < 1 ? "1 1" : undefined}
      strokeDashoffset={p < 1 ? round(1 - p) : undefined}
    />
  );
}

/** Where a text's ink starts, from its anchor and estimated width. */
export function textLeft(s: TextStroke): number {
  if (s.anchor === "middle") return s.x - s.w / 2;
  if (s.anchor === "end") return s.x - s.w;
  return s.x;
}

/** The board's own paper, drawn round figure text so a grid line or a curve under a number stops short of it. */
export const HALO = "var(--surface)";

function textStroke(s: TextStroke, p: number, id: string, halo: boolean): ReactNode {
  const text = (
    <text
      x={s.x}
      y={s.y}
      fontSize={s.size}
      textAnchor={s.anchor}
      dominantBaseline="alphabetic"
      fill={INK[s.ink]}
      {...(halo ? { stroke: HALO, strokeWidth: 3, strokeLinejoin: "round" as const, paintOrder: "stroke" } : {})}
      clipPath={p < 1 ? `url(#${id}-c)` : undefined}
    >
      {s.text}
    </text>
  );
  if (p >= 1) return <g key={id}>{text}</g>;
  // A little over the box on every side, so a handwriting face's overhang and
  // descenders are not shaved; only the right edge moves.
  const pad = s.size * 0.2;
  return (
    <g key={id}>
      <clipPath id={`${id}-c`}>
        <rect
          x={round(textLeft(s) - pad)}
          y={round(s.y - s.size * 1.2)}
          width={round(s.w * p + pad)}
          height={round(s.size * 1.6)}
        />
      </clipPath>
      {text}
    </g>
  );
}

/** A dot grows in with a small overshoot, the way a pen dab lands. */
export function popRadius(r: number, p: number): number {
  if (p >= 1) return r;
  return round(r * (p + 0.6 * p * (1 - p)));
}

function dotStroke(s: DotStroke, p: number, id: string): ReactNode {
  return (
    <circle
      key={id}
      cx={s.cx}
      cy={s.cy}
      r={popRadius(s.r, p)}
      fill={s.open ? "var(--surface)" : INK[s.ink]}
      stroke={INK[s.ink]}
      strokeWidth={s.open ? STROKE.normal : STROKE.fine}
    />
  );
}

function strokeNode(s: Stroke, p: number, id: string, board: LaidBoard, halo: boolean): ReactNode {
  if (!(p > 0)) return null;
  const q = Math.min(1, p);
  if (s.t === "path") return pathStroke(s, q, id, board.height, board.width);
  if (s.t === "text") return textStroke(s, q, id, halo);
  return dotStroke(s, q, id);
}

export type BoardSvgProps = {
  board: LaidBoard;
  /** The step being shown, 1-based: earlier steps are whole, later ones absent. */
  current: number;
  /** The current step's stroke progress, per piece per stroke; null: whole. */
  frame: number[][] | null;
  /** No easing on the lines layer's shift. */
  reduced: boolean;
  /** Unique in the document: prefixes every clip and mask id. */
  uid: string;
  label: string;
};

export function BoardSvg({ board, current, frame, reduced, uid, label }: BoardSvgProps) {
  const layers: Record<"figure" | "lines", ReactNode[]> = { figure: [], lines: [] };
  for (const step of board.steps) {
    if (step.n > current) break;
    const live = step.n === current ? frame : null;
    step.pieces.forEach((piece: LaidPiece, i) => {
      const nodes = piece.strokes.map((s, j) =>
        strokeNode(s, live ? (live[i]?.[j] ?? 0) : 1, `${uid}-${piece.id}-${j}`, board, piece.layer === "figure"),
      );
      layers[piece.layer].push(
        <g key={piece.id} data-piece={piece.id}>
          {nodes}
        </g>,
      );
    });
  }
  const shift = board.steps.find((s) => s.n === current)?.shift ?? 0;
  const lines = board.lines;
  return (
    <svg
      viewBox={`0 0 ${board.width} ${board.height}`}
      role="img"
      aria-label={label}
      className="block h-auto w-full"
      style={{ aspectRatio: `${board.width} / ${board.height}`, fontFamily: BOARD_FONT }}
    >
      <defs>
        <clipPath id={`${uid}-lines`}>
          <rect x={lines.x} y={lines.y} width={lines.w} height={lines.h} />
        </clipPath>
      </defs>
      <g data-layer="figure">{layers.figure}</g>
      <g data-layer="lines" clipPath={`url(#${uid}-lines)`}>
        <g
          data-shift={shift}
          style={{
            transform: `translateY(${shift}px)`,
            transition: reduced ? "none" : "transform 300ms ease-in-out",
          }}
        >
          {layers.lines}
        </g>
      </g>
    </svg>
  );
}
