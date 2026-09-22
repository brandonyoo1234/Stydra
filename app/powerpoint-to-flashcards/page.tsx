import type { Metadata } from "next";
import UseCasePage, { type UseCaseContent } from "@/components/UseCasePage";
import { shareMeta } from "@/lib/public-pages";

/**
 * Search-intent landing page: "powerpoint to flashcards", "convert pptx to
 * flashcards", "turn lecture slides into flashcards". See the header of
 * components/UseCasePage.tsx for why these pages exist and the two rules for
 * writing them.
 *
 * Separate from `/pdf-to-flashcards` rather than a paragraph on it, because the
 * two searches are asking about different problems and only one of them is
 * about a file format. A PDF of a chapter is prose: the difficulty is length. A
 * lecture deck is the opposite — forty slides of three-word bullets, where the
 * sentence that explains the bullet was said out loud and, if the lecturer is
 * organised, typed into the speaker notes. So the question this visitor
 * actually has is not "can it open a .pptx" but "will it get anything out of
 * my slides, given how little is written on them", and lib/office-text.ts has
 * a specific answer: the notes come too, attached to the slide that owns them.
 * That answer does not fit as an aside on a page about textbooks.
 */
export const metadata: Metadata = {
  title: "PowerPoint to flashcards — turn lecture slides into a deck",
  description:
    "Upload a .pptx and get flashcards written from the slides and the speaker notes together, in the order the deck presents them. Free account, no credit card.",
  // See the note in app/free-flashcard-maker/page.tsx: a child's `openGraph`
  // and `twitter` replace the parent's rather than merging into them, so both
  // blocks come off the one path through `shareMeta`.
  ...shareMeta({
    path: "/powerpoint-to-flashcards",
    title: "PowerPoint to flashcards",
    description:
      "Upload your lecture slides and get a deck back — speaker notes included, in presented order.",
  }),
};

const content: UseCaseContent = {
  path: "/powerpoint-to-flashcards",
  // `/upload`'s file tab is the destination for every document kind; only the
  // noun in the button changes. See `heroLabel` in components/UseCasePage.tsx.
  input: "pdf",
  heroLabel: "Upload your slides — it’s free",
  eyebrow: "PowerPoint to flashcards",
  h1: "Turn a lecture deck into flashcards",
  intro:
    "Forty slides of bullet fragments are hard to revise from, because the bullets were never the lecture — they were the headings for it. Upload the .pptx and Stydra reads the slides and the speaker notes together, in the order the deck presents them, and writes cards you can actually be tested on.",
  steps: [
    {
      title: "Upload the .pptx",
      body: "Drag the file in or pick it from your files. Slides are read in the order the deck presents them, not the order they were created in — so a deck that has been reordered, merged or repaired still comes out in the order you sat through. Word (.docx) and PDF files go through the same tab.",
    },
    {
      title: "The speaker notes come with it",
      body: "Which notes belong to which slide is read from the deck’s own internal links rather than guessed from file numbers, because PowerPoint numbers notes in the order they were typed. A slide that is a single diagram is still kept if the lecturer wrote an explanation underneath it — that paragraph is usually the most studiable thing in the file.",
    },
    {
      title: "Study it in a way that shows what you don’t know",
      body: "Cards stream in as they’re written, numbered against the slides they came from. Flip through them, or use Recall Mode: the card stays hidden, you type the answer in your own words, and it tells you which parts you actually had.",
    },
  ],
  outputs: [
    { text: "Flashcards written from the slides and the speaker notes together" },
    { text: "Slides read in presented order, so the cards follow the lecture" },
    { text: "Recall Mode — type the answer from memory and get it graded, not just revealed" },
    { text: "A quiz that explains the misconception behind each wrong answer" },
    { text: "A study guide and key terms across the whole deck" },
    { text: "A weak-spots session built only from the cards you keep fumbling" },
    { text: "Spaced repetition, so hard cards come back sooner" },
    { text: "An audio recap of the deck for the walk to campus", plan: "Max" },
  ],
  why: {
    heading: "The slides are the index, not the lecture",
    body: 'Revising from a deck usually means reading a bullet, recognising it, and moving on — which feels like covering the material and is closer to reading a table of contents. The bullet was a prompt for a sentence somebody said, and recognising the prompt is not the same as being able to produce the sentence. Turning the deck into questions forces the difference into the open, and pulling in the speaker notes is what gives the questions something to be about: a card generated from "Three mechanisms" alone is a card about nothing.',
  },
  faqs: [
    {
      q: "What if my slides are mostly images?",
      a: "Text extraction reads the text on a slide and its speaker notes. A slide that is a photograph or a diagram with nothing typed on it and no notes underneath contributes nothing — that is a real limit, not a rare edge case in a science deck. The way round it is to export the deck to PDF and upload that instead: a PDF with no extractable text is read with vision, so the diagrams get looked at rather than skipped.",
    },
    {
      q: "Does it read the speaker notes?",
      a: "Yes, and it matches each note to the slide it belongs to using the deck’s own relationships. That sounds like a detail until it goes wrong: notes are numbered in the order they were typed, so a deck with notes on some slides and not others will hand you slide 8’s explanation labelled as slide 3 if a tool guesses from the filename.",
    },
    {
      q: "Can I upload several weeks of slides at once?",
      a: "One document at a time. If you select more, the screen names the ones it isn’t reading rather than quietly taking the first — but you’ll need a pass per deck. Photos and a document can’t go in the same upload either; do one, then the other.",
    },
    {
      q: "Do I need an account?",
      a: "For a file, yes — a free one, no credit card, three packs a month. If you only want to see what the cards look like first, the demo takes pasted text and needs no account at all — paste a few slides’ worth in.",
    },
    {
      q: "Does Google Slides or Keynote work?",
      a: "Export to .pptx or PDF first and upload that. Both apps have it under File → Download or File → Export.",
    },
  ],
  cta: {
    heading: "Upload this week’s deck",
    body: "One file, a free account, no card. If the cards aren’t better than re-reading the bullets, you’ve lost two minutes.",
  },
  demo: {
    heading: "Try it on two or three slides",
    label: "Paste the text off a few slides",
    placeholder:
      "Copy the words off two or three slides — the speaker notes too, if the deck has them — and paste them here.",
    note: "This box reads text, not the .pptx — pulling the slides out and matching each speaker note to the slide that owns it is what the free account above is for.",
  },
};

export default function Page() {
  return <UseCasePage content={content} />;
}
