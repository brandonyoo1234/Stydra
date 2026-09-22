import type { Metadata } from "next";
import UseCasePage, { type UseCaseContent } from "@/components/UseCasePage";
import { shareMeta } from "@/lib/public-pages";

/**
 * Search-intent landing page: "free flashcard maker", "ai flashcard generator",
 * "make flashcards from notes". See the header of components/UseCasePage.tsx
 * for why these pages exist and the two rules for writing them.
 *
 * The word "free" in the H1 has to survive the click: the demo genuinely takes
 * no account and no card. If that ever changes, this page changes with it.
 */
export const metadata: Metadata = {
  title: "Free AI flashcard maker — from your own notes",
  description:
    "Paste your notes and get flashcards written for you, free. No account for the demo, no credit card, and a deck that tests you instead of just showing you the answer.",
  // `openGraph` and `twitter` are replaced by a child, not merged into, so a
  // page that writes one and not the other shows the homepage headline over its
  // own card on X — and one that writes a partial `openGraph` loses the site
  // name and the type it never restated. Both blocks come off the one path
  // through `shareMeta`; see lib/public-pages.ts.
  ...shareMeta({
    path: "/free-flashcard-maker",
    title: "Free AI flashcard maker — from your own notes",
    description:
      "Paste your notes and get flashcards written for you. Free, no account needed to try it.",
  }),
};

const content: UseCaseContent = {
  path: "/free-flashcard-maker",
  input: "text",
  eyebrow: "Free flashcard maker",
  h1: "Make flashcards from your notes, free",
  intro:
    "Typing out a deck by hand costs an evening you could have spent revising it. Paste what you’re studying and Stydra writes the cards — from your material, not from a generic bank — then makes you answer them from memory and tells you which ones you don’t actually know yet.",
  steps: [
    {
      title: "Give it your material",
      body: "Paste notes, upload a PDF, a slide deck or a Word document, photograph up to five pages of handwriting, paste a YouTube lecture link, or record a lecture as it happens. Whatever you already have counts as input — you don’t have to tidy it first.",
    },
    {
      title: "The deck gets written in front of you",
      body: "Cards stream in as they’re generated. Each one tests a single idea, and the questions lean towards why and how rather than pure definition-matching, because those are the ones an exam asks. Edit or delete anything you don’t like.",
    },
    {
      title: "Study it in a way that shows what you don’t know",
      body: "Flip through it, or use Recall Mode: the card stays hidden, you type the answer in your own words, and it tells you which parts you actually had. Everything you rate feeds a weak-spots pool you can build a session out of later.",
    },
  ],
  outputs: [
    { text: "Flashcards written from your own material, one idea per card" },
    { text: "Recall Mode — type the answer from memory and get it graded, not just revealed" },
    { text: "A weak-spots session built only from the cards you keep fumbling" },
    { text: "Spaced repetition, so hard cards come back sooner and easy ones stop wasting your time" },
    { text: "A quiz that explains the misconception behind each wrong answer" },
    { text: "A study guide and key terms alongside the deck" },
    { text: "A free share link, so classmates can study the same deck" },
  ],
  why: {
    heading: "A deck you flip through is a deck you can fool",
    body:
      "Reading a question, glancing at the answer and thinking “yes, I knew that” is the most common way to revise for hours and still blank in the exam — recognising an answer is a much weaker thing than producing one, and flipping a card can’t tell the difference. That’s why Stydra makes you write the answer down before it shows you anything, and grades what you wrote against what was actually being asked. It’s less comfortable, and it’s the part that moves a grade.",
  },
  faqs: [
    {
      q: "Is it actually free?",
      a: "The demo takes no account and no credit card — paste something and you get a pack. A free account adds saving, spaced repetition, quizzes and sharing, with three packs a month. Paid plans lift the cap; nothing is charged unless you choose one.",
    },
    {
      q: "What can I make flashcards from?",
      a: "Pasted notes, PDFs, PowerPoint and Word files, photos of handwritten pages, YouTube lectures, and lectures you record in the app.",
    },
    {
      q: "Are the cards any good?",
      a: "Judge that on your own material rather than on this sentence — that’s what the demo is for. They’re written to test one idea each and to spread over the whole source, and everything is editable if a wording is off.",
    },
    {
      q: "Can I share a deck with friends?",
      a: "Yes, on the free plan. A share link opens the pack for anyone you send it to, without them needing an account.",
    },
    {
      q: "Does it work on a phone?",
      a: "Yes. It runs in the browser and can be installed to your home screen.",
    },
  ],
  cta: {
    heading: "Paste something and see",
    body:
      "It takes about 20 seconds and there’s nothing to sign up for. If the cards aren’t good, you’ve lost twenty seconds.",
  },
  demo: {
    heading: "Make six flashcards right now",
    label: "Paste your notes",
    placeholder:
      "Paste a few paragraphs — a lecture you typed up, a chapter summary, the messy notes from Tuesday.",
    note: "This is the whole thing, on this page: paste, press, read the cards. There is nothing to sign up for.",
  },
};

export default function Page() {
  return <UseCasePage content={content} />;
}
