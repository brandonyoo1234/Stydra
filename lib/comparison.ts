/**
 * What the competitors actually do.
 *
 * The landing page carried a comparison table whose own code comment said
 * "rows 1-4 are honest parity: pretending competitors lack the basics reads as
 * a lie and costs more trust than it wins" — directly above a row claiming
 * Turbo AI cannot make flashcards from your material, a row claiming Anki has
 * no spaced repetition, and a row claiming Solvely has no photo solver. Those
 * are the three products' core features. The same site's /vs/turbolearn page
 * listed the first four capabilities under "What both tools do", so the two
 * pages contradicted each other, and the one a visitor sees first was the one
 * that was wrong.
 *
 * A student who has used any of these tools reads a table like that and stops
 * believing the rest of the page — including the parts that are true and are
 * the actual reason to switch. Comparative claims about a named competitor are
 * also the one kind of marketing copy that can be a legal problem.
 *
 * So the matrix lives here, once, with the date and URL it was checked
 * against, and both pages render from it. `checked` is not decoration:
 * tests/comparison.test.ts requires the landing page's "compared on publicly
 * listed features" line to name the same month, so a matrix that gets updated
 * silently fails the build instead of quietly ageing.
 *
 * The rule for a `false`, and there is no exception to it: open the product's
 * own public pages and fail to find the capability. Not "we don't think they
 * have it". Not "they didn't have it last year".
 */

/** A capability, in the order the table lists it. `key` is its i18n key. */
export const CAPABILITIES = [
  "generate",
  "srs",
  "chat",
  "audio",
  "recall",
  "whyWrong",
  "weakSpots",
  "photo",
  "voice",
  "examPlan",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** `landing.comparison.<this>` for the row label. */
export const capabilityKey = (c: Capability) => `r${CAPABILITIES.indexOf(c) + 1}`;

export type Rival = {
  /** As the product calls itself, which is what a visitor will recognise. */
  name: string;
  /** Where the list below was read. */
  site: string;
  /** When, ISO. See the note at the top about why this is checked by a test. */
  checked: string;
  /** Everything their own public pages advertise, of the ten compared. */
  has: readonly Capability[];
};

/**
 * Checked 2026-07-28 against each product's own public pages.
 *
 * Turbo AI (turbolearn.ai now redirects to turbo.ai) advertises generation,
 * chat and podcasts on its home page; its spaced repetition is described in
 * every review of it. Nothing it publishes mentions grading a recall attempt,
 * explaining a wrong answer, a weak-spot session, a photo solver, a voice
 * conversation or an exam-date plan.
 *
 * Anki is a flashcard program you fill in yourself — "audio, images, videos
 * and scientific markup can be used in your flashcards", not a recap of your
 * material — and its scheduler is the reason the rest of this category exists.
 *
 * Solvely is the closest of the three: notes, flashcards, quizzes, an AI
 * tutor, podcasts, a photo maths solver, and a "Review Plan" with a readiness
 * score, which is both spaced review and an exam plan. It does not advertise
 * recall grading, wrong-answer explanations, a weak-spots session or a live
 * voice tutor.
 */
export const RIVALS: readonly Rival[] = [
  {
    name: "Turbo AI",
    site: "https://www.turbo.ai",
    checked: "2026-07-28",
    has: ["generate", "srs", "chat", "audio"],
  },
  {
    name: "Anki",
    site: "https://apps.ankiweb.net",
    checked: "2026-07-28",
    has: ["srs"],
  },
  {
    name: "Solvely",
    site: "https://solvely.ai",
    checked: "2026-07-28",
    has: ["generate", "srs", "chat", "audio", "photo", "examPlan"],
  },
];

/** Does this product advertise this capability? */
export const rivalHas = (rival: Rival, capability: Capability) =>
  rival.has.includes(capability);

/**
 * The parity list on /vs/turbolearn, tied to the matrix above.
 *
 * `capability` is what makes the two pages unable to drift apart: a line here
 * saying both tools do something, while the table two clicks away says only
 * one of them does, is exactly the contradiction that made this file
 * necessary. tests/comparison.test.ts checks every one of these against
 * `RIVALS`. `null` is for the ones that aren't a compared capability at all.
 */
export const TURBO_PARITY: readonly { capability: Capability | null; text: string }[] = [
  {
    capability: "generate",
    text: "Turn notes, PDFs, slides and lecture recordings into study material",
  },
  { capability: "generate", text: "Auto-generated flashcards and quizzes" },
  { capability: "srs", text: "Spaced repetition scheduling" },
  { capability: "chat", text: "An AI chat you can ask about your own uploaded material" },
  { capability: "audio", text: "An audio version of your notes to listen to" },
  { capability: null, text: "Web and mobile-friendly, works on a phone" },
];
