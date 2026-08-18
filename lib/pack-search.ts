/**
 * What the dashboard's search box does, for every list of packs it sits above.
 *
 * There is one search field on that screen and it is drawn above both grids —
 * the packs the student made and the packs somebody shared with them — so it
 * is a claim about both. It only ever filtered the owned one, and the two
 * grids do not sit far enough apart for that to go unnoticed: a student with
 * three packs of their own and a class group's five typed "bio", watched the
 * owned grid empty, read "No packs match “bio”", and three inches below it the
 * Shared-with-me grid went on listing Biology 101 — one screen naming the pack
 * it had just said it could not find. A student whose whole library is shared
 * had it worse and more quietly: `packs` is empty for them forever, so the box
 * did nothing at all no matter what they typed.
 *
 * The rule lives here rather than at each grid for the reason the screen just
 * gave. A second copy of "trim, fold case, substring" is a second chance for
 * two lists under one box to disagree about what the student typed, and the
 * first copy of it had already grown into that.
 *
 * Case-folded and trimmed because a search box is typed into, not composed:
 * "Bio " and "bio" are the same request. Substring rather than prefix because
 * a pack is called "Unit 4 — Photosynthesis" and the word the student
 * remembers is in the middle of it.
 *
 * The order of `list` is kept exactly. Both grids are ordered by something the
 * student can see — the owned one by exam date, the shared one newest-first —
 * and a filter is not a sort.
 *
 * An empty query returns the very list it was given, not a copy, so an
 * untouched box costs nothing and a `useMemo` around this has something stable
 * to hand back.
 */
export function matchingPacks<T extends { title: string }>(
  list: readonly T[],
  search: string,
): readonly T[] {
  const q = search.trim().toLowerCase();
  if (!q) return list;
  return list.filter((p) => p.title.toLowerCase().includes(q));
}
