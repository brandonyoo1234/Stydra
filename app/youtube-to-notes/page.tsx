import type { Metadata } from "next";
import UseCasePage, { type UseCaseContent } from "@/components/UseCasePage";
import { PLAN_CHAT_QUOTA } from "@/lib/plan";
import { shareMeta } from "@/lib/public-pages";

/**
 * Search-intent landing page: "youtube to notes", "summarise a lecture video",
 * "turn a video into flashcards". See the header of components/UseCasePage.tsx
 * for why these pages exist and the two rules for writing them.
 */
export const metadata: Metadata = {
  title: "YouTube video to notes and flashcards",
  // The search snippet. A link needs a free account — app/api/extract-youtube
  // starts with requireAuth — so "no account" belongs to the text demo only;
  // tests/no-account-means-the-demo.test.ts holds every use-case page to that.
  description:
    "Paste a YouTube link and get a study guide, key terms, flashcards and a quiz from the lecture. Free account, no credit card; no account for the text demo.",
  // See the note in app/free-flashcard-maker/page.tsx: a child's `openGraph` and
  // `twitter` blocks replace the root layout's rather than merging with them,
  // which is why both come off the one path through `shareMeta`.
  ...shareMeta({
    path: "/youtube-to-notes",
    title: "YouTube video to notes and flashcards",
    description:
      "Paste a YouTube link and get notes, flashcards and a quiz from the lecture. Free, no credit card.",
  }),
};

const content: UseCaseContent = {
  path: "/youtube-to-notes",
  input: "youtube",
  eyebrow: "YouTube → notes",
  h1: "Turn a YouTube lecture into notes and flashcards",
  intro:
    "Paste the link. Stydra pulls the transcript, turns a two-hour lecture into an ordered study guide, and writes flashcards and a quiz from it. You get the content of the video in a form you can actually revise from — which watching it twice never gives you.",
  steps: [
    {
      title: "Paste the video link",
      body: "Any YouTube video that has captions — auto-generated ones count. Recorded lectures, conference talks, exam-board revision channels, a course playlist one video at a time. Nothing to install, and you don’t need to download the video.",
    },
    {
      title: "The transcript becomes structured notes",
      body: "Not a wall of transcript. Stydra reorders it into numbered steps that follow the argument of the talk, lifts out the terms that got defined, and drops the filler — the bit where the lecturer talks about the room booking doesn’t become a flashcard.",
    },
    {
      title: "Revise from it, out loud if you want",
      // The tutor is metered, not gated: typed or spoken, every reply goes
      // through /api/chat and PLAN_CHAT_QUOTA, so a free account gets the
      // voice too. This said "(a Pro feature)" and tagged it Pro below.
      body: `Go straight into the deck, take the quiz, or open the voice tutor and talk the topic through with a tutor that has the lecture’s cards in front of it. Explaining it back is how you find out which ten minutes you weren’t following. A free account gets ${PLAN_CHAT_QUOTA.free} tutor replies a month, typed or spoken; Pro makes them unlimited.`,
    },
  ],
  outputs: [
    { text: "An ordered study guide of the lecture, step by step" },
    { text: "Key terms with the definitions the lecturer actually gave" },
    { text: "Flashcards covering the whole video, not just the intro" },
    { text: "A quiz that explains what your wrong answer got confused with" },
    { text: "Spaced repetition, so the deck resurfaces what you keep missing" },
    { text: `A live voice tutor that knows the deck made from the lecture — ${PLAN_CHAT_QUOTA.free} replies a month free, unlimited on Pro` },
    { text: "An audio recap — the ninety-minute video as a few minutes of review", plan: "Max" },
  ],
  why: {
    heading: "Why re-watching at 2× doesn’t stick",
    body:
      "A lecture is delivered at the speaker’s pace, not yours, and following along feels like learning because it’s effortless — the ideas arrive already assembled. Nothing about that requires you to retrieve anything, which is why you can watch a lecture twice and still stall on the first exam question about it. Converting the video into questions forces the retrieval that watching skips.",
  },
  faqs: [
    {
      q: "Does it work on any YouTube video?",
      a: "It needs captions or a transcript to read. Almost all lecture, course and educational content has them, including auto-generated ones. A video with captions disabled can’t be processed — in that case, paste your own notes on it instead.",
    },
    {
      q: "How long a video can it handle?",
      a: "Full-length lectures are the normal case. Very long videos get trimmed to what fits in one pack, so a three-hour recording is better split into the sections you actually need.",
    },
    {
      q: "Do I have to download anything?",
      a: "No. It runs in the browser, and works the same on a phone.",
    },
    {
      q: "Is it free?",
      a: "The demo needs no account and no card. A free account adds saving, spaced repetition and sharing, with three packs a month. Paid plans lift the cap.",
    },
    {
      // /upload takes PDF, PowerPoint, Word and photos (lib/upload-file-kind.ts)
      // and nothing with sound in it, so "yes" read as "upload the recording".
      q: "Can I use my own recording instead of a YouTube link?",
      a: "Not as a file — there’s no audio or video upload. You can record the lecture live in the app instead, which writes the transcript as it’s spoken, or upload the slides and your notes as a PDF, PowerPoint or Word file. Either way the output is the same kind of pack.",
    },
  ],
  cta: {
    heading: "Try it on the lecture you didn’t follow",
    body:
      "Paste the link and the lecture comes back as an ordered study guide with flashcards — a free account, no card. Or paste some text into the demo first, which needs no account at all.",
  },
  demo: {
    heading: "Try it on the part you already have",
    label: "Paste the transcript, or your own notes from the lecture",
    placeholder: "Open the transcript under the video, copy a few minutes of it, and paste it here.",
    note: "This box reads text, not a link — handing over the URL is what the free account above is for. Paste a few minutes of the transcript and see what comes back.",
  },
};

export default function Page() {
  return <UseCasePage content={content} />;
}
