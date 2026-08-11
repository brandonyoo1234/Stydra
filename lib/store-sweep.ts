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
 *
 * `forgetAccount` below is the other end of the same problem: not a key this
 * student is finished with, but every key an account that has been deleted left
 * behind.
 */
import { SCOPE } from "@/lib/user-scope";

/**
 * Take every key `matches` says to take.
 *
 * The walk both callers share, and the reason it is worth having one: a store
 * is indexed, and removing an entry shifts every later index down by one. The
 * loop that deletes as it goes therefore skips the key after each one it took,
 * clears half of what it was asked for, and reports itself finished.
 *
 * Silent, because both callers are housekeeping on a screen that is doing
 * something else. Whatever is left stays until the next visit, which is where
 * both of them started.
 */
function take(matches: (key: string) => boolean): void {
  const doomed: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null && matches(key)) doomed.push(key);
    }
    for (const key of doomed) localStorage.removeItem(key);
  } catch {
    // Storage off, or a `matches` that threw on a value it couldn't read.
  }
}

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
  take(
    (key) =>
      key.startsWith(prefix) &&
      (!key.includes(SCOPE) ||
        (key.endsWith(mine) && finished(key, localStorage.getItem(key)))),
  );
}

/**
 * Forget everything this browser is holding for an account that no longer
 * exists.
 *
 * For the one button in this app that cannot be undone. app/api/delete-account
 * /route.ts takes the rows and the avatar; what it has no reach over is the
 * copy on the machine, and on the shared school computer lib/user-scope.ts is
 * written for, that copy is the lecture transcript, the quiz questions with the
 * student's own answers still against them, the last piece of homework they
 * photographed, and every day they studied. Nothing was ever going to read
 * those keys again — the account that names them is gone — and nothing was ever
 * going to remove them either.
 *
 * Every prefix at once, and not one of them named. A key belongs to an account
 * when it ends with the account, which is the rule lib/user-scope.ts writes
 * them by; a list here would be a second list, and the module that forgot to
 * join it is the one holding the transcript.
 *
 * The unscoped keys stay. Some belong to the browser rather than to anybody —
 * the theme, the language — and the rest are from before accounts were in the
 * key, so they may be the other student's. Deleting those is deleting on a
 * guess, and this is the one moment there is nothing left to check against.
 */
export function forgetAccount(userId: string | null | undefined): void {
  if (!userId) return;
  const mine = SCOPE + userId;
  take((key) => key.endsWith(mine));
}

/**
 * How `@supabase/supabase-js` names the session it keeps on the device.
 *
 * `createClient` derives the name from the project URL — `sb-<ref>-auth-token`,
 * built in its constructor from the first label of the hostname — and
 * `@supabase/auth-js` hangs two more off it: `-code-verifier` while a sign-in
 * is mid-flight, and `-user` when the user is stored apart from the session.
 * Hence the prefix match rather than one name: the suffixes are the SDK's
 * business and it has added to them before.
 *
 * Nothing this app writes itself starts with `sb-`; everything it writes is
 * named in lib/user-scope.ts and lib/notes-draft.ts, and none of them could
 * match this without also containing "-auth-token".
 */
const SUPABASE_SESSION = /^sb-.+-auth-token/;

/**
 * Take the Supabase session off this device.
 *
 * The last resort behind the Sign out button, for when the server never
 * confirms it. `supabase.auth.signOut()` asks the server to revoke the refresh
 * token *first* and only clears local storage once that answers; on a network
 * failure it returns the error and returns early, so the session it was asked
 * to end is still on the disk. Every caller then navigated away as if it had
 * worked. On the shared school computer this file keeps being written for, that
 * is a student who pressed Sign out, watched the app agree, and walked away
 * from a machine still holding their account.
 *
 * Only reached after that request has already failed, which is why it is safe
 * to be this blunt: there is no signed-in state left worth protecting, and a
 * key removed from a student who turns out to still be signed in costs them a
 * sign-in, where the other mistake costs them the account.
 *
 * The server-side token stays alive until it expires — nothing here can revoke
 * it — so this is the device, not every device. The device is the part the
 * student was standing in front of.
 */
export function forgetSupabaseSession(): void {
  take((key) => SUPABASE_SESSION.test(key));
}
