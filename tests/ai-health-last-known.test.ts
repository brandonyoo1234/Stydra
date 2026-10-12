/**
 * The health check stops being something a screen waits on.
 *
 * w57 made two screens depend on /api/health/ai, and both then waited for it
 * in a way a visitor could see.
 *
 * The dashboard's nudge and the pack page's Pro offer were not drawn until the
 * route had answered. The route may take twenty seconds to give up, so on a
 * healthy day with a slow check the one card that asks a free student to pay
 * was missing for twenty seconds, and an answer the tab already held (kept two
 * minutes) still arrived after the first paint.
 *
 * /upgrade's outage line was let in by scrolling the page by its height, so
 * the plan cards stay under a thumb. That is right for a line that lands on a
 * screen somebody is reading. It was also done for a line that was there from
 * the start, so every load of the pricing page during an outage ended scrolled
 * 66 to 134 px with its heading off the top.
 *
 * What is held here:
 *
 *  - the last answer. A tab that has heard one in the last six hours starts
 *    from it, said before the watcher returns, and asks again all the same.
 *    Past six hours it is nothing. `aiHealth()` never answers from it.
 *  - the patience. An offer waits 2.5 s for a first answer and then reads the
 *    silence as "unknown", which draws. A "down" that comes later still takes
 *    the offer back. An outage is never said on silence.
 *  - the first frame. Until the screen has been drawn once, the hold reads
 *    nothing and scrolls nothing; after it, exactly as before.
 *  - the wiring, read from the source.
 */
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

import {
  AI_HEALTH_TTL_MS, LAST_KNOWN_MS, OFFER_PATIENCE_MS, aiHealth, forgetAiHealth, lastKnown, offerClear,
  watchAiVerdict, type AiHealth,
} from "../lib/use-ai-health";
import { holdSteps } from "../lib/hold-still";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOW = 1_700_000_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const KEY = "stydra-ai-health";

const realFetch = globalThis.fetch;
const hadStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
const hadDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

let asked = 0;
/** Answers the request that is out. Until it is called the route is hanging. */
let answerNow: (status: number, body: unknown) => void = () => {};
let kept = new Map<string, string>();

const landed = async () => { for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r)); };
const store = (v: unknown, at: unknown) => void kept.set(KEY, JSON.stringify({ v, at }));

beforeEach(() => {
  asked = 0;
  kept = new Map();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
  });
  globalThis.fetch = (() => {
    asked++;
    return new Promise<Response>((resolve) => {
      answerNow = (status, body) =>
        resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
    });
  }) as typeof fetch;
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
  forgetAiHealth();
});

afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
  forgetAiHealth();
  if (hadDocument) Object.defineProperty(globalThis, "document", hadDocument);
  else delete (globalThis as { document?: unknown }).document;
  if (hadStorage) Object.defineProperty(globalThis, "sessionStorage", hadStorage);
  else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

// ── the last answer ──────────────────────────────────────────────────────────

test("the tab's last answer is read past its two minutes, and not past six hours", () => {
  store("down", NOW - 10 * MIN);
  assert.equal(lastKnown(NOW), "down");
  store("ok", NOW - 10 * MIN);
  assert.equal(lastKnown(NOW), "ok");
  store("down", NOW - 5 * HOUR);
  assert.equal(lastKnown(NOW), "down");

  // Seven hours old says nothing about now, and the bound itself is outside.
  store("down", NOW - 7 * HOUR);
  assert.equal(lastKnown(NOW), null);
  store("down", NOW - LAST_KNOWN_MS);
  assert.equal(lastKnown(NOW), null);
  store("down", NOW - LAST_KNOWN_MS + 1);
  assert.equal(lastKnown(NOW), "down");

  // The same refusals the two-minute reading makes: a clock that went back, an
  // answer that was never kept, and junk.
  store("down", NOW + 1);
  assert.equal(lastKnown(NOW), null);
  store("unknown", NOW - MIN);
  assert.equal(lastKnown(NOW), null);
  store("down", "yesterday");
  assert.equal(lastKnown(NOW), null);
  kept.set(KEY, "{");
  assert.equal(lastKnown(NOW), null);
  kept.clear();
  assert.equal(lastKnown(NOW), null);

  assert.ok(LAST_KNOWN_MS > AI_HEALTH_TTL_MS);
  assert.ok(LAST_KNOWN_MS >= HOUR && LAST_KNOWN_MS <= 12 * HOUR);
});

test("storage that throws is nothing kept", () => {
  const boom = () => { throw new DOMException("denied", "SecurityError"); };
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: boom, setItem: boom, removeItem: boom } });
  assert.equal(lastKnown(NOW), null);
});

test("an answer older than two minutes is never what the question is answered from", async () => {
  store("ok", NOW - 10 * MIN);
  const answer = aiHealth(NOW);
  assert.equal(asked, 1);
  answerNow(503, { ok: false });
  assert.equal(await answer, "down");
});

test("a screen starts from the last answer before the watcher returns, asks anyway, and takes the new answer", async () => {
  store("down", NOW - 10 * MIN);
  const heard: AiHealth[] = [];
  const stop = watchAiVerdict((v) => heard.push(v));
  // Said synchronously: a caller in a layout effect has it before the paint.
  assert.deepEqual(heard, ["down"]);
  assert.equal(asked, 1);
  answerNow(200, { ok: true });
  await landed();
  assert.deepEqual(heard, ["down", "ok"]);
  stop();
});

test("a last answer of ok clears an offer at once, with the route still hanging", async () => {
  store("ok", NOW - 10 * MIN);
  const heard: AiHealth[] = [];
  const stop = watchAiVerdict((v) => heard.push(v), OFFER_PATIENCE_MS);
  assert.deepEqual(heard, ["ok"]);
  assert.equal(offerClear(heard.at(-1) ?? null), true);
  // The patience has nothing to add to an answer already given.
  mock.timers.tick(OFFER_PATIENCE_MS * 4);
  await landed();
  assert.deepEqual(heard, ["ok"]);
  assert.equal(asked, 1);
  stop();
});

test("a last answer of down withholds the offer through a hanging route, past the patience", async () => {
  store("down", NOW - 10 * MIN);
  const heard: AiHealth[] = [];
  const stop = watchAiVerdict((v) => heard.push(v), OFFER_PATIENCE_MS);
  mock.timers.tick(OFFER_PATIENCE_MS * 4);
  await landed();
  assert.deepEqual(heard, ["down"]);
  assert.equal(offerClear(heard.at(-1) ?? null), false);
  stop();
});

test("nothing kept, or kept seven hours ago, says nothing until the route does", async () => {
  for (const at of [null, NOW - 7 * HOUR]) {
    kept.clear();
    forgetAiHealth();
    if (at !== null) store("down", at);
    const before = asked;
    const heard: AiHealth[] = [];
    const stop = watchAiVerdict((v) => heard.push(v));
    assert.deepEqual(heard, []);
    assert.equal(asked, before + 1);
    answerNow(200, { ok: true });
    await landed();
    assert.deepEqual(heard, ["ok"]);
    stop();
  }
});

// ── the patience ─────────────────────────────────────────────────────────────

test("an offer is clear once the patience is up on a route that never answers, and not a millisecond before", async () => {
  const heard: AiHealth[] = [];
  const clear = () => offerClear(heard.at(-1) ?? null);
  const stop = watchAiVerdict((v) => heard.push(v), OFFER_PATIENCE_MS);
  assert.equal(clear(), false);
  mock.timers.tick(OFFER_PATIENCE_MS - 1);
  await landed();
  assert.deepEqual(heard, []);
  assert.equal(clear(), false);
  mock.timers.tick(1);
  assert.deepEqual(heard, ["unknown"]);
  assert.equal(clear(), true);
  // Said once, and the silence is not kept as an answer for the next screen.
  mock.timers.tick(60_000);
  assert.deepEqual(heard, ["unknown"]);
  assert.equal(kept.has(KEY), false);
  assert.equal(asked, 1);
  stop();
  // A beat a student does not notice, and nowhere near the route's deadline.
  assert.ok(OFFER_PATIENCE_MS >= 1_000 && OFFER_PATIENCE_MS <= 4_000);
});

test("a down that arrives after the patience takes the offer back", async () => {
  const heard: AiHealth[] = [];
  const stop = watchAiVerdict((v) => heard.push(v), OFFER_PATIENCE_MS);
  mock.timers.tick(OFFER_PATIENCE_MS);
  assert.equal(offerClear(heard.at(-1) ?? null), true);
  answerNow(503, { ok: false });
  await landed();
  assert.deepEqual(heard, ["unknown", "down"]);
  assert.equal(offerClear(heard.at(-1) ?? null), false);
  stop();
});

test("an answer inside the patience is the only thing said", async () => {
  for (const [status, body, verdict] of [[200, { ok: true }, "ok"], [503, { ok: false }, "down"]] as const) {
    forgetAiHealth();
    const heard: AiHealth[] = [];
    const stop = watchAiVerdict((v) => heard.push(v), OFFER_PATIENCE_MS);
    mock.timers.tick(400);
    answerNow(status, body);
    await landed();
    mock.timers.tick(OFFER_PATIENCE_MS);
    assert.deepEqual(heard, [verdict]);
    stop();
  }
});

test("without a patience, silence is never an answer: an outage line is not drawn or withheld on it", async () => {
  const heard: AiHealth[] = [];
  const stop = watchAiVerdict((v) => heard.push(v));
  mock.timers.tick(10 * MIN);
  await landed();
  assert.deepEqual(heard, []);
  stop();
});

test("leaving the screen takes the patience with it", async () => {
  const heard: AiHealth[] = [];
  const stop = watchAiVerdict((v) => heard.push(v), OFFER_PATIENCE_MS);
  mock.timers.tick(OFFER_PATIENCE_MS - 1);
  stop();
  mock.timers.tick(60_000);
  answerNow(503, { ok: false });
  await landed();
  assert.deepEqual(heard, []);
});

// ── the first frame ──────────────────────────────────────────────────────────

/** A box whose place on the screen the test moves, and a page that records what it was scrolled by. */
function screen(top: number) {
  const calls: number[] = [];
  const box = { top, getBoundingClientRect() { return { top: box.top }; } };
  const steps = holdSteps({ scrollBy: (how) => { calls.push(how.top); } });
  return { box, calls, steps };
}

test("a line wanted before the first frame is let in without the page being scrolled", () => {
  const { box, calls, steps } = screen(184);
  // The mount: the line is wanted, goes in, and pushes the cards down 88.
  steps.before(box);
  box.top = 272;
  assert.equal(steps.after(box), 0);
  assert.deepEqual(calls, []);
});

test("a line that arrives after the first frame is still corrected, and so is its leaving", () => {
  const { box, calls, steps } = screen(184);
  // The mount, with nothing wanted: the correction pass runs and finds nothing.
  assert.equal(steps.after(box), 0);
  steps.frame();
  // The answer lands a second later.
  steps.before(box);
  box.top = 272;
  assert.equal(steps.after(box), 88);
  // The outage ends and the line is taken back.
  steps.before(box);
  box.top = 184;
  assert.equal(steps.after(box), -88);
  assert.deepEqual(calls, [88, -88]);
});

test("a line there from the start is corrected when it leaves a screen that has been seen", () => {
  const { box, calls, steps } = screen(184);
  steps.before(box);
  box.top = 272;
  steps.after(box);
  steps.frame();
  steps.before(box);
  box.top = 184;
  assert.equal(steps.after(box), -88);
  assert.deepEqual(calls, [-88]);
});

test("one reading corrects once, and no reading corrects nothing", () => {
  const { box, calls, steps } = screen(184);
  steps.frame();
  steps.before(box);
  box.top = 272;
  assert.equal(steps.after(box), 88);
  // A second pass with no reading in between, the box having moved for some other reason.
  box.top = 300;
  assert.equal(steps.after(box), 0);
  // Nothing to hold: nothing read, nothing scrolled.
  steps.before(null);
  assert.equal(steps.after(box), 0);
  assert.deepEqual(calls, [88]);
});

// ── the wiring ───────────────────────────────────────────────────────────────

const hook = withoutComments(src("lib/use-ai-health.ts"));
const still = withoutComments(src("lib/hold-still.ts"));

test("the verdict starts null and is told in a layout effect, so the first render matches the server's", () => {
  const verdict = hook.slice(hook.indexOf("export function useAiVerdict("), hook.indexOf("export function offerClear("));
  assert.match(verdict, /useState<AiHealth \| null>\(null\)/);
  assert.match(verdict, /useLayoutEffect\(\(\) => \{\s*if \(!when\) return;\s*return watchAiVerdict\(setHeard, patienceMs\);\s*\}, \[when, patienceMs\]\);/);
  assert.doesNotMatch(hook, /\buseEffect\b/);
  // The last answer is read in the watcher, never while rendering.
  assert.equal(hook.split("lastKnown(").length - 1, 2);
  const watch = hook.slice(hook.indexOf("export function watchAiVerdict("), hook.indexOf("export function useAiVerdict("));
  assert.match(watch, /const kept = lastKnown\(\);\s*if \(kept\) say\(kept\);/);
  assert.match(watch, /const stop = watchAiHealth\(say\);/);
  assert.match(watch, /clearTimeout\(patience\);\s*stop\(\);/);
});

test("only the offer is patient: the outage line waits for the route or the last answer", () => {
  const offer = hook.slice(hook.indexOf("export function useOfferClear("), hook.indexOf("export function useAiDown("));
  assert.match(offer, /return offerClear\(useAiVerdict\(when, OFFER_PATIENCE_MS\)\);/);
  const down = hook.slice(hook.indexOf("export function useAiDown("));
  assert.match(down, /return useAiVerdict\(when\) === "down";/);
  assert.equal(hook.split("OFFER_PATIENCE_MS").length - 1, 2);
  // The memo that makes two screens one GET is still two minutes, not six hours.
  const ask = hook.slice(hook.indexOf("export function aiHealth("), hook.indexOf("export function forgetAiHealth("));
  assert.match(ask, /const kept = stored\(now\);/);
  assert.doesNotMatch(ask, /lastKnown|LAST_KNOWN_MS/);
});

test("the hold learns of the first frame from the browser, and reads through the steps", () => {
  const body = still.slice(still.indexOf("export function useHeldStill("));
  assert.match(body, /const \[steps\] = useState\(\(\) => holdSteps\(\)\);/);
  assert.match(body, /useLayoutEffect\(\(\) => \{\s*const id = requestAnimationFrame\(steps\.frame\);\s*return \(\) => cancelAnimationFrame\(id\);\s*\}, \[steps\]\);/);
  assert.match(body, /if \(on === want\) return;\s*steps\.before\(held\.current\);\s*setOn\(want\);/);
  assert.match(body, /steps\.after\(held\.current\);\s*\}, \[on, held, steps\]\);/);
  // The frame is registered before the pass that may read, in source order,
  // which is the order React runs a component's layout effects in.
  assert.ok(body.indexOf("requestAnimationFrame(") < body.indexOf("steps.before("));
  assert.doesNotMatch(body, /\buseEffect\(|topOf\(|useRef/);
  const steps = still.slice(still.indexOf("export function holdSteps("), still.indexOf("export function useHeldStill("));
  assert.match(steps, /was = drawn \? topOf\(el\) : null;/);
});
