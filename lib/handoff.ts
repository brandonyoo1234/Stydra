/**
 * One press that takes a signed-in student out of an app's in-app browser and
 * into their real one, still signed in.
 *
 * An account made inside Instagram has a session that lives in Instagram's
 * cookie jar. The copy-link strip in components/BrowserHint.tsx opens that
 * address in Safari or Chrome signed OUT, with the account a login form away,
 * and nothing in the in-app browser can bring the student back (no Push API,
 * and the calendar links open Google, which signs nobody in from inside it).
 * The pieces that carry the session across:
 *
 *  1. The press POSTs /api/handoff with the student's bearer. The server mints
 *     a one-time sign-in token for that account only and answers a link to
 *     `/continue` that carries the token **in the fragment**. A fragment is not
 *     sent to any server and never appears in a Referer, so the token is not in
 *     a request log, ours or anyone's.
 *  2. The press hands the link to the real browser: an Android `intent:` URL
 *     for Chrome, or on iOS Instagram's `extbrowser` link or `x-safari-https:`
 *     for the others. If this page is still on screen `HANDOFF_STUCK_MS` later,
 *     the app didn't let it go, and the strip says so next to its copy button.
 *     The copy is the tokenless address. A sign-in token is never put on the
 *     clipboard, where every app on the phone can read it.
 *  3. `/continue` removes the fragment with `history.replaceState` in a script
 *     that runs while the HTML is still parsing, before hydration, analytics
 *     or the pixel can read the address. It then verifies the token.
 *
 * This file holds the parts that are plain strings in and strings out, so a
 * test can hold them exactly. It imports no Supabase client, because
 * components/BrowserHint.tsx is on /auth and /try, where the client loads
 * lazily on purpose.
 */
import { safeInternalPath } from "@/lib/safe-path";
import { isPagePath } from "@/lib/route-warm";
import { dateFromKey, dayKey, localDateKey } from "@/lib/dates";

/** The arrival page. `app/robots.ts` disallows it and its layout says noindex. */
export const HANDOFF_PATH = "/continue";

/**
 * How long the press waits for the page to be hidden before it concludes the
 * app kept it. An app switch hides the page within a frame or two; the prompt
 * iOS shows before leaving for Safari blurs it at once.
 */
export const HANDOFF_STUCK_MS = 1500;

/** Where the arrival page sends a student whose link carried no usable `next`. */
export const HANDOFF_DEFAULT_NEXT = "/dashboard";

/** GoTrue's hashed token is hex, 56 characters today. The range is tolerance. */
const TOKEN = /^[A-Za-z0-9_-]{16,256}$/;
const USER = /^[A-Za-z0-9-]{1,64}$/;
const MAX_NEXT_CHARS = 512;

/** Only for resolving a path against; never fetched. */
const NEXT_ORIGIN = "https://next.invalid";

/**
 * The path the student is sent on to, or null when it isn't one.
 *
 * It goes through `safeInternalPath`, the same check /auth's `?redirect=` has,
 * so `//evil.com` and `https://evil.com` are refused here as they are there.
 * That check reads the string as written, and a browser doesn't:
 * `/..//evil.com/x`, `/%2e%2e//evil.com/x`, `/.//evil.com/x` and
 * `/./\evil.com/x` all start with one slash and all resolve to the path
 * `//evil.com/x`. Going there after a press stays on this site, but
 * `/continue`'s Continue link prefetches the moment it draws, and Next builds
 * that fetch as `new URL(pathname + search, location.origin)`
 * (next/dist/client/components/segment-cache/cache.js), which reads
 * `//evil.com/x` as another host. A link somebody else wrote made this origin
 * send a request to their server, from a signed-in student's browser, with no
 * press at all.
 *
 * So the path is resolved the way the browser will resolve it, and what comes
 * back is that resolved path, held to `isPagePath` — the check lib/route-warm
 * already makes before it fetches a page ahead of a press: rooted, one slash,
 * nothing under /api/ or /_next/. Resolving first is what makes it enough:
 * on the raw string `isPagePath` passes `/..//3232235777/x`, a host with no
 * dot in it. Every place `next` goes — the Continue link, the sign-in page's
 * `?redirect=`, the calendar event — is then a page of this site written the
 * one way it reads.
 *
 * A fragment on it is dropped, and so is `/continue` itself: arriving from a
 * handoff to a second handoff page would be a loop with nothing in it.
 */
export function handoffNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_NEXT_CHARS) return null;
  const given = safeInternalPath(value.split("#")[0]);
  if (!given) return null;
  let url: URL;
  try {
    url = new URL(given, NEXT_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== NEXT_ORIGIN) return null;
  const path = `${url.pathname}${url.search}`;
  if (!isPagePath(path)) return null;
  // `isPagePath` has already decoded this once without throwing.
  const bare = decodeURIComponent(url.pathname);
  if (bare === HANDOFF_PATH || bare.startsWith(`${HANDOFF_PATH}/`)) return null;
  return path;
}

/**
 * A calendar day, `YYYY-MM-DD`, or null. Read the one way lib/dates reads a
 * day, and only a day that exists: `2026-02-30` comes back from the calendar
 * as another date, and is refused rather than moved.
 */
export function handoffDay(value: unknown): string | null {
  if (typeof value !== "string" || dayKey(value) !== value) return null;
  const at = dateFromKey(value);
  return at && localDateKey(at) === value ? value : null;
}

/**
 * The link the server answers with: `/continue` on `origin`, with everything
 * that matters after the `#`.
 *
 * `u` is the account the token signs in, so a browser already signed in can
 * tell "the same person" (skip the token) from "somebody else" (ask) before it
 * spends the token.
 */
export function handoffUrl(
  origin: string,
  parts: { token: string; userId: string; next: string; day?: string | null },
): string | null {
  const next = handoffNext(parts.next);
  if (!next || !TOKEN.test(parts.token) || !USER.test(parts.userId)) return null;
  const fragment = new URLSearchParams({ h: parts.token, u: parts.userId, next });
  const day = handoffDay(parts.day);
  if (day) fragment.set("d", day);
  return `${origin}${HANDOFF_PATH}#${fragment.toString()}`;
}

export type Handoff = {
  /** The one-time token, or null when the fragment carried none that fits. */
  token: string | null;
  /** The account the token belongs to, as the server said. */
  userId: string | null;
  /** Always a safe internal path. */
  next: string;
  /** The next review day, for the calendar link, or null. */
  day: string | null;
};

/** What the arrival page reads out of the fragment it removed. */
export function parseHandoff(fragment: string): Handoff {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(fragment.replace(/^#/, ""));
  } catch {
    p = new URLSearchParams();
  }
  const token = p.get("h");
  const userId = p.get("u");
  return {
    token: token && TOKEN.test(token) ? token : null,
    userId: userId && USER.test(userId) ? userId : null,
    next: handoffNext(p.get("next")) ?? HANDOFF_DEFAULT_NEXT,
    day: handoffDay(p.get("d")),
  };
}

/**
 * The server's answer, accepted only if it is a handoff link on this page's own
 * origin with a token in its fragment. Anything else is not something to send
 * a student's session to, whatever answered.
 */
export function checkedHandoffUrl(url: unknown, origin: string): string | null {
  if (typeof url !== "string") return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== origin || u.pathname !== HANDOFF_PATH || u.username || u.password) return null;
  if (!parseHandoff(u.hash).token) return null;
  return u.toString();
}

export type EscapeKind = "android" | "ios";

/** Which way out this phone has, or null for anything that isn't a phone. */
export function escapeKind(userAgent: string | null | undefined): EscapeKind | null {
  if (!userAgent) return null;
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  return null;
}

/**
 * Chrome on Android, through an intent.
 *
 * `intent://HOST/PATH?QUERY#FRAGMENT#Intent;scheme=https;package=com.android.chrome;end`.
 * Android's `Intent.parseUri` finds the `#Intent;` block with `lastIndexOf("#")`,
 * so the fragment before it stays part of the data URI and reaches Chrome whole.
 * No `S.browser_fallback_url`: the only thing it could name is a page for this
 * same webview, and loading the token there would spend it where it's useless.
 * A phone without Chrome stays on this page, and the press says so.
 */
export function androidIntentUrl(url: string): string {
  const u = new URL(url);
  const scheme = u.protocol.replace(/:$/, "");
  return `intent://${u.host}${u.pathname}${u.search}${u.hash}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}

/**
 * Safari on iOS. Instagram answers its own `instagram://extbrowser/?url=` by
 * opening the address in the phone's browser; everywhere else,
 * `x-safari-https://` asks iOS for Safari directly.
 */
export function iosEscapeUrl(url: string, userAgent: string): string {
  if (/Instagram/.test(userAgent)) return `instagram://extbrowser/?url=${encodeURIComponent(url)}`;
  return `x-safari-${url}`;
}

/** The address that leaves this app for `kind`'s browser. */
export function escapeUrl(kind: EscapeKind, url: string, userAgent: string): string {
  return kind === "android" ? androidIntentUrl(url) : iosEscapeUrl(url, userAgent);
}

/**
 * Leave for `target`, and call `onStuck` if this page is still showing
 * `ms` later. Returns a function that cancels the wait.
 *
 * "Left" is any of the page being hidden, being put away, or losing focus to
 * the prompt iOS shows first. None of them fires when an app swallows a link it
 * won't open, which is the case the copy button is still there for.
 */
export function leaveFor(
  target: string,
  onStuck: () => void,
  ms: number = HANDOFF_STUCK_MS,
  w: Window = window,
): () => void {
  let left = false;
  const hidden = () => {
    if (w.document.visibilityState === "hidden") left = true;
  };
  const away = () => {
    left = true;
  };
  const stop = () => {
    w.document.removeEventListener("visibilitychange", hidden);
    w.removeEventListener("pagehide", away);
    w.removeEventListener("blur", away);
  };
  w.document.addEventListener("visibilitychange", hidden);
  w.addEventListener("pagehide", away);
  w.addEventListener("blur", away);
  const timer = w.setTimeout(() => {
    stop();
    if (!left) onStuck();
  }, ms);
  w.location.assign(target);
  return () => {
    w.clearTimeout(timer);
    stop();
  };
}

/**
 * Runs inline in `/continue`'s HTML, before anything else on the page can read
 * the address: it keeps the fragment on `window.__stydraHandoff` and replaces
 * the address with one that has none. The query (`?lang=`) is kept.
 */
export const HANDOFF_STRIP_SCRIPT =
  '(function(){try{var h=location.hash;if(h&&h.length>1){window.__stydraHandoff=h.slice(1);history.replaceState(history.state,"",location.pathname+location.search)}}catch(e){}})();';

/**
 * The fragment the strip script kept, or, if it somehow didn't run, the one
 * still on the address, removed now. Reading twice answers the same thing.
 */
export function readHandoffFragment(w: Window): string {
  const kept = (w as unknown as { __stydraHandoff?: unknown }).__stydraHandoff;
  if (typeof kept === "string" && kept) return kept;
  const hash = w.location.hash;
  if (!hash || hash.length < 2) return "";
  const fragment = hash.slice(1);
  (w as unknown as { __stydraHandoff?: string }).__stydraHandoff = fragment;
  w.history.replaceState(w.history.state, "", `${w.location.pathname}${w.location.search}`);
  return fragment;
}

/** Drop the kept fragment once the token in it has been spent or refused. */
export function forgetHandoffFragment(w: Window): void {
  (w as unknown as { __stydraHandoff?: string }).__stydraHandoff = "";
}

/**
 * The two calls the arrival page makes on the browser's Supabase client,
 * written out so the decision below can be run against a stand-in. The page
 * passes `supabase.auth`.
 */
export type ArrivalAuth = {
  getSession(): Promise<{ data: { session: { user: ArrivalUser } | null } }>;
  verifyOtp(params: { token_hash: string; type: "email" }): Promise<{
    data: { session: { user: ArrivalUser } | null } | null;
    error: unknown;
  }>;
};

/** The account a session is for. One made without an address has none. */
export type ArrivalUser = { id: string; email?: string | null };

/**
 * What the arrival page shows once it has decided. `email` is the address of
 * the account this browser is signed into now, or `null` when it has none: the
 * page draws it under the heading, because a link that signs a browser in
 * without asking has to say as whom. Somebody sent another person's link
 * would otherwise upload notes, or pay, on the sender's account and not know.
 */
export type Arrival =
  | { phase: "ready"; userId: string; email: string | null; next: string; day: string | null }
  | { phase: "other"; handoff: Handoff }
  | { phase: "expired"; next: string };

/** The session's address, or `null`: never `undefined`, never an empty row. */
function addressOf(user: ArrivalUser): string | null {
  const email = typeof user.email === "string" ? user.email.trim() : "";
  return email || null;
}

/**
 * Spend the token. Anything but a session for an account comes back as an
 * expired link headed where the press was: a used token, an old one, one a
 * newer mint replaced, or no token at all. `signedIn` runs only on success.
 */
export async function redeemHandoff(h: Handoff, auth: ArrivalAuth, signedIn: () => void): Promise<Arrival> {
  if (!h.token) return { phase: "expired", next: h.next };
  const { data, error } = await auth.verifyOtp({ token_hash: h.token, type: "email" });
  const user = data?.session?.user;
  if (error || !user) return { phase: "expired", next: h.next };
  signedIn();
  return { phase: "ready", userId: user.id, email: addressOf(user), next: h.next, day: h.day };
}

/**
 * What a fragment means in this browser, decided once:
 *
 *  - A session here for the same account, or a session and no token: nothing
 *    to spend. Signed in.
 *  - A session here for **another** account: asked, never switched silently.
 *    A shared laptop signed in as a sibling is exactly where a silent switch
 *    would be wrong, and wrong without anybody noticing. The token is kept
 *    for the press that says "switch".
 *  - No session: the token is spent, or the link reads as expired.
 */
export async function decideArrival(fragment: string, auth: ArrivalAuth, signedIn: () => void): Promise<Arrival> {
  const h = parseHandoff(fragment);
  const { data } = await auth.getSession();
  const here = data.session?.user;
  if (here) {
    if (h.token && h.userId !== here.id) return { phase: "other", handoff: h };
    return { phase: "ready", userId: here.id, email: addressOf(here), next: h.next, day: h.day };
  }
  return redeemHandoff(h, auth, signedIn);
}
