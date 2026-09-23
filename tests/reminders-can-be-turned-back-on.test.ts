/**
 * A switch with an off and no on.
 *
 * /settings had one control under Notifications: "Study reminders", writing
 * `profiles.reminders_enabled`. It reads as the email preference, and its hint
 * said so. It is not. `prefsVerdict` in lib/reminder-queue.ts is consulted by
 * the email run *and* by lib/push-send.ts, so turning that switch off silences
 * both channels — the switch is the master off for every reminder Stydra can
 * send, wearing the label of one of them.
 *
 * There was no matching on. Push is asked for exactly once, by the session
 * summary's `PushAsk`, and "Not now" is written to localStorage and honoured
 * forever after. So a student who declined once, or who turned the switch off
 * and later wanted the nudges back, had nowhere to go: the summary would not
 * ask again, and the only control on the settings page could not grant a
 * browser permission — a permission prompt has to be raised by a gesture, and
 * a switch that writes a database column is not that gesture.
 *
 * This matters more than a missing preference usually would, because push is
 * the reminder channel that does not depend on stydra.xyz's mail reputation.
 * It is the one that arrives.
 *
 * So: a second row that grants, a `forgetPushDismissed` that un-says the
 * permanent no, and a hint on the first switch that admits what it governs.
 * The first two are run rather than read; the rest is the wiring that has to
 * stay pointed at them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../lib/i18n/dictionaries/en";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

// Read inside the module rather than at import, but the client is built once
// and kept, so this has to be set before push-client pulls lib/supabase in.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";

/** A localStorage that behaves, installed for the length of one call. */
async function withStorage<T>(fn: (store: Map<string, string>) => Promise<T> | T): Promise<T> {
  const store = new Map<string, string>();
  const global = globalThis as Record<string, unknown>;
  const had = "localStorage" in global;
  const before = global.localStorage;
  global.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  try {
    return await fn(store);
  } finally {
    if (had) global.localStorage = before;
    else delete global.localStorage;
  }
}

const pushClient = async () => await import("../lib/push-client");

test("the no that was meant to be permanent can be taken back", async () => {
  // The round trip is the whole point: whatever key `rememberPushDismissed`
  // writes is the key `forgetPushDismissed` has to clear. Two functions each
  // building their own scoped name from the same base is exactly the shape
  // that drifts, and the symptom would be silent — the student presses the
  // button, grants permission, and the summary still never asks again.
  const { rememberPushDismissed, pushDismissed, forgetPushDismissed } = await pushClient();
  await withStorage(async (store) => {
    rememberPushDismissed("student-1");
    assert.equal(pushDismissed("student-1"), true);
    assert.equal(store.size, 1, "the dismissal was not stored");

    forgetPushDismissed("student-1");
    assert.equal(pushDismissed("student-1"), false, "the dismissal outlived the grant");
    assert.equal(store.size, 0, "something was left behind under another name");
  });
});

test("forgetting one student's answer does not answer for another", async () => {
  // Shared devices are the normal case for this app — a school laptop, a
  // sibling's phone. `scopedKey` is what keeps the two apart, and a clear that
  // ignored the scope would wipe the wrong person's choice.
  const { rememberPushDismissed, pushDismissed, forgetPushDismissed } = await pushClient();
  await withStorage(async () => {
    rememberPushDismissed("student-1");
    rememberPushDismissed("student-2");
    forgetPushDismissed("student-1");
    assert.equal(pushDismissed("student-1"), false);
    assert.equal(pushDismissed("student-2"), true, "the other student's dismissal was cleared too");
  });
});

test("a browser with no storage at all is survived, not thrown at", async () => {
  // Private mode denies localStorage by throwing on access, and this runs off
  // a button press on a page that has plenty else to do. Nothing was stored,
  // so nothing needs removing — but it must not take the handler down with it.
  const { forgetPushDismissed } = await pushClient();
  const global = globalThis as Record<string, unknown>;
  const before = global.localStorage;
  global.localStorage = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("denied"); },
    removeItem: () => { throw new Error("denied"); },
  };
  try {
    assert.doesNotThrow(() => forgetPushDismissed("student-1"));
  } finally {
    global.localStorage = before;
  }
});

test("turning study reminders off is what silences the notifications too", () => {
  // The claim the hint now makes about itself, checked against the code that
  // makes it true. If push ever stops consulting `prefsVerdict`, the switch
  // governs one channel again and the sentence under it is a lie.
  const sent = withoutComments(src("lib/push-send.ts"));
  assert.match(sent, /prefsVerdict/, "push no longer reads the reminder preference");

  const hint = en.settings.studyRemindersHint;
  assert.match(hint, /email/i, "the hint stopped naming the email");
  assert.match(hint, /notification/i, "the hint claims only the email, and it governs both");
});

test("the notifications panel has a control that can actually grant", () => {
  // A switch cannot raise a permission prompt — the browser wants a gesture,
  // and this is the gesture. The test is not that the word "button" appears:
  // it is that something in the rendered panel calls the handler, and that the
  // handler is the one that calls `enablePush`.
  const page = withoutComments(src("app/settings/page.tsx"));

  const at = page.indexOf("async function turnOnPush()");
  assert.notEqual(at, -1, "the grant handler is gone");
  const handler = block(page, page.indexOf("{", at));
  assert.match(handler, /await enablePush\(/, "the handler no longer asks for permission");

  const pressed = page.includes("void turnOnPush()");
  assert.ok(pressed, "nothing on the page presses it");
});

test("a grant is what clears the dismissal, not the press", () => {
  // The distinction is load-bearing. Clearing on the press would forget a "Not
  // now" that the student then repeated at the browser's own prompt, and the
  // session summary would be back asking a question already answered twice.
  const page = withoutComments(src("app/settings/page.tsx"));
  const at = page.indexOf("async function turnOnPush()");
  const handler = block(page, page.indexOf("{", at));

  const granted = handler.indexOf('=== "on"');
  assert.notEqual(granted, -1, "the handler stopped branching on the result");
  const body = block(handler, handler.indexOf("{", granted));
  assert.match(body, /forgetPushDismissed\(/, "a grant leaves the old refusal standing");

  const rest = handler.slice(handler.indexOf("{", granted) + body.length);
  assert.ok(!rest.includes("forgetPushDismissed("), "a refused or failed press also clears it");
});

test("every state the browser can be in says something, and says its own thing", () => {
  // `PushSupport` is a union, and the panel's ladder is the only place a
  // student learns why there is no button. A member added to the type and not
  // to the page renders an empty right-hand column: no button, no reason.
  const client = withoutComments(src("lib/push-client.ts"));
  const start = client.indexOf("export type PushSupport =");
  const members = client
    .slice(start, client.indexOf(";", start))
    .match(/"([a-z-]+)"/g)!
    .map((q) => q.slice(1, -1));
  assert.deepEqual(new Set(members), new Set(["unsupported", "ios-install-first", "denied", "ready", "on"]));

  const page = withoutComments(src("app/settings/page.tsx"));
  const panel = page.slice(page.indexOf("pushState !== null"));

  // Two of the five are the panel's two outcomes: already granted says so,
  // and can-be-asked draws the control.
  const granted = panel.slice(panel.indexOf('pushState === "on"'), panel.indexOf('pushState === "ready"'));
  assert.match(granted, /settings\.pushOn/, "a browser that already grants push is told nothing");
  const askable = panel.slice(panel.indexOf('pushState === "ready"'));
  assert.match(askable.slice(0, 600), /turnOnPush\(\)/, "the one state that can be asked is not offered the ask");

  // The other three are refusals, and they share one sentence slot. Naming a
  // state in a condition is not the same as saying anything true in its
  // branch: "denied" is a browser the student can talk round in their own
  // settings, "ios-install-first" is one that needs the app on the home screen
  // first, and "unsupported" is one where there is nothing to be done. A
  // ladder that sent all three to the same line would pass a test that only
  // looked for the word, and would tell two-thirds of the people reading it
  // to go somewhere that will not help.
  const refusals = panel.slice(panel.indexOf('pushState === "denied"'));
  const ladder = refusals.slice(0, refusals.indexOf(")"));
  const said = (ladder.match(/"[\w.]+\.[\w.]+"/g) ?? []).map((q) => q.slice(1, -1));
  assert.equal(said.length, 3, `the refusal ladder resolves to ${said.length} sentences, not 3`);
  assert.equal(new Set(said).size, 3, `two refusals share one sentence: ${said.join(", ")}`);
});

test("the reminder rows are one panel apart, not one above the other", () => {
  // Two controls that look alike and do different things. The second is a
  // one-way door — a browser permission is withdrawn in browser settings, not
  // here — so it is drawn as a button and not as a switch, and the two are
  // separated by a rule. This is the one piece of the layout worth pinning:
  // a second switch-shaped thing would promise an off it cannot honour.
  // Inside the panel, the way the locale test below finds its strings. The
  // first `pushState === "ready"` in the file is a hook now — the VAPID key is
  // fetched on the screen rather than on the press, because a browser counts a
  // click as over at the first await that reaches the network — and a slice
  // taken from there reads four hundred characters of loader.
  const page = withoutComments(src("app/settings/page.tsx"));
  const panel = page.slice(page.indexOf("pushState !== null"));
  const at = panel.indexOf("pushState === \"ready\"");
  assert.notEqual(at, -1, "the ready branch is gone");
  const control = panel.slice(at, at + 400);
  assert.ok(!/role="switch"/.test(control), "the grant is drawn as a switch it cannot reverse");
  assert.match(control, /<button/, "the grant is not a button");
});

test("the six strings the panel needs exist in every locale", async () => {
  // `Dictionary = typeof en` already makes a missing key a type error, so this
  // is about the keys being *reached*: a key nothing renders is dead weight,
  // and a `t()` call with no key is a raw identifier on screen.
  const page = withoutComments(src("app/settings/page.tsx"));
  const panel = page.slice(page.indexOf("pushState !== null"));
  const keys = ["pushReminders", "pushRemindersHint", "pushTurnOn", "pushOn", "pushUnsupported", "pushFailed"];
  for (const key of keys) {
    assert.ok(key in en.settings, `settings.${key} is missing from en`);
    const used = panel.includes(`settings.${key}`) || page.includes(`"settings.${key}"`);
    assert.ok(used, `settings.${key} is never rendered`);
  }
});
