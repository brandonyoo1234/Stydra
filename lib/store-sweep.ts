/**
 * Taking back the room a student's finished keys are sitting in.
 *
 * localStorage is one allowance per origin — 5 MB in every browser this app
 * runs in — and four modules write into it: the lecture autosave in
 * lib/notes-draft.ts, the study plan, the quiz run, and the last solved
 * problem. Three of the four say in their own comments that the size cap they
 * enforce exists to protect the lecture's room, because fifty minutes of
 * transcript cannot be recorded again and everything else there can be bought
 * back for the price of one request.
 *
 * A cap on one key is not the same promise as a cap on a feature. Two of those
 * modules write one key *per pack*, and a key was only ever removed by the
 * screen that would have restored it. So the week a quiz run documents was the
 * life of the offer, not the life of the bytes: a pack quizzed in March and
 * never opened again still had its questions — and the student's own answers to
 * them — on disk in June, in the room the lecture was promised. Same for a
 * study plan whose exam is long past.
 *
 * Those modules gave a reason for it, and it was the right shape with the wrong
 * number: walking the whole store on every *load* would cost more than the
 * bytes are worth. This walks it once per visit to the screen that owns the
 * prefix, over the twenty-odd keys one origin holds, while that screen is
 * already waiting on two network round-trips.
 */
import { SCOPE } from "@/lib/user-scope";

/**
 * Remove the keys under `prefix` that this student is finished with.
 *
 * Two kinds go, and only two. This account's own, when `finished` says so — it
 * is handed the key and the value, because what makes a stored thing finished
 * is usually written inside it. And the unscoped ones from before
 * lib/user-scope.ts put the account in the key, which belong to nobody and are
 * read by everybody.
 *
 * Never another account's. Deleting one is the same bug as reading it, pointed
 * the other way, and on the shared school computer that whole file is about it
 * is the more destructive half.
 *
 * Silent throughout: this is housekeeping on a screen that is doing something
 * else, and there is nothing a student could do about a storage failure here
 * that would be worth interrupting them for.
 */
export function sweepScoped(
  prefix: string,
  userId: string | null | undefined,
  finished: (key: string, value: string | null) => boolean,
): void {
  if (!userId) return;
  const mine = SCOPE + userId;
  const stale: string[] = [];
  try {
    // Collect first, remove after. Removing during the walk shifts every later
    // index down one, so a loop that deletes as it goes clears every other
    // match and reports itself done.
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      if (!key.includes(SCOPE)) stale.push(key);
      else if (key.endsWith(mine) && finished(key, localStorage.getItem(key))) stale.push(key);
    }
    for (const key of stale) localStorage.removeItem(key);
  } catch {
    // Storage off, or a `finished` that threw on something it couldn't read.
    // Whatever is left stays until the next visit, which is where this started.
  }
}
