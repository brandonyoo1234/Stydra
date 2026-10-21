import type { ReactElement } from "react";

/**
 * The link-preview card for one student's pack (1200×630), drawn once for the
 * two links that carry a pack into a group chat: `/share/[share_id]` and
 * `/invite/[token]`.
 *
 * It was the share route's own JSX, and the invite had no card at all — its
 * preview's title named the pack and its picture was the homepage's "Stop
 * re-reading. Start remembering.", so every classmate invite unfurled as a
 * marketing banner over a line of text about somebody's biology notes. The
 * drawing lives here now and each route passes its three lines. Which pack, and
 * whether its name may be drawn at all, stays with the route: this file reads
 * nothing and decides nothing.
 *
 * Text only — no fonts of our own, no images — so it renders fast and never
 * fails on an asset. Two things about Satori (the renderer behind
 * ImageResponse) that it is written around, both of which fail at request time
 * rather than at build time:
 *
 * - An element with more than one child and no explicit `display` throws, the
 *   route answers 500 and the link has no picture. Every container below sets
 *   one, and each of the three lines is a single string child: a caller builds
 *   its line in JS and passes it whole.
 * - A line breaks at spaces and nowhere else unless told otherwise. A pack made
 *   from an uploaded file often keeps the file's name, and
 *   `Pneumonoultramicroscopic_final_exam_review_2026.pdf` has no space in it:
 *   the headline was one line that ran off a 1,200 px canvas, cut mid-letter at
 *   the right edge. `PACK_HEADLINE_STYLE` says the run may be broken where it
 *   meets the column. A title made of ordinary words wraps exactly where it did.
 */

// Forest, as literals: this renders in the OG image runtime with no document
// and no CSS custom properties, and the card has no theme to read — whoever
// pastes the link is not the person who picked one. tests/theme-contrast.test.ts
// checks these four against the real palette.
const BG = "#121A16";
const PRIMARY = "#5FA986";
const TEXT = "#D6E0D9";
const MUTED = "#81A090";

/** Facebook, X, KakaoTalk and Discord all crop to roughly this. */
export const PACK_CARD_SIZE = { width: 1200, height: 630 } as const;

/**
 * How much headline the card has room for, in Latin letters' worth of width —
 * four lines of it at this size. Columns, not code units: see
 * lib/display-width.ts. A caller clamps with `clampToWidth(headline, …)` before
 * it draws.
 */
export const PACK_HEADLINE_COLUMNS = 90;

/** The headline of a card that has no pack it can name. A pitch, never a guess. */
export const PACK_CARD_PITCH = "Turn any notes into a study pack";

/**
 * The headline's style, exported so the test that holds the word-break reads
 * the object the card draws with rather than a regex over this file.
 *
 * `break-word`, not `break-all`: it breaks inside a run only when the run alone
 * is wider than the column, so "Chapter 14 Lecture Notes: Pharmacokinetics…"
 * still wraps between its words. `break-all` would split the last word of every
 * line wherever the edge happened to fall.
 */
export const PACK_HEADLINE_STYLE = {
  color: TEXT,
  fontSize: 68,
  fontWeight: 800,
  lineHeight: 1.08,
  letterSpacing: -2,
  wordBreak: "break-word",
} as const;

export type PackCardLines = {
  /** The small green line that says what kind of link this is. */
  eyebrow: string;
  /** The pack's name, already clamped, or the pitch. */
  headline: string;
  /** The muted bottom line: the card count and what the reader gets. */
  meta: string;
};

/** The card. Pass the result to `new ImageResponse(…, PACK_CARD_SIZE)`. */
export function packCard({ eyebrow, headline, meta }: PackCardLines): ReactElement {
  return (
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
        <div style={{ color: PRIMARY, fontSize: 26, fontWeight: 600, marginBottom: 14 }}>{eyebrow}</div>
        <div style={PACK_HEADLINE_STYLE}>{headline}</div>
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
  );
}
