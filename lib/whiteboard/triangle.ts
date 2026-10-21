/**
 * Solving the triangle the model names (SPEC section 4) from whatever it gave:
 * SSS, SAS, ASA/AAS, a right angle and two sides, SSA (the acute solution),
 * or three angles. Values that disagree by over 1% make it impossible.
 *
 * Vertex i is `vertices[i]`. Side i is the one opposite vertex i, so side 2
 * is the base (vertex 0 to vertex 1), as in the usual a, b, c.
 */
import type { TriangleIn } from "./types";

export type SolvedTriangle = {
  /** Side opposite vertex 0, 1, 2. */
  s: [number, number, number];
  /** Angle at vertex 0, 1, 2, in degrees. */
  deg: [number, number, number];
  /** Only the shape was given (three angles): the size is arbitrary. */
  shapeOnly?: boolean;
};

export type TriangleSolution = SolvedTriangle | "impossible" | "underdetermined";

const RAD = Math.PI / 180;
const TOL = 0.01;

/** Which side `name` is ("AB" or "BA" for vertices A, B): the opposite vertex's index, or -1. */
export function sideIndex(vertices: readonly string[], name: string): number {
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (i !== j && vertices[i] + vertices[j] === name) return 3 - i - j;
    }
  }
  return -1;
}

export function vertexIndex(vertices: readonly string[], name: string): number {
  for (let i = 0; i < 3; i++) if (vertices[i] === name) return i;
  return -1;
}

const near = (a: number, b: number) => Math.abs(a - b) <= TOL * Math.max(Math.abs(a), Math.abs(b), 1e-12);

/** Angles from three sides that satisfy the strict triangle inequality. */
function fromSides(s: [number, number, number]): [number, number, number] | null {
  const [a, b, c] = s;
  if (!(a + b > c && b + c > a && a + c > b)) return null;
  const ang = (o: number, p: number, q: number) =>
    Math.acos(Math.max(-1, Math.min(1, (p * p + q * q - o * o) / (2 * p * q)))) / RAD;
  const A = ang(a, b, c);
  const B = ang(b, a, c);
  return [A, B, 180 - A - B];
}

export function solveTriangle(t: TriangleIn): TriangleSolution {
  const vs = t.vertices;
  const side: (number | undefined)[] = [undefined, undefined, undefined];
  const angle: (number | undefined)[] = [undefined, undefined, undefined];
  for (const sd of t.sides ?? []) {
    if (sd.length === undefined) continue;
    const i = sideIndex(vs, sd.side);
    if (i < 0 || !(sd.length > 0) || !Number.isFinite(sd.length)) return "impossible";
    const had = side[i];
    if (had !== undefined && !near(had, sd.length)) return "impossible";
    side[i] = sd.length;
  }
  for (const an of t.angles ?? []) {
    if (an.deg === undefined) continue;
    const i = vertexIndex(vs, an.at);
    if (i < 0 || !(an.deg > 0 && an.deg < 180)) return "impossible";
    const had = angle[i];
    if (had !== undefined && !near(had, an.deg)) return "impossible";
    angle[i] = an.deg;
  }

  const givenS = side.filter((v) => v !== undefined).length;
  const givenA = angle.filter((v) => v !== undefined).length;
  let solved: SolvedTriangle | null = null;

  if (givenA === 3) {
    const sum = (angle[0] ?? 0) + (angle[1] ?? 0) + (angle[2] ?? 0);
    if (Math.abs(sum - 180) > 0.5) return "impossible";
  }
  if (givenA === 2) {
    const sum = angle.reduce<number>((m, v) => m + (v ?? 0), 0);
    if (!(sum < 180)) return "impossible";
  }

  if (givenS === 3) {
    const s = side as [number, number, number];
    const deg = fromSides(s);
    if (!deg) return "impossible";
    solved = { s, deg };
  } else if (givenA >= 2) {
    const deg = angle.map((v) => v) as (number | undefined)[];
    const known = deg.reduce<number>((m, v) => m + (v ?? 0), 0);
    for (let i = 0; i < 3; i++) if (deg[i] === undefined) deg[i] = 180 - known;
    const d = deg as [number, number, number];
    if (d.some((v) => !(v > 0))) return "impossible";
    if (givenS === 0) {
      const k = 1 / Math.max(...d.map((v) => Math.sin(v * RAD)));
      solved = { s: [Math.sin(d[0] * RAD) * k, Math.sin(d[1] * RAD) * k, Math.sin(d[2] * RAD) * k], deg: d, shapeOnly: true };
    } else {
      const i = side.findIndex((v) => v !== undefined);
      const k = (side[i] as number) / Math.sin(d[i] * RAD);
      solved = { s: [Math.sin(d[0] * RAD) * k, Math.sin(d[1] * RAD) * k, Math.sin(d[2] * RAD) * k], deg: d };
    }
  } else if (givenS === 2 && givenA === 1) {
    const ai = angle.findIndex((v) => v !== undefined);
    const A = angle[ai] as number;
    if (side[ai] === undefined) {
      // SAS: the angle sits between the two known sides.
      const [p, q] = [0, 1, 2].filter((k) => k !== ai).map((k) => side[k] as number);
      const o = Math.sqrt(p * p + q * q - 2 * p * q * Math.cos(A * RAD));
      const s: [number, number, number] = [0, 0, 0];
      for (let k = 0; k < 3; k++) s[k] = k === ai ? o : (side[k] as number);
      const deg = fromSides(s);
      if (!deg) return "impossible";
      solved = { s, deg };
    } else {
      // SSA: the angle faces a known side; take the acute solution.
      const a = side[ai] as number;
      const bi = [0, 1, 2].find((k) => k !== ai && side[k] !== undefined) as number;
      const b = side[bi] as number;
      const sinB = (b * Math.sin(A * RAD)) / a;
      if (sinB > 1 + 1e-9) return "impossible";
      const B = Math.asin(Math.min(1, sinB)) / RAD;
      const C = 180 - A - B;
      if (!(C > 1e-9)) return "impossible";
      const ci = 3 - ai - bi;
      const c = (a * Math.sin(C * RAD)) / Math.sin(A * RAD);
      const s: [number, number, number] = [0, 0, 0];
      const deg: [number, number, number] = [0, 0, 0];
      s[ai] = a; s[bi] = b; s[ci] = c;
      deg[ai] = A; deg[bi] = B; deg[ci] = C;
      solved = { s, deg };
    }
  } else {
    return "underdetermined";
  }

  // Everything given has to agree with what was solved.
  for (let i = 0; i < 3; i++) {
    const gs = side[i];
    if (gs !== undefined && !solved.shapeOnly && !near(gs, solved.s[i])) return "impossible";
    const ga = angle[i];
    if (ga !== undefined && !near(ga, solved.deg[i])) return "impossible";
  }
  return solved;
}

/**
 * Vertex positions in the triangle's own units, y up: vertex 0 at the
 * origin, vertex 1 along +x, vertex 2 above the base.
 */
export function trianglePoints(t: SolvedTriangle): [[number, number], [number, number], [number, number]] {
  const c = t.s[2];
  const b = t.s[1];
  const A = t.deg[0] * RAD;
  return [[0, 0], [c, 0], [b * Math.cos(A), b * Math.sin(A)]];
}

/** A stand-in shape when the triangle cannot be solved: 3-4-5 with the right angle where it was asked for, else 5-6-7. */
export function standInTriangle(rightAt: number): SolvedTriangle {
  if (rightAt >= 0 && rightAt < 3) {
    const s: [number, number, number] = [0, 0, 0];
    const others = [0, 1, 2].filter((k) => k !== rightAt);
    s[rightAt] = 5; s[others[0]] = 3; s[others[1]] = 4;
    const deg = fromSides(s) as [number, number, number];
    return { s, deg, shapeOnly: true };
  }
  const s: [number, number, number] = [5, 6, 7];
  return { s, deg: fromSides(s) as [number, number, number], shapeOnly: true };
}
