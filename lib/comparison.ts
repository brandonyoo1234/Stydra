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
 *
 * **Quizlet** was added 2026-09-24, and it is the column that cost the most:
 * it is the first rival credited with `recall`, which until then was one of
 * the two rows nobody else had. quizlet.com answers an automated reader with a
 * "press and hold" human check, which we did not attempt to get past, so every
 * line below was read from Quizlet's own help centre — its product
 * documentation, written by Quizlet — on 2026-09-24. The number after each
 * fact is the article it came from, at
 * https://help.quizlet.com/hc/en-us/articles/<number>:
 *
 * - `generate`: Study Guides — "Upload or paste your course materials to
 *   generate a study guide equipped with an outline, flashcard set, and more"
 *   — for people using Quizlet in English, French or German, with limited
 *   free access (18312306436365). Practice Tests "generate questions based on
 *   your uploaded notes or flashcard sets", for subscribers using Quizlet in
 *   English, with limited free access (25946589648013). Both also set a
 *   minimum age that varies by country. Audio Notes turns a recorded or
 *   uploaded lecture into "a Study Guide and flashcard set", up to five hours
 *   (47540466130829).
 * - `srs`: Spaced Repetition, with Repeat / Hard / Okay / Easy ratings and "a
 *   daily reminder at 10 a.m. local time" when cards are due — "currently only
 *   available on the Quizlet website" (48324742264077).
 * - `chat`: Ask Quizlet answers "based on your study materials" from up to
 *   three uploaded files, and "is currently only available for users in the
 *   United States who are 14 years old or older" (42790350723725).
 * - `audio`: Podcasts, "a conversation between hosts" made from a set, a study
 *   guide or uploaded notes (49085623511565).
 * - `recall`: Write mode's smart grading "gives you credit for understanding
 *   the concept, not the exact way it's worded" (360030990531), and Learn's
 *   Relaxed grading accepts "the general meaning of your answer" for sets in
 *   English, French, German or Spanish (360048313652). Both are on the paid
 *   plans — Write mode says Quizlet Plus, the subscriptions page says Plus
 *   Unlimited (360041181691), so the page says only "paid" — with one free
 *   Learn session (360030986971) and free Learn for students added to a
 *   teacher's class (34270983035149). This is a real AI meaning-grade of a
 *   typed answer, so the row is theirs, and the pricing-card probe in
 *   tests/comparison.test.ts that treated `recall` as ours alone went with it.
 * - `weakSpots`: Write mode's second round "focuses on questions you missed
 *   the first time" (360030990531).
 * - `photo`: Expert Solutions, "step-by-step question and textbook solutions
 *   that are written and verified by experts", found by scanning a textbook or
 *   a question with the camera (5649137275789). Credited generously — it looks
 *   a solution up and shows it, where row 8 is a solver that hints first.
 * - `examPlan`: study paths, "suggestions for the smartest study sequence,
 *   adapted to your level", set up by choosing a goal (360048314692). No date
 *   appears anywhere in it, so this is the most generous `true` in the file
 *   and the one to re-read first.
 *
 * Not found, after searching the help centre for explanation, incorrect,
 * wrong answer, hint and mistake: an explanation of why *your* answer was
 * wrong (`whyWrong` — Ask Quizlet explains concepts and Expert Solutions
 * explains steps, neither of which is feedback on an attempt), and any voice
 * conversation (`voice` — the voice features are text-to-speech on cards and
 * recording your own audio). No price was read, and the /vs/quizlet page
 * states none.
 *
 * The page's other sentences about Quizlet, from the same help centre on the
 * same day: sets "created by students and teachers" that anyone can search
 * and copy (360029772872); joining a teacher's class (360030764951); Quizlet
 * Live (360030955952), Match (360031183611) and Blast (27393733229965);
 * Export, then Copy text, for sets you created, website only, and "If you
 * copied a set from another user, you won't be able to export it"
 * (360034345672); and Import, which takes terms and definitions separated by
 * "a comma, tab, or dash" and works "only … on the website" (360029977151).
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
        text: "Turn notes, PDFs, slides and lectures into study material",
      },
      { capability: "generate", text: "Auto-generated flashcards and quizzes" },
      { capability: "srs", text: "Spaced repetition scheduling" },
      { capability: "chat", text: "An AI chat you can ask about your own study material" },
      { capability: "audio", text: "An audio recap of what you’re studying, to listen to" },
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
        text: "Turn notes, PDFs, slides and lectures into flashcards, quizzes, notes and a study guide",
      },
      { capability: "srs", text: "A daily plan that tells you what to review next" },
      { capability: "chat", text: "An AI tutor you can ask follow-up questions until it clicks" },
      { capability: "audio", text: "A podcast-style recap of what you’re studying, to listen to" },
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
  // Every line here is true of both products, not only of Quizlet: this list
  // renders under "What both tools do", so a line only one of them can do is a
  // claim about Stydra as well. The lecture line is the one to watch — Quizlet
  // takes a recording, Stydra a YouTube link or notes taken live — and so is
  // the audio line: Stydra's recap is written from the pack, not the notes
  // (app/podcast/page.tsx). Both hold for every rival's list, not only this one.
  {
    name: "Quizlet",
    site: "https://help.quizlet.com",
    checked: "2026-09-24",
    has: ["generate", "srs", "chat", "audio", "recall", "weakSpots", "photo", "examPlan"],
    parity: [
      {
        capability: "generate",
        text: "Turn pasted or uploaded notes into a study guide and a set of flashcards",
      },
      { capability: "generate", text: "AI-written practice questions from your notes" },
      { capability: "generate", text: "Turn a lecture into a study guide and flashcards" },
      {
        capability: "srs",
        text: "Spaced repetition on your flashcards, with a reminder when cards are due",
      },
      { capability: "chat", text: "An AI chat you can ask about your own study material" },
      { capability: "audio", text: "An audio recap of what you’re studying, to listen to" },
      {
        capability: "recall",
        text: "Typed answers graded on their meaning rather than their exact wording",
      },
      { capability: "weakSpots", text: "Review that comes back to the questions you missed" },
      {
        capability: "photo",
        text: "Scan a problem with your camera and get a step-by-step solution",
      },
      {
        capability: "examPlan",
        text: "A study plan that tells you what to work on next, toward a goal you set",
      },
      { capability: null, text: "Share what you made with classmates and study it together in a group" },
      { capability: null, text: "Works on the web and on a phone" },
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
