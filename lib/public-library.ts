/**
 * The packs this site publishes to search engines — and why the list is empty.
 *
 * `/library` is meant to be the one compounding free acquisition channel this
 * product has: a handful of genuinely good study packs, server-rendered, in the
 * sitemap, ranking for the subject a student is searching for. The mechanism is
 * all here and it works the moment an entry is added. There are no entries.
 *
 * ## Why nothing is listed
 *
 * A pack may appear here only if the person whose notes are in it has said it
 * may. Nobody has ever been asked, and three separate facts say so:
 *
 *  1. **The product promises the opposite.** The FAQ on the homepage, in all
 *     ten languages, answers "Is my data private?" with — among other things —
 *     "Packs you choose to share are visible only to the people you share them
 *     with" (`faq.a5` in lib/i18n/dictionaries/en.ts). Putting a shared pack in
 *     a sitemap makes that sentence false for the person who read it.
 *
 *  2. **A share link is not a publication.** The only thing the app offers is
 *     `pack.sharePrompt` — "Studying with classmates? Send them this pack" —
 *     and what it mints is an unguessable id. A student who pressed that gave a
 *     link to the people in their group chat. app/robots.ts already writes the
 *     conclusion down: share pages stay fetchable so the preview renders, and
 *     stay unindexed because "what is on them is a student's own notes … not
 *     this site's pages to put in an index".
 *
 *  3. **There is no column that could hold a yes.** `packs.is_public` does not
 *     exist: PostgREST on the production database answers a select naming it
 *     with `42703 column packs.is_public does not exist` (checked 2026-09-18).
 *     So there is nowhere a consent has ever been recorded, and `share_id`
 *     being non-null is evidence about a link, not about a decision.
 *
 * `share_id IS NOT NULL` is therefore the wrong query and would have been the
 * easy one. An empty shelf that ranks for nothing costs this product nothing.
 * Publishing one stranger's revision notes under our own domain, against a
 * promise they read before uploading them, is not recoverable by deleting the
 * row afterwards — it is in someone else's index by then.
 *
 * ## What makes an entry legitimate
 *
 * Exactly one thing: the owner of the pack was asked, in words, and said yes.
 * Until the opt-in ships (see `.claude/million/owner-items.md` for the
 * migration and the UI sketch), that means the site owner's own packs, chosen
 * by hand, one at a time — and the title and blurb below are written by the
 * person doing the choosing rather than lifted off the row, because a curated
 * shelf is a claim that somebody read the thing.
 */

/** One hand-picked pack, and the words the library lists it under. */
export type CuratedPack = {
  /**
   * `packs.share_id`, spelled exactly as the share URL spells it. This is the
   * whole address: the library link, the sitemap entry and the page's own
   * canonical are all built from it by `sharePath` below, so there is no way
   * for the three to disagree about which URL the pack is.
   */
  shareId: string;
  /**
   * The heading on the shelf. Written by the curator, not read from the row:
   * `packs.title` is model output, and this is the one surface with no person
   * in front of it to notice when the model named a pack after its file.
   */
  title: string;
  /** One line of what is actually in it — this is the search snippet's job. */
  blurb: string;
  /**
   * `YYYY-MM-DD`, hand-set, for the same reason `PUBLIC_PAGES` sets its dates
   * by hand: a `lastmod` that moves on every build is one Google stops
   * believing, for the whole property. Bump it when the pack's cards change.
   */
  updated: string;
};

/**
 * The shelf. Empty, deliberately — see the docblock above.
 *
 * Adding an entry is the entire seeding step: the pack gains a real title and
 * description, `/library` starts listing it and becomes indexable itself, and
 * both URLs enter the sitemap. Nothing else has to be switched on.
 */
export const CURATED: readonly CuratedPack[] = [];

/**
 * How many cards a curated pack has to still have to be worth indexing.
 *
 * Curation is the real gate; this is the one that keeps working after it. A
 * pack whose cards were emptied, or whose row was rebuilt smaller, stops being
 * a page worth submitting the moment that happens, and nobody is going to come
 * back and re-check the shelf. Eight is the point below which a page is a
 * search result that wastes the click — the same no-thin-content rule the
 * use-case pages are written to.
 */
export const MIN_LISTED_CARDS = 8;

/** Where `/library` lives, written once so the sitemap and the page agree. */
export const LIBRARY_PATH = "/library";

/**
 * Whether the library has anything to show.
 *
 * Three things read this and they must not drift: the page's own `robots`, the
 * page's body, and whether `/library` is submitted in the sitemap at all. A
 * page in the sitemap that lists nothing is Search Console's soft 404, and a
 * page full of packs that nobody submitted is the traffic never arriving.
 * tests/crawl-contract.test.ts holds the first and the third together.
 */
export const LIBRARY_LISTED: boolean = CURATED.length > 0;

/** The `robots` block `/library` ships, as a value the tests can ask for. */
export function libraryRobots(): { index: boolean; follow: true } {
  return { index: LIBRARY_LISTED, follow: true };
}

/**
 * A share id's path on this site.
 *
 * Encoded, because a share id is a path segment: a `#` or a `?` in one ends the
 * URL early, and the sitemap would then submit `/share/a` for a page whose
 * canonical is `/share/a%23b` — two spellings of one address, which is the
 * "Submitted URL not selected as canonical" this repo has already been burned
 * by twice. app/share/[share_id]/page.tsx builds its canonical through here for
 * that reason, so the submitted URL is the same string the page declares.
 */
export function sharePath(shareId: string): string {
  return `/share/${encodeURIComponent(shareId)}`;
}

/**
 * All a search result gets. Google truncates a description around here, and a
 * sentence cut mid-word in the one line a stranger reads is worse than a
 * shorter one that ends.
 */
export const MAX_DESCRIPTION_CHARS = 155;

/**
 * The search snippet for a listed pack: what it actually asks you.
 *
 * Every share page ships the same sentence about flashcards and spaced
 * repetition, which is fine for a link preview in a group chat — the reader
 * already knows what they were sent — and useless in a search result, where the
 * whole question is whether this page covers the thing being searched for. The
 * questions are the only text on the page that answers that.
 *
 * Whole questions or none: a snippet is cut off by the engine anyway, and
 * cutting one here as well would show half a question twice. A question that
 * does not fit is passed over rather than ending the walk, so the short ones
 * behind a long first card still make the snippet, and a pack where nothing
 * fits falls back to `fallback` rather than shipping a bare name.
 */
export function listedDescription(
  name: string,
  questions: readonly string[],
  fallback: string,
): string {
  const head = `${name}: `;
  const taken: string[] = [];
  for (const raw of questions) {
    const question = raw.trim().replace(/\s+/g, " ");
    if (!question) continue;
    // Skipped, not stopped. A pack whose first card asks a three-line question
    // — which is most packs built from a lecture transcript — would otherwise
    // ship the bare fallback while the four short questions under it fit fine.
    if (head.length + [...taken, question].join(" · ").length > MAX_DESCRIPTION_CHARS) continue;
    taken.push(question);
    // Three is a snippet; four is a list, and the fourth is past the cut in
    // every search result that would have shown it.
    if (taken.length === 3) break;
  }
  return taken.length ? head + taken.join(" · ") : fallback;
}

/**
 * Whether this share id is one of the packs we were told we could publish.
 *
 * @param shelf the seam for tests, the way `readSharedPack` takes its `db`.
 *   `CURATED` is empty and has to stay empty — that is the assertion in
 *   tests/public-library.test.ts — so the rules below can only be exercised
 *   against a shelf handed in. Callers leave it out.
 */
export function isCurated(shareId: string, shelf: readonly CuratedPack[] = CURATED): boolean {
  return !!shareId && shelf.some((p) => p.shareId === shareId);
}

/**
 * Whether a shared pack may be indexed: curated, and still worth a click.
 *
 * Everything else on `/share/[share_id]` — every link ever pasted into a group
 * chat — stays `index: false, follow: true`, exactly as it is today.
 */
export function listedShare(
  shareId: string,
  cardCount: number,
  shelf: readonly CuratedPack[] = CURATED,
): boolean {
  return isCurated(shareId, shelf) && cardCount >= MIN_LISTED_CARDS;
}
