/**
 * The words on every link-preview card, and the geometry that decides whether
 * they fit. The drawing is next door in lib/og-card.tsx; this file is plain TS
 * with no React in it so tests/og-copy.test.ts can check the copy directly.
 *
 * Worth the separation because of how this surface fails. Satori — the renderer
 * behind ImageResponse — does not wrap, shrink or warn: a headline two words too
 * long simply runs off the 1200px frame and the card goes out truncated, and
 * nobody sees it, because the card is the one part of the site that is never
 * rendered for us. The measurements below are taken from actual output (see
 * `CHAR_WIDTH_RATIO`) and the test turns them into a build-time check.
 */

export type OgCardCopy = {
  /** `alt` for the meta tag. Not drawn, so this one may use real punctuation. */
  alt: string;
  /** Small uppercase kicker beside the wordmark. */
  eyebrow: string;
  /** The line in white, then the line in green. */
  headline: readonly [string, string];
  /** Two to four short proof chips, laid out in one row. */
  chips: readonly string[];
};

/** 1200x630 with 80px of padding either side. */
export const CARD_INNER_WIDTH = 1040;

/**
 * Advance width of one character as a fraction of font size, in the renderer's
 * built-in sans. Measured off the rendered PNGs — the widest sample was 0.46
 * ("Start remembering." at 96px spans 801px) — then rounded up for headroom,
 * since the ratio drifts with how many caps and wide letters a string has.
 */
export const CHAR_WIDTH_RATIO = 0.5;

/** Chip padding (24px each side) plus the gap to the next one. */
const CHIP_PADDING = 48;
const CHIP_GAP = 14;
const CHIP_FONT_SIZE = 24;

/**
 * 96px is the most confident the card ever looks and is what the homepage has
 * always used, but it only fits about 20 characters. Longer headlines step down
 * a rung rather than overflow.
 */
export function headlineFontSize(headline: readonly [string, string]): number {
  const longest = Math.max(headline[0].length, headline[1].length);
  return longest <= 20 ? 96 : longest <= 26 ? 78 : 66;
}

/** Rendered width of the chip row, in px. */
export function chipRowWidth(chips: readonly string[]): number {
  const text = chips.reduce((n, c) => n + c.length, 0) * CHAR_WIDTH_RATIO * CHIP_FONT_SIZE;
  return text + CHIP_PADDING * chips.length + CHIP_GAP * Math.max(0, chips.length - 1);
}

/**
 * One entry per public page, keyed by its route.
 *
 * Two rules for writing these:
 *
 * 1. ASCII only, in everything that gets drawn. No font is loaded for these
 *    cards (see lib/og-card.tsx), so a curly quote, an em dash or an arrow can
 *    come out as tofu in the one image we can't see.
 * 2. Say what the page promises, not what the brand says. Somebody deciding
 *    whether to tap a link in a group chat is reading four words at thumbnail
 *    size, and "no signup" converts where "the AI study workspace" doesn't.
 */
export const OG_CARDS = {
  "/": {
    alt: "Stydra — Stop re-reading. Start remembering.",
    eyebrow: "The AI study workspace",
    headline: ["Stop re-reading.", "Start remembering."],
    chips: ["Flashcards in seconds", "Spaced repetition", "AI tutor", "Audio recaps"],
  },
  "/try": {
    alt: "Try Stydra free — paste your notes, get real flashcards, no signup",
    eyebrow: "Free demo, no signup",
    headline: ["Paste your notes.", "Get real flashcards."],
    chips: ["No account", "No card", "Output in seconds"],
  },
  // The one card that promises no work at all. Every other page here asks the
  // reader to bring something -- notes, a PDF, a lecture -- and this one asks
  // for nothing, which is the whole reason the page exists; the chips say so
  // in three words rather than describing the pack.
  "/example": {
    alt: "A finished Stydra pack — the notes that went in, and the cards that came out",
    eyebrow: "A real pack, in full",
    headline: ["See what comes back", "before you paste anything."],
    chips: ["16 flashcards", "Study guide", "No signup"],
  },
  "/free-flashcard-maker": {
    alt: "Free AI flashcard maker — make flashcards from your own notes",
    eyebrow: "Free flashcard maker",
    headline: ["Stop typing out", "flashcards by hand."],
    chips: ["Free", "No account to try", "From your own notes"],
  },
  "/pdf-to-flashcards": {
    alt: "PDF to flashcards — upload a chapter and get a deck back",
    eyebrow: "PDF to flashcards",
    headline: ["Drop in a chapter.", "Get a deck back."],
    chips: ["Textbooks and slides", "Scans and handwriting", "Free"],
  },
  "/youtube-to-notes": {
    alt: "YouTube to notes — turn a lecture into a study guide and flashcards",
    eyebrow: "YouTube to notes",
    headline: ["Two hours of lecture.", "Notes you can revise."],
    chips: ["Study guide", "Flashcards", "Quiz", "Free"],
  },
  // The chips are this page's own discipline stated on the card: it says what
  // both products do before it says where they differ, and every claim is
  // dated. A comparison card that reads as a hit piece gets the page dismissed
  // before it is opened.
  // The chip names the thing this page's visitor is actually unsure about.
  // Somebody searching for how to convert a deck has already assumed a tool can
  // open the file; what they doubt is that three-word bullets contain anything
  // worth carding, and "Reads speaker notes" is the answer to that doubt in
  // three words of its own.
  "/powerpoint-to-flashcards": {
    alt: "PowerPoint to flashcards — slides and speaker notes, turned into a deck",
    eyebrow: "PowerPoint to flashcards",
    headline: ["Bullets are not", "the lecture."],
    chips: ["Reads speaker notes", "Presented order", "Free"],
  },
  "/handwritten-notes-to-flashcards": {
    alt: "Handwritten notes to flashcards — photograph a page and get a deck back",
    eyebrow: "Handwritten notes",
    headline: ["Photograph a page.", "Get a real deck back."],
    chips: ["Up to 5 photos", "Read with vision", "Free"],
  },
  "/vs/turbolearn": {
    alt: "Stydra vs Turbo AI (TurboLearn) — an honest, dated comparison",
    eyebrow: "Comparison",
    headline: ["Stydra vs Turbo AI:", "an honest comparison."],
    chips: ["What both do", "Where they differ", "Checked and dated"],
  },
  // The Anki card leads with the concession, not the pitch. An Anki user is
  // the most sceptical reader this site gets, and "we schedule better than
  // Anki" is a claim they know is false before they tap — whereas "Anki
  // schedules, Stydra writes the cards" is the actual division of labour and
  // is why the page converts them without asking them to leave.
  "/vs/anki": {
    alt: "Stydra vs Anki — an honest, dated comparison, and how to use both",
    eyebrow: "Comparison",
    headline: ["Anki schedules.", "Stydra writes the cards."],
    chips: ["Exports into Anki", "Grades free recall", "Checked and dated"],
  },
  // Solvely does eight of the ten things this site compares on, so the card
  // cannot promise a sweep. It names the one distinction the page is actually
  // about and lets the honesty do the work.
  "/vs/solvely": {
    alt: "Stydra vs Solvely — an honest, dated comparison of two close tools",
    eyebrow: "Comparison",
    headline: ["Solvely gets answers.", "Stydra makes it stick."],
    chips: ["Free-recall grading", "Voice tutor", "Checked and dated"],
  },
  // Quizlet does eight of the ten as well, and it grades typed answers on
  // meaning, so the card can't lead with recall the way Solvely's does. The
  // chips are the two differences that hold on every plan: the voice tutor,
  // and the AI answering in all ten languages.
  "/vs/quizlet": {
    alt: "Stydra vs Quizlet — an honest, dated comparison",
    eyebrow: "Comparison",
    headline: ["Stydra vs Quizlet:", "an honest comparison."],
    chips: ["What both do", "Voice tutor", "Ten languages", "Checked and dated"],
  },
} as const satisfies Record<string, OgCardCopy>;
