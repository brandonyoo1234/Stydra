/**
 * What a pack id is — decided once, for the routes and the screens both.
 *
 * `/pack/[id]` and `/api/pack/[id]` are handed a path segment, which is a
 * string, and a pack id is an integer. Turning one into the other looks like a
 * detail and had four different answers in this codebase: `Number()` in the two
 * API routes, `parseInt()` on the pack screen's writes, the raw string on its
 * reads, and `Number(id) || 0` in its mock branch.
 *
 * `Number()` is the right one and the routes already said why in a comment —
 * `parseInt("12abc")` is 12 and `parseInt("1e3")` is 1, so a screen that reads
 * its path that way can be pointed at one pack and made to write to another.
 * They just said it twice, in two files, and the screen said something else.
 */
export function packIdFrom(raw: string): number | null {
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
