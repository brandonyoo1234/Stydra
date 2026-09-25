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
