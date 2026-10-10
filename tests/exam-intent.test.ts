/**
 * The exam date that is answered on one screen and written on another.
 *
 * Onboarding asks "when is your exam?" before there is a pack to attach the
 * answer to — `exam_dates` is keyed (user_id, pack_id) — so the answer waits in
 * this browser and lands on the first pack /upload saves. That gap is the whole
 * risk, and none of it is visible in a type check:
 *
 *  - the wait has no upper bound, so a date can go by while it is parked;
 *  - it is written on the shared school computer this app keeps being written
 *    for, where the next student must not inherit somebody else's deadline;
 *  - a browser that silently drops writes turns "we kept it" into a lie, and
 *    the screen only claims to have kept it when it did.
 *
 * A date behind today is the one that costs something. `studyPlanDays` counts
 * backwards from it and the pack page's countdown counts down to it, so an
 * exam already sat produces a plan for no days and a countdown at zero — see
 * tests/plan-for-an-exam-already-sat.test.ts.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EXAM_INTENT_KEY, clearExamIntent, readExamIntent, saveExamIntent } from "../lib/exam-intent";
import { scopedKey } from "../lib/user-scope";
import { forgetAccount } from "../lib/store-sweep";
import { localDateKey } from "../lib/dates";
import { block, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const USER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";
const OTHER = "b1946ac9-2eb1-4a7d-9c6e-9f1a7a2b3c4d";
const MINE = scopedKey(EXAM_INTENT_KEY, USER)!;

/** Relative to today, because "past" and "ahead" are the only dates this file has opinions about. */
function daysFromNow(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localDateKey(d);
}

const SOON = daysFromNow(14);
const GONE = daysFromNow(-1);

/** Node has no Web Storage. `fail` is the private window and the full disk. */
function installStorage(): { store: Map<string, string>; fail: (on: boolean) => void } {
  const store = new Map<string, string>();
  let failing = false;
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failing) throw new DOMException("quota", "QuotaExceededError");
      store.set(k, String(v));
    },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failing = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

test("the date given at onboarding is the date the first pack gets", () => {
  assert.equal(saveExamIntent(USER, SOON), true);
  assert.equal(storage.store.get(MINE), SOON, "under this account's key, not a shared one");
  assert.equal(readExamIntent(USER), SOON);
});

test("the next student on the same computer does not inherit the exam", () => {
  saveExamIntent(USER, SOON);

  assert.equal(readExamIntent(OTHER), null);
  assert.equal(readExamIntent(USER), SOON, "and the first student still has theirs");
});

test("an exam already sat is refused rather than parked", () => {
  assert.equal(saveExamIntent(USER, GONE), false);
  assert.equal(storage.store.size, 0);
});

test("a date that goes by while it waits is dropped, not written", () => {
  // The unbounded wait: answered on the 3rd, tab closed, back in May. Planted
  // directly because `saveExamIntent` is what refuses to create this state.
  storage.store.set(MINE, GONE);

  assert.equal(readExamIntent(USER), null);
  assert.equal(storage.store.has(MINE), false, "and it is not left to be re-read next time");
});

test("anything that isn't a day is not a date", () => {
  for (const junk of ["", "tomorrow", "2026", "03/04/2026"]) {
    assert.equal(saveExamIntent(USER, junk), false, junk);
  }
  assert.equal(storage.store.size, 0);
});

test("a browser that won't hold it says so", () => {
  // Onboarding reads the answer: the student is never told the date is kept by
  // a store that threw the write away. /upload asks again where the pack is.
  storage.fail(true);
  assert.equal(saveExamIntent(USER, SOON), false);
});

test("signed out with no account, there is nowhere to put it", () => {
  assert.equal(saveExamIntent(null, SOON), false);
  assert.equal(storage.store.size, 0);
  assert.equal(readExamIntent(null), null);
});

test("the write that consumes it clears it, so it lands on one pack only", () => {
  saveExamIntent(USER, SOON);
  clearExamIntent(USER);

  assert.equal(readExamIntent(USER), null);
  assert.equal(storage.store.has(MINE), false);
});

test("deleting the account takes the exam with it", () => {
  saveExamIntent(USER, SOON);
  saveExamIntent(OTHER, SOON);

  forgetAccount(USER);

  assert.equal(readExamIntent(USER), null);
  assert.equal(readExamIntent(OTHER), SOON, "the other account on this device is untouched");
});

// ── the third door: "Study a ready-made pack" ─────────────────────────────
//
// Onboarding's step 2 has three ways out. "Create" and "Build from a topic"
// each stash the date on the way; the ready-made pack did not, so the student
// who answered the one question the screen asks and had no notes to hand lost
// the answer. components/DemoPackOffer has no business knowing about exams
// (it is on /upload twice as well), so it takes an `onOpen` and onboarding
// passes the stash.

const OFFER = withoutComments(src("components/DemoPackOffer.tsx"));
const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));

type Insert = () => Promise<{ data: { id: number } | null; error: unknown }>;

/** `runOpenDemoPack` as the component wrote it, with its surroundings handed in. */
async function openOffer(over: { userId?: string | null; onOpen?: (() => void) | undefined; insert?: Insert }): Promise<string[]> {
  const at = OFFER.indexOf("async function runOpenDemoPack(");
  assert.ok(at >= 0, "runOpenDemoPack is gone from components/DemoPackOffer.tsx");
  const body = block(OFFER, OFFER.indexOf("{", at)).slice(1, -1);
  const log: string[] = [];
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
    ...source: string[]
  ) => (...args: unknown[]) => Promise<void>;
  const run = new AsyncFunction(
    "userId", "onOpen", "setOpening", "setFailed", "demoPack", "locale", "insertDemoPack", "supabase", "router", "console", body,
  );
  await run(
    "userId" in over ? over.userId : USER,
    "onOpen" in over ? over.onOpen : () => void log.push("onOpen"),
    (v: boolean) => void log.push(`opening=${v}`),
    (v: boolean) => void log.push(`failed=${v}`),
    async () => ({ title: "sample" }),
    "en",
    async () => {
      log.push("insert");
      return over.insert ? over.insert() : { data: { id: 7 }, error: null };
    },
    {},
    { push: (to: string) => void log.push(`push ${to}`) },
    { error: () => {} },
  );
  return log;
}

test("the ready-made pack tells its screen it was pressed, before the sample is written", async () => {
  const log = await openOffer({});
  assert.equal(log.filter((l) => l === "onOpen").length, 1, "the screen is told once per press");
  assert.ok(log.indexOf("onOpen") < log.indexOf("insert"), "and before the insert, so a failed sample still kept the answer");
  assert.ok(log.includes("push /pack/7?study=1&sample=1"), "the pack still opens where it always did");
});

test("a failed sample insert still told the screen, and still says it failed", async () => {
  const log = await openOffer({ insert: async () => ({ data: null, error: { message: "boom" } }) });
  assert.ok(log.includes("onOpen"), "the screen was not told");
  assert.ok(log.includes("failed=true"), "the failure line is not drawn");
  assert.equal(log.some((l) => l.startsWith("push ")), false, "a pack that was not written is opened");
});

test("a screen whose onOpen throws does not cost the student the pack", async () => {
  const log = await openOffer({
    onOpen: () => {
      throw new Error("storage is off");
    },
  });
  assert.ok(log.includes("insert"), "the throw stopped the insert");
  assert.ok(log.includes("push /pack/7?study=1&sample=1"));
  assert.equal(log.includes("failed=true"), false, "the screen's own throw is shown as a failed sample");
});

test("the two /upload offers pass nothing and open as before, and nobody signed in runs nothing", async () => {
  const bare = await openOffer({ onOpen: undefined });
  assert.ok(bare.includes("push /pack/7?study=1&sample=1"));
  const nobody = await openOffer({ userId: null });
  assert.deepEqual(nobody, [], "a press with no account reached the screen's callback or the insert");
  const UPLOAD = withoutComments(src("app/upload/page.tsx"));
  assert.equal(UPLOAD.split("<DemoPackOffer").length - 1, 2);
  assert.equal(UPLOAD.split("<DemoPackOffer userId={userId} />").length - 1, 2, "/upload hands the offer something on the way out");
});

/** What onboarding hands the offer as `onOpen`, as an expression. */
function onboardingOnOpen(): string {
  const at = ONBOARDING.indexOf("<DemoPackOffer");
  assert.ok(at >= 0, "onboarding stopped offering the ready-made pack");
  assert.equal(ONBOARDING.indexOf("<DemoPackOffer", at + 1), -1, "onboarding offers it twice");
  const offer = tag(ONBOARDING, at);
  const prop = offer.indexOf("onOpen={");
  assert.ok(prop >= 0, "onboarding's ready-made pack door leaves without the exam date");
  return block(offer, offer.indexOf("{", prop)).slice(1, -1);
}

test("onboarding's ready-made pack door keeps the date the student typed, and only a typed one", () => {
  // Run, not read, with the real stash underneath: the same guard written the
  // wrong way round drops every date and reads almost the same.
  const press = (examInput: string) =>
    (new Function("examInput", "saveExamIntent", "userId", `return (${onboardingOnOpen()});`)(
      examInput, saveExamIntent, USER,
    ) as () => void)();

  press("");
  assert.equal(storage.store.size, 0, "an empty date field stored something");

  press(SOON);
  assert.equal(storage.store.get(MINE), SOON, "the date typed on step 2 is not waiting for the first pack");
  assert.equal(readExamIntent(USER), SOON);
  assert.equal(readExamIntent(OTHER), null, "it is waiting for somebody else too");
});

test("the date waits for the student's own first pack, never the sample row", () => {
  // The offer and the shared insert know nothing about exams; the stash is the
  // screen's, and /upload's reader runs only once a pack of their own is saved.
  assert.doesNotMatch(OFFER, /exam/i, "the offer writes or reads an exam date itself");
  assert.doesNotMatch(withoutComments(src("lib/open-demo-pack.ts")), /exam/i, "the sample insert carries an exam date");
});

test("dating the sample is only the answer to onboarding's question while the sample is the one pack they have", () => {
  // The pack screen kept the sample's exam date for the first pack of their
  // own under `isSample` alone. A student with packs already who reopened the
  // sample and dated it was planning the sample; the day then landed on
  // whatever they uploaded next, a different subject's exam. `ownsOtherPack`
  // is the read the same screen already makes, and null (not answered, or a
  // read that failed) is not a no.
  const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
  const calls = [...PACK.matchAll(/^.*saveExamIntent\(.*$/gm)].map((m) => m[0].trim());
  assert.deepEqual(calls, ["if (isSample && ownsOtherPack === false) saveExamIntent(userId, date);"]);
});
