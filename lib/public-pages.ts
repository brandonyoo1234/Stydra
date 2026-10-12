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
 *
 * "Hand-set" went stale the other way: /terms said July while its prices, its
 * fair-use clause and its yearly plan were written in September and October,
 * because those words live in lib/plan.ts and nobody opens this file to change
 * a price. So the two legal documents take their date from lib/legal-dates.ts,
 * which is also what each page prints as "Last updated", and
 * tests/legal-dates.test.ts keeps a fingerprint of the words beside the date
 * for those two rows and for /try, /free-flashcard-maker and /pdf-to-flashcards
 * — it fails when the words move and the date does not.
 */

import { LOCALES, bcp47, localeHomePath, type Locale } from "./i18n/config";
import { LIBRARY_LISTED, LIBRARY_PATH } from "./public-library";
import { PRIVACY_UPDATED, TERMS_UPDATED } from "./legal-dates";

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
  { path: "/", updated: "2026-10-04", changeFrequency: "weekly", priority: 1 },
  // The no-signup demo is the highest-intent entry point we have.
  { path: "/try", updated: "2026-10-02", changeFrequency: "weekly", priority: 0.9 },
  // The same proof without the demo's one condition — that you have notes on
  // you. Ranks for "what do the flashcards look like", which is the question
  // asked by someone deciding whether to bother.
  { path: "/example", updated: "2026-09-18", changeFrequency: "monthly", priority: 0.85 },
  // Non-branded search intent — someone with this problem who has never heard
  // of Stydra. See components/UseCasePage.tsx.
  { path: "/free-flashcard-maker", updated: "2026-09-23", changeFrequency: "monthly", priority: 0.8 },
  { path: "/pdf-to-flashcards", updated: "2026-09-23", changeFrequency: "monthly", priority: 0.8 },
  { path: "/youtube-to-notes", updated: "2026-09-24", changeFrequency: "monthly", priority: 0.8 },
  { path: "/powerpoint-to-flashcards", updated: "2026-08-31", changeFrequency: "monthly", priority: 0.8 },
  { path: "/handwritten-notes-to-flashcards", updated: "2026-09-24", changeFrequency: "monthly", priority: 0.8 },
  { path: "/vs/turbolearn", updated: "2026-10-12", changeFrequency: "monthly", priority: 0.7 },
  { path: "/vs/anki", updated: "2026-08-31", changeFrequency: "monthly", priority: 0.7 },
  { path: "/vs/solvely", updated: "2026-08-31", changeFrequency: "monthly", priority: 0.7 },
  { path: "/vs/quizlet", updated: "2026-09-24", changeFrequency: "monthly", priority: 0.7 },
  /**
   * The curated pack shelf, submitted only while it has something on it.
   *
   * `/library` is a directory: with an empty `CURATED` it is a heading and an
   * apology, and submitting that is Search Console's soft 404 on a property
   * this repo has already collected two property-wide errors against. So it
   * enters this list on the same condition it becomes indexable at all — see
   * `LIBRARY_LISTED` in lib/public-library.ts, which is also what the page's
   * own `robots` reads, and tests/crawl-contract.test.ts for the check that
   * the two cannot come apart.
   *
   * Bump `updated` when the shelf changes, which is what a crawler is being
   * told this date means. Below the use-case pages: those answer a search, this
   * one is an index of other pages.
   */
  ...(LIBRARY_LISTED
    ? [{ path: LIBRARY_PATH, updated: "2026-09-18", changeFrequency: "monthly" as const, priority: 0.6 }]
    : []),
  { path: "/privacy", updated: PRIVACY_UPDATED, changeFrequency: "yearly", priority: 0.2 },
  { path: "/terms", updated: TERMS_UPDATED, changeFrequency: "yearly", priority: 0.2 },
  /**
   * The translated landing pages.
   *
   * Built from `LOCALES` rather than typed out, so a language added to the app
   * is a language in the sitemap. The alternative is nine lines that have to be
   * remembered, and the failure when they aren't is silent: the page renders,
   * the route works, and nothing ever asks Google to look at it.
   *
   * `weekly` and 0.8 — the same words as the homepage, so the same freshness,
   * one step below it because the homepage is the one that should win for a
   * branded search in any language.
   */
  ...LOCALES.filter((l) => l !== "en").map((l) => ({
    path: localeHomePath(l),
    updated: "2026-10-04",
    changeFrequency: "weekly" as const,
    priority: 0.8,
  })),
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

/**
 * The hreflang cluster: every language this pitch exists in, and where.
 *
 * Ten pages that say the same thing in ten languages are, to a crawler with no
 * further information, ten pages competing for the same query — and the one it
 * picks is the one it saw first, for everybody. `alternates.languages` is what
 * turns that into one page with ten renderings: it tells Google these are the
 * same content, and which reader each is for.
 *
 * **The map has to be reciprocal or it is ignored.** Google drops an hreflang
 * annotation that the page it points at does not return: `/es` claiming `/fr`
 * as its French alternate counts for nothing unless `/fr` claims `/es` back.
 * That is a ten-by-ten grid of claims, and hand-writing it is how nine of the
 * hundred go missing. So every page in the cluster — including `/` — gets this
 * same map, whole, and reciprocity is a property of there being one function
 * rather than something a test has to go and check. (There is a test anyway;
 * see tests/locale-pages.test.ts.)
 *
 * **Bare language codes, not the BCP-47 tags.** `bcp47()` gives `es-ES`,
 * which is right for Intl — it picks the date format — and wrong here, where it
 * means *Spanish as read in Spain* and quietly excludes every Spanish speaker
 * in Latin America, who outnumber them nine to one. hreflang is a targeting
 * statement; the broad form is the one that matches the audience. Same story
 * for `pt`, which must not be narrowed to `pt-BR` when it would rather also be
 * read in Portugal.
 *
 * **`x-default` points at the English page**, which is what it is for: the
 * fallback shown to a reader whose language is none of the ten.
 *
 * Absolute URLs, unlike the canonical beside them. Next resolves a relative
 * alternate against `metadataBase` with `new URL(path, base)`, which renders
 * `"/"` as `https://stydra.xyz/` — the trailing slash `canonicalUrl` exists to
 * keep out, reappearing in the annotation that has to match the other pages'
 * canonicals exactly.
 */
export function hreflangAlternates(): Record<string, string> {
  return {
    ...Object.fromEntries(LOCALES.map((l) => [l, canonicalUrl(localeHomePath(l))])),
    "x-default": canonicalUrl("/"),
  };
}

/** The `alternates` block for one page of the translated-landing cluster. */
export function localeAlternates(locale: Locale): {
  canonical: string;
  languages: Record<string, string>;
} {
  return { canonical: localeHomePath(locale), languages: hreflangAlternates() };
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
 * The image is the third thing that block replaces, and it is the one that
 * cannot be inherited *or* forgotten. `opengraph-image.tsx` is a file
 * convention, and Next fills `openGraph.images` from it only when the page's
 * own metadata object has no `images` key —
 *
 *     if (openGraph && !source?.openGraph?.hasOwnProperty('images')) …
 *
 * (`mergeStaticMetadata`, and the same line again for `twitter`). It is
 * `hasOwnProperty`, so even `images: undefined` suppresses the generated card.
 * So the two facts pull opposite ways: a page whose segment generates a card
 * must name no images at all, and a page whose segment generates none must name
 * the site's, because the root layout's `images` went the way of its `url` the
 * moment the page declared an `openGraph` of its own.
 *
 * Which is why the caller does not choose. `GENERATED_CARDS` below says which
 * routes draw their own, and tests/share-card.test.ts holds that list to the
 * `opengraph-image.tsx` files actually on disk.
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
  /**
   * The language the page is written in, for `og:locale` — stated only by a
   * page that is one of several language versions of itself. `/` is: it is the
   * English member of the ten landings, and the other nine each name theirs
   * (`es_ES` … `si_LK`), so the one that said nothing was the odd one out of
   * its own cluster. A page with no translated twin leaves it unset and emits
   * no tag, as before.
   */
  locale?: Locale;
};

/**
 * The homepage's generated card — the preview shown by a page that draws none
 * of its own. Relative; Next resolves it against `metadataBase`.
 *
 * Every field is stated. `twitter:card: summary_large_image` with no image
 * behind it renders as an empty box the width of the message, which is worse
 * than the small card the absent declaration would have given.
 */
export const SITE_CARD = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "Stydra — Stop re-reading. Start remembering.",
} as const;

/**
 * The routes whose segment holds an `opengraph-image.tsx`, and so draw a card
 * of their own for Next to merge in.
 *
 * A page here must leave `images` unset; a page not here must set it. Getting
 * that backwards is silent both ways — name images on `/try` and its own card
 * is replaced by the generic one, omit them on `/terms` and the link previews
 * as a blank rectangle — so neither is left to a caller, and the list is
 * checked against the files on disk rather than trusted.
 */
const GENERATED_CARDS: readonly string[] = [
  "/",
  "/try",
  "/example",
  "/free-flashcard-maker",
  "/pdf-to-flashcards",
  "/youtube-to-notes",
  "/powerpoint-to-flashcards",
  "/handwritten-notes-to-flashcards",
  "/vs/turbolearn",
  "/vs/anki",
  "/vs/solvely",
  "/vs/quizlet",
];

/** Whether the segment rendering `path` draws its own preview card. */
export function drawsOwnCard(path: string): boolean {
  return GENERATED_CARDS.includes(path.replace(/\/+$/, "") || "/");
}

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
    locale?: string;
    url: string;
    title: string;
    description: string;
    images?: [typeof SITE_CARD];
  };
  twitter: {
    card: "summary_large_image";
    title: string;
    description: string;
    images?: [typeof SITE_CARD];
  };
} {
  // Present or absent, never present-and-undefined: Next tests the key with
  // `hasOwnProperty`, so `images: undefined` reads as "this page states its own
  // images" and suppresses the card the segment generated.
  const card = drawsOwnCard(share.path) ? {} : { images: [SITE_CARD] as [typeof SITE_CARD] };
  return {
    alternates: { canonical: share.path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      // Open Graph spells the tag `language_TERRITORY`. Absent, not undefined,
      // for a page that names no language.
      ...(share.locale ? { locale: bcp47(share.locale).replace("-", "_") } : {}),
      url: canonicalUrl(share.path),
      title: share.title,
      description: share.description,
      ...card,
    },
    twitter: {
      card: "summary_large_image",
      title: share.title,
      description: share.tweet ?? share.description,
      ...card,
    },
  };
}

/**
 * The head and the card of a route whose entire content is a report that
 * something is missing or unreachable.
 *
 * Every other screen in this app states its own `title` and `description` —
 * twenty-four layouts exist for no other reason, and app/dashboard/layout.tsx
 * writes down why: without one *every* screen shares the root title, and a
 * reader with several Stydra tabs open cannot tell them apart. The two screens
 * that say "there is nothing here" were the ones that never got the treatment.
 *
 * So the 404 shipped the homepage's `<title>`, byte for byte — "Stydra — Stop
 * re-reading. Start remembering." — on the one page whose whole job is to tell
 * a reader they are not where they meant to be. `app/not-found.tsx` exported no
 * metadata at all (a client component cannot), so the root layout's defaults
 * reached it whole: the homepage's title, the homepage's description, the
 * homepage's `og:title`, and, through `mergeStaticMetadata`, the homepage's
 * generated card. `/offline` had a title of its own and nothing else, so it
 * kept the other four.
 *
 * The card is the half that leaves the app. A dead link pasted back into the
 * group chat it came from — a share URL copied short, an address typed by hand,
 * a route that has since moved — unfurled as a full-bleed
 * `summary_large_image` promising flashcards in seconds. The preview asserted
 * the link worked, in the one place where a reader could still have been warned
 * before clicking it.
 *
 * Hence: the words the page is about, in the head and on the card alike, and
 * **no image**. `images: []` rather than an omitted key, because
 * `mergeStaticMetadata` tests `hasOwnProperty` — an absent key is how the root
 * segment's `opengraph-image.tsx` got onto these two pages in the first place.
 * And `summary` rather than `summary_large_image`, because a large card with no
 * image behind it is an empty rectangle the width of the message; a failure
 * has no picture, so it should not claim the space for one. See
 * tests/share-card.test.ts for the other half of that rule.
 *
 * No `url`, deliberately, and unlike `shareMeta`. These pages render at
 * whatever address failed, not at an address of their own — `/offline` answers
 * every navigation the service worker could not, and a 404 is by definition at
 * a URL that is not a page. There is no one address either of them *is*, so
 * neither claims one.
 *
 * `robots` is not set here. Next already emits `noindex` on the not-found page
 * itself, and `/offline` states its own in its page so that the text-reading
 * guard in tests/crawl-contract.test.ts can find it where it finds every other
 * one.
 */
export function failureMeta(page: { title: string; description: string }): {
  title: string;
  description: string;
  openGraph: {
    type: "website";
    siteName: string;
    title: string;
    description: string;
    images: [];
  };
  twitter: {
    card: "summary";
    title: string;
    description: string;
    images: [];
  };
} {
  return {
    title: page.title,
    description: page.description,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: page.title,
      description: page.description,
      images: [],
    },
    twitter: {
      card: "summary",
      title: page.title,
      description: page.description,
      images: [],
    },
  };
}
