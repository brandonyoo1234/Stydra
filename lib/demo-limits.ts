/**
 * How much material the free demo needs and how much of it it will read.
 *
 * Both length numbers used to live twice. `80` was written into app/api/try/route.ts
 * and again into app/try/page.tsx, and `6000` was a private const in the route
 * that the page had no idea about. Two copies of a rule are two rules, and the
 * visitor is the one who finds out: the day the server's minimum moved, the
 * button would take a press, spend the wait, and come back with a 400 — on the
 * one page in this product that a stranger reaches before they trust it.
 *
 * Its own file rather than lib/input-limits.ts, which is where the other caps
 * are, because that module imports `next/server` and /try is a client
 * component. The caps there also guard routes only a signed-in student can
 * reach; these three are the ones a visitor is standing in front of.
 */
import { charsToGo, materialChars } from "./i18n/format";

/**
 * Below this there is nothing to build six distinct cards out of, and the model
 * pads — which reads to a first-time visitor as the product being bad at its
 * one job rather than as the input being thin.
 *
 * The client checks it too. Not as the enforcement — /api/try answers curl the
 * same as it answers the page — but so the visitor is told before the press
 * rather than after it.
 */
export const TRY_MIN_CHARS = 80;

/**
 * Whether there is too little here to build a demo pack from — the one place
 * that question is answered.
 *
 * Both callers used to write `notes.trim().length < TRY_MIN_CHARS` out for
 * themselves, which is one number in two expressions, and the expressions were
 * the part that was wrong. `String.length` counts code units, and eighty code
 * units of Chinese is a couple of paragraphs: the visitor whose paste is long
 * enough to build six cards from was told to write more, on the one page in
 * this product a stranger reaches before they trust it. See materialChars in
 * lib/i18n/format.ts for the measurement and what it is fitted against.
 */
export function demoTooShort(notes: string): boolean {
  // Trimmed, because the number below is trimmed: whitespace that doesn't
  // count towards passing must not count towards how far off you are.
  return materialChars(notes.trim()) < TRY_MIN_CHARS;
}

/**
 * How many more characters to ask for, counted in the visitor's own writing
 * rather than in the units the floor is kept in. `charsToGo` says why.
 */
export function demoCharsToGo(notes: string): number {
  return charsToGo(notes.trim(), TRY_MIN_CHARS);
}

/**
 * The demo reads this much and no more. Haiku, six cards: past here the pack
 * doesn't improve, it only costs more, and the whole point of this route is
 * that it spends money on people who haven't signed up.
 *
 * Truncation is the right call for a demo — refusing a long paste outright
 * would turn "watch it work" into "you're holding it wrong" — but a truncation
 * nobody mentions is the failure lib/input-limits.ts warns about in the other
 * direction: cards built from the first tenth of what someone pasted look like
 * the app ignored their material, and they cannot tell that from a bad model.
 * So the page says it, before the press.
 */
export const TRY_MAX_CHARS = 6000;

/**
 * The mark left where the middle of a long paste was dropped.
 *
 * Visible on purpose, and explained to the model as well as shown to it — see
 * DEMO_SYSTEM in app/api/try/route.ts. A model handed a document that jumps
 * from the syllabus to the conclusion with nothing in between will otherwise
 * reconcile the two halves for itself, and write a confident card asserting
 * something the material never said.
 */
export const TRY_ELISION = "\n\n[...]\n\n";

/**
 * The three pieces of a long paste the demo reads, and how far it will look for
 * a real break rather than cutting where the arithmetic landed.
 *
 * Derived, never written down. Three more numbers beside `6000` is the defect
 * this file exists to stop: the day the ceiling moves, a hand-written `3000`
 * leaves the excerpt either short of the budget or over it, and nothing says
 * so.
 *
 * Half the budget to the opening, a quarter to the middle, the rest to the
 * end. The opening is where a document says what it is about and the end is
 * where lecture notes keep the summary, so those are the two halves worth
 * spending most on; the middle slice exists so that somebody who pastes a
 * week's reading is not shown six cards built entirely out of a title page and
 * a list of learning outcomes. The two elisions are paid for out of the budget,
 * so what the model receives is never longer than the number the page quoted.
 */
const EXCERPT_BUDGET = TRY_MAX_CHARS - TRY_ELISION.length * 2;
const HEAD_CHARS = Math.round(EXCERPT_BUDGET / 2);
const MIDDLE_CHARS = Math.round(EXCERPT_BUDGET / 4);
const TAIL_CHARS = EXCERPT_BUDGET - HEAD_CHARS - MIDDLE_CHARS;
/** How far from a computed offset a paragraph or sentence break is worth taking. */
const SNAP_CHARS = Math.round(TRY_MAX_CHARS / 20);

const WHITESPACE = /\s/;

/** Every offset just past a sentence ending inside `window`. */
function sentenceEnds(window: string): number[] {
  // Latin and CJK terminators, allowing one closing quote or bracket after the
  // stop. The trailing whitespace is part of the match, so the offset returned
  // is the first character of the next sentence.
  const re = /[.!?…。！？]["')\]»”’]?\s/g;
  const out: number[] = [];
  for (let m = re.exec(window); m; m = re.exec(window)) out.push(m.index + m[0].length);
  return out;
}

/**
 * The last place at or shortly before `at` that a reader would call a break.
 *
 * A paragraph first, then a sentence, then any whitespace, then — for text with
 * no breaks in it at all, which is most of what CJK pastes look like — the
 * offset itself. Only ever moves backwards, so a caller's pieces can never grow
 * into each other.
 */
function breakBefore(text: string, at: number): number {
  const from = Math.max(0, at - SNAP_CHARS);
  const window = text.slice(from, at);
  const para = window.lastIndexOf("\n\n");
  if (para >= 0) return from + para;
  const last = sentenceEnds(window).at(-1);
  if (last !== undefined) return from + last;
  for (let i = window.length - 1; i >= 0; i--) {
    if (WHITESPACE.test(window[i])) return from + i;
  }
  return at;
}

/** The same, forwards: the first place at or shortly after `at` that a reader would call a start. */
function breakAfter(text: string, at: number): number {
  const to = Math.min(text.length, at + SNAP_CHARS);
  const window = text.slice(at, to);
  const para = window.indexOf("\n\n");
  if (para >= 0) return at + para + 2;
  const [first] = sentenceEnds(window);
  if (first !== undefined) return at + first;
  for (let i = 0; i < window.length; i++) {
    if (WHITESPACE.test(window[i])) return at + i + 1;
  }
  return at;
}

/**
 * What the demo actually reads out of a paste.
 *
 * This used to be `raw.slice(0, TRY_MAX_CHARS)` — the first tenth of a long
 * document and nothing else, while the prompt told the model to "spread the
 * cards across the WHOLE material". Both halves of that were wrong at once:
 * the model was asked to do something the input made impossible, and the
 * visitor whose fifty-page reading came back as six cards about the title page
 * has no way to tell that from the product being bad at its one job. It is the
 * first thing the advert pays for them to see.
 *
 * So a long paste is sampled instead of beheaded: the opening, a slice from the
 * middle and the ending, joined by a visible `TRY_ELISION`. The cut points are
 * arithmetic, then moved to the nearest paragraph or sentence break within
 * `SNAP_CHARS`, so the middle piece does not begin halfway through a word.
 *
 * The threshold is `demoNotesHint`'s: exactly the pastes the page has already
 * warned about are the ones that arrive here trimmed, and a paste at or under
 * the ceiling comes back byte for byte.
 */
export function demoExcerpt(notes: string): string {
  if (notes.length <= TRY_MAX_CHARS) return notes;

  const headAt = HEAD_CHARS;
  const tailAt = notes.length - TAIL_CHARS;
  // Centred in what is left between them, which is why the pieces cannot
  // overlap: `notes.length` is past the ceiling, so the gap between the head
  // and the tail is wider than the middle piece, and every snap above only ever
  // shrinks a piece further.
  const middleAt = Math.floor((headAt + tailAt - MIDDLE_CHARS) / 2);

  const head = notes.slice(0, breakBefore(notes, headAt));
  const middle = notes.slice(breakAfter(notes, middleAt), breakBefore(notes, middleAt + MIDDLE_CHARS));
  const tail = notes.slice(breakAfter(notes, tailAt));

  return [head.trimEnd(), middle.trim(), tail.trimStart()].join(TRY_ELISION);
}

/**
 * What to tell someone about what they have pasted, or null when there is
 * nothing to say.
 *
 * `short` carries what is still needed rather than what is there: "62 more
 * characters" is an instruction, "18 characters" is a fact the reader has to do
 * arithmetic on. Empty is null, not `short` — a hint under an untouched
 * textarea is scolding somebody for not having started yet.
 */
export type DemoNotesHint =
  | { kind: "short"; needed: number }
  | { kind: "long"; limit: number }
  | null;

export function demoNotesHint(notes: string): DemoNotesHint {
  if (notes.trim().length === 0) return null;
  if (demoTooShort(notes)) return { kind: "short", needed: demoCharsToGo(notes) };
  // Against the raw string: `demoExcerpt` in the route runs on what was sent,
  // so this is the same threshold the trimming actually applies.
  if (notes.length > TRY_MAX_CHARS) return { kind: "long", limit: TRY_MAX_CHARS };
  return null;
}

/**
 * A sentence /try has already put on screen, and what it is a verdict on.
 *
 * Two facts in one value rather than two pieces of state, because the second is
 * the only thing that decides how long the first may stay, and a boolean kept
 * alongside a message is a boolean that stops matching it.
 *
 * `aboutNotes` is true for a message that judges the contents of the textarea —
 * the press that came back "add 50 more characters", and the route's own 400s,
 * which are the same verdict reached a round trip later. It is false for
 * everything the visitor did not cause: both demo caps, an outage, a stream
 * that stopped. That distinction already exists on the page under another name
 * — a 400 is the one failure it does not answer with a signup button, because
 * pushing an account at somebody who was told to write more is noise — so this
 * is the same question asked for a second purpose, not a new one.
 */
export type DemoNotice = { text: string; aboutNotes: boolean };

/**
 * What is left of a notice once the notes it was raised over have been edited.
 *
 * `demoNotesHint` above is this rule in its live form: it re-reads the box on
 * every keystroke, so it can never describe text that is no longer there. The
 * message a *press* leaves behind had no such thing. "Add 50 more characters"
 * is a count taken of one particular string, and it sat in a red alert for as
 * long as the visitor kept typing — so a stranger who pasted a paragraph in
 * answer to it read, at the same moment and on the same screen, a live hint
 * quoting one number, a red alert quoting a different one, and a button that
 * had gone from refusing the press to accepting it. On the one page in this
 * product that a stranger reaches before they trust it.
 *
 * The rule is about what the sentence is *about*, not about which sentence it
 * is: a verdict on the notes is only ever true of the notes it was passed on.
 * Everything else survives, and has to — a spent demo cap is not something an edit
 * can fix, and the account offer that converts this funnel is drawn inside that
 * same alert. Clearing the box's message by clearing the box's message is how
 * "you've already used your free demo pack" and the one signup button under
 * it disappear on a keystroke.
 *
 * Written here rather than inline in the handler so the rule is a thing that
 * can be exercised, and so the two halves of it — what goes, what stays — are
 * one decision made in one place.
 */
export function noticeSurvivingEdit(shown: DemoNotice | null): DemoNotice | null {
  return shown?.aboutNotes ? null : shown;
}
