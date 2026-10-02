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
