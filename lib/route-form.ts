/**
 * Which of `prefixes` a path puts somebody's id behind, however the path is
 * spelled — or null when it puts one behind none of them. `redactPath` in
 * lib/funnel.ts and `redactedPath` in lib/attribution.ts both ask it, each with
 * its own copy of the list, and it errs on the side of finding one: a path
 * redacted that named no one costs a log line its detail, a path kept that did
 * name someone puts their id in a table and in what is relayed to Meta.
 *
 * A path is read three ways, and a prefix found by any of them counts.
 *
 *  1. As written, lowercased: `/pack/…`. This was the whole rule once, and it
 *     stays as the floor — nothing it redacted is kept now. It is also the
 *     router's own reading of the one spelling that matters most: a path
 *     whose separators after the id are escaped. `/pack/<id>%2F..%2F..%2Ftry`,
 *     `/pack/..%2F<id>` and `/pack/<id>%5C..%5Ctry` are all served as the pack
 *     (200 on `next start`, measured), with that string as `location.pathname`.
 *  2. The router's way: split on the literal separators only — a run of `/`
 *     or `\` is one, as `//pack/1` and `/\pack/1` 308 to `/pack/1` — with each
 *     segment's escapes decoded, so `%2e%2e` is the `..` the URL parser
 *     resolves (`/%2e/pack/1` is the pack) while `..%2F1` stays one segment,
 *     as it does for the router. `//pack/..%2F1` is the pack, by a 308.
 *  3. Decoded first, then split: `/%2Fpack%2F123`, `/pack%2F123` and
 *     `/%70ack/123` are 404s, but the id in them is the id, which is the rule
 *     both copies already applied to case (`/PACK/<id>` is a 404 too): what
 *     the page is does not change whose id it is. And /api/events takes
 *     whatever path a client posts.
 *
 * In readings 2 and 3 the dot segments are resolved as they come, and the
 * route is checked after every segment rather than only at the end — the id
 * is in `/%2Fpack%2F1%2F..%2F..` and `/x/../pack/1/../..` even though neither
 * finishes anywhere near a pack. Reading the path through to its end is what
 * let `/pack/<id>%2F..%2F..%2Ftry` go out with its id: decoded and resolved,
 * it is `/try`.
 *
 * Escapes are decoded once, and only the ASCII ones (`%00`–`%7F`), by hand
 * rather than with `decodeURIComponent`: that throws on a malformed or cut-off
 * escape (`/pack/9%E0%A4%A`), and a throw here would take the event that asked
 * with it. Anything else is left exactly as it was written, which is harmless:
 * no prefix has a byte outside ASCII in it. Once, because the router decodes
 * once — `%252F` is the text `%2F`, not a slash.
 *
 * Lowercase, because the prefixes are.
 */
export function idPrefix(path: string, prefixes: readonly string[]): string | null {
  const lower = path.toLowerCase();
  const written = prefixes.find((prefix) => lower.startsWith(prefix));
  if (written !== undefined) return written;
  return (
    passesThrough(path.split(SEPARATORS).map(unescapeAscii), prefixes) ??
    passesThrough(unescapeAscii(path).split(SEPARATORS), prefixes)
  );
}

const SEPARATORS = /[\\/]+/;

function unescapeAscii(s: string): string {
  return s.replace(/%([0-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * The first of `prefixes` the route starts with at any point while `segments`
 * are read in order, dot segments resolved as they come.
 *
 * Only the head of the route is ever joined — as many segments as the longest
 * prefix has, plus the one after it — so a path of thousands of segments costs
 * thousands of short strings, not thousands of long ones.
 */
function passesThrough(segments: string[], prefixes: readonly string[]): string | null {
  const depth = Math.max(0, ...prefixes.map((prefix) => prefix.split("/").length - 1));
  const route: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i].toLowerCase();
    if (segment === "..") route.pop();
    else if (segment !== "." && segment !== "") route.push(segment);
    // A path that ends in a separator, `.` or `..` names a directory: `/pack/`
    // and `/pack/.` are both `/pack/`, and it is the slash the prefixes match.
    if (i > 0 && i === segments.length - 1 && (segment === "" || segment === "." || segment === "..")) route.push("");
    const head = `/${route.slice(0, depth).join("/")}`;
    const found = prefixes.find((prefix) => head.startsWith(prefix));
    if (found !== undefined) return found;
  }
  return null;
}
