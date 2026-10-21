import type { ReactElement } from "react";
import { headlineFontSize, type OgCardCopy } from "./og-copy";
import { resultCardFill, resultCardWords, resultScoreFontSize } from "./result-card";

/**
 * The one link-preview card, shared by every static public page.
 *
 * Every public page except the homepage shipped `twitter:card =
 * summary_large_image` with no image behind it, so a link pasted into Reddit,
 * WhatsApp, Discord or a Slack channel rendered as a bare line of text. The
 * `opengraph-image` convention is per route segment and is not inherited by
 * siblings, so app/opengraph-image.tsx only ever covered `/` — the five
 * highest-intent marketing URLs we own were the ones going out naked.
 *
 * Rather than copy 90 lines of layout five times, the design lives here and
 * each route passes its own words. If the brand changes, it changes once.
 *
 * The words are in lib/og-copy.ts, which is plain TS and therefore testable;
 * this file is only the drawing.
 *
 * Two constraints it is written around, both from Satori (the renderer behind
 * ImageResponse), and both of which fail at request time rather than at build
 * time:
 *
 * - Any element with more than one child needs an explicit `display`. Leaving
 *   it off throws, the route 500s, and the page silently has no preview image
 *   again. Every container below sets it.
 * - There are no CSS variables and no stylesheet, so the palette is written out
 *   as literals. These are the forest theme's tokens; app/share/[share_id] uses
 *   the same ones so both cards look like the same product in the same feed.
 */

const BG = "#121A16";
const SURFACE = "#19221D";
const BORDER = "#304038";
const PRIMARY = "#5FA986";
const TEXT = "#D6E0D9";
const MUTED = "#5B9572";

/** Facebook, X, LinkedIn and Slack all crop to roughly this. */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png";

/**
 * No font is loaded, deliberately. `fontFamily: "sans-serif"` resolves to the
 * renderer's built-in face, which means no network fetch on the OG route and no
 * way for a font CDN having a bad day to turn every share link into a 500. The
 * cost is that only ASCII is safe here — a curly quote or an arrow can land as
 * tofu — which is why lib/og-copy.ts is ASCII and this file never inserts
 * punctuation of its own.
 */
export function OgCard({ eyebrow, headline, chips }: Omit<OgCardCopy, "alt">): ReactElement {
  const fontSize = headlineFontSize(headline);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: BG,
        backgroundImage: `radial-gradient(720px 480px at 18% 0%, rgba(16,185,129,0.16), transparent 70%), radial-gradient(560px 420px at 92% 100%, rgba(16,185,129,0.10), transparent 70%)`,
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
        <div
          style={{
            marginLeft: 12,
            color: PRIMARY,
            fontSize: 22,
            letterSpacing: 4,
            textTransform: "uppercase",
          }}
        >
          {eyebrow}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ color: TEXT, fontSize, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3 }}>
          {headline[0]}
        </div>
        <div style={{ color: PRIMARY, fontSize, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3 }}>
          {headline[1]}
        </div>
      </div>

      <div style={{ display: "flex", gap: 14 }}>
        {chips.map((chip) => (
          <div
            key={chip}
            style={{
              display: "flex",
              padding: "12px 24px",
              borderRadius: 999,
              background: SURFACE,
              border: `1px solid ${BORDER}`,
              color: MUTED,
              fontSize: 24,
            }}
          >
            {chip}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The quiz result, in a Story frame (1080x1920) — served by
 * app/api/og/result/route.tsx and shared from the quiz results screen.
 *
 * The same two Satori rules as `OgCard`, and the same palette, so the picture a
 * student posts and the preview their friend's link unfurls into look like one
 * product. Every string on it comes from `resultCardWords` — nothing here
 * writes a word or a digit of its own — and it takes only the two clamped
 * integers, so there is nothing a caller can hand it that it would draw.
 *
 * The padding is the Stories safe area rather than a margin: Instagram lays its
 * header over the top ~250px and the reply bar over the bottom ~340px, so
 * nothing that has to be read sits in either.
 */
export function ResultCard({ score, total }: { score: number; total: number }): ReactElement {
  const words = resultCardWords(score, total);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: BG,
        backgroundImage: `radial-gradient(900px 900px at 50% 40%, rgba(16,185,129,0.18), transparent 70%), radial-gradient(700px 600px at 100% 100%, rgba(16,185,129,0.10), transparent 70%)`,
        padding: "260px 96px 340px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
        <div
          style={{
            width: 88,
            height: 88,
            borderRadius: 24,
            background: PRIMARY,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: BG,
            fontSize: 54,
            fontWeight: 800,
          }}
        >
          {words.mark}
        </div>
        <div style={{ color: TEXT, fontSize: 60, fontWeight: 700 }}>{words.brand}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ color: PRIMARY, fontSize: 40, letterSpacing: 8 }}>{words.eyebrow}</div>
        <div
          style={{
            color: TEXT,
            fontSize: resultScoreFontSize(words.score),
            fontWeight: 800,
            lineHeight: 1,
            letterSpacing: -8,
            marginTop: 24,
          }}
        >
          {words.score}
        </div>
        <div
          style={{
            display: "flex",
            width: "100%",
            height: 28,
            marginTop: 48,
            borderRadius: 999,
            background: SURFACE,
            border: `2px solid ${BORDER}`,
          }}
        >
          <div style={{ display: "flex", width: resultCardFill(score, total), height: "100%", borderRadius: 999, background: PRIMARY }} />
        </div>
        <div style={{ color: TEXT, fontSize: 64, fontWeight: 700, marginTop: 40 }}>{words.percent}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ color: TEXT, fontSize: 60, fontWeight: 700 }}>{words.line}</div>
        <div style={{ color: MUTED, fontSize: 40, marginTop: 20 }}>{words.cta}</div>
        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            marginTop: 28,
            padding: "18px 36px",
            borderRadius: 999,
            background: SURFACE,
            border: `2px solid ${BORDER}`,
            color: PRIMARY,
            fontSize: 52,
            fontWeight: 700,
          }}
        >
          {words.host}
        </div>
      </div>
    </div>
  );
}
