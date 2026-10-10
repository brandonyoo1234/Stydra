/**
 * What this browser can do about reminders, and the one browser that says it
 * can and cannot.
 *
 * `pushSupportFrom` is feature detection: three APIs and a permission. On
 * Android, Instagram's in-app browser is a Chromium engine that can report all
 * of them, with a permission nobody has answered — "ready" — and then never
 * raises the prompt. The dashboard and the home each checked the user agent
 * beside the call. The two session summaries draw `<PushAsk>` and PushAsk
 * asked only `pushSupport() === "ready"`, so a student finishing a first
 * session inside Instagram was offered "Remind me to review" directly under
 * the "Open in Chrome" strip — a button that ends in "blocked", beside the one
 * action there that leads to a reminder.
 *
 * The rule now lives in the verdict: an app's own browser is "unsupported",
 * ahead of the APIs and ahead of the permission. Everything a real browser was
 * told before is pinned here row by row, because the fix is one early return
 * and the cheapest way to break it is to put it in the wrong place.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// The Supabase client is built once at import; nothing here reaches it.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";

type Support = "unsupported" | "ios-install-first" | "denied" | "ready" | "on";
type Permission = "default" | "granted" | "denied" | null;
type Env = {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: Permission;
  ios: boolean;
  standalone: boolean;
  inApp: boolean;
};

const pushClient = async () => await import("../lib/push-client");

const ALL = { hasServiceWorker: true, hasPushManager: true, hasNotification: true };
const NONE = { hasServiceWorker: false, hasPushManager: false, hasNotification: false };
/** Safari in a tab: a service worker, and neither of the other two. */
const IOS_TAB = { hasServiceWorker: true, hasPushManager: false, hasNotification: false };

/**
 * Every answer a real browser got before an app's browser had one of its own.
 * `inApp` is left off each row and filled in by the tests below, both ways.
 */
const REAL: [string, Omit<Env, "inApp">, Support][] = [
  ["Android Chrome, never asked", { ...ALL, permission: "default", ios: false, standalone: false }, "ready"],
  ["Android Chrome, granted", { ...ALL, permission: "granted", ios: false, standalone: false }, "on"],
  ["Android Chrome, refused", { ...ALL, permission: "denied", ios: false, standalone: false }, "denied"],
  ["desktop, a permission the browser has not reported", { ...ALL, permission: null, ios: false, standalone: false }, "ready"],
  ["an installed Android app, never asked", { ...ALL, permission: "default", ios: false, standalone: true }, "ready"],
  ["iPhone on the home screen, never asked", { ...ALL, permission: "default", ios: true, standalone: true }, "ready"],
  ["iPhone on the home screen, granted", { ...ALL, permission: "granted", ios: true, standalone: true }, "on"],
  ["iPhone on the home screen, refused", { ...ALL, permission: "denied", ios: true, standalone: true }, "denied"],
  ["iPhone Safari in a tab", { ...IOS_TAB, permission: null, ios: true, standalone: false }, "ios-install-first"],
  ["iPhone with no APIs at all, in a tab", { ...NONE, permission: null, ios: true, standalone: false }, "ios-install-first"],
  ["iPhone on the home screen, too old for push", { ...IOS_TAB, permission: null, ios: true, standalone: true }, "unsupported"],
  ["a browser with no push", { ...NONE, permission: null, ios: false, standalone: false }, "unsupported"],
  ["no service worker", { ...ALL, hasServiceWorker: false, permission: "default", ios: false, standalone: false }, "unsupported"],
  ["no PushManager", { ...ALL, hasPushManager: false, permission: "default", ios: false, standalone: false }, "unsupported"],
  ["no Notification", { ...ALL, hasNotification: false, permission: null, ios: false, standalone: false }, "unsupported"],
  ["no PushManager, though already granted", { ...ALL, hasPushManager: false, permission: "granted", ios: false, standalone: false }, "unsupported"],
];

test("a real browser is told what it was told before", async () => {
  const { pushSupportFrom } = await pushClient();
  for (const [name, env, want] of REAL) assert.equal(pushSupportFrom({ ...env, inApp: false }), want, name);
  // The table is only a control if it still has a question in it, and every
  // other answer beside it.
  assert.deepEqual(
    [...new Set(REAL.map(([, , want]) => want))].sort(),
    ["denied", "ios-install-first", "on", "ready", "unsupported"],
  );
});

test("an app's own browser has nothing to offer, whatever it reports", async () => {
  const { pushSupportFrom } = await pushClient();
  // The one the audit found: all three APIs, nobody asked yet.
  assert.equal(
    pushSupportFrom({ ...ALL, permission: "default", ios: false, standalone: false, inApp: true }),
    "unsupported",
    "Instagram on Android is offered a prompt it never raises",
  );
  for (const [name, env] of REAL) {
    assert.equal(pushSupportFrom({ ...env, inApp: true }), "unsupported", `${name}, inside an app's browser`);
  }
});

test("inside an app's browser a permission is not an answer either", async () => {
  const { pushSupportFrom } = await pushClient();
  const android = { ...ALL, ios: false, standalone: false, inApp: true };
  // Not "on": that browser is thrown away with the app, and "Reminders on" for
  // a subscription that will not outlive the feed is a promise nobody keeps.
  assert.equal(pushSupportFrom({ ...android, permission: "granted" }), "unsupported");
  // Not "denied": "change it in your browser settings" names settings an
  // in-app browser does not have. The way out is the strip beside it.
  assert.equal(pushSupportFrom({ ...android, permission: "denied" }), "unsupported");
  // Not the install line: Instagram's share sheet has no Add to Home Screen.
  assert.equal(
    pushSupportFrom({ ...IOS_TAB, permission: null, ios: true, standalone: false, inApp: true }),
    "unsupported",
  );
});

const UA = {
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36",
  samsung:
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
  bareWebView:
    "Mozilla/5.0 (Linux; Android 14; SM-A536B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36",
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Instagram 337.0.0.27.103 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 610543811)",
  facebookAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.34.74;]",
  tiktokAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 trill_2023500030 AppName/musical_ly app_version/35.0.3 BytedanceWebview/d8a21c6",
  safariIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  instagramIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.0.27.103 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 610543811)",
};

/**
 * `pushSupport()` itself, in a browser made of exactly what it reads: the
 * user agent, the three APIs, the permission and the display mode. This is the
 * half the table cannot see — that the real user agent is what fills `inApp`.
 */
async function supportIn(browser: {
  userAgent: string;
  push?: boolean;
  permission?: "default" | "granted" | "denied";
  standalone?: boolean;
}): Promise<Support> {
  const { pushSupport } = await pushClient();
  const g = globalThis as Record<string, unknown>;
  const saved = (["window", "navigator", "Notification"] as const).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  const push = browser.push ?? true;
  const notification = { permission: browser.permission ?? "default" };
  const window: Record<string, unknown> = {
    matchMedia: () => ({ matches: browser.standalone === true }),
  };
  if (push) {
    window.PushManager = function PushManager() {};
    window.Notification = notification;
  }
  const navigator: Record<string, unknown> = { userAgent: browser.userAgent, serviceWorker: {} };
  try {
    Object.defineProperty(globalThis, "window", { value: window, configurable: true, writable: true });
    Object.defineProperty(globalThis, "navigator", { value: navigator, configurable: true, writable: true });
    if (push) Object.defineProperty(globalThis, "Notification", { value: notification, configurable: true, writable: true });
    return pushSupport();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete g[name];
    }
  }
}

test("the browser's own user agent is what decides it", async () => {
  // The control: the same engine, the same APIs, the same unanswered
  // permission, in the browser the strip sends them to. /continue lands here.
  assert.equal(await supportIn({ userAgent: UA.androidChrome }), "ready");
  assert.equal(await supportIn({ userAgent: UA.instagramAndroid }), "unsupported");
  assert.equal(await supportIn({ userAgent: UA.facebookAndroid }), "unsupported");
  assert.equal(await supportIn({ userAgent: UA.tiktokAndroid }), "unsupported");
  assert.equal(await supportIn({ userAgent: UA.instagramAndroid, permission: "granted" }), "unsupported");
});

test("a browser that only looks like a webview keeps its offer", async () => {
  // lib/webview.ts is conservative on purpose: Samsung Internet and a bare
  // Android `wv` read as real browsers. Being wrong that way costs one button
  // that may not work; the other way takes reminders from a phone that has them.
  assert.equal(await supportIn({ userAgent: UA.samsung }), "ready");
  assert.equal(await supportIn({ userAgent: UA.bareWebView }), "ready");
  assert.equal(await supportIn({ userAgent: UA.androidChrome, permission: "granted" }), "on");
  assert.equal(await supportIn({ userAgent: UA.androidChrome, permission: "denied" }), "denied");
});

test("an iPhone still hears about the home screen in Safari, and not inside Instagram", async () => {
  assert.equal(await supportIn({ userAgent: UA.safariIOS, push: false }), "ios-install-first");
  assert.equal(await supportIn({ userAgent: UA.safariIOS, push: true, standalone: true }), "ready");
  assert.equal(await supportIn({ userAgent: UA.instagramIOS, push: false }), "unsupported");
});

test("the ask decides on the verdict alone, and the verdict asks lib/webview", () => {
  // No second copy of the rule in the component: the two summaries draw
  // <PushAsk> with nothing beside it, so whatever PushAsk asks is the rule.
  const ask = withoutComments(src("components/PushAsk.tsx"));
  assert.match(ask, /userId && pushSupport\(\) === "ready" && !pushDismissed\(userId\) \? "ask" : "nothing"/);
  assert.ok(!/isInAppBrowser|navigator\.userAgent/.test(ask), "PushAsk grew its own copy of the in-app rule");

  const client = withoutComments(src("lib/push-client.ts"));
  assert.match(client, /import \{ isInAppBrowser \} from "@\/lib\/webview";/);
  assert.match(client, /inApp: isInAppBrowser\(navigator\.userAgent\),/);
  // Ahead of the capability check, not after it — after it, an iPhone inside
  // Instagram is told to add the app to a home screen it cannot reach.
  const body = client.slice(client.indexOf("export function pushSupportFrom("));
  assert.ok(
    body.indexOf('if (env.inApp) return "unsupported";') >= 0 &&
      body.indexOf('if (env.inApp) return "unsupported";') < body.indexOf("const capable"),
    "the in-app answer no longer comes first",
  );
});

// ── whose subscription this browser is holding ──────────────────────────────

/**
 * A browser holds one push subscription per origin, and a notification
 * permission per origin: neither knows about accounts. So on the shared
 * computer lib/user-scope.ts is written for, the second student to sign in has
 * a browser that is already subscribed and already permitted, and `syncPush`
 * runs for them on every app open. It used to read "I have no key stored" as
 * "the first POST failed while offline" and post the subscription it found
 * under the new account — the first student's, so the first student's "cards
 * due" lines kept arriving on that machine under two accounts, and the second
 * student's one server slot (lib/push-store.ts keeps one) was taken from their
 * own phone by a browser they never said yes on.
 *
 * Everything below runs `syncPush` itself in a browser made of what it reads:
 * the permission, the worker's registration, localStorage and two routes.
 * Nothing leaves the process — a request for anything but those two routes
 * fails the test.
 */
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VAPID = "BPublicKey_now";

type FakeSub = { endpoint: string; ended: number; unsubscribe: () => Promise<boolean>; toJSON: () => unknown };

function subscription(endpoint: string): FakeSub {
  const sub: FakeSub = {
    endpoint,
    ended: 0,
    unsubscribe: async () => {
      sub.ended++;
      return true;
    },
    toJSON: () => ({ endpoint, keys: { p256dh: "p256dh", auth: "auth" } }),
  };
  return sub;
}

type Shared = {
  /** What localStorage holds when the app opens. */
  keys?: Record<string, string>;
  /** The browser's one subscription, or none. */
  held?: FakeSub | null;
  /** No service worker registered at all. */
  noRegistration?: boolean;
  /** A registration with no `pushManager`, which is Safari in a tab. */
  noPushManager?: boolean;
};

type Seen = {
  store: Map<string, string>;
  /** The endpoint of every POST to /api/push/subscribe. */
  posted: string[];
  /** How many times the browser was asked for a new subscription. */
  subscribes: number;
};

async function onSharedBrowser(b: Shared, run: (seen: Seen) => Promise<void>): Promise<Seen> {
  const g = globalThis as Record<string, unknown>;
  const names = ["window", "navigator", "Notification", "localStorage", "fetch"] as const;
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);

  const store = new Map<string, string>(Object.entries(b.keys ?? {}));
  let held = b.held ?? null;
  const seen: Seen = { store, posted: [], subscribes: 0 };

  const notification = { permission: "granted", requestPermission: async () => "granted" };
  const registration = {
    pushManager: b.noPushManager
      ? undefined
      : {
          getSubscription: async () => held,
          subscribe: async () => {
            seen.subscribes++;
            held = subscription(`https://push.example/made-here-${seen.subscribes}`);
            return held;
          },
        },
  };
  const put = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  try {
    put("window", { Notification: notification, PushManager: function PushManager() {} });
    put("Notification", notification);
    put("navigator", {
      userAgent: UA.androidChrome,
      serviceWorker: {
        ready: b.noRegistration ? new Promise(() => {}) : Promise.resolve(registration),
        getRegistration: async () => (b.noRegistration ? undefined : registration),
      },
    });
    put("localStorage", {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    });
    put("fetch", async (input: unknown, init?: { body?: string }) => {
      const url = String(input);
      if (url === "/api/push/key") return new Response(JSON.stringify({ key: VAPID }), { status: 200 });
      if (url === "/api/push/subscribe") {
        seen.posted.push((JSON.parse(init?.body ?? "{}") as { endpoint: string }).endpoint);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      throw new Error(`the test let a request out: ${url}`);
    });
    await run(seen);
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete g[name];
    }
  }
  return seen;
}

/** The two keys an account that enabled reminders on this browser has. */
const claims = (userId: string, endpoint: string, key = VAPID) => ({
  [`stydra-push-key::${userId}`]: key,
  [`stydra-push-endpoint::${userId}`]: endpoint,
});

const pushKeysOf = (seen: Seen, userId: string) => [...seen.store.keys()].filter((k) => k.endsWith(`::${userId}`));

test("the next account on a browser does not take over the last one's subscription", async () => {
  const { syncPush } = await pushClient();
  const theirs = subscription("https://push.example/student-a");
  const seen = await onSharedBrowser({ keys: claims(A, theirs.endpoint), held: theirs }, async () => {
    await syncPush(B);
  });
  assert.deepEqual(seen.posted, [], "student A's endpoint was registered under student B");
  assert.deepEqual(pushKeysOf(seen, B), [], "and B was marked as having enabled reminders here");
  assert.equal(seen.subscribes, 0);
  assert.equal(theirs.ended, 0, "A's subscription is A's to end — at sign-out, not by the next sign-in");
  assert.deepEqual(Object.fromEntries(seen.store), claims(A, theirs.endpoint));
});

test("an account with a stale key does not tear down or take another account's subscription", async () => {
  // A enabled reminders here before the VAPID key changed and never signed
  // out; B has since pressed the button and holds the browser's subscription.
  // A's own rotation path would unsubscribe it and post a new one under A.
  const { syncPush } = await pushClient();
  const theirs = subscription("https://push.example/student-b");
  const keys = { ...claims(A, "https://push.example/student-a-old", "BPublicKey_before"), ...claims(B, theirs.endpoint) };
  const seen = await onSharedBrowser({ keys, held: theirs }, async () => {
    await syncPush(A);
  });
  assert.equal(theirs.ended, 0, "B's reminders were ended by A opening the app");
  assert.deepEqual(seen.posted, []);
  assert.equal(seen.subscribes, 0);
  // A's two keys named a subscription B's press ended. Kept, they are what
  // makes Settings tick "on" for reminders A is not getting.
  assert.deepEqual(Object.fromEntries(seen.store), claims(B, theirs.endpoint));
});

// ── and what each account is told about it ──────────────────────────────────

/**
 * Not enrolling the second account is half of it. Every surface that offers
 * the button draws it for `pushSupport() === "ready"` and nothing else, and
 * Settings draws a tick for "on" — and the permission is the origin's, so it
 * read "on" for the second student too: a tick, no subscription, and no
 * button anywhere. Who is signed in is what supabase-js keeps on the device.
 */
const session = (userId: string) => ({ "sb-stub-auth-token": JSON.stringify({ user: { id: userId } }) });

test("the next account is offered the button, not told reminders are on", async () => {
  const { pushSupport, syncPush } = await pushClient();
  const ended = claims(A, "https://push.example/student-a-ended");
  // A signed out, which ended the subscription and kept A's keys.
  await onSharedBrowser({ keys: { ...ended, ...session(B) }, held: null }, async () => {
    assert.equal(pushSupport(), "ready");
    await syncPush(B);
    assert.equal(pushSupport(), "ready", "an app open that enrolled nobody took the button away");
  });
  // A's session ran out instead, and A's subscription is still the browser's.
  const live = subscription("https://push.example/student-a");
  await onSharedBrowser({ keys: { ...claims(A, live.endpoint), ...session(B) }, held: live }, async () => {
    assert.equal(pushSupport(), "ready");
  });
  // The account that did ask is still told so, signed in again or never out.
  await onSharedBrowser({ keys: { ...ended, ...session(A) }, held: null }, async () => {
    assert.equal(pushSupport(), "on");
  });
  // One student, granted, nothing stored for anybody: `syncPush` finishes
  // that by itself, so there is no question to put.
  await onSharedBrowser({ keys: session(A), held: null }, async () => {
    assert.equal(pushSupport(), "on");
  });
  // And a device that does not say who is signed in is told what it was.
  await onSharedBrowser({ keys: ended, held: null }, async () => {
    assert.equal(pushSupport(), "on");
  });
});

test("pressing it gives the next account a subscription of its own", async () => {
  const { enablePush, pushSupport } = await pushClient();
  const theirs = subscription("https://push.example/student-a");
  const seen = await onSharedBrowser({ keys: { ...claims(A, theirs.endpoint), ...session(B) }, held: theirs }, async () => {
    assert.equal(await enablePush(B), "on");
    assert.equal(pushSupport(), "on");
  });
  assert.equal(theirs.ended, 1, "B's reminders were put on the endpoint A's server row still names");
  assert.equal(seen.subscribes, 1);
  assert.deepEqual(seen.posted, ["https://push.example/made-here-1"]);
  assert.deepEqual(pushKeysOf(seen, B).sort(), Object.keys(claims(B, "")).sort());
});

test("the account whose subscription was replaced is offered the button back", async () => {
  // B pressed it after A, and now holds the browser's subscription. A opens
  // the app: no reminders are coming to A here, and A's stored keys said "on".
  const { enablePush, pushSupport, syncPush } = await pushClient();
  const theirs = subscription("https://push.example/student-b");
  const keys = { ...claims(A, "https://push.example/student-a-ended"), ...claims(B, theirs.endpoint), ...session(A) };
  const seen = await onSharedBrowser({ keys, held: theirs }, async (now) => {
    assert.equal(pushSupport(), "on", "before the app open has looked, A's keys are all there is to go on");
    await syncPush(A);
    assert.equal(pushSupport(), "ready");
    assert.deepEqual(now.posted, []);
    assert.equal(theirs.ended, 0);
    assert.equal(await enablePush(A), "on");
    assert.equal(pushSupport(), "on");
  });
  assert.equal(theirs.ended, 1);
  assert.deepEqual(seen.posted, ["https://push.example/made-here-1"]);
  assert.deepEqual(pushKeysOf(seen, A).sort(), Object.keys(claims(A, "")).sort());
});

test("an endpoint the push service rotated is still re-posted for its own account", async () => {
  // The worker's `pushsubscriptionchange` cannot POST, so the page does. This
  // is the path the owner check must not have closed.
  const { syncPush } = await pushClient();
  const rotated = subscription("https://push.example/student-a-rotated");
  const seen = await onSharedBrowser(
    { keys: claims(A, "https://push.example/student-a-before"), held: rotated },
    async () => {
      await syncPush(A);
    },
  );
  assert.deepEqual(seen.posted, [rotated.endpoint]);
  assert.deepEqual(Object.fromEntries(seen.store), claims(A, rotated.endpoint));
  assert.equal(rotated.ended, 0);
  assert.equal(seen.subscribes, 0);
});

test("a subscription no account has claimed is still adopted", async () => {
  // Granted and subscribed, and the first POST failed while offline: nothing
  // was stored, for anybody. Whoever is signed in is the one who pressed it.
  const { syncPush } = await pushClient();
  const unclaimed = subscription("https://push.example/never-posted");
  const seen = await onSharedBrowser({ held: unclaimed }, async () => {
    await syncPush(A);
  });
  assert.deepEqual(seen.posted, [unclaimed.endpoint]);
  assert.deepEqual(Object.fromEntries(seen.store), claims(A, unclaimed.endpoint));

  // The same on a browser another account once used: B pressed the button
  // here (which ended A's subscription and made this one) and B's POST failed.
  // A's keys name an endpoint that is gone, so nobody owns this one but B.
  const lost = subscription("https://push.example/b-never-posted");
  const before = claims(A, "https://push.example/student-a-ended");
  const shared = await onSharedBrowser({ keys: before, held: lost }, async () => {
    await syncPush(B);
  });
  assert.deepEqual(shared.posted, [lost.endpoint]);
  assert.deepEqual(Object.fromEntries(shared.store), { ...before, ...claims(B, lost.endpoint) });
});

test("a device in step posts nothing, and a changed VAPID key still re-subscribes its owner", async () => {
  const { syncPush } = await pushClient();
  const mine = subscription("https://push.example/student-a");
  const inStep = await onSharedBrowser({ keys: claims(A, mine.endpoint), held: mine }, async () => {
    await syncPush(A);
  });
  assert.deepEqual(inStep.posted, []);

  const old = subscription("https://push.example/student-a");
  const rekeyed = await onSharedBrowser(
    { keys: claims(A, old.endpoint, "BPublicKey_before"), held: old },
    async () => {
      await syncPush(A);
    },
  );
  assert.equal(old.ended, 1, "a subscription signed with the old key cannot be re-signed");
  assert.deepEqual(rekeyed.posted, ["https://push.example/made-here-1"]);
  assert.deepEqual(Object.fromEntries(rekeyed.store), claims(A, "https://push.example/made-here-1"));
});

test("a permission another account gave does not subscribe the next one", async () => {
  // After A signs out the browser holds no subscription and still says
  // "granted", because the permission is the origin's. B said yes to nothing.
  const { syncPush } = await pushClient();
  const keys = claims(A, "https://push.example/student-a-ended");
  const seen = await onSharedBrowser({ keys, held: null }, async () => {
    await syncPush(B);
  });
  assert.equal(seen.subscribes, 0, "B was subscribed on a browser where only A ever asked for reminders");
  assert.deepEqual(seen.posted, []);
  assert.deepEqual(Object.fromEntries(seen.store), keys);
});

test("the account that enabled reminders gets them back when it signs in again", async () => {
  // Sign-out ended the subscription and left A's two keys, which is what says
  // this account asked for reminders on this browser.
  const { syncPush } = await pushClient();
  const seen = await onSharedBrowser({ keys: claims(A, "https://push.example/student-a-ended"), held: null }, async () => {
    await syncPush(A);
  });
  assert.equal(seen.subscribes, 1);
  assert.deepEqual(seen.posted, ["https://push.example/made-here-1"]);
  assert.deepEqual(Object.fromEntries(seen.store), claims(A, "https://push.example/made-here-1"));
});

test("a granted browser nobody has claimed is still subscribed on the next open", async () => {
  // One student, who said yes and whose subscribe failed. PushAsk does not ask
  // a granted browser again, so this is the only thing that ever finishes it.
  const { syncPush } = await pushClient();
  const seen = await onSharedBrowser({ held: null }, async () => {
    await syncPush(A);
  });
  assert.equal(seen.subscribes, 1);
  assert.deepEqual(seen.posted, ["https://push.example/made-here-1"]);
});

test("ending push on this device ends the browser's subscription and asks the server nothing", async () => {
  const client = await pushClient();
  assert.equal(typeof client.endPushOnThisDevice, "function", "lib/push-client.ts has nothing that ends a subscription");
  const mine = subscription("https://push.example/student-a");
  const keys = claims(A, mine.endpoint);
  const seen = await onSharedBrowser({ keys, held: mine }, async () => {
    await client.endPushOnThisDevice();
  });
  assert.equal(mine.ended, 1);
  assert.deepEqual(seen.posted, []);
  // Kept: they are how the next open tells the account that asked from the
  // one that did not — the two tests above.
  assert.deepEqual(Object.fromEntries(seen.store), keys);
});

test("ending push is quiet on a browser with nothing to end", { timeout: 2000 }, async () => {
  const client = await pushClient();
  assert.equal(typeof client.endPushOnThisDevice, "function");
  // `serviceWorker.ready` never settles without a worker; this must not wait on it.
  await onSharedBrowser({ noRegistration: true }, async () => await client.endPushOnThisDevice());
  await onSharedBrowser({ noPushManager: true }, async () => await client.endPushOnThisDevice());
  await onSharedBrowser({ held: null }, async () => await client.endPushOnThisDevice());
});
