/**
 * Carries a pack generated on the public /try page through signup, so the
 * "aha" a stranger just experienced isn't thrown away when they make an
 * account. /try writes it, /claim reads it and saves it to the new user.
 *
 * localStorage (not sessionStorage) on purpose: the Google OAuth round-trip and
 * the email-confirmation link can both land in a new tab.
 *
 * The one key in this app with no account in it, and not by oversight: /try
 * asks for no account, so at the moment this is written there is no name to
 * scope it with. Everything lib/user-scope.ts does rests on the key knowing
 * whose it is, and this is the one thing in the browser that cannot. `savedAt`
 * is what stands in for that — see `readPendingPack`.
 */
import { coerceCard, coerceTitle, type Flashcard } from "@/lib/pack-shape";
import { scopedKey } from "@/lib/user-scope";

export type PendingPack = {
  title: string;
  flashcards: Flashcard[];
  savedAt: number;
};

const KEY = "stydra-pending-pack";
// A stale pack shouldn't ambush someone who signs up a week later.
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How far ahead of an account's creation a pack may be stamped and still be
 * that account's.
 *
 * The two numbers compared below are on different clocks: `savedAt` is
 * `Date.now()` in this browser, `created_at` is the auth server's. A device
 * running a few minutes fast stamps a pack into the future, and the signup two
 * minutes later then looks like it came first.
 *
 * Small on purpose, because the two ways to be wrong are not the same size.
 * Too small and a student with a bad clock pastes their notes a second time —
 * the notes are still theirs, still in their hands. Too large and a stranger's
 * notes are offered to whoever sits down next. Five minutes covers the drift a
 * synced device actually has; a clock wrong by an hour loses the carry-over,
 * which is the side to be wrong on.
 */
const CLOCK_GRACE_MS = 5 * 60 * 1000;

/**
 * Stash the pack for /claim, and say whether it is actually stashed.
 *
 * This used to return nothing and swallow every failure, under a comment
 * saying the funnel still works and just won't carry over. The funnel does
 * still work. The sentence printed directly above the call does not: /try tells
 * the visitor "create a free account and this pack lands in your library", and
 * that is true only if this function wrote something. When it didn't, they
 * watched six cards appear, pressed a button that promised to keep them, made
 * an account, and landed on /claim with nothing to claim — which sends them to
 * an empty /upload form.
 *
 * Not a rare browser. This app's students arrive through a link in a TikTok
 * profile, which opens in the app's own webview, and that is exactly where
 * storage is partitioned, ephemeral, or refused outright. The visitor most
 * likely to be told the demo saved their pack is the visitor it didn't.
 *
 * Written and then read back, because there are two ways to fail and only one
 * of them throws. A refusal — storage disabled by policy, a full quota, a
 * private window that answers `localStorage` with a SecurityError — raises, and
 * the catch has it. An in-app webview that accepts the write into a store that
 * isn't there does not raise; it just hands back null on the next read. The
 * read-back costs one synchronous string compare on a page that has just spent
 * several seconds streaming from a model.
 *
 * What it still cannot see is a store that answers now and is wiped on the
 * navigation to /auth. Nothing in this browser can see that from here, and
 * /claim is where it surfaces — so this is "the write landed", not a promise
 * that it survives, and the copy /try shows on the strength of it says keep
 * rather than saved.
 */
export function savePendingPack(pack: Omit<PendingPack, "savedAt">): boolean {
  try {
    if (!pack.title || pack.flashcards.length === 0) return false;
    const raw = JSON.stringify({ ...pack, savedAt: stampFor(pack.flashcards) });
    localStorage.setItem(KEY, raw);
    return localStorage.getItem(KEY) === raw;
  } catch {
    return false;
  }
}

/**
 * When the pack being written was made — the stamp already on it if this
 * browser is holding the same cards, and now if it isn't.
 *
 * `savedAt` dates the making of the pack and not the last write of the key,
 * and the two come apart because /try re-stashes what it restored. A visitor
 * who comes back to /try is shown the pack this browser is still holding, and
 * the effect above the restore then writes those same cards again — as does
 * the cap refusal in app/try/page.tsx, which puts the held pack back on screen
 * when a second run brings nothing.
 *
 * On `Date.now()` every one of those re-writes moved the pack forward past an
 * account that already existed, and the accounts it moved past are exactly the
 * ones `readPendingPack` below is written for: the confirmation link that
 * opened in a new tab, the redirect that fell back to the site root, the
 * signup finished later. The student then reached /claim and was refused their
 * own cards as a stranger's, by the rule that exists to protect them. It slid
 * the seven-day expiry along too, so a pack could never go stale while anyone
 * kept opening the page.
 *
 * The cards decide it, not the title. A rename is the same pack and keeps its
 * stamp; a different set of cards is a different visit and gets a fresh one,
 * which is what leaves the age rule able to refuse the pack a stranger left on
 * a school computer. Compared field by field rather than as JSON because the
 * two sides reach here by different routes — one through `coerceCard`, one
 * straight off the streaming parser — and key order is not a difference.
 */
function stampFor(flashcards: Flashcard[]): number {
  const held = readStashedPack();
  if (!held || held.flashcards.length !== flashcards.length) return Date.now();
  const same = held.flashcards.every(
    (card, i) => card.question === flashcards[i]?.question && card.answer === flashcards[i]?.answer,
  );
  return same ? held.savedAt : Date.now();
}

/**
 * The pack /claim is about to insert, or null if there isn't one this account
 * may have.
 *
 * Coerced through the same functions the streaming parser uses, not merely
 * shape-checked. What comes back is a JSON string a browser has been holding
 * for up to a week: a quota-truncated write, a version of this app that stored
 * a different shape, or an extension that rewrote the key all produce
 * something `Array.isArray` is perfectly happy with. /claim inserts the result
 * straight into `packs` and it becomes the first thing a new account ever
 * shows — so a half-card is dropped here rather than rendered as a blank one
 * forever, and a pack with nothing left in it is no pack at all.
 *
 * `accountCreated` is who is asking, as the auth server dates them, and it is
 * required because the answer is different for different people. A pending
 * pack is written by somebody with no account — that is the entire feature —
 * so the account allowed to claim one is an account that did not exist when it
 * was made. Every case components/PendingPackBanner.tsx lists is that account:
 * the confirmation link opened in a new tab, the redirect that fell back to the
 * site root, the signup finished a day later. An account older than the pack
 * was never the visitor who made it.
 *
 * Which is not a detail on a school computer. This key has no name on it, so
 * for seven days it answered to whoever asked. A stranger who tried the demo
 * and walked away left their own study notes on the machine, and the next
 * person to sign in was shown them under a banner saying the pack was theirs
 * and a button that copied it into their account.
 *
 * Refused, not removed. It is still the visitor's pack and they may still come
 * back to make the account it was kept for; deleting it here would be one
 * person's browsing throwing away another's, which is the same bug pointed the
 * other way.
 */
export function readPendingPack(accountCreated: string | null | undefined): PendingPack | null {
  const pack = readStashedPack();
  if (!pack) return null;

  if (notThisAccounts(pack, accountCreated)) return null;

  return pack;
}

/**
 * The one comparison both readers below are made of, so they cannot drift.
 *
 * A refusal here is the same answer to two different questions — "may this
 * account have the pack" and "why not" — and those were about to be two
 * copies of the same date arithmetic, one of which would be updated.
 */
function notThisAccounts(pack: PendingPack, accountCreated: string | null | undefined): boolean {
  // An account this can't date is not an account it can rule in. Same
  // direction as everything above: the cost of refusing is a visitor pasting
  // their notes again, and the cost of allowing is handing them to someone
  // else.
  const created = Date.parse(accountCreated ?? "");
  return !Number.isFinite(created) || pack.savedAt > created + CLOCK_GRACE_MS;
}

/**
 * Why `readPendingPack` said no — `"nothing"` when this browser is holding no
 * pack at all, `"not-yours"` when it is holding one this account may not have.
 *
 * The two are the same `null` to the caller above and they are not the same
 * thing to the student. /claim used to send both to /upload under one banner
 * saying the browser lost their pack; for the second one that is false twice
 * over — nothing was lost, and the cards are still a key away in this very
 * browser. An account that already existed when the pack was made is nearly
 * always somebody signing in rather than signing up, which is the case the
 * age rule exists for and the case that most deserves to be told the truth.
 *
 * A sibling reader rather than a different return type, because
 * `readPendingPack` is what /claim and components/PendingPackBanner.tsx are
 * written against and this question is only ever asked once, on the one screen
 * that already knows the answer was null. It costs a second parse of a small
 * string on a screen that is about to navigate.
 */
export type CarryRefusal = "nothing" | "not-yours";

export function pendingPackRefusal(accountCreated: string | null | undefined): CarryRefusal {
  const pack = readStashedPack();
  if (!pack) return "nothing";
  return notThisAccounts(pack, accountCreated) ? "not-yours" : "nothing";
}

/**
 * The pack this browser is holding, if it is holding one that is still fresh —
 * the parse and the seven-day rule, without the question of whose it is.
 *
 * Two readers. `readPendingPack` above is /claim, which goes on to ask that
 * question before inserting anything. This one is /try, showing the pack back
 * to the browser that wrote it: a stranger who made a pack and came back to an
 * empty box would otherwise be refused by a demo that is one pack per address
 * for life, with the pack they had sitting a key away. Nothing here attaches
 * it to an account — the page draws the cards and the same signup panel they
 * were made under, and the account that follows goes through the gate like
 * every other. /try asks only after the session has answered that nobody is
 * signed in, so a student on a shared machine is not shown a stranger's notes
 * here either, for the reason the gate exists at all.
 */
export function readStashedPack(): PendingPack | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPack>;

    const title = coerceTitle(parsed?.title, "");
    const flashcards = Array.isArray(parsed?.flashcards)
      ? parsed.flashcards.map(coerceCard).filter((c): c is Flashcard => c !== null)
      : [];
    if (!title || flashcards.length === 0) return null;

    // A missing timestamp is treated as stale rather than fresh: it means this
    // wasn't written by the current savePendingPack, so its age is unknown and
    // "unknown" is the one answer that shouldn't win a seven-day argument.
    if (typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      clearPendingPack();
      return null;
    }

    return { title, flashcards, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function clearPendingPack(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/**
 * What this account's claim ended up saving — the other side of the stash,
 * written once the row exists and the stash above has been thrown away.
 *
 * Scoped to the account, unlike the stash: by the time this is written there
 * is a name to scope it with, and on a shared machine the next person's Back
 * button must not find the last person's pack.
 *
 * It exists because /claim and /onboarding both `router.replace`, so Back from
 * the pack a signup just produced does not land on /onboarding — it lands on
 * /auth, which for a reader who is now signed in sends them on to
 * `/upload?carry=lost`. That banner says the browser lost their pack. It was
 * shown to the one person in the funnel whose pack demonstrably survived, one
 * tap from the thing they had just been given, at the first moment they went
 * looking for it. This is what /claim checks before it says anything of the
 * kind.
 *
 * Kept rather than expired. A pack deleted later turns this into a link to a
 * pack that isn't there, which is a worse page than /upload but a better
 * answer than a sentence that is false; and the alternative — an expiry — puts
 * the lie back a week later for the same reader.
 */
const CLAIMED_KEY = "stydra-claimed-pack";

export function rememberClaimedPack(userId: string | null | undefined, packId: number): void {
  const key = scopedKey(CLAIMED_KEY, userId);
  if (!key || !Number.isSafeInteger(packId) || packId <= 0) return;
  try {
    localStorage.setItem(key, String(packId));
  } catch {
    // A browser that won't keep this is a browser where Back lands where it
    // always did. The mark is a repair, not a promise.
  }
}

export function readClaimedPack(userId: string | null | undefined): number | null {
  const key = scopedKey(CLAIMED_KEY, userId);
  if (!key) return null;
  try {
    // Parsed rather than pasted into a path: whatever is in storage becomes a
    // URL, and `/pack/NaN` is a 404 dressed as a rescue.
    const id = Number(localStorage.getItem(key));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}
