/**
 * Tidy ticks for an axis or a number line (SPEC section 4): a step of 1, 2 or
 * 5 x 10^k that gives 4 to 8 ticks inside [min, max], nearest 6 preferred.
 */

/** `v` without float dust: 0.30000000000000004 is 0.3. */
export function tidy(v: number): number {
  const r = Math.round(v * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
}

/** The multiples of `step` inside [min, max]. */
export function ticksAt(min: number, max: number, step: number, cap = 400): number[] {
  if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) return [];
  const eps = step * 1e-7;
  const first = Math.ceil((min - eps) / step);
  const last = Math.floor((max + eps) / step);
  if (last - first + 1 > cap) return [];
  const out: number[] = [];
  for (let k = first; k <= last; k++) out.push(tidy(k * step));
  return out;
}

/** The tidy step niceTicks settles on for [min, max], or 0 for an empty range. */
export function niceStep(min: number, max: number): number {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) return 0;
  const span = max - min;
  const base = Math.floor(Math.log10(span));
  let best = 0;
  let bestScore = Infinity;
  for (let k = base - 2; k <= base + 1; k++) {
    for (const m of [1, 2, 5]) {
      const step = tidy(m * Math.pow(10, k));
      if (!(step > 0)) continue;
      const n = ticksAt(min, max, step).length;
      const score = n >= 4 && n <= 8 ? Math.abs(n - 6) : 100 + Math.min(Math.abs(n - 4), Math.abs(n - 8));
      if (score < bestScore) { best = step; bestScore = score; }
    }
  }
  return best;
}

/** Tidy tick values for [min, max]; [] for an empty or non-finite range. */
export function niceTicks(min: number, max: number): number[] {
  const step = niceStep(min, max);
  return step > 0 ? ticksAt(min, max, step) : [];
}
