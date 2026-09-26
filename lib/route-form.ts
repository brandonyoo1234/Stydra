/**
 * A pathname read the way the router reads it, for one question only: which
 * route does it name? The answer decides whether a path carries somebody's id
 * — `redactPath` in lib/funnel.ts and `redactedPath` in lib/attribution.ts both
 * ask it before matching their prefixes — so it errs on the side of finding
 * one.
 *
 * Both copies used to match the raw string, lowercased, and so kept the id in
 * every other spelling of the same address. Measured against `next start`:
 *
 *  - `/x/../pack/123`, `/./pack/123` and `/%2e/pack/123` are served as the
 *    pack (200). So is `//pack/123`, `///pack/123` and `/\pack/123`, by a 308
 *    to `/pack/123`. Dot segments are resolved and slash runs — backslashes
 *    included — read as one.
 *  - `/pack%2F123`, `/%2Fpack%2F123` and `/%2FPACK%2F123` are 404s, and so is
 *    `/%70ack/123`. Not pages, but the id in them is the id, which is the rule
 *    both copies already applied to case (`/PACK/<id>` is a 404 too): what the
 *    page is does not change whose id it is. And /api/events takes whatever
 *    path a client posts.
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
export function routeForm(path: string): string {
  const decoded = path.replace(/%([0-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  const segments = decoded.split(/[\\/]+/);
  const route: string[] = [];
  segments.forEach((segment, i) => {
    if (segment === "..") route.pop();
    else if (segment !== "." && segment !== "") route.push(segment);
    // A path that ends in a separator, `.` or `..` names a directory: `/pack/`
    // and `/pack/.` are both `/pack/`, and it is the slash the prefixes match.
    if (i > 0 && i === segments.length - 1 && (segment === "" || segment === "." || segment === "..")) route.push("");
  });
  return `/${route.join("/")}`.toLowerCase();
}
