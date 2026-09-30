import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { readSharedPack } from "@/lib/shared-pack";
import { canonicalUrl } from "@/lib/public-pages";
import { listedDescription, listedShare, sharePath } from "@/lib/public-library";
import { packName } from "@/lib/pack-name";
import { coerceStoredCards } from "@/lib/pack-shape";
import SharePackView from "./SharePackView";

/**
 * Server wrapper for a shared study pack.
 *
 * The interactive view is a client component (SharePackView), but this server
 * component adds per-pack `generateMetadata` so a pasted share link renders a
 * rich preview (title, flashcard count, OG image) in iMessage / Discord /
 * Twitter / WhatsApp. That preview is what turns a share into a click — the
 * core free, product-led acquisition loop (students share with classmates who
 * need exactly this material). The OG image is generated in opengraph-image.tsx.
 */

/**
 * One read of the pack per request, shared by the metadata and the page.
 *
 * Both need it — the metadata to name the pack, the page to answer a dead link
 * with a real 404 — and `readSharedPack` goes through supabase-js rather than a
 * bare `fetch`, so nothing memoizes it for us.
 */
const readShare = cache((shareId: string) => readSharedPack("share-page", shareId));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ share_id: string }>;
}): Promise<Metadata> {
  const { share_id } = await params;
  // This page's own address, written once. Every branch below states it twice —
  // as the canonical and as `og:url` — and a preview whose `og:url` names some
  // other page hands that page the engagement, and tells a crawler the link in
  // the group chat was a copy of it.
  //
  // Encoded, because `share_id` is a path segment Next has already decoded for
  // us: it is whatever was in the address bar, not whatever `newShareId` mints.
  // Spelling it back raw is how this address stops being this address — a `#`
  // or a `?` in the segment ends the URL early, so `og:url` and the canonical
  // would name `/share/a` for a page that is `/share/a%23b`. See
  // ./SharePackView.tsx for the same rule on the client's side of this page.
  //
  // Through `sharePath` rather than spelled here, because app/sitemap.ts now
  // submits this same address for a curated pack and the two have to be one
  // string — a sitemap entry that disagrees with the page's own canonical is
  // the "Submitted URL not selected as canonical" lib/public-pages.ts carries
  // two docblocks about.
  const path = sharePath(share_id);
  // Packs are owner-only under RLS, so the anon key can't see them — the read in
  // lib/shared-pack.ts uses the service role (server-only; it never reaches the
  // client).
  const result = await readShare(share_id);

  // The root layout appends " · Stydra", so these titles must not say it again.
  //
  // "We couldn't look it up" gets neutral copy, not the dead-link copy below.
  // Announcing a pack is gone because our own service key is missing sends the
  // classmate back to whoever shared a link that is perfectly fine.
  if (result.status === "unavailable") {
    const neutral = "Shared study pack";
    const blurb = "Study shared flashcards free on Stydra.";
    // Spelled out rather than left to inherit the root layout's tags: without
    // these, the <title> said "Shared study pack" while og:title said the
    // homepage pitch and the OG image said a third thing. One preview, three
    // claims.
    return {
      title: neutral,
      description: blurb,
      // See the note in app/robots.ts: crawlers must be able to FETCH this
      // page — that is what renders the preview in a group chat — but a
      // student's shared notes are not this site's pages to put in an index.
      robots: { index: false, follow: true },
      alternates: { canonical: path },
      openGraph: { title: neutral, description: blurb, url: canonicalUrl(path), siteName: "Stydra" },
      twitter: { card: "summary_large_image", title: neutral, description: blurb },
    };
  }

  // A dead link still gets its own preview rather than inheriting the site-wide
  // one — someone pasted this into a group chat, and "make your own" is a better
  // thing for their classmates to see than the generic homepage pitch.
  //
  // Only a link that is actually dead. This branch used to take
  // `|| !result.pack.title` as well, which announced a pack was unavailable
  // because it had no name — about a row that had just been read, with its
  // cards in hand, whose page the same link opens straight into. Whether a pack
  // has a title is not evidence about whether it exists. See lib/pack-name.ts.
  if (result.status === "missing") {
    const gone = "This study pack isn’t available";
    const pitch = "The link may have expired. Make your own study pack on Stydra — free, no card.";
    return {
      title: gone,
      description: pitch,
      // The page itself answers 404 (see `Page` below); this is the head that
      // 404 carries, so a preview of a dead link still says something useful.
      robots: { index: false, follow: true },
      alternates: { canonical: path },
      openGraph: { title: gone, description: pitch, url: canonicalUrl(path), siteName: "Stydra" },
      twitter: { card: "summary_large_image", title: gone, description: pitch },
    };
  }

  // Never the raw column: a title is model output and may be empty, and this
  // preview is the one screen with no person in front of it to notice.
  const name = packName(result.pack.title);
  const count = result.pack.cardCount;
  const title = `${name} — ${count} flashcard${count === 1 ? "" : "s"}`;
  const pitch = `Study "${name}" free on Stydra: flashcards, quiz and spaced repetition. Turn your own notes, PDFs or lectures into a study pack in seconds.`;

  /**
   * The one pack in a thousand this site is allowed to put in an index.
   *
   * `listedShare` is false for every share link that exists today, so what
   * ships is byte-for-byte the head this page already shipped. It is true only
   * for a share id written by hand into `CURATED`, which is a list of packs
   * whose owner was asked and said yes — lib/public-library.ts explains at
   * length why having pressed Share is not that, and why the list is empty.
   *
   * Nothing here makes a pack fetchable that wasn't: every share link has
   * always been crawlable so the preview renders in the group chat. This
   * decides only whether the page is kept.
   */
  const listed = listedShare(share_id, count);
  const description = listed
    ? listedDescription(name, result.pack.flashcards.map((c) => c.question), pitch)
    : pitch;

  return {
    title,
    description,
    // Indexed only when curated; otherwise not, for the reason on the branches
    // above and in lib/public-library.ts. `follow: true` either way — a pack
    // page links back to the pages that ask for the sale.
    robots: listed ? { index: true, follow: true } : { index: false, follow: true },
    alternates: { canonical: path },
    openGraph: { title, description, url: canonicalUrl(path), type: "article", siteName: "Stydra" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/**
 * Keyed on the share id, so a second link is a second screen.
 *
 * React reuses a component across a route change when the element type is the
 * same, and everything SharePackView holds is about one pack — the cards, who
 * is reading them, the id it was saved under. Without the key a client
 * transition from one share link to another would render the first pack's cards
 * under the second's heading until the new load landed, and leave the "open it
 * in your library" link pointing at the wrong pack. `/pack/[id]` and
 * `/quiz/[id]` are keyed for the same reason. See tests/route-state-reset.test.ts.
 */
export default async function Page({
  params,
}: {
  params: Promise<{ share_id: string }>;
}) {
  const { share_id } = await params;
  // A link nobody has is a 404, not a 200 page that says so. The client view
  // still has its own "not available" screen for the one case this can't see
  // — a pack unshared between this render and the view's own load — but a
  // crawler, a link checker or a preview bot is told the truth in the status.
  // "unavailable" is not "missing": the view loads and offers a retry.
  const share = await readShare(share_id);
  if (share.status === "missing") notFound();
  // The cards at first paint. This read was already made — for the 404 above
  // and for the metadata — and the page threw it away and drew a spinner while
  // the browser fetched lib/supabase and then asked /api/share for the same
  // row. On a slow phone in a chat app's browser that was most of ten seconds
  // of "Loading pack…" on the page a classmate was sent to read.
  //
  // The title and the cards, spelled field by field, and nothing else. This is
  // HTML anybody holding the link can read: no pack id, no owner, no guide or
  // concepts — the guide and concepts reach only a reader /api/share verified,
  // and the view still makes that request, which is what counts the open and
  // decides who is reading. `coerceStoredCards` again so the prop is the
  // two-field card shape whatever the reader grows. "unavailable" draws nothing
  // here and the view loads as it always has.
  const initialPack =
    share.status === "ok"
      ? { title: share.pack.title, flashcards: coerceStoredCards(share.pack.flashcards) }
      : null;
  return <SharePackView key={share_id} share_id={share_id} initialPack={initialPack} />;
}
