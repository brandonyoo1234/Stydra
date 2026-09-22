import type { Metadata } from "next";
import UseCasePage, { type UseCaseContent } from "@/components/UseCasePage";
import { shareMeta } from "@/lib/public-pages";

/**
 * Search-intent landing page: "pdf to flashcards", "turn a pdf into
 * flashcards", "make flashcards from a textbook chapter". See the header of
 * components/UseCasePage.tsx for why these pages exist and the two rules for
 * writing them.
 */
export const metadata: Metadata = {
  title: "PDF to flashcards — free, in about 20 seconds",
  description:
    "Upload a PDF — a textbook chapter, a lecture deck, a scan of your handwriting — and get flashcards, a study guide and a quiz from it. Free, no credit card.",
  // See the note in app/free-flashcard-maker/page.tsx: a child's `openGraph` and
  // `twitter` blocks replace the root layout's rather than merging with them,
  // which is why both come off the one path through `shareMeta`.
  ...shareMeta({
    path: "/pdf-to-flashcards",
    title: "PDF to flashcards — free, in about 20 seconds",
    description:
      "Upload a PDF and get flashcards, a study guide and a quiz from it. Free, no credit card.",
  }),
};

const content: UseCaseContent = {
  path: "/pdf-to-flashcards",
  input: "pdf",
  eyebrow: "PDF → flashcards",
  h1: "Turn a PDF into flashcards",
  intro:
    "Drop in a chapter, a lecture deck or a scan of your own handwriting. Stydra reads it, works out what’s actually testable in it, and writes flashcards you can start revising from about 20 seconds later. Free to try, and the demo doesn’t ask for an account.",
  steps: [
    {
      title: "Upload the PDF",
      body: "Drag it in, or pick it from your files. Text PDFs are read directly. Scans and photographed pages go through vision instead, so a PDF of your handwritten notes works the same as a typed one — you don’t have to know which kind you have. PowerPoint (.pptx) and Word (.docx) files work here too, as do photos of up to five pages at once.",
    },
    {
      title: "Stydra reads it and writes the pack",
      body: "Cards appear as they’re generated rather than after a spinner, so you can see the shape of the pack immediately. Each card tests one idea, and questions are spread across the whole document instead of clustering in the first few pages — the usual failure mode of PDF-to-flashcard tools.",
    },
    {
      title: "Edit anything, then start revising",
      body: "Every card, step and definition is editable in place. Fix a wording you don’t like, delete one you don’t need, then go straight into the deck. What you rate as hard comes back sooner; what you know gets pushed out.",
    },
  ],
  outputs: [
    { text: "Flashcards written from the document, one idea per card" },
    { text: "A step-by-step study guide of the chapter, in order" },
    { text: "Key terms and definitions pulled out separately" },
    { text: "A quiz, with an explanation of the misconception behind each wrong answer" },
    { text: "Spaced repetition scheduling, so the deck decides what you see next" },
    { text: "A share link, so a classmate can study the same pack for free" },
    { text: "An audio recap you can listen to on the way in", plan: "Max" },
  ],
  why: {
    heading: "Why flashcards beat re-reading the PDF",
    body:
      "Re-reading a chapter feels productive because the text gets easier every pass — but that’s the page getting familiar, not you getting able to recall it. Pulling an answer out of your own head is harder and less pleasant, and it’s the thing that actually holds. That’s the whole reason this tool converts a document into questions rather than into a prettier summary: a summary is something else to re-read.",
  },
  faqs: [
    {
      q: "Does it work on scanned or handwritten PDFs?",
      a: "Yes. If a PDF has no extractable text — a scan, a photo of a page, handwriting — it’s read with vision instead. Legibility matters more than neatness: if you can read it back, it usually can too.",
    },
    {
      q: "How long can the PDF be?",
      a: "Long documents are fine; very long ones are trimmed to what fits in a single pack, so a whole textbook is better split into chapters. One pack per chapter also makes for better revision than one enormous deck.",
    },
    {
      q: "Is it free?",
      a: "The demo needs no account and no card at all. A free account adds saving, spaced repetition and sharing, with three packs a month. Paid plans lift the cap.",
    },
    {
      q: "Can I edit the cards it writes?",
      a: "Yes — every card, guide step and definition is editable, and you can delete the ones you don’t want. It’s a starting deck, not a locked one.",
    },
    {
      q: "What happens to my file?",
      a: "It’s used to generate your pack and isn’t sold or used to train models. The privacy policy has the detail.",
    },
  ],
  cta: {
    heading: "Try it on the chapter you’re avoiding",
    body:
      "Upload it and the cards are written in about 20 seconds — a free account, no card. Or paste a few paragraphs into the demo first, which needs no account at all.",
  },
  demo: {
    heading: "Try it on one page of that PDF",
    label: "Paste a few paragraphs out of the PDF",
    placeholder: "Open the PDF, select a page or two of text, copy it, and paste it here.",
    note: "This box reads text, not the file — opening the PDF itself is what the free account above is for. Paste a page and see what the cards look like before you decide.",
  },
};

export default function Page() {
  return <UseCasePage content={content} />;
}
