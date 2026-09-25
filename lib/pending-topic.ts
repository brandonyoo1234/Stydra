/**
 * Carries the subject a new account typed at onboarding across to /upload,
 * where the pack is actually built.
 *
 * Onboarding's second step is the moment a student decides whether to stay,
 * and until now it offered two things: a button to a form that wants notes, a
 * file, a photo or a link, and somebody else's sample. For a student with
 * nothing in hand the only real choice was the sample. /upload has been able to
 * build from a subject alone since topic mode landed, but that was one screen
 * too late and one underlined line too small. So step 2 asks the question
 * itself — "What are you studying?" — and this is how the answer gets to the
 * page that can act on it.
 *
 * Not in the URL. `funnel_events.path` records the query string of every page
 * view, and a subject is the student's own words; `/upload?draft=topic` says
 * only that a topic is waiting, and the topic waits here.
 *
 * Not lib/pending-notes.ts either, although the shape is the same. That module
 * restores text into the notes box, and the notes box has a 200-character
 * floor — a subject restored there is a Generate button that refuses what the
 * student asked for one screen ago. A topic goes to topic mode, and only a
 * reader that knows it is a topic should ever see it.
 *
 * Scoped to the account (lib/user-scope.ts), where the notes draft is not: the
 * notes draft is written by a signed-out visitor on /try, and this is written
 * behind the sign-in gate, so there is always an account to key it to. On the
 * shared school computer this app keeps being written for, the next student
 * must not open /upload and find a generation already running on somebody
 * else's subject.
 *
 * And short-lived — ten minutes, where the notes draft gets an hour. The trip
 * this survives is one `router.push`. What it sets off is a generation that
 * spends one of a free account's three packs for the month without a second
 * press, so a stash old enough to have been forgotten is exactly the one that
 * must not be acted on.
 */
import { scopedKey } from "@/lib/user-scope";
import { topicFits } from "@/lib/notes-limits";

type PendingTopic = {
  topic: string;
  savedAt: number;
};

// `TOPIC_KEY` rather than `KEY`: tests/user-scope.test.ts resolves a bare
// identifier used as a storage key by finding its `const` across the whole app,
// and a second module calling its key `KEY` makes every call in either file
// resolve to both keys at once.
const TOPIC_KEY = "stydra-pending-topic";

/** Exported for tests/pending-topic.test.ts, which ages a stash past it. */
export const PENDING_TOPIC_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Stash the subject for this account, and say whether it is actually stashed.
 *
 * Only a subject the route would take — the button that calls this is disabled
 * until `topicFits` says yes, and this is the half a stale render can't get
 * around. Trimmed, because /upload sends it trimmed and a stash that differs
 * from what is sent is one more thing to reason about.
 *
 * Written and read back, as lib/exam-intent.ts does: an in-app webview can
 * accept a write into a store that isn't there and hand back null on the next
 * read, and onboarding only sends a student to `?draft=topic` when the topic is
 * provably waiting at the other end. The rest go to plain /upload, which is
 * today's walk and loses nothing but the head start.
 */
export function savePendingTopic(userId: string | null | undefined, topic: string): boolean {
  const key = scopedKey(TOPIC_KEY, userId);
  if (!key || !topicFits(topic)) return false;
  try {
    const raw = JSON.stringify({ topic: topic.trim(), savedAt: Date.now() } satisfies PendingTopic);
    localStorage.setItem(key, raw);
    return localStorage.getItem(key) === raw;
  } catch {
    // A private window, a webview with site data off, a full quota. The caller
    // falls back to plain /upload, so this costs a head start, not the pack.
    return false;
  }
}

/**
 * The subject waiting for this account, taken out of the store as it is read.
 *
 * The only reader, and it clears whatever it finds — a fresh topic, a stale
 * one, one that no longer fits, one it can't parse. Reading is what starts a
 * generation, so a topic still in the store after a read is a second
 * generation waiting for a reload, the back button, or React running an effect
 * twice. Clearing first and validating second means there is no path out of
 * here that leaves it behind.
 *
 * Shape-checked rather than trusted, for the reasons lib/pending-notes.ts
 * gives. A stash with no timestamp is treated as stale: its age is unknown,
 * and unknown should never be enough to spend somebody's pack.
 */
export function takePendingTopic(userId: string | null | undefined): string | null {
  const key = scopedKey(TOPIC_KEY, userId);
  if (!key) return null;
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
    localStorage.removeItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingTopic>;
    if (typeof parsed?.topic !== "string" || !topicFits(parsed.topic)) return null;
    if (typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > PENDING_TOPIC_MAX_AGE_MS) {
      return null;
    }
    return parsed.topic.trim();
  } catch {
    return null;
  }
}

/** Forget it without reading it — for a caller that has decided not to go. */
export function clearPendingTopic(userId: string | null | undefined): void {
  const key = scopedKey(TOPIC_KEY, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

// ── What /upload does with a subject once it has taken one ──────────────────
//
// Taking the stash is the easy half. It is gone as it is read, so from then on
// the page that took it is the only holder of the student's subject, and every
// way out of the mount's reads has to end with that subject on screen: started,
// or held with Generate focused. The one exception is a student who changed the
// form before the take. Their subject is kept in the topic box behind
// "No notes?", and nothing else on their screen changes. A way out that ends in
// none of these loses the subject without a word, and w19 had two of them:
// `getUser()` failing before the take, and the allowance read throwing after
// it. The functions below are that rule, split out so the tests can run it
// rather than only read it.

/**
 * What a carried subject does once the page's reads have answered: start the
 * pack, or hold it on screen for one press.
 *
 * "start" needs every answer a start would otherwise be guessing at: the read
 * came back (`null` is a read that threw), this month's count came back, and
 * the plan came back. A null plan is a plan read that failed
 * (lib/usage-month.ts), not a plan with no limit. Everything else holds,
 * because a start spends a third of a free student's month and a held subject
 * costs them one tap.
 */
export function carryAfterRead(read: { error: unknown; plan: string | null } | null): "start" | "hold" {
  if (read === null) return "hold";
  if (read.error) return "hold";
  if (read.plan === null) return "hold";
  return "start";
}

/**
 * Runs /upload's mount-time allowance read and, when a subject was carried in,
 * settles it on every way out of that read — the one where it throws
 * included.
 *
 * A `finally` rather than a branch after the `await`, because a branch after
 * the `await` is exactly what a throw skips: the subject was already in the
 * box, the effect that focuses Generate never heard, and the student was left
 * with a filled field and nothing to say it was theirs to press. The read's
 * own answer or throw passes through untouched, so without a carried subject
 * this is the read plain /upload has always made.
 */
export async function settleCarriedTopic<R extends { error: unknown; plan: string | null }>(
  read: Promise<R>,
  carried: string | null,
  settle: (carry: "start" | "hold") => void,
): Promise<R> {
  let answer: R | null = null;
  try {
    answer = await read;
    return answer;
  } finally {
    if (carried) settle(carryAfterRead(answer));
  }
}

/**
 * The subject waiting for the account this browser is signed in as, for an
 * arrival whose `getUser()` came back without one.
 *
 * `getUser()` is a network round trip: a 5xx, a dropped connection or a slow
 * webview answers it with no user while the session is still in storage.
 * /upload used to stop there, before the take, so a student who had just typed
 * their subject and pressed Build landed on an empty notes box. The session is
 * the local read the generate path already trusts over `getUser()` — it is
 * what signs the request when they press — and the stash is keyed to that
 * account, so this is still only ever their own subject.
 *
 * Taken here and not put back. The caller shows it at once and holds, or keeps
 * it in the topic box for a student who has moved (`carryFromArrival`), so
 * there is nothing to re-stash, and a subject left in the store would start by
 * itself on the next reload. With no session there is no take: the stash stays
 * where it is, for the ten minutes it was always going to last.
 */
export async function takePendingTopicForSession(
  getSession: () => Promise<{ data: { session: { user: { id: string } } | null } }>,
): Promise<string | null> {
  let userId: string | null = null;
  try {
    userId = (await getSession()).data.session?.user.id ?? null;
  } catch {
    return null;
  }
  return userId ? takePendingTopic(userId) : null;
}

/**
 * The parts of /upload's form a student can change: the tab, whether topic
 * mode is open, and what is in each box.
 */
export type CarryScreen = {
  mode: string;
  topicOpen: boolean;
  topic: string;
  notes: string;
  files: number;
  youtube: string;
};

/** Whether the student has changed the form since `arrival`. */
export function movedSince(arrival: CarryScreen, now: CarryScreen): boolean {
  return (
    now.mode !== arrival.mode ||
    now.topicOpen !== arrival.topicOpen ||
    now.topic !== arrival.topic ||
    now.notes !== arrival.notes ||
    now.files !== arrival.files ||
    now.youtube !== arrival.youtube
  );
}

/** What /upload's mount hands its auth read's two ways out. */
export type Carrier = {
  /**
   * `getUser()` answered, with an account or without one. Returns the subject
   * the allowance read should settle: null when nothing was taken, when there
   * is no account to read an allowance for, or when the student had moved.
   */
  forUser: (uid: string | null) => string | null;
  /** The auth read, or anything after it in the same chain, threw. */
  lookupFailed: (e: unknown) => Promise<void>;
};

/**
 * Takes the subject carried in from onboarding and puts it on screen, on
 * every way out of /upload's auth read.
 *
 * The page starts on the plain notes form, because nothing can be taken until
 * a read names the account. That read is a network round trip, and a student
 * can tap a tab or start typing notes before it answers. The screen is
 * compared with the one they arrived on at the moment of the take, not later:
 * once topic mode has been opened over their tab, the automatic turn's own
 * check (`carryOnFire`) finds its subject still standing where it was put.
 * A student who has moved gets no topic mode, no start and no focus. Their
 * subject goes into the topic box behind "No notes?" if that box is empty,
 * so it is still theirs when they open it.
 *
 * Otherwise the subject is shown. With an account it waits on the allowance
 * read (`settleCarriedTopic`). Without one, because `getUser()` named nobody or
 * threw, it is taken for the session this browser holds and held, because
 * nothing has read the plan or the count.
 *
 * `lookupFailed` is the chain's whole `.catch`, so a thrown `getUser()` cannot
 * skip the take. It takes nothing when the chain already tried, as when the
 * allowance read throws after the subject is on screen. With `arrival` null
 * (no `?draft=topic`) neither half reads the store, and `lookupFailed` only
 * logs.
 */
export function carryFromArrival(at: {
  /** The form as the student found it, or null when this is not a topic arrival. Read at the take. */
  arrival: CarryScreen | null;
  getSession: () => Promise<{ data: { session: { user: { id: string } } | null } }>;
  /** The form as it is now. */
  screen: () => CarryScreen;
  /** Topic mode open with the subject in the box. */
  show: (subject: string) => void;
  /** The student moved first: the subject kept without touching what they are doing. */
  keep: (subject: string) => void;
  /** Held with Generate focused: shown, and never started without a press. */
  hold: () => void;
  /** The page's log line for a failed lookup. */
  failed: (e: unknown) => void;
}): Carrier {
  let tried = false;
  // True only when the subject went on screen where it can be started.
  const land = (subject: string | null): boolean => {
    if (!subject || !at.arrival) return false;
    if (movedSince(at.arrival, at.screen())) {
      at.keep(subject);
      return false;
    }
    at.show(subject);
    return true;
  };
  const withoutUser = async () => {
    if (!at.arrival || tried) return;
    tried = true;
    if (land(await takePendingTopicForSession(at.getSession))) at.hold();
  };
  return {
    forUser(uid) {
      if (!at.arrival) return null;
      if (!uid) {
        void withoutUser();
        return null;
      }
      if (tried) return null;
      tried = true;
      const subject = takePendingTopic(uid);
      return land(subject) ? subject : null;
    },
    lookupFailed: async (e) => {
      at.failed(e);
      await withoutUser();
    },
  };
}

/** What /upload's one automatic turn does with a carried subject. */
export type CarryTurn = "start" | "focus" | "leave";

/**
 * Decided when the turn fires, not when the reads were sent.
 *
 * The reads can take seconds — postgrest-js retries a 503 after 1, 2 and 4 s —
 * and the subject is on screen and editable the whole time. A student who used
 * that time has said something newer than the arrival did: a switch to the
 * File or YouTube tab, "I have notes after all", or an edit to the subject
 * itself. Starting then builds the wrong pack, or the right pack from words
 * they were still changing, and focusing Generate pulls the caret out from
 * under somebody typing. So a student who has moved is left alone — no start,
 * no focus — with their subject still in topic mode for when they come back.
 *
 * Otherwise "start" when the reads said start and no refusal is on screen, and
 * "focus" (held, with Generate focused) for everything else.
 */
export function carryOnFire(at: {
  carry: "start" | "hold";
  refused: boolean;
  mode: string;
  topicOpen: boolean;
  topic: string;
  carried: string | null;
}): CarryTurn {
  const stillThere = at.mode === "text" && at.topicOpen && at.carried !== null && at.topic === at.carried;
  if (!stillThere) return "leave";
  if (at.carry === "start" && !at.refused) return "start";
  return "focus";
}
