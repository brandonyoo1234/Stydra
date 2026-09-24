import type { Metadata } from "next";
import UseCasePage, { type UseCaseContent } from "@/components/UseCasePage";
import { shareMeta } from "@/lib/public-pages";

/**
 * Search-intent landing page: "handwritten notes to flashcards", "photo of
 * notes to flashcards", "scan notes into flashcards", "turn my notebook into a
 * deck". See the header of components/UseCasePage.tsx for why these pages exist
 * and the two rules for writing them.
 *
 * The distinct thing this visitor is worried about is not a format, it is
 * whether their handwriting will be read at all — every one of these searches
 * is really "will this work on *mine*". So the page answers that first and
 * answers it honestly: it is read with vision, legibility matters more than
 * neatness, and the way to find out is one photo. Overselling here is worse
 * than usual, because the failure is visible in ten seconds and the visitor
 * leaves believing the whole product is a bluff.
 *
 * The five-photo cap is `MAX_PHOTOS` in app/upload/page.tsx and is stated on
 * this page; tests/photo-count.test.ts ties every count written on a landing
 * page to the constant the screen enforces, because a page built on a
 * limit is the page that breaks silently when the limit moves.
 */
export const metadata: Metadata = {
  title: "Handwritten notes to flashcards — photograph a page, get a deck",
  description:
    "Photograph up to five pages of handwritten notes and get flashcards written from them. Read with vision, so legibility matters more than neatness. Free account, no credit card.",
  // See the note in app/free-flashcard-maker/page.tsx: a child's `openGraph`
  // and `twitter` replace the parent's rather than merging into them, so both
  // blocks come off the one path through `shareMeta`.
  ...shareMeta({
    path: "/handwritten-notes-to-flashcards",
    title: "Handwritten notes to flashcards",
    description: "Photograph your notebook pages and get a deck back. No typing them up first.",
  }),
};

const content: UseCaseContent = {
  path: "/handwritten-notes-to-flashcards",
  // `/upload`'s file tab takes photos as well as documents; only the noun in
  // the button changes. See `heroLabel` in components/UseCasePage.tsx.
  input: "pdf",
  heroLabel: "Photograph a page — it’s free",
  // The demo reads a photographed page too, and "Or paste text" beside a
  // button about photographs read as "photos need the account". They don't,
  // for one page. See `secondaryLabel` in components/UseCasePage.tsx.
  secondaryLabel: "Or try a page in the demo, no account",
  eyebrow: "Handwritten notes to flashcards",
  h1: "Turn your handwritten notes into flashcards",
  intro:
    "A notebook is the one set of notes nobody wants to revise from twice, because reviewing it means reading your own handwriting again at exactly the speed you wrote it. Photograph up to five pages and Stydra reads them, writes the cards, and then makes you answer them from memory — no typing anything up first.",
  steps: [
    {
      title: "Photograph the pages",
      body: "Up to five at a time, straight from your phone’s camera roll. They’re read in the order you picked them, so a spread stays in order. A scan or a PDF of the same pages works identically — you don’t have to know which kind you have.",
    },
    {
      title: "They’re read with vision, not OCR guesswork",
      body: "The pages go to a vision model rather than through character recognition, so a diagram with labels around it, an arrow between two boxes, and a line squeezed into the margin are all things it can use. Legibility matters more than neatness: if you can read it back, it usually can too.",
    },
    {
      title: "Study it in a way that shows what you don’t know",
      body: "Cards stream in as they’re written, one idea each, spread across the whole set of pages rather than clustering on the first one. Flip through them, or use Recall Mode: the card stays hidden, you type the answer in your own words, and it tells you which parts you actually had.",
    },
  ],
  outputs: [
    { text: "Flashcards written from your own pages, one idea per card" },
    { text: "Recall Mode — type the answer from memory and get it graded, not just revealed" },
    { text: "A quiz that explains the misconception behind each wrong answer" },
    { text: "A study guide and key terms, typed up from the handwriting" },
    { text: "A weak-spots session built only from the cards you keep fumbling" },
    { text: "Spaced repetition, so hard cards come back sooner" },
    { text: "A free share link, so the classmate who missed that lecture can study it too" },
    { text: "An audio recap of the pages, for revising away from the notebook", plan: "Max" },
  ],
  why: {
    heading: "Re-reading your own handwriting is the least honest revision there is",
    body: "Your notes are the most familiar text you own — you wrote every word of them, so they read back fluently whether or not you could reproduce a single one under exam conditions. That fluency is the whole problem: it feels like knowing, and it is only recognising. Photographing the page and being asked about it removes the page from the equation, which is the one condition your notebook can never create for you while you are holding it.",
  },
  faqs: [
    {
      q: "Will it read my handwriting?",
      a: "Usually, and the honest way to find out is one photo — it takes about a minute. It’s read with a vision model rather than by character recognition, which handles slanted lines, arrows, marginal notes and diagram labels far better than OCR does. Legibility matters more than neatness: if you can read it back, it usually can too. Very faint pencil and heavy shorthand are where it struggles.",
    },
    {
      q: "How many pages at once?",
      a: "Five photos per upload. For a longer chapter, do it in passes, or scan the pages into a single PDF and upload that instead — a PDF with no extractable text is read the same way.",
    },
    {
      q: "Do the pages stay in order?",
      a: "Yes — they’re read in the order you picked them, so select them in page order. One thing the screen won’t do is mix kinds: photos and a document can’t go into the same upload, so scan-then-upload and photograph-then-upload are two separate passes.",
    },
    {
      q: "What about diagrams?",
      a: "They’re looked at rather than skipped, and labelled diagrams work well — a labelled cycle usually becomes several cards about the steps. A drawing with nothing written on it has less to go on, the same as it would for a classmate borrowing your notes.",
    },
    {
      q: "Do I need an account?",
      a: "Not to find out whether it reads your handwriting. The full demo takes one photo of a page with no account: it reads the page into text you can check and correct, then writes cards from it. Photographing up to five pages into a whole pack, with the study guide and quiz, takes a free account — no credit card, three packs a month.",
    },
    {
      q: "Does it work on a phone?",
      a: "Yes, and that’s the intended way to use this one: it runs in the mobile browser, installs to your home screen, and the photos are already there.",
    },
  ],
  cta: {
    heading: "Photograph one page and see",
    body: "One page is enough to tell you whether it reads your handwriting, and the full demo reads one without an account, in about a minute. The rest of the notebook goes in five pages at a time on a free account, no card.",
  },
  demo: {
    heading: "Try it on a section you can type out",
    label: "Type or paste a section of your notes",
    placeholder:
      "A paragraph or two, typed off the page — enough to see whether the cards are worth photographing the rest for.",
    note: "This box reads typed text. Photographing the page itself is what the full demo does, also without an account — the link sits under the button.",
  },
};

export default function Page() {
  return <UseCasePage content={content} />;
}
