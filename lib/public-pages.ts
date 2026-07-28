/**
 * The pages a stranger can land on: what each one's URL is, and when its words
 * last changed.
 *
 * Both of those had drifted, and Search Console reports both as errors against
 * the property rather than against a page:
 *
 *  - **The URL.** `app/sitemap.ts` submitted the homepage as
 *    `https://stydra.xyz/` while the homepage itself declares
 *    `rel="canonical" https://stydra.xyz` — Next drops the trailing slash when
 *    it resolves `alternates.canonical: "/"` against `metadataBase`. Same
 *    resource, two different strings, and the string is what "Submitted URL not
 *    selected as canonical" compares. On the one URL that matters most.
 *
 *  - **The date.** Every entry carried `lastModified: new Date()`, so each
 *    build told Google that all eight pages had just changed — including a
 *    privacy policy declared `changeFrequency: "yearly"` two properties later.
 *    Google's stated response to a `lastmod` it can show to be wrong is to
 *    ignore the value for the whole site, which costs the pages that genuinely
 *    did change. A date that has gone a little stale is a far smaller error
 *    than one that is always today.
 *
 * So `updated` is hand-set, and there is no clock in this file on purpose.
 *
 * **Bump `updated` when the words on the page change** — the headline, the
 * copy, the terms. Not when a class name, a colour token or a dependency
 * changes: a crawler that comes back for a restyled paragraph got nothing, and
 * doing that eight times a week is how the value stopped being believed in the
 * first place.
 */

/** No trailing slash: this is the origin, and paths below carry their own. */
export const SITE_ORIGIN = "https://stydra.xyz";

export type PublicPage = {
  /** Route path, leading slash, no trailing slash. `"/"` for the homepage. */
  path: string;
  /** `YYYY-MM-DD`. Deliberately date-only — see the note on precision below. */
  updated: string;
  changeFrequency: "weekly" | "monthly" | "yearly";
  /** Relative to each other only; absolute values mean nothing to a crawler. */
  priority: number;
};

/**
 * Dates are date-only rather than timestamps. `new Date()` used to render as
 * `2026-07-28T10:09:17.072Z`, and millisecond precision on a privacy policy is
 * itself the tell that nothing generated it but a build clock.
 */
export const PUBLIC_PAGES: readonly PublicPage[] = [
  { path: "/", updated: "2026-07-29", changeFrequency: "weekly", priority: 1 },
  // The no-signup demo is the highest-intent entry point we have.
  { path: "/try", updated: "2026-07-28", changeFrequency: "weekly", priority: 0.9 },
  // Non-branded search intent — someone with this problem who has never heard
  // of Stydra. See components/UseCasePage.tsx.
  { path: "/free-flashcard-maker", updated: "2026-07-28", changeFrequency: "monthly", priority: 0.8 },
  { path: "/pdf-to-flashcards", updated: "2026-07-28", changeFrequency: "monthly", priority: 0.8 },
  { path: "/youtube-to-notes", updated: "2026-07-28", changeFrequency: "monthly", priority: 0.8 },
  { path: "/vs/turbolearn", updated: "2026-07-28", changeFrequency: "monthly", priority: 0.7 },
  { path: "/privacy", updated: "2026-07-28", changeFrequency: "yearly", priority: 0.2 },
  { path: "/terms", updated: "2026-07-28", changeFrequency: "yearly", priority: 0.2 },
];

/**
 * The one absolute URL a page is, spelled the way the page spells it.
 *
 * The root collapses to the bare origin because that is what Next emits into
 * `rel="canonical"`, and a sitemap whose `<loc>` disagrees with the page's own
 * canonical is asking Google to pick between them.
 */
export function canonicalUrl(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed ? `${SITE_ORIGIN}${trimmed}` : SITE_ORIGIN;
}
