import { ImageResponse } from "next/og";
import { readInvite } from "@/lib/invite-read";
import { clampToWidth } from "@/lib/display-width";
import { packName } from "@/lib/pack-name";
import { needsScriptFallback, withoutEmoji } from "@/lib/og-script";
import { PACK_CARD_PITCH, PACK_CARD_SIZE, PACK_HEADLINE_COLUMNS, packCard } from "@/lib/og-pack-card";

/**
 * The picture an invite link previews with (1200×630).
 *
 * There was none. The head beside this file names the pack — `Join “Glycolysis
 * basics” — 12 flashcards` — and the image under that title was the homepage's
 * "Stop re-reading. Start remembering.", because a segment with no
 * opengraph-image of its own is given the site's. So the one link whose whole
 * job is turning one account into two reached a classmate's chat looking like
 * an advert with somebody's pack title stuck over it. `/share` has drawn the
 * pack on its card all along; this is the same card (lib/og-pack-card.tsx)
 * with an invite's three lines on it.
 *
 * The invite is read the way the head reads it: `readInvite`, which calls the
 * API route's own GET with no Authorization header. That handler is where a
 * token is checked — its length, its expiry, and that it was minted by the
 * pack's owner rather than forged against a pack id somebody picked — so a
 * picture drawn from a second copy of those checks would print a stranger's
 * title for anyone holding a forged token. And it takes what the head takes: a
 * title and a count. The card sample the route also sends is for the page; a
 * preview image is cached by the chat app and forwarded past the invite's
 * expiry, and nobody's flashcards belong in it.
 *
 * Read per request and never kept, for the reason the page gives: a kept
 * answer would go on naming the pack after its owner pulled the link.
 */

export const alt = "Stydra study group invite";
export const size = PACK_CARD_SIZE;
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await readInvite(token);

  // Anything that is not a live invitation — a token the route does not know,
  // one past its date, a read that failed — draws the pitch and names no pack,
  // the same rule the head's neutral title follows. Never a guess.
  const live = invite.status === "ok" ? invite : null;
  // The same naming rules as the share card: an untitled pack is named rather
  // than dropped (lib/pack-name.ts), and a name in a script this renderer
  // cannot shape is not drawn as boxes (lib/og-script.ts) — that pack keeps its
  // real count under a headline that still says what the link is. An emoji is
  // taken out before either question is asked: drawing one means fetching its
  // picture from a CDN mid-render, and a card that waits on somebody else's
  // server is a card that sometimes is not there. A name that was only emoji
  // is the same case as one that cannot be shaped.
  const name = live ? packName(live.title) : null;
  const plain = name ? withoutEmoji(name) : "";
  const drawn = plain && !needsScriptFallback(plain) ? plain : null;
  const headline = drawn ?? (live ? "Join this study pack" : PACK_CARD_PITCH);
  const clamped = clampToWidth(headline, PACK_HEADLINE_COLUMNS);
  const meta = live
    ? `${live.cardCount} flashcard${live.cardCount === 1 ? "" : "s"} · study together · free to join`
    : "Flashcards · quiz · spaced repetition";

  return new ImageResponse(packCard({ eyebrow: "Study group invite", headline: clamped, meta }), size);
}
