/**
 * "I pressed Save before I had an account" — carried through /auth and back.
 *
 * A signed-out reader who wants to keep a classmate's pack is sent to make an
 * account first, and both doors bring them back to the pack. That used to be
 * where the loop broke: back on the page, signed in now, with the same Save
 * button in front of them that they had already decided to press — and a
 * reader who has just filled in a sign-up form on a phone does not always find
 * it a second time. The pack that brought them never reached their library,
 * and there was nothing in the app to come back to.
 *
 * So the two doors in the Save panel name the way back with `?save=1` on it,
 * and the page finishes the job it was asked to do. Only those two. The nav's
 * "Sign up free" was pressed by somebody who had not asked for this pack, and
 * a copy nobody asked for is a row in a stranger's library.
 *
 * Pure, so the rule the page runs is the rule tests/share-page.test.ts reads.
 */

export const SAVE_INTENT_PARAM = "save";

/** The way back to this pack, asking the page to save it on arrival. */
export function withSaveIntent(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${SAVE_INTENT_PARAM}=1`;
}

/**
 * Whether this visit asked to save. Read once, from the address the page was
 * opened at — the page strips it straight away (see `withoutSaveIntent`).
 */
export function hasSaveIntent(search: string): boolean {
  return new URLSearchParams(search).get(SAVE_INTENT_PARAM) === "1";
}

/**
 * The same query without the intent, `?`-prefixed or empty.
 *
 * Stripped the moment it has been read, not after the save. The page's own
 * Share button forwards `window.location.href`, and a link with the intent
 * still on it would make the next signed-in classmate who opens it save a pack
 * they only meant to look at. A reload is the same case one tap closer.
 */
export function withoutSaveIntent(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(SAVE_INTENT_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/**
 * Run the save by itself, or not.
 *
 * Every condition is the route's answer, not a guess. `answered` is false
 * until /api/share has replied: until then `signedIn` is only the first guess
 * the page makes from whether a token is stored, and a stored token can be
 * expired. `signedIn === true`, never truthy-null: a reader the route could
 * not verify has no library to put a copy in. `ownPack === false`: the owner
 * saving their own link makes a fork of the pack they are studying, which is
 * the exact mistake the panel's own-pack branch exists to prevent. And once:
 * a second copy is a duplicate the student has to find and delete.
 */
export function wantsAutoSave(s: {
  intent: boolean;
  answered: boolean;
  signedIn: boolean | null;
  ownPack: boolean;
  ran: boolean;
}): boolean {
  return s.intent && s.answered && s.signedIn === true && s.ownPack === false && !s.ran;
}

/**
 * One automatic save per pack per tab, however many times the intent arrives.
 *
 * Taking `?save=1` off this page's address was not enough, because this page's
 * address is not the only place it is written. The door the reader pressed
 * left `/auth?redirect=…%3Fsave%3D1` in the tab's history, and /auth leaves
 * itself with a push, so that entry stays. Back from the saved copy is this
 * page; Back again is /auth, which sees an account and forwards to its
 * redirect — the intent, intact, for a second time. The page saved again, and
 * again on every Back after that: copies the reader never asked for, each
 * landing them on a different empty pack.
 *
 * The history that replays the intent belongs to the tab, so the record that
 * it was honoured does too: `sessionStorage`, which lives exactly as long as
 * the entries it has to outlast and reaches no other tab. Claimed before the
 * save starts, and only by a visit that passed every condition in
 * `wantsAutoSave`, so arriving signed out does not spend it.
 *
 * False when the claim cannot be recorded — storage refused, or the write did
 * not read back. A browser that cannot remember it saved cannot be trusted
 * not to save twice, and the cost of saying no is the Save button this page
 * always had.
 */
const AUTO_SAVE_CLAIM = "stydra:share-autosave:";

export function claimAutoSave(storage: () => Pick<Storage, "getItem" | "setItem">, shareId: string): boolean {
  try {
    const store = storage();
    const key = `${AUTO_SAVE_CLAIM}${shareId}`;
    if (store.getItem(key) !== null) return false;
    store.setItem(key, "1");
    return store.getItem(key) === "1";
  } catch {
    return false;
  }
}
