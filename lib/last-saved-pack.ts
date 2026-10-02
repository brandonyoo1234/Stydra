/**
 * The pack /upload has just saved, remembered for the tab it was saved in.
 *
 * A saved pack is in the library, and /upload kept nothing about it: the
 * device copy goes the moment an id comes back (lib/unsaved-pack.ts), and the
 * arrival restore puts back only a pack that is NOT saved. So a pull-to-refresh
 * on the finished pack, a webview that reloaded itself, or Back out of the
 * first study session opened /upload on an empty notes box with Generate
 * greyed out and nothing naming the pack. To somebody who made their first
 * pack a minute ago that reads as "it is gone" — and the two things they can
 * do about it are leave, or spend another of three monthly packs making it
 * again.
 *
 * This is a marker, not a copy: the pack's id and title, whose it is and when
 * it was saved. The screen draws one row from it — "<title> is saved", Start
 * studying, Open pack — above the empty form.
 *
 * In sessionStorage, not localStorage: the question it answers ("where did the
 * pack I just made go?") belongs to the tab that made it and to the next few
 * minutes. A new tab tomorrow is a visit to make a new pack, and the library
 * is where yesterday's lives. Half an hour, for the same reason.
 *
 * Keyed to the account through scopedKey, like every other piece of one
 * student's state (tests/user-scope.test.ts): a second account signing in on
 * the same tab of a shared computer reads its own key, which is empty, and is
 * never shown the last student's title. The account is written inside the
 * marker as well, and a marker that names anybody else is removed unread.
 *
 * Storage and the clock are handed in so the suite can run this without a
 * browser. Nothing here throws: private mode, a blocked context or a full
 * quota degrade to what the screen did before — no row.
 */

import { scopedKey } from "@/lib/user-scope";

export const LAST_SAVED_PACK_KEY = "stydra-last-saved-pack";

/** How long after the save the row is still the answer to a reload. */
export const LAST_SAVED_PACK_MAX_AGE_MS = 30 * 60 * 1000;

/** Longest title kept. A title is a line; this only bounds what a row can hold. */
const TITLE_MAX = 200;

export type LastSavedPack = { uid: string; packId: number; title: string; at: number };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type LastSavedOptions = {
  /** The store to use. Left out, the tab's sessionStorage — or none, off a browser. */
  storage?: Store | null;
  /** The time now, in ms. Left out, `Date.now()`. */
  now?: number;
};

function storeOf(opts: LastSavedOptions | undefined): Store | null {
  if (opts && opts.storage !== undefined) return opts.storage;
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    // Reading the property itself throws in a context with storage blocked.
    return null;
  }
}

const timeOf = (opts: LastSavedOptions | undefined) => opts?.now ?? Date.now();

function validId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

/**
 * Remember that `packId` was just saved for `uid`. Answers whether the store
 * now holds it — written and read back, because a webview's store can take a
 * write and keep nothing.
 */
export function writeLastSavedPack(
  uid: string | null | undefined, packId: number | null | undefined, title: string, opts?: LastSavedOptions,
): boolean {
  const key = scopedKey(LAST_SAVED_PACK_KEY, uid);
  if (!uid || !key || !validId(packId)) return false;
  const store = storeOf(opts);
  if (!store) return false;
  try {
    const marker: LastSavedPack = { uid, packId, title: String(title ?? "").slice(0, TITLE_MAX), at: timeOf(opts) };
    const raw = JSON.stringify(marker);
    store.setItem(key, raw);
    return store.getItem(key) === raw;
  } catch {
    return false;
  }
}

/** Forget it: a new pack is being made, the row was dismissed, or the pack is gone. */
export function clearLastSavedPack(uid: string | null | undefined, opts?: LastSavedOptions): void {
  const key = scopedKey(LAST_SAVED_PACK_KEY, uid);
  if (!key) return;
  try {
    storeOf(opts)?.removeItem(key);
  } catch { /* nothing kept, nothing to remove */ }
}

/**
 * The pack this account saved here in the last half hour, or null.
 *
 * Anything else found under this account's key is removed on the way out: a
 * marker that names another account, one past its time, one from a clock that has since gone backwards, and a string that
 * is not a marker at all.
 */
export function readLastSavedPack(uid: string | null | undefined, opts?: LastSavedOptions): LastSavedPack | null {
  const key = scopedKey(LAST_SAVED_PACK_KEY, uid);
  if (!uid || !key) return null;
  const store = storeOf(opts);
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const drop = () => { store.removeItem(key); return null; };
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return drop(); }
    if (!parsed || typeof parsed !== "object") return drop();
    const o = parsed as Record<string, unknown>;
    if (o.uid !== uid) return drop();
    if (!validId(o.packId) || typeof o.at !== "number" || !Number.isFinite(o.at)) return drop();
    const age = timeOf(opts) - o.at;
    if (age < 0 || age > LAST_SAVED_PACK_MAX_AGE_MS) return drop();
    return { uid, packId: o.packId, title: typeof o.title === "string" ? o.title.slice(0, TITLE_MAX) : "", at: o.at };
  } catch {
    return null;
  }
}

/**
 * Whether the row is drawn on arrival: only over an empty form. A pack on
 * screen or streaming in says where the pack is by being there, and a pack the
 * device is holding UNSAVED is the more urgent thing to put back — the row
 * would say "is saved" about a different pack beside one that is not.
 */
export function lastSavedRowOnArrival(state: {
  marker: LastSavedPack | null;
  unsavedHeld: boolean;
  onScreen: boolean;
  streaming: boolean;
}): LastSavedPack | null {
  if (state.unsavedHeld || state.onScreen || state.streaming) return null;
  return state.marker;
}

/**
 * The marker after the library has been asked for its row.
 *
 * `row` is what the read answered: the row, `null` for "no such row" (deleted
 * on its own page, then Back to here), or `undefined` when the read failed.
 * A failed read changes nothing — the row stays as the device has it, since a
 * dropped connection is not news about the pack. A missing row removes it. A
 * row whose title has been edited since is shown under the title it has now.
 */
export function lastSavedAfterLookup(
  marker: LastSavedPack, row: { id?: unknown; title?: unknown } | null | undefined,
): LastSavedPack | null {
  if (row === undefined) return marker;
  if (row === null) return null;
  const title = typeof row.title === "string" && row.title.trim() ? row.title.slice(0, TITLE_MAX) : marker.title;
  return title === marker.title ? marker : { ...marker, title };
}
