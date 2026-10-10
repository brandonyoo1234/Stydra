/**
 * Where on the dashboard a student was when they opened a pack, so that coming
 * back puts them there.
 *
 * The dashboard draws its library only after its reads land. The browser
 * restores a scroll position against the page it finds, and what it finds on
 * Back is the short loading screen: with 34 packs the list starts 1,860 px down
 * a 6,667 px page, and Back from the 21st pack landed at 202 px, on the hero.
 * The pack page's own "My packs" link is a fresh visit and lands at 0. Either
 * way the student scrolls the whole library again for every pack they open,
 * and the students with the most packs pay the most.
 *
 * So the dashboard keeps one small marker when a pack link is pressed — the
 * pack, the scroll offset, where the row sat in the window, whose it is and
 * when — and the next time its rows are drawn it takes the marker and scrolls
 * there.
 *
 * - **Taken as it is read.** One press buys one return. A reload, the tab bar
 *   an hour later or tomorrow's visit open at the top like any other.
 * - **Half an hour.** A marker older than that is not "coming back from the
 *   pack" any more, it is a new visit.
 * - **Per tab** (sessionStorage): the question belongs to the tab the press
 *   happened in.
 * - **Keyed to the account** through scopedKey, like every other piece of one
 *   student's state (tests/user-scope.test.ts), and the account is written
 *   inside the marker as well.
 *
 * Where to land is a second decision, made from numbers the page measures
 * (`landingTop`): the library may have changed while the student was away —
 * the pack deleted, a search box emptied by the remount, a row re-sorted by an
 * exam date — and the remembered offset is then only a guess at where the row
 * is.
 *
 * Storage and the clock are handed in so the suite can run this without a
 * browser. Nothing here throws: private mode, a blocked context or a full
 * quota degrade to what the screen did before.
 */

import { scopedKey } from "@/lib/user-scope";

export const DASHBOARD_SCROLL_KEY = "stydra-dashboard-scroll";

/** How long after the press a visit to the dashboard still counts as the return. */
export const DASHBOARD_SCROLL_MAX_AGE_MS = 30 * 60 * 1000;

/**
 * How long the dashboard keeps putting the row back after it first lands, in
 * ms. Long enough for a browser's own restore to finish gliding and for the
 * panels above the library to arrive; short enough that nobody meets it.
 */
export const DASHBOARD_RETURN_SETTLE_MS = 1000;

export type DashboardScroll = {
  uid: string;
  /** The pack whose library row was pressed, or null for a pack link outside the library. */
  packId: string | null;
  /** The window's scroll offset at the press, in px. */
  y: number;
  /** How far below the top of the window the pressed row started, in px (negative when it started above). Null without a row. */
  rowTop: number | null;
  at: number;
};

/** What the press knows: which row, the scroll offset, and where the row sat. */
export type DashboardPress = Pick<DashboardScroll, "packId" | "y" | "rowTop">;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type DashboardScrollOptions = {
  /** The store to use. Left out, the tab's sessionStorage — or none, off a browser. */
  storage?: Store | null;
  /** The time now, in ms. Left out, `Date.now()`. */
  now?: number;
};

function storeOf(opts: DashboardScrollOptions | undefined): Store | null {
  if (opts && opts.storage !== undefined) return opts.storage;
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    // Reading the property itself throws in a context with storage blocked.
    return null;
  }
}

const timeOf = (opts: DashboardScrollOptions | undefined) => opts?.now ?? Date.now();

const validY = (y: unknown): y is number => typeof y === "number" && Number.isFinite(y) && y >= 0;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * The pack a link leads to, or null when it is not a link to a pack's page.
 *
 * `/pack/5021` and nothing under it: a link to a pack's quiz or share page is
 * a different screen with its own way back.
 */
export function packOfHref(href: string | null | undefined): string | null {
  if (typeof href !== "string") return null;
  const m = /^\/pack\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(href);
  return m ? m[1] : null;
}

/**
 * Remember where `uid` was when a pack link was pressed. Answers whether the
 * store took it.
 */
export function rememberDashboardScroll(
  uid: string | null | undefined, press: DashboardPress, opts?: DashboardScrollOptions,
): boolean {
  const key = scopedKey(DASHBOARD_SCROLL_KEY, uid);
  if (!uid || !key || !press || !validY(press.y)) return false;
  const store = storeOf(opts);
  if (!store) return false;
  try {
    const packId = typeof press.packId === "string" && press.packId ? press.packId : null;
    const marker: DashboardScroll = {
      uid, packId, y: Math.round(press.y),
      // A row's place in the window means nothing without the row.
      rowTop: packId && finite(press.rowTop) ? Math.round(press.rowTop) : null,
      at: timeOf(opts),
    };
    store.setItem(key, JSON.stringify(marker));
    return true;
  } catch {
    return false;
  }
}

/**
 * Take the marker: what this account pressed here in the last half hour, or
 * null. Whatever is under the key is removed on the way out, good or not — a
 * marker is for the one visit that follows the press.
 */
export function consumeDashboardScroll(
  uid: string | null | undefined, opts?: DashboardScrollOptions,
): DashboardScroll | null {
  const key = scopedKey(DASHBOARD_SCROLL_KEY, uid);
  if (!uid || !key) return null;
  const store = storeOf(opts);
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    // Removed before it is believed. If the store refuses to let go of it the
    // marker is not used: one that cannot be spent would scroll every visit.
    store.removeItem(key);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return null; }
    if (!parsed || typeof parsed !== "object") return null;
    const o = parsed as Record<string, unknown>;
    if (o.uid !== uid || !validY(o.y)) return null;
    if (typeof o.at !== "number" || !Number.isFinite(o.at)) return null;
    const age = timeOf(opts) - o.at;
    if (age < 0 || age > DASHBOARD_SCROLL_MAX_AGE_MS) return null;
    const packId = typeof o.packId === "string" && o.packId ? o.packId : null;
    return { uid, packId, y: o.y, rowTop: packId && finite(o.rowTop) ? o.rowTop : null, at: o.at };
  } catch {
    return null;
  }
}

export type Landing = {
  /** The remembered scroll offset. */
  y: number;
  /** Where the row sat in the window at the press, or null when no row was pressed. */
  rowTop: number | null;
  /** The furthest the page can scroll now: its height less the window's. */
  maxScroll: number;
  /** The window's height. */
  viewport: number;
  /** The remembered pack's row as the page stands now, measured from the top of the page — or null when it is not drawn. */
  row: { top: number; height: number } | null;
};

/**
 * The scroll offset to return to.
 *
 * With the row still drawn, the one that puts the row where it sat in the
 * window — not the remembered offset itself. They are the same number when
 * nothing above the row has changed, and when something has (a panel over the
 * library that was there at the press and has not arrived yet, or the other
 * way round) it is the row the student is looking for, not a count of pixels.
 * Measured: Back from the 21st of 34 packs found the page 56 px shorter above
 * the list than it had been, and the remembered offset put the row 56 px off.
 *
 * When that would leave the row partly off screen (the page ends sooner now,
 * or the list is ordered or filtered differently), the row is put in the
 * middle of the window instead. When the row is gone (the pack was deleted,
 * or the press was not on a row), the remembered offset is kept as far as the
 * page allows, which is where the row's neighbours are.
 */
export function landingTop({ y, rowTop, maxScroll, viewport, row }: Landing): number {
  const most = Number.isFinite(maxScroll) && maxScroll > 0 ? maxScroll : 0;
  const clamp = (n: number) => Math.round(Math.min(Math.max(Number.isFinite(n) ? n : 0, 0), most));
  if (!row || !Number.isFinite(row.top) || !Number.isFinite(row.height) || !(viewport > 0)) return clamp(y);
  const kept = clamp(typeof rowTop === "number" && Number.isFinite(rowTop) ? row.top - rowTop : y);
  // Half a pixel of slack: the row's box is measured in fractions and the
  // offsets are whole numbers.
  const visibleAtKept = row.top >= kept - 0.5 && row.top + row.height <= kept + viewport + 0.5;
  if (visibleAtKept) return kept;
  return clamp(row.top - Math.max(0, (viewport - row.height) / 2));
}
