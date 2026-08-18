/**
 * What a document's <head> actually says, as opposed to what it lists.
 *
 * The two are not the same thing. A head is not a set of declarations a
 * browser accumulates — for `viewport` it is a single description, and each
 * tag REPLACES it. Measured in Blink at 375px: a document whose first viewport
 * tag reads `width=device-width, initial-scale=3` and whose second reads
 * `width=device-width` renders at scale 1, not 3. The second tag never mentions
 * initial-scale; it does not have to. Adopting it discards everything the first
 * tag said, and every key left unstated falls back to its own default.
 *
 * So a fact stated twice in a head is a fact stated once, by whichever tag
 * came last — which is why these helpers read a document by its last word on
 * each name rather than its first, and why `restatedHeadFacts` treats a second
 * statement as the defect it is rather than as harmless repetition.
 */

/** One `<meta name=… content=…>`, in the order the document states it. */
export type HeadMeta = { name: string; content: string };

const META = /<meta\b[^>]*>/gi;
const ATTR = (tag: string, attr: string): string | null => {
  const m = new RegExp(`\\b${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? "") : null;
};

/** Every named meta in a document, in document order. Unnamed tags (charset, og:*, http-equiv) are not facts this rule is about. */
export function headMetas(html: string): HeadMeta[] {
  const out: HeadMeta[] = [];
  for (const tag of html.match(META) ?? []) {
    const name = ATTR(tag, "name");
    if (name === null) continue;
    out.push({ name: name.toLowerCase(), content: ATTR(tag, "content") ?? "" });
  }
  return out;
}

/**
 * The names this document states more than once, sorted, deduplicated.
 *
 * Every one of them is a defect, including the ones whose copies agree: a
 * duplicate that agrees today is a duplicate that disagrees the moment one of
 * the two sources changes, and the reader of the source has no way to tell
 * which of the two the browser is reading.
 */
export function restatedHeadFacts(html: string): string[] {
  const seen = new Map<string, number>();
  for (const { name } of headMetas(html)) seen.set(name, (seen.get(name) ?? 0) + 1);
  return [...seen.entries()].filter(([, n]) => n > 1).map(([name]) => name).sort();
}

/**
 * The viewport description the browser ends up with: the LAST viewport tag,
 * split into its keys. Earlier tags contribute nothing at all — not even the
 * keys the last one omits. Returns null when the document states no viewport.
 */
export function effectiveViewport(html: string): Record<string, string> | null {
  const tags = headMetas(html).filter((m) => m.name === "viewport");
  if (tags.length === 0) return null;
  const out: Record<string, string> = {};
  for (const pair of tags[tags.length - 1].content.split(",")) {
    const i = pair.indexOf("=");
    if (i < 0) continue;
    out[pair.slice(0, i).trim().toLowerCase()] = pair.slice(i + 1).trim();
  }
  return out;
}

/**
 * Does this document reach the browser in cover?
 *
 * `env(safe-area-inset-*)` is 0 in every other mode, so this is the single
 * condition under which --safe-top/-bottom/-left/-right in globals.css — and
 * therefore .bottom-nav, .has-bottom-nav, InstallPrompt and loading-wrapper —
 * are anything but a no-op.
 */
export function coversTheSafeArea(html: string): boolean {
  return effectiveViewport(html)?.["viewport-fit"] === "cover";
}
