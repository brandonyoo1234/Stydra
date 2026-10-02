/**
 * What onboarding's second step has to survive a reload with: which step the
 * account is on, and what was typed there.
 *
 * Step 2 asks a new account to go and get something — notes, a file, a photo,
 * a link — and on a phone that means leaving the tab. The tab that comes back
 * is often a reloaded one: the browser discarded it while the student was in
 * another app, or they pulled down to refresh. `step` was React state and so
 * were the two fields, so the reload began at step 1, found the username the
 * account had saved a minute ago, and did what step 1 does with a named
 * account: sent it to the dashboard. The date and the subject were gone, and
 * so were the subject box and the sample — the two doors this screen was
 * built to put in front of an account with nothing in hand.
 *
 * Two small things fix that, and both live here so the screen can't get one
 * without the other and a test can hold them without a DOM.
 */
import { dayKey } from "@/lib/dates";
import { TOPIC_MAX_CHARS } from "@/lib/notes-limits";
import { scopedKey } from "@/lib/user-scope";

/**
 * Where a named account that opens /onboarding belongs.
 *
 * A path, or `null` for "step 2 of this screen".
 *
 * `next` wins and is not second-guessed: it is the pack /claim just saved, or
 * wherever /auth was taking them, and an account that came for something is
 * taken to it. The library is not even asked — `readOwnsPack` is a function
 * rather than a value so that this branch costs the round trip it always
 * cost, which is none.
 *
 * Without one, the library decides. An account that owns no pack — the sample
 * counts as one (lib/owns-pack.ts) — has not got through step 2 yet, whatever
 * brought it back here, and the dashboard it used to be sent to is a screen
 * with one button on it. Only `false` says that. `true` is an account that
 * has finished, and `null` is a read that failed: a timeout is not evidence
 * of an empty library, so both go where they always went. A read that throws
 * is the same silence.
 */
export async function namedAccountDestination(
  next: string | null | undefined,
  readOwnsPack: () => Promise<boolean | null>,
): Promise<string | null> {
  if (next) return next;
  let owns: boolean | null = null;
  try {
    owns = await readOwnsPack();
  } catch {
    owns = null;
  }
  return owns === false ? null : "/dashboard";
}

export type OnboardingDraft = {
  /** The exam date as the date input holds it, `YYYY-MM-DD`, or "". */
  exam: string;
  /** The subject box, as typed. */
  topic: string;
};

const ONBOARDING_DRAFT_KEY = "stydra-onboarding-draft";
const EMPTY: OnboardingDraft = { exam: "", topic: "" };

/**
 * The tab's own store, not the browser's. What is kept here is half-typed and
 * belongs to one sitting: a reload and a discarded tab both bring
 * `sessionStorage` back, and closing the tab is the student walking away from
 * it. Keyed to the account as well (lib/user-scope.ts), because a tab outlives
 * a sign-out on a shared computer and the next student must not find somebody
 * else's subject in the box.
 */
function store(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    // A browser that throws on the property itself (storage blocked).
    return null;
  }
}

/**
 * Keep what is in the two fields. Called on every change, so an emptied form
 * removes the entry rather than storing two empty strings. Never throws and
 * says nothing when the browser refuses: the cost is today's behaviour.
 */
export function saveOnboardingDraft(userId: string | null | undefined, draft: OnboardingDraft): void {
  const key = scopedKey(ONBOARDING_DRAFT_KEY, userId);
  const s = store();
  if (!key || !s) return;
  try {
    if (!draft.exam && !draft.topic) s.removeItem(key);
    else s.setItem(key, JSON.stringify({ exam: draft.exam, topic: draft.topic } satisfies OnboardingDraft));
  } catch {}
}

/**
 * What this account typed in this tab, or two empty strings.
 *
 * Shape-checked rather than trusted: the date goes into a `type="date"` input,
 * which shows nothing at all for a value it cannot parse while the state
 * behind it still holds one, and the subject goes into a box with a
 * `maxLength` the stored copy has to respect too.
 */
export function readOnboardingDraft(userId: string | null | undefined): OnboardingDraft {
  const key = scopedKey(ONBOARDING_DRAFT_KEY, userId);
  const s = store();
  if (!key || !s) return EMPTY;
  try {
    const raw = s.getItem(key);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<OnboardingDraft> | null;
    return {
      // A day and nothing but one: `dayKey` (lib/dates.ts) is the one reader
      // of a stored day, and a value it would have to trim is not what the
      // date input wrote.
      exam: typeof parsed?.exam === "string" && dayKey(parsed.exam) === parsed.exam ? parsed.exam : "",
      topic: typeof parsed?.topic === "string" ? parsed.topic.slice(0, TOPIC_MAX_CHARS) : "",
    };
  } catch {
    return EMPTY;
  }
}

/** Forget it — step 2 was left on purpose, and the answers went with the student. */
export function clearOnboardingDraft(userId: string | null | undefined): void {
  const key = scopedKey(ONBOARDING_DRAFT_KEY, userId);
  const s = store();
  if (!key || !s) return;
  try {
    s.removeItem(key);
  } catch {}
}
