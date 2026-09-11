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
 * against, and every page renders from it. `checked` is not decoration:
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

/**
 * One line in a `/vs/*` page's "what both tools do" list.
 *
 * `capability` is what makes a comparison page unable to drift from the table:
 * a line here saying both tools do something, while the landing page's table
 * two clicks away says only one of them does, is exactly the contradiction
 * that made this file necessary. tests/comparison.test.ts checks the tie in
 * both directions — every line's capability must be one the rival has, and
 * every capability the rival has must appear in at least one line. `null` is
 * for the ones that aren't a compared capability at all.
 */
export type ParityLine = { capability: Capability | null; text: string };

export type Rival = {
  /** As the product calls itself, which is what a visitor will recognise. */
  name: string;
  /** Where the list below was read. */
  site: string;
  /** When, ISO. See the note at the top about why this is checked by a test. */
  checked: string;
  /** Everything their own public pages advertise, of the ten compared. */
  has: readonly Capability[];
  /** The "what both tools do" list on the page comparing us to them. */
  parity: readonly ParityLine[];
};

/**
 * Re-checked 2026-08-31 against each product's own public pages. Two rows
 * moved, both in the competitors' favour, which is the direction this file
 * expects corrections to run.
 *
 * **Turbo AI** (turbolearn.ai now redirects to turbo.ai) advertises upload of
 * "lectures, PDFs, YouTube videos, or your own notes", generated "activities,
 * quizzes, and podcasts", an AI notetaker, premade study guides and a chat.
 * Worth recording honestly: the words "spaced" and "repetition" appear nowhere
 * on turbo.ai today, and its review loop is described only as "endless
 * questions until you lock in understanding". We keep crediting them with
 * spaced repetition anyway — the rule above constrains a `false`, and a
 * generous `true` costs us nothing but a row. Nothing they publish mentions
 * grading a recall attempt against source material, explaining a wrong answer,
 * a weak-spot session, a photo solver, a voice conversation or an exam-date
 * plan. Their practice mock does show a free-response box ("Explain the phrase
 * …"), so the `recall` row is the one to re-read first next time.
 *
 * **Anki** is a flashcard program you fill in yourself — "audio, images, videos
 * and scientific markup can be used in your flashcards", which is media *in* a
 * card and not a recap of your material — and its scheduler is the reason the
 * rest of this category exists. `weakSpots` is new this check and was wrong
 * before: the manual's Custom Study offers "Review forgotten cards — show all
 * the cards for which you've answered Again (1) within the number of days you
 * specify", which is precisely a session built from the cards you missed. Deck
 * Options was read end to end for an exam-date planner and has none — FSRS,
 * desired retention, the simulator and Easy Days, all of which schedule but
 * none of which take a date. `{{type:Field}}` does exist and does ask you to
 * type the answer, but it compares your string to the field character by
 * character, so it is not the AI meaning-grading row 5 describes; the /vs/anki
 * page says so out loud rather than letting an Anki user catch us at it.
 *
 * **Solvely** is by some distance the closest of the three, and two rows moved
 * to it this check. Its own home page lists a "Review Plan" ("a daily plan
 * tells you what to review next. A readiness score tells you how close you are
 * to exam-ready" — both spaced review and an exam plan), a "Quiz" that is
 * "adaptive quizzes that pinpoint your weak spots and explain exactly why each
 * answer is right or wrong" — which is `whyWrong` and `weakSpots` in their own
 * words — flashcards, notes, a multi-model homework solver, live recording,
 * and "your lecture turns into flashcards, quizzes, podcasts, and more". Their
 * /tools index lists ten study tools and their sitemap 234 URLs; neither
 * contains a live voice tutor (the "voice explanation" on their topic
 * breakdown is narration, not a conversation) and neither describes grading a
 * free-text recall attempt against the source. Their quiz generator does offer
 * short-answer questions, so `recall` here is a claim about *what the grading
 * does*, and the /vs/solvely page states the distinction rather than implying
 * they have nothing.
 */
export const RIVALS: readonly Rival[] = [
  {
    name: "Turbo AI",
    site: "https://www.turbo.ai",
    checked: "2026-08-31",
    has: ["generate", "srs", "chat", "audio"],
    parity: [
      {
        capability: "generate",
        text: "Turn notes, PDFs, slides and lecture recordings into study material",
      },
      { capability: "generate", text: "Auto-generated flashcards and quizzes" },
      { capability: "srs", text: "Spaced repetition scheduling" },
      { capability: "chat", text: "An AI chat you can ask about your own uploaded material" },
      { capability: "audio", text: "An audio version of your notes to listen to" },
      { capability: null, text: "Web and mobile-friendly, works on a phone" },
    ],
  },
  {
    name: "Anki",
    site: "https://apps.ankiweb.net",
    checked: "2026-08-31",
    has: ["srs", "weakSpots"],
    parity: [
      {
        capability: "srs",
        text: "Spaced repetition scheduling — Anki’s FSRS scheduler is the best in the category, and you can set the retention you want",
      },
      {
        capability: "weakSpots",
        text: "A session built from only the cards you keep failing (Custom Study → “review forgotten cards”)",
      },
      { capability: null, text: "Review on a phone, a laptop, or both, with your progress synced" },
    ],
  },
  {
    name: "Solvely",
    site: "https://solvely.ai",
    checked: "2026-08-31",
    has: ["generate", "srs", "chat", "audio", "whyWrong", "weakSpots", "photo", "examPlan"],
    parity: [
      {
        capability: "generate",
        text: "Turn notes, PDFs, slides and recorded lectures into flashcards, quizzes, notes and a study guide",
      },
      { capability: "srs", text: "A daily plan that tells you what to review next" },
      { capability: "chat", text: "An AI tutor you can ask follow-up questions until it clicks" },
      { capability: "audio", text: "A podcast version of your material to listen to" },
      {
        capability: "whyWrong",
        text: "Quiz answers come back with an explanation of why they were right or wrong",
      },
      { capability: "weakSpots", text: "Adaptive quizzing that pinpoints your weak spots" },
      { capability: "photo", text: "A photo solver — point a camera at a problem and get it worked out" },
      { capability: "examPlan", text: "A plan built around your exam date, with a readiness score" },
      { capability: null, text: "Web, iOS, Android, and browser extensions" },
    ],
  },
];

/** Does this product advertise this capability? */
export const rivalHas = (rival: Rival, capability: Capability) =>
  rival.has.includes(capability);

/**
 * The rival a `/vs/*` page is about, by the name the matrix spells it with.
 *
 * Throws rather than returning undefined: a page that renders an empty parity
 * list because a name was mistyped is a page claiming a competitor does
 * nothing, which is the exact failure this file exists to prevent, and it
 * would render perfectly happily.
 */
export function rivalNamed(name: string): Rival {
  const found = RIVALS.find((r) => r.name === name);
  if (!found) {
    throw new Error(`comparison: no rival named ${name} — see RIVALS in lib/comparison.ts`);
  }
  return found;
}

/** The parity list on /vs/turbolearn. Named for the page that had it first. */
export const TURBO_PARITY: readonly ParityLine[] = rivalNamed("Turbo AI").parity;
