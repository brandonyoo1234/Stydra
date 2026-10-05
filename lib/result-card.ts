/**
 * The quiz result card: the 1080x1920 image a student posts to a Story after
 * finishing a quiz, and the link that goes with it.
 *
 * The results screen is the one place in the app that produces a number worth
 * showing somebody, and until this existed the only way to show it was a
 * screenshot — which carries no link and no name, so a friend who wanted the
 * same thing had nowhere to go. The image is drawn by `ResultCard` in
 * lib/og-card.tsx and served by app/api/og/result/route.tsx; this file is the
 * plain-TS half, so tests/result-card.test.ts can check every word the card
 * will ever draw without a renderer.
 *
 * Two rules the whole file is built around:
 *
 * - **Two integers in, nothing else.** The route is public and its output
 *   carries our name, so whatever it accepts is something a stranger can put
 *   on a picture under our brand. It takes a score and a total and clamps both.
 *   There is no pack title, on purpose: a title is free text, and free text is
 *   exactly that picture.
 * - **ASCII only.** No font is loaded on the OG runtime (see lib/og-card.tsx),
 *   so anything outside the renderer's built-in face lands as tofu. Every
 *   string the card draws comes out of `resultCardWords`, which is why the test
 *   can hold them all to it.
 */
import { SITE_ORIGIN } from "./public-pages";
import { shareLinkFor, type Locale } from "./i18n/config";

/**
 * The largest total the card will draw. A quiz asks for ten questions today;
 * this is headroom rather than a limit anybody should meet, and the reason
 * there is one at all is that an unbounded number is also a way to put a
 * 40-digit string on a picture with our name on it.
 */
export const RESULT_CARD_MAX = 50;

/** A Story frame: what Instagram, TikTok and WhatsApp all show full-screen. */
export const RESULT_CARD_SIZE = { width: 1080, height: 1920 } as const;

/**
 * The picture depends on `(s, n)` and nothing else — no account, no date, no
 * locale — so a given URL is the same PNG forever and a CDN may keep it that
 * long. It also means the second student to score 7/10 is served in
 * milliseconds rather than waiting on a cold render inside a share tap.
 */
export const RESULT_CARD_CACHE = "public, max-age=31536000, immutable";

export const RESULT_CARD_FILENAME = "stydra-result.png";

/** A whole number written as digits, or nothing. `"7.5"`, `"-3"`, `"1e3"` and `" 7"` are all nothing. */
function whole(raw: string | null): number {
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : 0;
}

/**
 * The score and total a request is allowed to draw: `0 <= score <= total`, and
 * `1 <= total <= RESULT_CARD_MAX`.
 *
 * The total's floor is 1 rather than 0 because "0/0" is not a result, and its
 * percentage is a division by zero. Anything that isn't plain digits reads as
 * 0, so a malformed link draws a real, unflattering card rather than an error
 * page — the route has no failure mode worth a 400.
 */
export function resultCardScore(s: string | null, n: string | null): { score: number; total: number } {
  const total = Math.min(Math.max(whole(n), 1), RESULT_CARD_MAX);
  const score = Math.min(whole(s), total);
  return { score, total };
}

/** Whether a quiz of this length gets a card at all. Past the cap the card would draw a different number from the screen. */
export function resultCardFits(total: number): boolean {
  return Number.isInteger(total) && total >= 1 && total <= RESULT_CARD_MAX;
}

/** The card's own address. The one spelling, so the screen that primes it and the route that draws it cannot disagree. */
export function resultCardPath(score: number, total: number): string {
  return `/api/og/result?s=${score}&n=${total}`;
}

/**
 * Where a shared result sends a friend.
 *
 * To the deck the score is about, when its owner has already made that deck
 * public: `shareId` is the pack's own `share_id`, and /share draws the pack at
 * first paint with a way to keep it. This never makes a pack public — a pack
 * with no share id is private, and the quiz neither asks for an id nor writes
 * the row.
 *
 * Otherwise to the demo, which builds a pack with no account, rather than the
 * homepage, which asks for one first. Either way tagged so the funnel can tell
 * these visitors from everybody else, and in the sharer's language unless that
 * is English (see `shareLinkFor`).
 */
export function resultShareUrl(origin: string, locale: Locale, shareId?: string | null): string {
  const page = typeof shareId === "string" && shareId !== "" ? `/share/${encodeURIComponent(shareId)}` : "/try";
  return shareLinkFor(`${origin}${page}?utm_source=quiz_result&utm_medium=share`, locale);
}

/** Rounded the way `quizResult` rounds it, so the card and the screen say the same number. */
function percentOf(score: number, total: number): number {
  return total > 0 ? Math.round((score / total) * 100) : 0;
}

/**
 * Every string the card draws, and nothing else.
 *
 * English on purpose, whatever the student's language: the card's only face is
 * the renderer's built-in one, which covers Latin and not Hangul, Devanagari,
 * Sinhala or CJK. The share sheet's text is translated; the picture is a
 * number and a web address, which read the same in every language.
 */
export function resultCardWords(score: number, total: number) {
  return {
    mark: "S",
    brand: "Stydra",
    eyebrow: "QUIZ RESULT",
    score: `${score}/${total}`,
    percent: `${percentOf(score, total)}% correct`,
    line: "Quizzed on my own notes",
    cta: "Make a quiz from yours at",
    // Derived, not typed — tests/site-origin.test.ts holds the tree to one
    // spelling of the address.
    host: `${new URL(SITE_ORIGIN).host}/try`,
  } as const;
}

/**
 * How wide the score bar is filled, as a CSS percentage. Its own function so the
 * drawing never has to do arithmetic.
 */
export function resultCardFill(score: number, total: number): string {
  return `${percentOf(score, total)}%`;
}

/**
 * The score's size, stepped by length. Measured off rendered cards: "9/10" at
 * 320px spans about 630px, and "50/50" spans about 740px at 260px — so about
 * 910px at 320, past the 888px between the margins.
 */
export function resultScoreFontSize(scoreText: string): number {
  return scoreText.length <= 4 ? 320 : 260;
}
