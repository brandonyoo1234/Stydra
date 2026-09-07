/**
 * Carries the TEXT a stranger pasted into the /try box across signup, the way
 * lib/pending-pack.ts carries the cards that text produced.
 *
 * The output half of this funnel has had a handoff for a long time: six cards
 * appear, `savePendingPack` stashes them, /claim saves them to the account the
 * visitor makes on the way out. The input half had none. When the demo refuses
 * a press — the one-per-address cap, the global daily ceiling, an outage, a
 * stream that dropped — /try answers with a signup button, and pressing it
 * threw away the paste it was standing next to. A student who had just
 * assembled a lecture's worth of notes in an in-app webview was asked to
 * assemble them a second time, on the far side of an account, as the price of
 * being refused.
 *
 * Deliberately not the same module as the pack, and deliberately not the same
 * lifetime.
 *
 * A pack is a payoff and it is worth waiting a week for: it is what the
 * signup was for, and lib/pending-pack.ts holds it seven days on that basis.
 * A draft is raw material a person typed, sitting unencrypted in a browser
 * they may share, and the trip it has to survive is minutes — /try to /auth to
 * /onboarding to /upload, with Supabase's "Confirm email" off, so there is no
 * mail round trip anywhere in it. An hour covers every version of that walk
 * including a slow one, and it bounds what a shared phone can hand to the next
 * person to touch it.
 *
 * There is a second guard on top of the hour, and it lives at the readers: the
 * draft is restored only for a signed-out visitor on /try, and on /upload only
 * when the arrival itself says it came from the demo — see the `?draft=try`
 * mark in app/upload/page.tsx. Nothing restores it to somebody who merely
 * happens to open the page.
 */

export type PendingNotes = {
  text: string;
  savedAt: number;
};

// `NOTES_KEY` rather than `KEY`, which is what lib/pending-pack.ts beside it
// calls its own. tests/user-scope.test.ts resolves a bare identifier used as a
// storage key by looking for its `const` across the whole app, so a second
// module naming its key `KEY` makes every storage call in either file resolve
// to both keys at once — the classification scan stops being able to say which
// key a call touches, which is the one thing it exists to do.
const NOTES_KEY = "stydra-pending-notes";

/**
 * How long a draft stays worth restoring. See the note above for why this is
 * an hour where the pack's is a week.
 */
const MAX_AGE_MS = 60 * 60 * 1000;

/**
 * Whether this browser has already refused to hold the draft.
 *
 * `savePendingNotes` is called on a keystroke, and the browsers this funnel
 * actually lands in — Instagram's webview, a private window, a phone with
 * site data switched off — are the ones that answer a write by throwing. A
 * try/catch swallows that correctly and would go on swallowing it once per
 * character typed for the rest of the visit. One refusal is enough to know the
 * answer, so after it nothing is attempted again on this page load.
 *
 * Only the throwing kind latches. A write that lands and reads back wrong is a
 * store that is there and not keeping things, and that is answered the same
 * way every time without costing an exception.
 */
let storageRefused = false;

/**
 * Stash the draft, and say whether it is actually stashed.
 *
 * The return value is the whole point, exactly as it is in
 * `savePendingPack`: the caller changes where its signup button goes on the
 * strength of it. /try's refusal panel sends a visitor to /upload only when
 * the notes are provably in this browser — a webview that refused the write
 * gets today's plain signup rather than a walk to an empty form with no
 * explanation, which is the failure this whole change exists to stop.
 *
 * Written and then read back, for the same reason lib/pending-pack.ts does it:
 * a refusal throws, but an in-app webview that accepts the write into a store
 * that isn't there does not — it just hands back null on the next read.
 *
 * An empty or blank draft is not stashed and is not an error: there is nothing
 * to carry, and a caller that clears the box wants yesterday's draft gone
 * rather than preserved behind a failed write.
 */
export function savePendingNotes(text: string): boolean {
  if (!text.trim()) {
    clearPendingNotes();
    return false;
  }
  if (storageRefused) return false;
  try {
    const raw = JSON.stringify({ text, savedAt: Date.now() } satisfies PendingNotes);
    localStorage.setItem(NOTES_KEY, raw);
    return localStorage.getItem(NOTES_KEY) === raw;
  } catch {
    storageRefused = true;
    return false;
  }
}

/**
 * The draft this browser is holding, if it is holding one that is still fresh.
 *
 * Shape-checked rather than trusted. What comes back is a JSON string a
 * browser has been holding: a quota-truncated write, an older version of this
 * app, or an extension that rewrote the key all produce something `JSON.parse`
 * is perfectly happy with and a textarea is not.
 *
 * A draft with no timestamp is treated as stale rather than fresh — the same
 * call lib/pending-pack.ts makes, and for the same reason: it means this was
 * not written by the current `savePendingNotes`, so its age is unknown, and
 * "unknown" is the answer that should never win an argument about how long
 * somebody's notes have been sitting in a shared browser.
 */
export function readPendingNotes(): string | null {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingNotes>;
    if (typeof parsed?.text !== "string" || !parsed.text.trim()) return null;
    if (typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      clearPendingNotes();
      return null;
    }
    return parsed.text;
  } catch {
    return null;
  }
}

/**
 * Throw the draft away — on the press that consumes it, and on the press that
 * empties the box it came out of.
 *
 * Every reader clears as it restores. A draft that has been put back in front
 * of the person who wrote it has done its job, and leaving it in the store
 * afterwards is the shared-phone hazard with none of the benefit.
 */
export function clearPendingNotes(): void {
  try {
    localStorage.removeItem(NOTES_KEY);
  } catch {}
}
