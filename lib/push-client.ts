import { fetchWithDeadline } from "@/lib/fetch-deadline";
import { browserTimeZone } from "@/lib/i18n/format";
import { localSessionUid } from "@/lib/last-saved-pack";
import { getAuthHeaders } from "@/lib/supabase";
import { SCOPE, scopedKey } from "@/lib/user-scope";
import { isInAppBrowser } from "@/lib/webview";

/**
 * The browser half of web push: what this device can do, and doing it.
 *
 * Kept out of the components so the decisions are testable — every branch that
 * matters here is a pure function of what the browser reports, and the parts
 * that are not (subscribe, POST) are three lines each.
 */

/**
 * All three of these are bases for `scopedKey`, never keys themselves.
 *
 * A browser holds one push subscription per origin, so the endpoint really is
 * the device's — but *which account claimed it* is not, and that is what these
 * record. On a school computer the second student to sign in has a browser
 * that is already subscribed and a server that has never heard of them: with
 * an unscoped mark, `syncPush` sees everything in step and posts nothing, so
 * they get no reminders and the first student keeps getting theirs on a
 * machine they have walked away from. Scoped, the second sign-in looks like a
 * device that has never subscribed, which is exactly what it is for them.
 *
 * And a device that has never subscribed is not handed the first student's
 * subscription either: `syncPush` leaves alone an endpoint another account's
 * key names, and `endPushOnThisDevice` ends the subscription at sign-out. The
 * second student gets reminders there by pressing the button, like the first —
 * and has a button to press, because `pushSupport` does not call a permission
 * "on" for an account that has no claim here while another one does.
 */

/** The VAPID key this account's subscription on this device was created with. */
export const PUSH_KEY_STORAGE = "stydra-push-key";

/** The endpoint last accepted by /api/push/subscribe, so a rotation is visible. */
export const PUSH_ENDPOINT_STORAGE = "stydra-push-endpoint";

/** Set when the student says no to the ask. The next account has not been asked. */
export const PUSH_DISMISS_KEY = "stydra-push-dismissed";

/** Posted by the service worker when the push service rotated the subscription. */
export const PUSH_RESUBSCRIBE_MESSAGE = "stydra-push-resubscribe";

export type PushSupport =
  /** No push here at all — nothing to offer. */
  | "unsupported"
  /** iOS: push exists, but only once the app is on the home screen. */
  | "ios-install-first"
  /** The student already said no to the browser. Only they can undo that. */
  | "denied"
  /** Can be asked. */
  | "ready"
  /** Already granted. */
  | "on";

export type PushEnvironment = {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: NotificationPermission | null;
  ios: boolean;
  standalone: boolean;
  /** Instagram's, Facebook's, TikTok's or a chat app's browser — `isInAppBrowser`. */
  inApp: boolean;
};

/**
 * The verdict, from what the browser reports. Pure; `pushSupport()` feeds it.
 *
 * The iOS branch is the one worth spelling out. Safari has supported web push
 * since 16.4, but *only* for a site added to the home screen — in the browser
 * tab `window.PushManager` does not exist at all. So on an iPhone, "no push
 * here" and "push after you install" look identical from feature detection
 * alone, and telling those students "your browser doesn't support reminders"
 * would be false and would cost us the one return channel that works. The
 * check has to come before the generic unsupported answer, not after it.
 *
 * And an app's own browser comes before all of it, whatever it reports. On
 * Android, Instagram's browser is a Chromium engine that can report all three
 * APIs and a permission nobody has answered — "ready" — and then never raises
 * the prompt, so the press ends in the go-and-fix-your-settings line at a
 * student who refused nothing. The dashboard and the home each knew that and
 * checked the user agent beside this call; the two session summaries did not,
 * and drew "Remind me to review" directly under the "Open in Chrome" strip,
 * the one action there that does lead to a reminder. Decided here, there is
 * no caller left to forget.
 *
 * It outranks the permission as well. A "granted" or a "denied" read inside
 * an app's browser is not an answer this account can use: that browser is
 * thrown away with the app, and the reminder has to come from the phone's
 * real one. So it is "unsupported" — nothing to offer, nothing to confirm —
 * rather than "on" for a subscription that will not outlive the feed, and
 * rather than iOS's "add it to your home screen", which is a menu Instagram's
 * share sheet does not have. Settings says "Needs Safari or Chrome" there and
 * the summaries draw the way out; neither needs a verdict from this function
 * to do it.
 */
export function pushSupportFrom(env: PushEnvironment): PushSupport {
  if (env.inApp) return "unsupported";
  const capable = env.hasServiceWorker && env.hasPushManager && env.hasNotification;
  if (!capable) {
    return env.ios && !env.standalone ? "ios-install-first" : "unsupported";
  }
  if (env.permission === "denied") return "denied";
  if (env.permission === "granted") return "on";
  return "ready";
}

function standaloneNow(): boolean {
  try {
    if (typeof window === "undefined") return false;
    const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone;
    return iosStandalone === true || window.matchMedia("(display-mode: standalone)").matches;
  } catch {
    return false;
  }
}

/**
 * Is the "granted" this browser reports somebody else's answer?
 *
 * The permission is the origin's, so on a shared computer it reads "granted"
 * for every account after the first one says yes. `syncPush` will not enrol
 * the next account on the strength of it, which left that account with a
 * verdict of "on" and nothing behind it: Settings drew the tick, every ask is
 * drawn for "ready" alone, and so the second student on a family laptop had
 * no reminders there and no control anywhere that would give them any.
 *
 * True when the account signed in has no endpoint stored here and another
 * account does. Who is signed in is read off the device (`localSessionUid`)
 * because every caller asks `pushSupport()` in a render, with no argument and
 * nothing to await. When the device does not say, or nobody else has a claim,
 * this is false and the verdict is what it always was — a lone account with
 * nothing stored is the offline first POST, which `syncPush` finishes itself.
 */
function grantedToSomebodyElse(): boolean {
  const userId = localSessionUid();
  const endpointStore = scopedKey(PUSH_ENDPOINT_STORAGE, userId);
  if (!userId || !endpointStore || readLocal(endpointStore) !== null) return false;
  return otherPushAccounts(userId).length > 0;
}

/**
 * What this browser, right now, can do about push — for the account using it.
 *
 * "ready" rather than "on" when the permission was another account's doing:
 * the press then goes through `enablePush` like anybody's first, the browser
 * answers "granted" without raising a prompt, and the subscription it makes is
 * this account's own.
 */
export function pushSupport(): PushSupport {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "unsupported";
  const verdict = pushSupportFromBrowser();
  return verdict === "on" && grantedToSomebodyElse() ? "ready" : verdict;
}

function pushSupportFromBrowser(): PushSupport {
  return pushSupportFrom({
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    permission: "Notification" in window ? Notification.permission : null,
    ios: /iphone|ipad|ipod/i.test(navigator.userAgent),
    standalone: standaloneNow(),
    inApp: isInAppBrowser(navigator.userAgent),
  });
}

/**
 * base64url VAPID key → the bytes `pushManager.subscribe` wants.
 *
 * `applicationServerKey` takes a BufferSource and rejects a string in most
 * browsers, so this conversion is not optional. Exported because it is the one
 * piece of arithmetic in this file and a wrong padding length fails at
 * subscribe time on a real device, which is the most expensive place to find it.
 */
export function vapidKeyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // private mode
  }
}

function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode — the ask comes back, which is the harmless way to be wrong */
  }
}

function clearLocal(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* private mode — nothing was stored, so nothing needs removing */
  }
}

/**
 * True once the student has said no.
 *
 * Permanent, unlike the install banner's seven-day window, and for the reason
 * that window exists: that banner was being asked at the wrong moment, so a
 * dismissal there was not really an answer. This one is only ever shown after
 * a finished session, which is the moment the question makes sense — so a no
 * here is a real no, and asking again would be nagging.
 *
 * That last sentence used to read "Settings still has the reminders switch for
 * anyone who changes their mind", and it was false in the way that is hardest
 * to notice: the switch it named was real, and governed something else. It
 * writes `profiles.reminders_enabled`, which `prefsVerdict` reads to silence
 * *both* channels — so it could turn reminders off and never on, because
 * turning push on needs a permission prompt and there was no control anywhere
 * that raised one. A student who tapped "Not now" once, at the moment they
 * were trying to leave, had locked themselves out of the only channel that
 * does not depend on this domain's spent mail reputation, for good, on a
 * product whose whole problem is that people do not come back.
 *
 * So the escape hatch exists now — see `forgetPushDismissed` and the
 * notifications panel in app/settings/page.tsx — and this stays permanent,
 * which is the pair it was always described as.
 */
export function pushDismissed(userId: string | null | undefined): boolean {
  const dismissStore = scopedKey(PUSH_DISMISS_KEY, userId);
  return !!(dismissStore && readLocal(dismissStore));
}

export function rememberPushDismissed(userId: string | null | undefined): void {
  const dismissStore = scopedKey(PUSH_DISMISS_KEY, userId);
  if (dismissStore) writeLocal(dismissStore, "1");
}

/**
 * Un-say the no, so the session summary asks again.
 *
 * Called from the one place that can mean it: the student pressing the button
 * in settings that turns notifications on. Pressing it is a louder answer than
 * the tap it reverses, so the earlier "Not now" stops being a fact about them.
 *
 * It matters even on the press that succeeds. Permission lives in the browser
 * and the student can revoke it there without telling us; if they do, the
 * summary is the only surface that would notice and offer again, and it would
 * have stayed silent for ever on the strength of one tap made months earlier.
 */
export function forgetPushDismissed(userId: string | null | undefined): void {
  const dismissStore = scopedKey(PUSH_DISMISS_KEY, userId);
  if (dismissStore) clearLocal(dismissStore);
}

/** The server's public key, or null when this deployment cannot push. */
async function servedKey(): Promise<string | null> {
  try {
    const res = await fetchWithDeadline("/api/push/key", { headers: await getAuthHeaders() });
    if (!res.ok) return null;
    const body = (await res.json()) as { key?: string | null };
    return typeof body.key === "string" && body.key ? body.key : null;
  } catch {
    return null;
  }
}

async function postSubscription(sub: PushSubscription, key: string, userId: string): Promise<boolean> {
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  try {
    const res = await fetchWithDeadline("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys, tz: browserTimeZone() }),
    });
    if (!res.ok) return false;
  } catch {
    return false;
  }
  const keyStore = scopedKey(PUSH_KEY_STORAGE, userId);
  const endpointStore = scopedKey(PUSH_ENDPOINT_STORAGE, userId);
  if (keyStore) writeLocal(keyStore, key);
  if (endpointStore) writeLocal(endpointStore, sub.endpoint);
  return true;
}

/**
 * The deployment's VAPID key, fetched before anybody is waiting on it.
 *
 * `undefined` is "not asked yet", `null` is "asked, and this deployment has
 * none". The distinction matters because the two lead to different button
 * presses: with a `null` in hand we can refuse without raising a prompt, and
 * with `undefined` we have to prompt first and find out afterwards.
 */
let cachedKey: string | null | undefined;

/**
 * Fetch that key now, from a screen that is about to offer the button.
 *
 * This exists because of what a browser means by a user gesture. Transient
 * activation is spent by the first await that yields to the network: WebKit
 * and Chromium both consider the click over by then, and
 * `Notification.requestPermission()` rejects with `NotAllowedError`. That is
 * precisely what `enablePush` used to do — `servedKey()` awaits
 * `getAuthHeaders()` and then a fetch of /api/push/key before the prompt — so
 * on Safari the press raised no prompt at all, the rejection was caught as
 * "unavailable", and components/PushAsk drew nothing and wrote no dismissal.
 * The panel simply vanished, on the one screen in the product that asks.
 *
 * So the round trip happens at mount and the press spends nothing. Called for
 * effect and never awaited; a failure leaves `cachedKey` at `undefined`, which
 * is the ask-first path and no worse than before.
 */
export function primePushKey(): void {
  if (cachedKey !== undefined) return;
  void servedKey().then((key) => {
    cachedKey = key;
  });
}

export type EnableResult = "on" | "denied" | "dismissed" | "unavailable";

/**
 * Ask for permission and subscribe. Must be called from a click.
 *
 * `Notification.requestPermission()` outside a user gesture is ignored by
 * Safari and is on its way to being ignored everywhere else, and a permission
 * prompt nobody asked for is the fastest way to a permanent "denied" — which
 * only the student can undo, in browser settings they will never open.
 *
 * Which is why nothing is awaited above the prompt. See `primePushKey`.
 */
export async function enablePush(userId: string): Promise<EnableResult> {
  const keyStore = scopedKey(PUSH_KEY_STORAGE, userId);
  if (!keyStore) return "unavailable";
  // A deployment with no VAPID keys has nothing to subscribe to, and a primed
  // `null` says so without spending the gesture on a prompt we could not have
  // honoured. `undefined` — nobody primed, or the priming fetch failed — falls
  // through and asks first, because a prompt raised and then wasted is the
  // lesser failure of the two.
  if (cachedKey === null) return "unavailable";

  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return "unavailable";
  }
  // Three answers, not two. "default" is the student closing the prompt
  // without choosing — the browser will ask again, nothing is stored, and
  // nothing about their browser is broken. Folded in with "denied" it was
  // reported as a block, so a phone that grants push perfectly well got a
  // sentence telling its owner to go and fix their notification settings, and
  // the offer was replaced by that sentence for the rest of the session.
  if (permission === "default") return "dismissed";
  if (permission !== "granted") return "denied";

  const key = cachedKey ?? (await servedKey());
  if (!key) return "unavailable";
  cachedKey = key;

  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    // A subscription made with a different VAPID key cannot be re-signed; it
    // has to be torn down and made again. That is what happens the first time
    // the owner sets VAPID_* on a device that had already subscribed.
    const mine = readLocal(keyStore) === key;
    if (existing && !mine) await existing.unsubscribe();
    const sub =
      existing && mine
        ? existing
        : await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: vapidKeyBytes(key),
          });
    return (await postSubscription(sub, key, userId)) ? "on" : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * The other accounts that have enabled reminders on this browser.
 *
 * The browser has one subscription and one permission per origin and neither
 * knows about accounts, so the only record of *who asked* is the pair of
 * scoped keys `postSubscription` writes. Read back out of storage by prefix:
 * an account is in this list when it has an endpoint stored here and is not
 * the one signed in.
 *
 * `syncPush` used to have no such list, and took "I have nothing stored" to
 * mean "my first POST failed while offline". On a school computer that is
 * also exactly what the second student looks like, so the first student's
 * subscription was posted under the second: the first one's "cards due" lines
 * went on arriving on a machine they had left, now under two accounts, and the
 * second lost the reminders on their own phone to a browser they never said
 * yes on, because the server keeps one subscription per student.
 */
function otherPushAccounts(userId: string): string[] {
  const prefix = PUSH_ENDPOINT_STORAGE + SCOPE;
  const ids: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(prefix)) continue;
      const id = name.slice(prefix.length);
      if (id && id !== userId) ids.push(id);
    }
  } catch {
    /* private mode — nobody has stored anything, which is the empty list */
  }
  return ids;
}

/** Is `endpoint` the one some account in `userIds` last had accepted? */
function claimedByOneOf(endpoint: string, userIds: string[]): boolean {
  return userIds.some((id) => {
    const theirEndpointStore = scopedKey(PUSH_ENDPOINT_STORAGE, id);
    return !!theirEndpointStore && readLocal(theirEndpointStore) === endpoint;
  });
}

/**
 * End this browser's push subscription. For the way out of a shared machine.
 *
 * Called by `signOutOfThisDevice` and by nothing else. A subscription outlives
 * the session that made it: the push service goes on delivering to the browser
 * and public/sw.js goes on showing what arrives, signed in or not. So a
 * student who signed out of the library computer was still having "cards due"
 * and "your streak ends tonight" shown, under their own account's wording, to
 * whoever sat down next.
 *
 * The browser's half only. The server's copy is dropped the first time the
 * reminder run is answered 410 for it (`removeSub` in lib/push-send.ts), which
 * is the same path a cleared browser already takes — and a request from here
 * would be one more thing between the student and the door, sent with a
 * session that is being revoked at that moment.
 *
 * The two scoped keys stay. They are how the next open tells this account
 * from the next one: `syncPush` re-subscribes an account that has them and
 * finds no subscription, and leaves alone an account that has none on a
 * browser where somebody else does.
 *
 * `getRegistration()`, not `ready`: `ready` never settles on a browser with no
 * worker, and this runs in front of a page load.
 */
export async function endPushOnThisDevice(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const held = await reg?.pushManager?.getSubscription();
  if (held) await held.unsubscribe();
}

/**
 * Put the server back in step with this device, silently.
 *
 * Three things drift: the push service rotates an endpoint (the worker's
 * `pushsubscriptionchange`, which cannot POST because the bearer token lives
 * in the page), a POST failed while offline, or the VAPID key changed. All
 * three end the same way — the server holds an endpoint that is no longer this
 * device's, and the student's reminders quietly stop. Cheap enough to call on
 * every completion screen: with nothing to fix it is two local reads and one
 * conditional request.
 *
 * Never asks for permission. If it was never granted there is nothing to sync.
 */
export async function syncPush(userId: string | null | undefined): Promise<void> {
  if (typeof window === "undefined") return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (!("serviceWorker" in navigator)) return;

  const keyStore = scopedKey(PUSH_KEY_STORAGE, userId);
  const endpointStore = scopedKey(PUSH_ENDPOINT_STORAGE, userId);
  if (!keyStore || !endpointStore || !userId) return;

  const key = await servedKey();
  if (!key) return;

  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const storedKey = readLocal(keyStore);

    if (existing && storedKey === key && existing.endpoint === readLocal(endpointStore)) {
      return; // in step
    }
    // Somebody else's — see `otherPushAccounts`. Ahead of the unsubscribe as
    // well as the POST: an account whose own key has gone stale must not tear
    // down the reminders of whoever holds the browser's subscription now.
    //
    // And this account's own two keys go, if it has them. They name a
    // subscription that no longer exists — the other account pressed the
    // button after this one, which ended it — and while they are stored
    // `pushSupport` answers "on" for reminders this account is not getting.
    // Without them it answers "ready", and the button is how they come back.
    const others = otherPushAccounts(userId);
    if (existing && claimedByOneOf(existing.endpoint, others)) {
      clearLocal(keyStore);
      clearLocal(endpointStore);
      return;
    }
    // Nothing here to sync, and nothing this account ever asked for: the
    // "granted" above is another account's answer. Subscribing now would be
    // enrolling them on a machine they said yes to nothing on, and taking the
    // one slot lib/push-store.ts keeps away from their own phone. They are
    // offered the button instead — `grantedToSomebodyElse`.
    if (!existing && storedKey === null && others.length > 0) return;
    if (existing && storedKey !== null && storedKey !== key) await existing.unsubscribe();

    const fresh =
      existing && (storedKey === null || storedKey === key)
        ? existing
        : await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: vapidKeyBytes(key),
          });
    await postSubscription(fresh, key, userId);
  } catch {
    /* next completion screen tries again */
  }
}
