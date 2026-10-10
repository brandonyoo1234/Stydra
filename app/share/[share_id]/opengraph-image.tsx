import { ImageResponse } from "next/og";
import { readSharedPack } from "@/lib/shared-pack";
import { clampToWidth } from "@/lib/display-width";
import { packName } from "@/lib/pack-name";
import { needsScriptFallback, withoutEmoji } from "@/lib/og-script";
import { PACK_CARD_PITCH, PACK_CARD_SIZE, PACK_HEADLINE_COLUMNS, packCard } from "@/lib/og-pack-card";

/**
 * Dynamic link-preview image for a shared pack (1200×630). This is the picture
 * that shows up when a share link is pasted anywhere — it's the free ad. Kept
 * text-only (no external fonts or images) so it renders fast and never fails.
 *
 * Two things were wrong with it, and either one alone made the share loop worth
 * nothing:
 *
 * 1. It built its own Supabase client with the publishable key. `packs` is
 *    owner-only under RLS, so that read returned nothing for every link and the
 *    ad went out generic no matter what was in the pack. The service-role read
 *    lives in lib/shared-pack.ts now, shared with the page metadata next door,
 *    which had been doing it correctly all along.
 * 2. The card's bottom line was assembled from four JSX children. Satori
 *    refuses any element with more than one child and no explicit `display`, so
 *    the route threw, failed to pipe the response, and answered 500 — no
 *    preview image at all, for every share link ever pasted. Strings that vary
 *    are built in JS above and rendered as a single child.
 *
 * The drawing itself is lib/og-pack-card.tsx, shared with the invite link's
 * card next door (app/invite/[token]/opengraph-image.tsx): this file decides
 * which pack and which three lines, that one puts them on the canvas — and
 * keeps a title with no space in it inside the card.
 */

export const alt = "Stydra study pack";
export const size = PACK_CARD_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ share_id: string }> }) {
  const { share_id } = await params;
  const result = await readSharedPack("share-og", share_id);

  // A dead or unreadable link still gets a card worth clicking — it's sitting
  // in someone's group chat either way, and there is no honest picture of a
  // pack we can't read. It pitches instead of naming a pack: the old fallback
  // put "Shared study pack" in the eyebrow AND the headline and then claimed
  // "0 flashcards" underneath, which reads like a broken product.
  //
  // The gate is the read's own answer and nothing else. It used to be
  // `&& result.pack.title`, so a pack nobody had named lost its card — the
  // classmate got the generic "make your own" pitch for a link that opens a
  // real deck of forty cards. An untitled pack is named, not dropped:
  // lib/pack-name.ts, the same name /try and /upload give one at birth.
  //
  // A name the card cannot draw is not drawn either. This renderer has no
  // shaping engine and no fonts of our own, so a Sinhala title came out as a
  // row of boxes, a Hindi one with its vowel signs on the wrong side of their
  // letters, and an Arabic one threw and left the link with no picture at all
  // — lib/og-script.ts has the render that showed it. That pack gets the
  // pitch headline and keeps its real card count; the name still travels in
  // the preview's title line, which the reader's own phone shapes.
  //
  // An emoji is not drawn at all, and comes out first. The renderer has no
  // emoji font: it fetches each one's picture from a CDN while it renders, so
  // "Biology 🧬 finals" had no card when that CDN refused and a hole in its
  // title when the emoji was newer than the CDN's set (lib/og-script.ts). The
  // card reads "Biology finals"; a name that was only emoji gets the pitch.
  const pack = result.status === "ok" ? result.pack : null;
  const name = pack ? packName(pack.title) : null;
  const plain = name ? withoutEmoji(name) : "";
  const headline = plain && !needsScriptFallback(plain) ? plain : PACK_CARD_PITCH;
  const clamped = clampToWidth(headline, PACK_HEADLINE_COLUMNS);
  const meta = pack
    ? `${pack.cardCount} flashcard${pack.cardCount === 1 ? "" : "s"} · quiz · spaced repetition`
    : "Flashcards · quiz · spaced repetition";

  return new ImageResponse(packCard({ eyebrow: "Shared study pack", headline: clamped, meta }), size);
}
