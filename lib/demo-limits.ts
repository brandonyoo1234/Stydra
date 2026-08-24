/**
 * How much material the free demo needs, how much of it it will read, and how
 * many demos a day one visitor gets.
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
 * How many demo packs one IP gets in a rolling day.
 *
 * Enforced in lib/anon-quota.ts, which re-exports this so every server caller
 * keeps reading it from there. It lives here because it is the one cap the
 * product *invites* somebody with rather than only refusing them with: the line
 * under the button on /try says how many free demos a day there are, and /try
 * is a client component that cannot import the enforcer — that module reaches
 * the service-role Supabase client.
 *
 * The invitation and the refusal are the same number by construction now. They
 * were not: the sentence under the button wrote "3" into all ten dictionaries
 * while the refusal took `{limit}` from this constant, so moving the cap would
 * have left ten languages promising three demos to a visitor the fourth request
 * turns away — and the first person to find out would have been a student.
 */
export const PER_IP_PER_DAY = 3;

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
  // Against the raw string: `slice` in the route runs on what was sent, so this
  // is the same threshold the truncation actually applies.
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
 * everything the visitor did not cause: both daily caps, an outage, a stream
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
 * Everything else survives, and has to — the daily cap is not something an edit
 * can fix, and the account offer that converts this funnel is drawn inside that
 * same alert. Clearing the box's message by clearing the box's message is how
 * "you've used all 3 free demo packs for today" and the one signup button under
 * it disappear on a keystroke.
 *
 * Written here rather than inline in the handler so the rule is a thing that
 * can be exercised, and so the two halves of it — what goes, what stays — are
 * one decision made in one place.
 */
export function noticeSurvivingEdit(shown: DemoNotice | null): DemoNotice | null {
  return shown?.aboutNotes ? null : shown;
}
