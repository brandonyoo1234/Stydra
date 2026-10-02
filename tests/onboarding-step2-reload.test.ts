/**
 * A reload on onboarding's second step comes back to the second step.
 *
 * Step 2 asks a brand-new account for its notes, and on a phone fetching them
 * means leaving the tab. The tab that comes back is often a reloaded one — the
 * browser discarded it, or the student pulled down to refresh. `step` was
 * React state and so were the exam date and the subject, so the reload began
 * at step 1, read the username saved a minute earlier, and did what step 1
 * does with a named account: `router.replace(next ?? "/dashboard")`. Measured
 * on a local production build at 390×844, in English and in Sinhala: the
 * reload ended on /dashboard — "My packs", one button — with the date, the
 * subject, the subject box and the sample all gone.
 *
 * Three things hold it now, and this file holds each of them:
 *
 *  1. where a named account goes (`namedAccountDestination`) — its library is
 *     asked, an empty one means step 2, and `?next=` is never asked at all;
 *  2. what was typed (`saveOnboardingDraft` and its two siblings), in the
 *     tab's own store and under the account's own key;
 *  3. the screen's wiring to both, read as text because there is no DOM here —
 *     including that the restored step reports no second registration.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  clearOnboardingDraft,
  namedAccountDestination,
  readOnboardingDraft,
  saveOnboardingDraft,
} from "../lib/onboarding-draft";
import { TOPIC_MAX_CHARS } from "../lib/notes-limits";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ------------------------------------------------------------- the store */

/** A `sessionStorage` with nothing behind it but a Map, and a switch to break it. */
function tabStore() {
  const map = new Map<string, string>();
  const state = { broken: false };
  const refuse = () => { if (state.broken) throw new DOMException("refused", "SecurityError"); };
  const store = {
    getItem: (k: string) => { refuse(); return map.has(k) ? map.get(k)! : null; },
    setItem: (k: string, v: string) => { refuse(); map.set(k, String(v)); },
    removeItem: (k: string) => { refuse(); map.delete(k); },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
  Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
  return { map, state };
}

const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";
const TYPED = { exam: "2031-06-14", topic: "Photosynthesis: the light reactions" };

test("what was typed on step 2 comes back for the account that typed it", () => {
  tabStore();
  saveOnboardingDraft(ME, TYPED);
  assert.deepEqual(readOnboardingDraft(ME), TYPED);
  // Reading is not taking: a second reload in a row finds it again.
  assert.deepEqual(readOnboardingDraft(ME), TYPED);
});

test("one field alone is kept, and the other comes back empty", () => {
  tabStore();
  saveOnboardingDraft(ME, { exam: "", topic: "Organic chemistry" });
  assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "Organic chemistry" });
  saveOnboardingDraft(ME, { exam: "2031-06-14", topic: "" });
  assert.deepEqual(readOnboardingDraft(ME), { exam: "2031-06-14", topic: "" });
});

test("the draft is the account's: another account in the same tab reads nothing", () => {
  const { map } = tabStore();
  saveOnboardingDraft(ME, TYPED);
  assert.deepEqual(readOnboardingDraft(THEM), { exam: "", topic: "" });
  assert.equal([...map.keys()].every((k) => k.endsWith(ME)), true, "the key does not carry the account id");
  // And theirs does not replace mine.
  saveOnboardingDraft(THEM, { exam: "", topic: "Roman law" });
  assert.deepEqual(readOnboardingDraft(ME), TYPED);
});

test("with no account to key it to, nothing is written and nothing is read", () => {
  const { map } = tabStore();
  for (const nobody of [null, undefined, ""]) {
    saveOnboardingDraft(nobody, TYPED);
    assert.equal(map.size, 0, "a draft was stored under no account");
    assert.deepEqual(readOnboardingDraft(nobody), { exam: "", topic: "" });
  }
});

test("clearing forgets it, and only for that account", () => {
  const { map } = tabStore();
  saveOnboardingDraft(ME, TYPED);
  saveOnboardingDraft(THEM, TYPED);
  clearOnboardingDraft(ME);
  assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "" });
  assert.deepEqual(readOnboardingDraft(THEM), TYPED);
  assert.equal(map.size, 1);
});

test("emptying both fields removes the entry instead of storing two empty strings", () => {
  const { map } = tabStore();
  saveOnboardingDraft(ME, TYPED);
  saveOnboardingDraft(ME, { exam: "", topic: "" });
  assert.equal(map.size, 0);
});

test("a stored draft is shape-checked before it reaches the fields", () => {
  const { map } = tabStore();
  saveOnboardingDraft(ME, TYPED);
  const key = [...map.keys()][0];

  // A date the date input cannot show is no date.
  for (const exam of ["14/06/2031", "2031-6-14", "soon", "2031-06-14T00:00:00Z"]) {
    map.set(key, JSON.stringify({ exam, topic: "Kept" }));
    assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "Kept" }, `kept the date ${exam}`);
  }
  // The subject box has a maxLength, and the stored copy respects it.
  map.set(key, JSON.stringify({ exam: "2031-06-14", topic: "x".repeat(TOPIC_MAX_CHARS + 50) }));
  assert.equal(readOnboardingDraft(ME).topic.length, TOPIC_MAX_CHARS);
  // Wrong types, the wrong shape, and not JSON at all.
  for (const raw of ['{"exam":20310614,"topic":["a"]}', "null", "[]", '"text"', "{not json"]) {
    map.set(key, raw);
    assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "" }, `trusted ${raw}`);
  }
});

test("a browser that refuses storage costs the draft and nothing else", () => {
  const { state } = tabStore();
  state.broken = true;
  assert.doesNotThrow(() => saveOnboardingDraft(ME, TYPED));
  assert.doesNotThrow(() => clearOnboardingDraft(ME));
  assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "" });

  // No `sessionStorage` at all, and one whose very property throws.
  Object.defineProperty(globalThis, "sessionStorage", { value: undefined, configurable: true });
  assert.doesNotThrow(() => saveOnboardingDraft(ME, TYPED));
  assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "" });
  Object.defineProperty(globalThis, "sessionStorage", {
    get() { throw new DOMException("blocked", "SecurityError"); },
    configurable: true,
  });
  assert.doesNotThrow(() => saveOnboardingDraft(ME, TYPED));
  assert.doesNotThrow(() => clearOnboardingDraft(ME));
  assert.deepEqual(readOnboardingDraft(ME), { exam: "", topic: "" });
});

/* ------------------------------------------------- where a named account goes */

/** A library read that answers `owns` and counts how often it was asked. */
function library(owns: boolean | null | Error) {
  const asked = { times: 0 };
  const read = async () => {
    asked.times++;
    if (owns instanceof Error) throw owns;
    return owns;
  };
  return { asked, read };
}

test("a named account that owns no pack is on step 2, not on its way to the dashboard", async () => {
  const { asked, read } = library(false);
  assert.equal(await namedAccountDestination(null, read), null);
  assert.equal(asked.times, 1);
});

test("a named account that owns a pack goes to the dashboard, as it always did", async () => {
  const { asked, read } = library(true);
  assert.equal(await namedAccountDestination(null, read), "/dashboard");
  assert.equal(asked.times, 1);
});

test("a library read that failed is not an empty library: the dashboard, not step 2", async () => {
  assert.equal(await namedAccountDestination(null, library(null).read), "/dashboard");
  assert.equal(await namedAccountDestination(undefined, library(new Error("offline")).read), "/dashboard");
});

test("`next` wins whatever the library holds, and the library is never asked", async () => {
  for (const owns of [false, true, null, new Error("offline")]) {
    const { asked, read } = library(owns);
    assert.equal(await namedAccountDestination("/pack/5", read), "/pack/5");
    assert.equal(asked.times, 0, "an account that came for a pack was made to wait on a read about its library");
  }
});

/* --------------------------------------------------------- the screen's wiring */

const page = withoutComments(src("app/onboarding/page.tsx"));

/** The body of `if (row?.username) { … }` in the mount effect. */
function namedBranch(): string {
  const at = page.indexOf("if (row?.username)");
  assert.notEqual(at, -1, "the mount effect no longer branches on a saved username");
  return block(page, page.indexOf("{", at));
}

test("the screen asks where a named account goes before it sends it anywhere", () => {
  const body = namedBranch();
  const ask = body.indexOf("await namedAccountDestination(next, () => ownsAnyPack(supabase, user.id))");
  const leave = body.indexOf("router.replace(");
  assert.notEqual(ask, -1, "the username branch does not consult pack ownership");
  assert.notEqual(leave, -1);
  assert.ok(ask < leave, "the redirect runs before the library has been asked");
  // One way out, and it is the answer — not the unconditional redirect the
  // reload used to take.
  assert.equal(body.split("router.replace(").length - 1, 1);
  assert.match(body, /if \(destination !== null\) \{ router\.replace\(destination\); return; \}/);
  assert.doesNotMatch(page, /router\.replace\(next \?\? "\/dashboard"\)/);
});

test("the restored step 2 has the name, the account and what was typed", () => {
  const body = namedBranch();
  const after = body.slice(body.indexOf("router.replace("));
  for (const line of [
    "const draft = readOnboardingDraft(user.id);",
    "setUsername(row.username);",
    "setExamInput(draft.exam);",
    "setTopic(draft.topic);",
    "setUserId(user.id);",
    "setStep(2);",
  ]) {
    assert.ok(after.includes(line), `the restored step 2 is missing: ${line}`);
  }
  // It ends there: the step-1 suggestion below must not overwrite the name.
  assert.match(after, /setStep\(2\);[\s\S]*return;\s*\}$/);
});

test("the restored step 2 reports no registration", () => {
  const body = namedBranch();
  assert.doesNotMatch(body, /\btrack\(|markRegistered\(|complete_registration/);
  // One reporter on this screen, and it is the save.
  assert.equal(page.split('track("complete_registration"').length - 1, 1);
  const save = page.indexOf("async function runSaveUsername()");
  const report = page.indexOf('track("complete_registration"');
  assert.ok(save !== -1 && report > save, "the registration is no longer reported from the username save");
  assert.ok(report > page.indexOf("if (row?.username)") + namedBranch().length);
});

test("both fields write the draft as they change, each with the other's current value", () => {
  assert.match(
    page,
    /setExamInput\(e\.target\.value\);\s*saveOnboardingDraft\(userId, \{ exam: e\.target\.value, topic \}\);/,
  );
  assert.match(
    page,
    /setTopic\(e\.target\.value\);\s*saveOnboardingDraft\(userId, \{ exam: examInput, topic: e\.target\.value \}\);/,
  );
});

test("leaving step 2 forgets the draft; a reload, which runs no cleanup, does not", () => {
  assert.match(
    page,
    /useEffect\(\(\) => \{\s*if \(step !== 2 \|\| !userId\) return;\s*return \(\) => clearOnboardingDraft\(userId\);\s*\}, \[step, userId\]\);/,
  );
  // Nothing else on the screen clears it — in particular not the mount effect,
  // which is the code a reload runs.
  assert.equal(page.split("clearOnboardingDraft(").length - 1, 1);
});
