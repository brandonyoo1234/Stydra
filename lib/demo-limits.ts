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
  // Trimmed, because the server's minimum is trimmed — whitespace that doesn't
  // count towards passing must not count towards the number that says how far
  // off you are.
  const length = notes.trim().length;
  if (length === 0) return null;
  if (length < TRY_MIN_CHARS) return { kind: "short", needed: TRY_MIN_CHARS - length };
  // Against the raw string: `slice` in the route runs on what was sent, so this
  // is the same threshold the truncation actually applies.
  if (notes.length > TRY_MAX_CHARS) return { kind: "long", limit: TRY_MAX_CHARS };
  return null;
}
