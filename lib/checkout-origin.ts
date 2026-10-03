import { safeInternalPath } from "@/lib/safe-path";
import { scopedKey } from "@/lib/user-scope";

/**
 * Where a buyer pressed Buy, kept so the receipt's way home can lead back.
 *
 * Inside Instagram's browser a buy button replaces the page instead of opening
 * beside it (components/CheckoutLink.tsx, the `inApp` branch), and Lemon
 * Squeezy's confirmation button then brings the buyer to `/?upgraded=1`
 * (lib/plan-refresh.ts). The screen they were on — /solve's wall, the tutor's
 * meter, /upload's quota box, a pack's offer — is gone from the tab, and the
 * home said "You're on Pro" and nothing about how to get back to the thing
 * they had just paid to use. Three quarters of paid traffic arrives in that
 * browser.
 *
 * localStorage, not sessionStorage: the confirmation button may open a new
 * tab, and a new tab starts with an empty sessionStorage. The record is one
 * string, `${ms} ${path}`, and goes stale after two hours — a checkout is
 * minutes, and a record left by an abandoned one should not send a later
 * purchase somewhere it never started.
 *
 * Only a page worth going back to is kept. `safeInternalPath` drops anything
 * that is not a rooted same-origin path; beyond that the home itself (`/`,
 * with or without a query) is where the link would be drawn, /auth is a sign-in
 * screen with nothing on it to resume, and /upgrade is the price list, which
 * after paying has nothing left to sell. A press on one of those clears an
 * older record instead, so the link never points past the last press.
 *
 * Scoped to the account (lib/user-scope.ts): the path can name a pack, and
 * the next person to pay on a shared browser is not sent to somebody else's.
 * Both ends know the id — the button only writes on a press it can charge to
 * an account, and the home is handed its viewer as a prop.
 *
 * Every storage touch is wrapped: private mode, blocked site data and a
 * webview that refuses storage all throw on access, and losing this link is
 * always better than losing the press it rides on.
 */
export const CHECKOUT_ORIGIN_KEY = "stydra-checkout-origin";

/** Two hours, in ms. */
export const CHECKOUT_ORIGIN_TTL_MS = 2 * 60 * 60 * 1000;

/** A clock a minute ahead of the one that wrote the record is still the same press. */
const CLOCK_SKEW_MS = 60 * 1000;

/** Longer than any address this app draws; anything past it was not one of ours. */
const MAX_PATH = 2048;

/** Pages with nothing on them to go back to. Matched on the pathname, as a segment. */
const NOT_RESUMABLE = ["/auth", "/upgrade"];

/** `value` if it is a same-origin page worth returning to after paying, else null. */
export function resumablePath(value: string | null | undefined): string | null {
  const path = safeInternalPath(value);
  if (!path || path.length > MAX_PATH) return null;
  let pathname: string;
  try {
    pathname = new URL(path, "https://stydra.invalid").pathname;
  } catch {
    return null;
  }
  if (pathname === "/") return null;
  if (NOT_RESUMABLE.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  return path;
}

/** The stored form of a press, or null when `path` is not one worth keeping. */
export function encodeCheckoutOrigin(path: string, now: number): string | null {
  const ok = resumablePath(path);
  return ok && Number.isFinite(now) ? `${Math.floor(now)} ${ok}` : null;
}

/** The path a stored record leads back to, or null when it is stale, malformed or unsafe. */
export function decodeCheckoutOrigin(raw: string | null | undefined, now: number): string | null {
  if (!raw) return null;
  const space = raw.indexOf(" ");
  if (space <= 0) return null;
  const stamp = raw.slice(0, space);
  if (!/^\d+$/.test(stamp)) return null;
  const at = Number(stamp);
  if (!Number.isSafeInteger(at)) return null;
  const age = now - at;
  if (age > CHECKOUT_ORIGIN_TTL_MS || age < -CLOCK_SKEW_MS) return null;
  return resumablePath(raw.slice(space + 1));
}

/** Remember the page `userId`'s buy button was pressed on. Never throws. */
export function rememberCheckoutOrigin(userId: string | null | undefined, path: string, now: number = Date.now()): void {
  const key = scopedKey(CHECKOUT_ORIGIN_KEY, userId);
  if (!key) return;
  try {
    const record = encodeCheckoutOrigin(path, now);
    if (record) localStorage.setItem(key, record);
    else localStorage.removeItem(key);
  } catch {
    /* No storage: the receipt's way home is just the home. */
  }
}

/**
 * The page to send `userId` back to, if a fresh press of theirs left one.
 * Reads; never writes, so React may call it twice (a StrictMode initializer)
 * and get one answer.
 */
export function peekCheckoutOrigin(userId: string | null | undefined, now: number = Date.now()): string | null {
  const key = scopedKey(CHECKOUT_ORIGIN_KEY, userId);
  if (!key) return null;
  try {
    return decodeCheckoutOrigin(localStorage.getItem(key), now);
  } catch {
    return null;
  }
}

/** Drop `userId`'s record once its link has been drawn. Never throws. */
export function forgetCheckoutOrigin(userId: string | null | undefined): void {
  const key = scopedKey(CHECKOUT_ORIGIN_KEY, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    /* Nothing to forget without storage. */
  }
}
