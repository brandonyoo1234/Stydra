/**
 * Placing text on the figure so nothing lands on anything (SPEC section 4,
 * "Labels"): 8 positions round the anchor at increasing distance, the first
 * that keeps BOARD.clearance from every placed text box and every stroke.
 * Strokes are kept as segments, not boxes, so a label may sit inside a
 * parabola's bowl without touching the curve.
 */
import { BOARD } from "./types";
import type { Rect } from "./types";

export type Seg = [number, number, number, number];
export type Box = { x0: number; y0: number; x1: number; y1: number };

export const boxOf = (r: Rect): Box => ({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });

function grow(b: Box, by: number): Box {
  return { x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by };
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Does the segment touch the box? (Liang-Barsky clip.) */
export function segHitsBox(s: Seg, b: Box): boolean {
  const [x0, y0, x1, y1] = s;
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [[-dx, x0 - b.x0], [dx, b.x1 - x0], [-dy, y0 - b.y0], [dy, b.y1 - y0]];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return t0 <= t1;
}

/** Everything already on the figure that a label must keep clear of. */
export class Obstacles {
  boxes: Box[] = [];
  segs: Seg[] = [];
  /** Filled shapes (a tilted block): a label may not sit inside one either. */
  polys: [number, number][][] = [];

  addBox(b: Box) { this.boxes.push(b); }

  addPolyline(pts: [number, number][]) {
    for (let i = 1; i < pts.length; i++) this.segs.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]);
  }

  /** A closed shape: its edges, and its inside. */
  addPolygon(pts: [number, number][]) {
    this.addPolyline([...pts, pts[0]]);
    this.polys.push(pts);
  }

  clear(b: Box): boolean {
    const g = grow(b, BOARD.clearance);
    for (const o of this.boxes) if (overlaps(g, o)) return false;
    for (const q of this.polys) {
      // The box inside the shape (a corner of it in the shape), or round it (a corner of the shape in the box).
      if (q.some(([x, y]) => x >= g.x0 && x <= g.x1 && y >= g.y0 && y <= g.y1)) return false;
      if (inside([g.x0, g.y0], q)) return false;
    }
    for (const s of this.segs) {
      if (Math.max(s[0], s[2]) < g.x0 || Math.min(s[0], s[2]) > g.x1) continue;
      if (Math.max(s[1], s[3]) < g.y0 || Math.min(s[1], s[3]) > g.y1) continue;
      if (segHitsBox(s, g)) return false;
    }
    return true;
  }
}

/** Is `p` inside the polygon `q` (even-odd)? */
function inside(p: [number, number], q: [number, number][]): boolean {
  let n = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const [xi, yi] = q[i];
    const [xj, yj] = q[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) n = !n;
  }
  return n;
}

const DIRS:[number, number][] = [
  [1, 0], [Math.SQRT1_2, -Math.SQRT1_2], [0, -1], [-Math.SQRT1_2, -Math.SQRT1_2],
  [-1, 0], [-Math.SQRT1_2, Math.SQRT1_2], [0, 1], [Math.SQRT1_2, Math.SQRT1_2],
];

/** Distances tried, nearest first. */
const STEPS = [2, 6, 11, 17, 24];

/**
 * Where a w x h box goes round (ax, ay), preferring direction (px, py) (screen
 * units, y down). Returns its top-left, or null when none of the 8 x 5 places
 * is inside `region` and clear.
 */
export function placeBox(
  obs: Obstacles, region: Rect, ax: number, ay: number, w: number, h: number,
  prefer: [number, number] = [1, -1],
): { x: number; y: number } | null {
  const pl = Math.hypot(prefer[0], prefer[1]) || 1;
  const px = prefer[0] / pl;
  const py = prefer[1] / pl;
  const order = DIRS.map((d, i) => ({ d, i, score: -(d[0] * px + d[1] * py) })).sort(
    (a, b) => a.score - b.score || a.i - b.i,
  );
  const dirs: [number, number][] = [[px, py], ...order.map((o) => o.d)];
  const R = boxOf(region);
  for (const dist of STEPS) {
    for (const [dx, dy] of dirs) {
      // The box's near edge sits `dist` from the anchor along the direction.
      const cx = ax + dx * (dist + w / 2);
      const cy = ay + dy * (dist + h / 2);
      const b: Box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
      if (b.x0 < R.x0 || b.y0 < R.y0 || b.x1 > R.x1 || b.y1 > R.y1) continue;
      if (obs.clear(b)) return { x: b.x0, y: b.y0 };
    }
  }
  return null;
}
