/**
 * The ways of spelling an id-bearing path that `idPrefix` (lib/route-form.ts)
 * is held to, shared so that every copy of the rule — `redactPath`,
 * `redactedPath`, and the head script's gate in lib/pixel-boot.ts — is tested
 * over one corpus rather than one each.
 */

/** A route prefix written the ways a person, a keyboard or a link tool might write it. */
export function casings(prefix: string): string[] {
  const word = prefix.slice(1, -1);
  const title = word[0].toUpperCase() + word.slice(1);
  const mixed = [...word].map((c, i) => (i % 2 ? c.toUpperCase() : c)).join("");
  return [word, word.toUpperCase(), title, mixed].map((w) => `/${w}/`);
}

/**
 * Every way of writing `<prefix><id>` that names the same route, or carries the
 * same id past a router that would 404 it. Measured against `next start`:
 * the dot-segment and doubled-slash forms are served as the pack (200, or a
 * 308 to it); the escaped-slash forms are 404s with the id in them — except an
 * escaped separator AFTER the id, which the router leaves inside the id:
 * `/pack/<id>%2F..%2F..%2Ftry`, `/pack/..%2F<id>` and `/pack/<id>%5C..%5Ctry`
 * are each served as the pack (200), with that string as the pathname.
 */
export function spellings(prefix: string, id: string): string[] {
  const out: string[] = [];
  for (const cased of casings(prefix)) {
    const word = cased.slice(1, -1);
    const first = `%${word.charCodeAt(0).toString(16).toUpperCase()}${word.slice(1)}`;
    out.push(
      `/${word}/${id}`, `/${word}/`, `/${word}/${id}/study`,
      `/${word}%2F${id}`, `/${word}%2f${id}`, `/%2F${word}%2F${id}`, `/%2f${word}%2f${id}`, `%2F${word}%2F${id}`,
      `//${word}/${id}`, `///${word}//${id}`, `/\\${word}/${id}`, `/%5C${word}/${id}`,
      `/x/../${word}/${id}`, `/./${word}/${id}`, `/%2e/${word}/${id}`, `/upload/%2E%2E/${word}/${id}`,
      `/${first}/${id}`,
      // The bare route, spelled so only its closing separator makes it the
      // prefix: read as a directory, which is what `/pack/` is.
      `//${word}/`, `/${first}/`, `/x/../${word}/`, `/%2F${word}%2F`, `/${word}%2F`,
      // A cut-off escape after the id: read, not thrown on.
      `/${word}%2F${id}%E0%A4%A`, `/${word}/${id}%`,
      // A traversal after the id. Resolved to the end, each of these is some
      // other page, and the id is still in the string. On `next start` the
      // first three and the fifth are the pack itself (200), `//…/..%2F<id>`
      // and `/\…%2F..%2F..` reach it by a 308, the literal-dot forms are
      // served as /try or / with the id still in the address, and the rest
      // are 404s holding the id.
      `/${word}/${id}%2F..%2F..%2Ftry`, `/${word}/..%2F${id}`, `/${word}/${id}%2f%2e%2e%2f%2e%2e`,
      `/${word}/${id}/..%2F..%2F..`, `/${word}/${id}%5C..%5C..%5Ctry`, `/${word}/${id}/../../try`,
      `//${word}/..%2F${id}`, `/${first}/..%2F${id}`, `/\\${word}/${id}%2F..%2F..`,
      `/%2F${word}%2F${id}%2F..%2F..`, `/x/../${word}/${id}/../..`, `/./${word}/${id}/%2e%2e/%2e%2e/try`,
    );
  }
  return out;
}

/**
 * Paths that hold no id-bearing route prefix followed by a segment, however
 * oddly they are spelled: nothing may redact them, and the pixel may fire from
 * each. Shared by tests/attribution.test.ts and tests/pixel-boot.test.ts.
 */
export const NEAR_MISSES: readonly string[] = [
  "", "/", "/try", "/dashboard", "/packs", "/pack", "/PACK", "/packet/1", "/quizzes/1", "/shared/1",
  "/invites", "/upload?draft=try", "/dashboard/pack/1", "/try/Share/x", "/Packs", "/backpack/7",
  // Spelled oddly, and still not a prefix followed by a segment.
  "/%2Fpacks", "/packs%2F1", "/x/%2e%2e/dashboard", "//dashboard", "/try/../pack", "/dashboard/%2E%2E",
  "/%zz/pack/1", "/%E0%A4%A", "/%", "/pack%", "/x/..%2Fpack", "//pack", "/%2Fpack%2F%2E%2E",
  // Decoded once, as the router decodes: `%252F` is the text `%2F`.
  "/%252Fpack%252F123", "/pack%252F123",
];

/**
 * The route with nothing after it but a dot segment — `/pack/`, `/pack/..`,
 * `/pack/../try` — in every casing. They name no id, and are redacted anyway,
 * because the plain lowercase prefix match redacted them and it is the floor
 * nothing below it may lower.
 */
export function floorForms(prefix: string): string[] {
  return casings(prefix).flatMap((cased) => [cased, `${cased}..`, `${cased}../try`, `${cased}%2e%2e/dashboard`, `${cased}./..`]);
}
