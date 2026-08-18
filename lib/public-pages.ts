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

/**
 * Where this app lives, written down once.
 *
 * No trailing slash: this is the origin, and paths below carry their own.
 *
 * It used to be written down fifteen times — `metadataBase` in the root layout,
 * an `openGraph.url`, six `url`/`item` fields across four blocks of JSON-LD, a
 * link in the unsubscribe page, a fallback in the reminder emails. All of them
 * agreed, and nothing held them together: a domain change would come here,
 * because this is the file the sitemap and robots tests point at, and leave
 * `metadataBase` on the old host — which makes *every* `alternates.canonical`
 * in the app wrong at once, and leaves every structured-data `url` disagreeing
 * with the canonical of the page it describes. Google's answer to the first is
 * "Submitted URL not selected as canonical" across the whole property, and to
 * the second is to drop the rich result.
 *
 * So the machine-readable ones all come through here or through `canonicalUrl`
 * below, and tests/site-origin.test.ts holds the rest of the tree to it — with
 * an exemption, and a reason, for each of the three places the address is still
 * spelled out.
 */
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
  { path: "/", updated: "2026-07-28", changeFrequency: "weekly", priority: 1 },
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

/** The name every preview card signs itself with. Written down once. */
export const SITE_NAME = "Stydra";

/**
 * The words one public page puts on a link preview, and the URL it says it is.
 *
 * `og:url` is the address a preview is *of*. Facebook, LinkedIn and Slack read
 * it as the identity of the thing being shared, and Google lists it among the
 * signals it weighs when it picks a canonical. It is therefore a fact about one
 * page, and it was declared once for the whole app: `openGraph.url:
 * SITE_ORIGIN` in the root layout.
 *
 * That is not a default a page falls back to. Next **replaces** a resolved
 * `openGraph` block wholesale when a segment below declares one (see
 * `resolveOpenGraph` — every field is taken from the new object, and `url` is
 * left null when the new object has none), so the site-wide block reaches a
 * page in exactly one case: the page wrote no `openGraph` of its own. `/privacy`
 * and `/terms` are both of those, and both are public, both are submitted in the
 * sitemap, and both declare `rel="canonical"` at their own address. So each
 * shipped a `<head>` naming two different URLs for one page — the canonical
 * saying `/terms`, `og:url` saying the homepage. Pasted into a group chat or a
 * Slack channel, the terms page unfurled as the homepage; to Search Console it
 * is the "Submitted URL not selected as canonical" shape this file already
 * carries two docblocks about.
 *
 * The other half of the same trap is what a partial override silently drops.
 * The five pages that *did* write an `openGraph` wrote `{ title, description,
 * url }` and nothing else, so all five went out with no `og:site_name` and no
 * `og:type` — inherited from nowhere, because there is no inheriting.
 *
 * So a page states its share identity here, once, from its path: the canonical
 * and `og:url` are two renderings of the same `path` rather than two strings
 * that have to be kept equal, and `siteName` and `type` cannot be forgotten
 * because no caller writes them.
 *
 * Images are deliberately not set. `opengraph-image.tsx` is a file convention
 * that Next merges in only when the metadata object does not name
 * `openGraph.images` itself, so naming them here would replace each page's own
 * generated card with whatever this function chose. Six routes have their own
 * (see lib/og-copy.ts); the two legal pages fall back to the root layout's.
 */
export type PageShare = {
  /** Route path, spelled exactly as `PUBLIC_PAGES` spells it. */
  path: string;
  /** `og:title` and `twitter:title`. */
  title: string;
  /** `og:description`. */
  description: string;
  /** `twitter:description`, where the shorter one differs. */
  tweet?: string;
};

/**
 * The `alternates` / `openGraph` / `twitter` triple for one public page.
 *
 * `og:url` is the absolute URL rather than the path: Next resolves a relative
 * `openGraph.url` with `new URL(path, metadataBase)`, which turns `"/"` into
 * `https://stydra.xyz/` — the trailing slash that `canonicalUrl` exists to keep
 * out of the sitemap, back again on the one page it costs most.
 */
export function shareMeta(share: PageShare): {
  alternates: { canonical: string };
  openGraph: {
    type: "website";
    siteName: string;
    url: string;
    title: string;
    description: string;
  };
  twitter: {
    card: "summary_large_image";
    title: string;
    description: string;
  };
} {
  return {
    alternates: { canonical: share.path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: canonicalUrl(share.path),
      title: share.title,
      description: share.description,
    },
    twitter: {
      card: "summary_large_image",
      title: share.title,
      description: share.tweet ?? share.description,
    },
  };
}
