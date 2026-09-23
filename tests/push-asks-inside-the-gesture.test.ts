/**
 * The press that raised no prompt.
 *
 * A browser only lets a permission prompt go up while it still considers a
 * click to be in progress. That window — transient activation — closes at the
 * first await that reaches the network, and `enablePush` had two of them
 * before it asked: `getAuthHeaders()`, then a fetch of /api/push/key for the
 * VAPID key. On WebKit the call therefore rejected with `NotAllowedError`,
 * which was caught and reported as "unavailable", which components/PushAsk
 * drew as nothing at all. The panel disappeared on press, having neither asked
 * the student anything nor written down that they had answered — and a session
 * summary only ever draws it once, so that was the end of push for that
 * account on that device.
 *
 * So the key is fetched on mount instead, by `primePushKey`, and the prompt is
 * the first thing the press does. Two of the three checks below actually run
 * `enablePush` against a stubbed browser, because the ordering is the whole
 * bug and a source scan can only ever say the statements are in the right
 * order, not that nothing between them yields.
 *
 * The third answer is the other half. `Notification.requestPermission()` has
 * three, not two: "default" is the student closing the prompt without pressing
 * either button. Folded in with "denied" it became a block, and the block is a
 * dead end with a sentence telling them to go and fix their browser settings —
 * said to a browser that had refused nothing and would have asked again.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";

const CLIENT = withoutComments(src("lib/push-client.ts"));
const ASK = withoutComments(src("components/PushAsk.tsx"));
const SETTINGS = withoutComments(src("app/settings/page.tsx"));

/**
 * A browser that answers the prompt with `answer`, and records whether
 * anything went to the network first.
 */
async function pressed(answer: NotificationPermission) {
  const g = globalThis as Record<string, unknown>;
  const before = { n: g.Notification, f: g.fetch, l: g.localStorage };
  const store = new Map<string, string>();
  let network = 0;
  let askedAfter: number | null = null;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  g.fetch = async () => {
    network++;
    throw new Error("no network in this test");
  };
  g.Notification = {
    requestPermission: async () => {
      askedAfter = network;
      return answer;
    },
  };
  try {
    const { enablePush } = await import("../lib/push-client");
    const result = await enablePush("student-1");
    return { result, askedAfter, network };
  } finally {
    g.Notification = before.n;
    g.fetch = before.f;
    g.localStorage = before.l;
  }
}

test("the prompt goes up before anything touches the network", async () => {
  // `askedAfter` is the number of fetches that had already happened when the
  // browser was asked. One is one too many: by then the click is over, WebKit
  // rejects, and the student is never shown a prompt at all.
  const { askedAfter } = await pressed("denied");
  assert.equal(askedAfter, 0, "the VAPID key is still being fetched before the permission prompt");
});

test("closing the prompt without choosing is not a refusal", async () => {
  const { result } = await pressed("default");
  assert.equal(result, "dismissed", '"default" is being reported as a state the student has to undo in browser settings');
  const denied = await pressed("denied");
  assert.equal(denied.result, "denied", "a real refusal stopped being a refusal");
});

test("nothing is awaited between the press and the ask", () => {
  // The runtime check above proves it for the path it takes; this one is what
  // notices a new `await` added above the prompt on a path the stub misses —
  // a plan lookup, a second storage read, an analytics call.
  const at = CLIENT.indexOf("export async function enablePush(");
  assert.notEqual(at, -1, "enablePush is gone");
  const body = block(CLIENT, CLIENT.indexOf("{", at));
  const prompt = body.indexOf("await Notification.requestPermission()");
  assert.notEqual(prompt, -1, "enablePush no longer raises the browser's prompt");
  assert.doesNotMatch(body.slice(0, prompt), /await /, "something is awaited before the permission prompt");
});

test("the key that used to be fetched on the press is fetched on the screen", () => {
  assert.match(CLIENT, /export function primePushKey\(\): void/, "nothing fetches the key ahead of time");
  // Both surfaces that offer the button, because either one can be the first
  // the student sees: the session summary asks once, and the settings row is
  // where somebody who said no goes to change their mind.
  assert.match(ASK, /primePushKey\(\)/, "the session summary's offer never primes the key");
  assert.match(SETTINGS, /primePushKey\(\)/, "the settings row never primes the key");
});

test("a dismissal leaves both surfaces exactly as they were", () => {
  // The offer is still standing — the browser stored nothing and will ask
  // again — so neither screen may draw an answer over it.
  const at = ASK.indexOf("async function ask()");
  assert.notEqual(at, -1, "the summary's handler is gone");
  const handler = block(ASK, ASK.indexOf("{", at));
  const dismissed = /if \(result === "dismissed"\) return;/.exec(handler);
  assert.ok(dismissed, "the summary treats a dismissal as some other answer");
  assert.ok(dismissed.index < handler.indexOf('=== "on"'),
    "the dismissal is checked after the state has already been written");

  const sat = SETTINGS.indexOf("async function turnOnPush()");
  assert.notEqual(sat, -1, "the settings handler is gone");
  const turnOn = block(SETTINGS, SETTINGS.indexOf("{", sat));
  const branch = /else if \(result === "dismissed"\) \{([\s\S]*?)\n {6}\}/.exec(turnOn);
  assert.ok(branch, "the settings row has no branch for a dismissal, so it falls to the failure message");
  assert.equal(branch[1].trim(), "", `the settings row acts on a dismissal: ${branch[1].trim()}`);
});

test("a press that comes back with nothing says so", () => {
  // It used to return null. On a summary that is a panel vanishing under the
  // finger, which reads as a bug and teaches the student not to press it —
  // and "unavailable" covers a subscribe POST that failed on a train, which
  // is worth a second press.
  const at = ASK.indexOf("async function ask()");
  const handler = block(ASK, ASK.indexOf("{", at));
  const failed = /if \(result === "unavailable"\) \{\s*set(\w+)\(true\);/.exec(handler);
  assert.ok(failed, "an unavailable push still ends in silence");
  const held = new RegExp(`const \\[(\\w+), set${failed[1]}\\] = useState`).exec(ASK);
  assert.ok(held, `set${failed[1]} writes to somewhere the component never reads`);
  assert.match(ASK, new RegExp(`\\{${held[1]} && \\([\\s\\S]{0,300}t\\("pwa\\.remindFailed"\\)`),
    "the failure is recorded and never drawn");
  // And the offer survives it: the buttons are not inside the failure's own
  // branch, so the student can press again.
  assert.match(ASK, /void ask\(\)/);
});
