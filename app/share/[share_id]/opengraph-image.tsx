import { ImageResponse } from "next/og";
import { readSharedPack } from "@/lib/shared-pack";
import { clampToWidth } from "@/lib/display-width";
import { packName } from "@/lib/pack-name";
import { needsScriptFallback } from "@/lib/og-script";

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
 * The palette matches app/opengraph-image.tsx: these two cards land in the same
 * feeds and should look like the same product.
 */

// Forest, as literals: this renders in the OG image runtime with no document
// and no CSS custom properties, and the card has no theme to read — whoever
// pastes the link is not the person who picked one. tests/theme-contrast.test.ts
// checks these four against the real palette.
const BG = "#0A1510";
const PRIMARY = "#10B981";
const TEXT = "#F0FDF4";
const MUTED = "#629F7A";

/**
 * How much headline the card has room for, in Latin letters' worth of width.
 *
 * It was `headline.length`, which counts UTF-16 code units — see
 * lib/display-width.ts. A pack title is whatever a student called their
 * material, in whichever of the ten languages they study in, so the number that
 * decides where it gets cut has to be about the room it takes rather than about
 * how many code units it happened to be stored as. Ninety is the same number
 * this card was drawn around; what changed is what it counts.
 */
const HEADLINE_COLUMNS = 90;

export const alt = "Stydra study pack";
export const size = { width: 1200, height: 630 };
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
  const pack = result.status === "ok" ? result.pack : null;
  const name = pack ? packName(pack.title) : null;
  const headline = name && !needsScriptFallback(name) ? name : "Turn any notes into a study pack";
  const clamped = clampToWidth(headline, HEADLINE_COLUMNS);
  const meta = pack
    ? `${pack.cardCount} flashcard${pack.cardCount === 1 ? "" : "s"} · quiz · spaced repetition`
    : "Flashcards · quiz · spaced repetition";

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BG,
          backgroundImage:
            "radial-gradient(720px 480px at 18% 0%, rgba(16,185,129,0.16), transparent 70%), radial-gradient(560px 420px at 92% 100%, rgba(16,185,129,0.10), transparent 70%)",
          padding: "72px 80px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: PRIMARY,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: BG,
              fontSize: 34,
              fontWeight: 800,
            }}
          >
            S
          </div>
          <div style={{ color: TEXT, fontSize: 40, fontWeight: 700 }}>Stydra</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ color: PRIMARY, fontSize: 26, fontWeight: 600, marginBottom: 14 }}>
            Shared study pack
          </div>
          <div style={{ color: TEXT, fontSize: 68, fontWeight: 800, lineHeight: 1.08, letterSpacing: -2 }}>
            {clamped}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div style={{ color: MUTED, fontSize: 30 }}>{meta}</div>
          <div
            style={{
              display: "flex",
              color: BG,
              background: PRIMARY,
              fontSize: 26,
              fontWeight: 700,
              padding: "14px 28px",
              borderRadius: 9999,
            }}
          >
            Study free →
          </div>
        </div>
      </div>
    ),
    size
  );
}
