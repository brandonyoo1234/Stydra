/**
 * An AI outage is said to be ours, on the two screens where silence costs most.
 *
 * On 2026-10-12 production's Anthropic credit ran out and every AI route
 * answered `ai_unavailable` for hours. /api/health/ai knew, and only a
 * workflow asked it. /upgrade went on showing two live checkout buttons and no
 * word of it, so the first sale would have been a plan whose first Generate
 * fails; /upload answered every press with "Couldn't reach the AI just now.
 * Try again in a moment.", which reads as the student's own connection.
 *
 * What is held here:
 *
 *  - the verdict. Only the route's own 503 `{ ok: false }` is "down". A
 *    dropped request, a 500 and a body that is not the route's are "unknown",
 *    and a screen draws "unknown" as it draws "ok": a health check nobody
 *    could read is not news about the AI.
 *  - the cost. One GET per tab per two minutes, across both screens and
 *    across a reload, and none at all on /upload until an AI failure is on
 *    screen.
 *  - the end of it. A "down" is asked again when its two minutes are up and
 *    when the tab comes back to the front, so a tab left open stops saying
 *    "paused" once the route says otherwise; nothing else is ever re-asked.
 *  - the screens that sell. /upgrade's line is in the flow above the cards and
 *    the page is scrolled by as far as it pushed, so its late arrival moves no
 *    Buy button and it lies over nothing: not the top bar, not the tab bar.
 *    The dashboard's nudge and the pack page's Pro offer are not drawn or
 *    counted while the AI is down, nor before there is an answer, so neither
 *    is painted and then pulled; the quota wall stays and says the same
 *    sentence above its button. How long "before there is an answer" may
 *    last, and what a reload starts from, is tests/ai-health-last-known.test.ts.
 *  - the wiring, read from the source: who asks, when, and what is drawn.
 *  - the two sentences, in all ten languages.
 */
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

import {
  AI_HEALTH_PATH, AI_HEALTH_TTL_MS, aiHealth, forgetAiHealth, isAiOutageCode, readAiHealth,
  offerClear, watchAiHealth, type AiHealth,
} from "../lib/use-ai-health";
import { holdStill, topOf } from "../lib/hold-still";
import { LOCALES } from "../lib/i18n/config";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Every code a route can send, read from the table the client translates on. */
const CODE_KEYS_FOR_TEST = (() => {
  const api = src("lib/api-response.ts");
  const table = api.slice(api.indexOf("const CODE_KEYS"), api.indexOf("\n};", api.indexOf("const CODE_KEYS")));
  return [...table.matchAll(/^  ([a-z_]+): "/gm)].map((m) => m[1]);
})();

const json = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = (status: number, body: string) => async () => new Response(body, { status });

// ── the verdict ──────────────────────────────────────────────────────────────

test("a 200 that says ok is ok, and the route's own 503 is down", async () => {
  assert.equal(await readAiHealth(json(200, { ok: true }) as typeof fetch), "ok");
  assert.equal(await readAiHealth(json(503, { ok: false }) as typeof fetch), "down");
});

test("nothing else is down: a 500, a dropped request and a body that is not the route's are unknown", async () => {
  const cases: [string, typeof fetch][] = [
    ["500 with the route's failing body", json(500, { ok: false }) as typeof fetch],
    ["502 from a proxy", text(502, "Bad Gateway") as typeof fetch],
    ["503 from a host that is restarting, no JSON", text(503, "<html>Service Unavailable</html>") as typeof fetch],
    ["503 with an empty object", json(503, {}) as typeof fetch],
    ["503 that says ok", json(503, { ok: true }) as typeof fetch],
    ["200 that is a captive portal's page", text(200, "<html>Sign in to Wi-Fi</html>") as typeof fetch],
    ["200 that says not ok", json(200, { ok: false }) as typeof fetch],
    ["200 with null", json(200, null) as typeof fetch],
    ["a rejected fetch", (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch],
  ];
  for (const [name, fetcher] of cases) {
    assert.equal(await readAiHealth(fetcher), "unknown", name);
  }
});

test("the request is a plain GET of the health route", async () => {
  const seen: [unknown, RequestInit | undefined][] = [];
  await readAiHealth((async (input: unknown, init?: RequestInit) => {
    seen.push([input, init]);
    return new Response('{"ok":true}', { status: 200 });
  }) as typeof fetch);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], "/api/health/ai");
  assert.equal(AI_HEALTH_PATH, "/api/health/ai");
  assert.ok(!seen[0][1]?.method || seen[0][1]?.method === "GET");
});

test("only the two codes that mean the model did not answer ask the question", () => {
  assert.equal(isAiOutageCode("ai_unavailable"), true);
  assert.equal(isAiOutageCode("ai_busy"), true);
  // Every other code a route can send, the timeout and the empty answer included.
  assert.ok(CODE_KEYS_FOR_TEST.length > 15 && CODE_KEYS_FOR_TEST.includes("ai_empty") && CODE_KEYS_FOR_TEST.includes("ai_busy"));
  for (const code of CODE_KEYS_FOR_TEST) {
    if (code === "ai_unavailable" || code === "ai_busy") continue;
    assert.equal(isAiOutageCode(code), false, code);
  }
  assert.equal(isAiOutageCode(undefined), false);
  assert.equal(isAiOutageCode(null), false);
  assert.equal(isAiOutageCode(""), false);
});

// ── the cost ─────────────────────────────────────────────────────────────────

const realFetch = globalThis.fetch;
const hadStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
let asked = 0;
let answer: () => Promise<Response> = json(503, { ok: false });

/** A tab's sessionStorage, or one that throws the way a private window's can. */
function storage(throws = false) {
  const kept = new Map<string, string>();
  const boom = () => { throw new DOMException("denied", "SecurityError"); };
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: throws
      ? { getItem: boom, setItem: boom, removeItem: boom }
      : {
          getItem: (k: string) => kept.get(k) ?? null,
          setItem: (k: string, v: string) => void kept.set(k, v),
          removeItem: (k: string) => void kept.delete(k),
        },
  });
  return kept;
}

beforeEach(() => {
  asked = 0;
  answer = json(503, { ok: false });
  globalThis.fetch = (async () => { asked++; return answer(); }) as typeof fetch;
  storage();
  forgetAiHealth();
});

afterEach(() => {
  mock.timers.reset();
  if (hadDocument) Object.defineProperty(globalThis, "document", hadDocument);
  else delete (globalThis as { document?: unknown }).document;
  globalThis.fetch = realFetch;
  forgetAiHealth();
  if (hadStorage) Object.defineProperty(globalThis, "sessionStorage", hadStorage);
  else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

test("two screens asking is one request, while it is in flight and after it lands", async () => {
  const [a, b] = await Promise.all([aiHealth(1_000), aiHealth(1_000)]);
  assert.deepEqual([a, b], ["down", "down"]);
  assert.equal(await aiHealth(1_000 + AI_HEALTH_TTL_MS - 1), "down");
  assert.equal(asked, 1);
});

test("the answer is asked for again after two minutes, so a tab left open sees the outage end", async () => {
  assert.equal(await aiHealth(1_000), "down");
  answer = json(200, { ok: true });
  assert.equal(await aiHealth(1_000 + AI_HEALTH_TTL_MS), "ok");
  assert.equal(asked, 2);
  assert.ok(AI_HEALTH_TTL_MS >= 60_000 && AI_HEALTH_TTL_MS <= 5 * 60_000, "between the route's two cache lifetimes");
});

test("a full page load in the same tab inside two minutes asks nothing", async () => {
  assert.equal(await aiHealth(1_000), "down");
  forgetAiHealth(true); // the module is new, the tab's storage is not
  answer = json(200, { ok: true });
  assert.equal(await aiHealth(60_000), "down");
  assert.equal(asked, 1);
  forgetAiHealth(true);
  assert.equal(await aiHealth(1_000 + AI_HEALTH_TTL_MS), "ok");
  assert.equal(asked, 2);
});

test("an unreadable check is not kept past a reload, and is not repeated inside the page", async () => {
  answer = async () => { throw new TypeError("Failed to fetch"); };
  assert.equal(await aiHealth(1_000), "unknown");
  assert.equal(await aiHealth(2_000), "unknown");
  assert.equal(asked, 1);
  forgetAiHealth(true);
  answer = json(503, { ok: false });
  assert.equal(await aiHealth(3_000), "down");
  assert.equal(asked, 2);
});

test("storage that throws, or holds something else, costs one request and no error", async () => {
  storage(true);
  assert.equal(await aiHealth(1_000), "down");
  assert.equal(await aiHealth(2_000), "down");
  assert.equal(asked, 1);

  for (const junk of ["not json", '{"v":"unknown","at":1000}', '{"v":"down"}', '{"v":"down","at":999999999}', '{"v":"yes","at":1000}', "null"]) {
    const kept = storage();
    forgetAiHealth();
    kept.set("stydra-ai-health", junk);
    asked = 0;
    answer = json(200, { ok: true });
    assert.equal(await aiHealth(5_000), "ok", junk);
    assert.equal(asked, 1, junk);
  }
});

// ── the end of the outage ────────────────────────────────────────────────────

const hadDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

/** The part of a tab the watcher touches: whether it is in front, and who is listening. */
function tab() {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: "visible" as "visible" | "hidden",
    addEventListener: (type: string, fn: () => void) => { if (type === "visibilitychange") listeners.add(fn); },
    removeEventListener: (type: string, fn: () => void) => { if (type === "visibilitychange") listeners.delete(fn); },
  };
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  return {
    listeners,
    show(state: "visible" | "hidden") {
      doc.visibilityState = state;
      for (const fn of [...listeners]) fn();
    },
  };
}

/** Let a fetch that has been answered reach the watcher. Not a timer, so the clock stays put. */
const landed = async () => { for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r)); };

/** A clock the test moves, for the timer and for the answer's two-minute lifetime alike. */
function clock() {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_700_000_000_000 });
}

test("a down is asked again when its two minutes are up, and the line goes when the answer changes", async () => {
  clock();
  tab();
  const heard: AiHealth[] = [];
  const stop = watchAiHealth((v) => heard.push(v));
  await landed();
  assert.deepEqual(heard, ["down"]);
  assert.equal(asked, 1);

  // Not before: one GET per two minutes is the whole budget.
  mock.timers.tick(AI_HEALTH_TTL_MS - 1);
  await landed();
  assert.equal(asked, 1);

  // Still down the second time, so it is asked a third.
  mock.timers.tick(1_000);
  await landed();
  assert.equal(asked, 2);
  assert.deepEqual(heard, ["down", "down"]);

  answer = json(200, { ok: true });
  mock.timers.tick(AI_HEALTH_TTL_MS + 1_000);
  await landed();
  assert.equal(asked, 3);
  assert.deepEqual(heard, ["down", "down", "ok"]);

  // And an "ok" is the end of the asking: there is no line left to take back.
  mock.timers.tick(10 * AI_HEALTH_TTL_MS);
  await landed();
  assert.equal(asked, 3);
  stop();
});

test("an ok and an unreadable check are asked once and never again", async () => {
  for (const once of [json(200, { ok: true }), text(502, "Bad Gateway")]) {
    clock();
    const t = tab();
    forgetAiHealth();
    asked = 0;
    answer = once;
    const heard: AiHealth[] = [];
    const stop = watchAiHealth((v) => heard.push(v));
    await landed();
    mock.timers.tick(10 * AI_HEALTH_TTL_MS);
    await landed();
    t.show("hidden");
    t.show("visible");
    await landed();
    assert.equal(asked, 1);
    assert.equal(heard.length, 1);
    assert.notEqual(heard[0], "down");
    stop();
    mock.timers.reset();
  }
});

test("a hidden tab does not ask, and coming back to the front asks at once", async () => {
  clock();
  const t = tab();
  const heard: AiHealth[] = [];
  const stop = watchAiHealth((v) => heard.push(v));
  await landed();
  assert.equal(asked, 1);

  // Back and forth inside the two minutes: the answer is fresh, nothing is asked.
  t.show("hidden");
  t.show("visible");
  await landed();
  assert.equal(asked, 1);

  t.show("hidden");
  mock.timers.tick(5 * AI_HEALTH_TTL_MS);
  await landed();
  assert.equal(asked, 1, "no request from a tab nobody is looking at");

  answer = json(200, { ok: true });
  t.show("visible");
  await landed();
  assert.equal(asked, 2);
  assert.deepEqual(heard, ["down", "ok"]);
  stop();
});

test("leaving the screen takes the timer and the listener with it", async () => {
  clock();
  const t = tab();
  const heard: AiHealth[] = [];
  const stop = watchAiHealth((v) => heard.push(v));
  assert.equal(t.listeners.size, 1);
  await landed();
  stop();
  assert.equal(t.listeners.size, 0);
  mock.timers.tick(5 * AI_HEALTH_TTL_MS);
  await landed();
  assert.equal(asked, 1);
  assert.deepEqual(heard, ["down"]);

  // Left while the first answer was still on its way: it is not delivered.
  forgetAiHealth();
  const late: AiHealth[] = [];
  watchAiHealth((v) => late.push(v))();
  await landed();
  mock.timers.tick(5 * AI_HEALTH_TTL_MS);
  await landed();
  assert.deepEqual(late, []);
  assert.equal(asked, 2);
  assert.equal(t.listeners.size, 0);
});

// ── the wiring ───────────────────────────────────────────────────────────────

const hook = withoutComments(src("lib/use-ai-health.ts"));
const upgrade = withoutComments(src("app/upgrade/page.tsx"));
const upload = withoutComments(src("app/upload/page.tsx"));
const note = withoutComments(src("components/AiDownNote.tsx"));
const nudge = withoutComments(src("components/UpgradeNudge.tsx"));
const prompt = withoutComments(src("components/UpgradePrompt.tsx"));
const packPage = withoutComments(src("app/pack/[id]/page.tsx"));

test("the hook asks only while its argument holds, keeps watching a down, and only a down draws", () => {
  const verdict = hook.slice(hook.indexOf("export function useAiVerdict("), hook.indexOf("export function useAiDown("));
  // Through `watchAiVerdict`, which is `watchAiHealth` with the tab's last
  // answer said first (tests/ai-health-last-known.test.ts).
  assert.match(verdict, /useLayoutEffect\(\(\) => \{\s*if \(!when\) return;\s*return watchAiVerdict\(setHeard, patienceMs\);\s*\}, \[when, patienceMs\]\);/);
  assert.match(hook, /const stop = watchAiHealth\(\(v\) => say\(v, true\)\);/);
  assert.match(verdict, /return when \? heard : null;/);
  const body = hook.slice(hook.indexOf("export function useAiDown("));
  assert.match(body, /return useAiVerdict\(when\) === "down";/);
  // The watcher asks through the shared memo, never the route itself, and the
  // only thing it sets a timer for is a down.
  const watch = hook.slice(hook.indexOf("export function watchAiHealth("), hook.indexOf("export function watchAiVerdict("));
  assert.match(watch, /void aiHealth\(\)\.then\(/);
  assert.doesNotMatch(watch, /readAiHealth|fetch\(|setInterval/);
  assert.match(watch, /timer = down \? setTimeout\(due, AGAIN_MS\) : undefined;/);
  assert.match(hook, /const AGAIN_MS = AI_HEALTH_TTL_MS \+ \d+;/);
});

const still = withoutComments(src("lib/hold-still.ts"));

test("/upgrade asks once on arrival and draws the line in the flow above the plan cards, pinned to nothing, checkout untouched", () => {
  assert.match(upgrade, /import \{ useAiDown \} from "@\/lib\/use-ai-health";/);
  assert.equal(upgrade.split("useAiDown(").length - 1, 1);
  assert.match(upgrade, /const aiDown = useAiDown\(true\);/);
  // What draws the line is `aiDown` taken through the hold, with the cards'
  // own box as the thing held: not `aiDown` itself, which would be a push.
  assert.match(upgrade, /import \{ useHeldStill \} from "@\/lib\/hold-still";/);
  assert.match(upgrade, /const cardsBox = useRef<HTMLDivElement \| null>\(null\);\s*const noteOn = useHeldStill\(aiDown, cardsBox\);/);
  assert.match(upgrade, /<div className="[^"]*\bgrid items-stretch\b[^"]*" ref=\{cardsBox\}>\s*\{cards\.map\(\(p\) => \(/);
  assert.equal(upgrade.split("ref={cardsBox}").length - 1, 1);
  // The paragraph alone in a box whose padding is its spacing: a margin would
  // be a push the box's height does not count. No position, no layer, no
  // background: a line of the page and not a strip over it.
  const drawn = upgrade.match(/\{noteOn && \(\s*<div className="([^"]*)">\s*<AiDownNote text=\{t\("upgrade\.aiDownNote"\)\} \/>\s*<\/div>\s*\)\}/);
  assert.ok(drawn, "the line, alone inside its box, drawn on the held value");
  assert.deepEqual(drawn[1].split(" "), ["pt-5"]);
  const grid = upgrade.search(/<div className="[^"]*" ref=\{cardsBox\}>/);
  assert.ok(drawn.index! > 0 && grid > 0 && drawn.index! < grid, "before the cards");
  // And directly before them: nothing drawn between the line and the box held.
  assert.equal(upgrade.slice(drawn.index! + drawn[0].length, grid).replace(/[\s{}]/g, ""), "");
  assert.equal(upgrade.split("<AiDownNote").length - 1, 1);
  // Nothing on the page is pinned to the screen: the first version's strip lay
  // over the top bar's Sign in and Dashboard for as long as the outage lasted.
  assert.doesNotMatch(upgrade, /className="[^"]*\b(?:fixed|sticky)\b/);
  // The line is the only thing the answer decides: no button, link or price reads it.
  assert.equal((upgrade.match(/\baiDown\b/g) ?? []).length, 2);
  assert.equal((upgrade.match(/\bnoteOn\b/g) ?? []).length, 2);
});

test("the hold scrolls by exactly as far as the held box moved, at once, and by nothing when it did not move", () => {
  const box = (top: number) => ({ getBoundingClientRect: () => ({ top }) });
  const calls: { top: number; behavior: string }[] = [];
  const scroller = { scrollBy: (how: { top: number; behavior: "instant" }) => { calls.push(how); } };

  assert.equal(topOf(box(184)), 184);
  assert.equal(topOf(null), null);

  // The line landed: the cards were at 184 and are at 272. The page goes down 88.
  assert.equal(holdStill(box(272), 184, scroller), 88);
  // The line was taken back: the cards rose by 88, and the page goes back up.
  assert.equal(holdStill(box(96), 184, scroller), -88);
  // `instant`: the document scrolls smoothly by default, and a glide is a movement.
  assert.deepEqual(calls, [{ top: 88, behavior: "instant" }, { top: -88, behavior: "instant" }]);

  // A browser that anchored the scroll itself has left nothing to correct, and
  // a second correction would be the movement.
  calls.length = 0;
  assert.equal(holdStill(box(184), 184, scroller), 0);
  // Nothing measured before, or nothing to measure: nothing is scrolled.
  assert.equal(holdStill(box(272), null, scroller), 0);
  assert.equal(holdStill(null, 184, scroller), 0);
  assert.deepEqual(calls, []);
});

test("the hold reads the position before the line is let in, and corrects before the browser paints", () => {
  const at = still.indexOf("export function useHeldStill(");
  const body = still.slice(at);
  assert.ok(at > 0);
  // Both passes are layout effects: a passive effect runs after the paint the
  // correction has to beat. The third is the one that hears of the first frame.
  assert.equal(body.split("useLayoutEffect(").length - 1, 3);
  assert.doesNotMatch(body, /\buseEffect\(/);
  // First the reading, then the change that moves things.
  assert.match(body, /if \(on === want\) return;\s*steps\.before\(held\.current\);\s*setOn\(want\);\s*\}, \[want, on, held, steps\]\);/);
  // Then the correction, once per reading.
  assert.match(body, /useLayoutEffect\(\(\) => \{\s*steps\.after\(held\.current\);\s*\}, \[on, held, steps\]\);/);
  const steps = still.slice(still.indexOf("export function holdSteps("), at);
  assert.match(steps, /const from = was;\s*was = null;\s*return holdStill\(el, from, scroller\);/);
  assert.match(body, /return on;/);
  assert.match(still, /scrollBy\(\{ top: moved, behavior: "instant" \}\)/);
});

test("an offer to buy is clear only on an answer, and only on one that is not a down", () => {
  // Not yet asked or not yet answered: nothing is drawn, so nothing is pulled.
  assert.equal(offerClear(null), false);
  assert.equal(offerClear("down"), false);
  assert.equal(offerClear("ok"), true);
  // A health route that could not be read does not stop the app being paid for.
  assert.equal(offerClear("unknown"), true);
  // `useOfferVerdict` hands every offer both halves, and its `clear` is this
  // function of the answer (tests/ai-health-last-known.test.ts has the other
  // half). No drawing-only hook is left for an offer to count on by mistake.
  assert.doesNotMatch(hook, /useOfferClear/);
  const both = hook.slice(hook.indexOf("export function offerVerdict("), hook.indexOf("export function useOfferVerdict("));
  assert.match(both, /const clear = offerClear\(heard\?\.answer \?\? null\);/);
});

test("the dashboard's nudge is not drawn or counted until the route has answered, nor while the AI is down", () => {
  assert.match(nudge, /import \{ useOfferVerdict \} from "@\/lib\/use-ai-health";/);
  // Asked only when the card would be drawn anyway.
  assert.match(nudge, /const \{ clear, counted \} = useOfferVerdict\(shows\);/);
  assert.equal(nudge.split("useOfferVerdict(").length - 1, 1);
  assert.doesNotMatch(nudge, /useOfferClear/);
  // One early return for both, and it is the only way to the card: drawn
  // while the question was out, the card was on the dashboard and then gone,
  // the pack list jumping up under it, on every visit of an outage.
  assert.match(nudge, /if \(!shows \|\| !clear\) return null;\s*return \(/);
  assert.equal(nudge.split("return null;").length - 1, 1);
  assert.doesNotMatch(nudge, /useAiVerdict|useAiDown|=== "down"/);
  // Counted on `counted`, which is `clear` once the route itself has said so:
  // a card drawn on the patience and taken back by a 503 is not a row.
  assert.match(nudge, /useFunnelOnce\("upgrade_shown", shows && counted && !reported, \{/);
  assert.equal(nudge.split('useFunnelOnce("upgrade_shown"').length - 1, 1);
  // Hooks before the early return, the price after it.
  assert.ok(nudge.indexOf("useOfferVerdict(shows)") < nudge.indexOf("if (!shows || !clear) return null;"));
  assert.ok(nudge.indexOf("if (!shows || !clear) return null;") < nudge.indexOf("<CheckoutLink"));
});

test("the pack page's Pro offer is not drawn or counted until the route has answered, nor while the AI is down, in any of its shapes", () => {
  assert.match(packPage, /import \{ isAiOutageCode, useAiDown, useOfferVerdict \} from "@\/lib\/use-ai-health";/);
  assert.equal(packPage.split("useOfferVerdict(").length - 1, 1);
  assert.doesNotMatch(packPage, /useOfferClear/);
  assert.doesNotMatch(packPage, /useAiVerdict/);
  // Inside the panel, so both of its mounts and all three of its shapes obey.
  const at = packPage.indexOf("\nfunction ProOffer(");
  const offer = packPage.slice(at, packPage.indexOf("\nfunction ", at + 1));
  assert.ok(at > 0 && offer.length > 500);
  // The page's two `useAiDown` are Write mode's and the plan pane's, each
  // asked after a failure (tests/pack-grade-outage.test.ts); the offer has none.
  assert.doesNotMatch(offer, /useAiDown/);
  assert.equal(packPage.split("useAiDown(").length - 1, 2);
  assert.match(offer, /const \{ clear, counted \} = useOfferVerdict\(true\);/);
  // Before the first thing it draws: nothing of the panel is above this line.
  const gone = offer.indexOf("if (!clear) return null;");
  assert.ok(gone > 0, "drawn before the answer, or through an outage");
  assert.ok(gone < offer.search(/return \(\s*</), "a shape of the panel is drawn before the outage is asked about");
  assert.ok(gone < offer.indexOf("<CheckoutLink"));
  // The impression waits for the route's own word (`counted`), and is taken
  // up when that turns (tests/pack-offer-counted.test.ts has the rest).
  assert.match(offer, /if \(!el \|\| !onSeen \|\| !counted\) return;/);
  assert.match(offer, /\}, \[onSeen, counted\]\);/);
  assert.ok(offer.indexOf("[onSeen, counted]") < gone, "hooks cannot be called after an early return");
  assert.equal(offer.split("onSeen()").length - 1, 2);
});

test("the quota wall stays through an outage and says so above its button", () => {
  assert.match(prompt, /import \{ useAiDown \} from "@\/lib\/use-ai-health";/);
  assert.match(prompt, /import \{ AiDownNote \} from "@\/components\/AiDownNote";/);
  // Asked only on the branch that names a price.
  assert.match(prompt, /const aiDown = useAiDown\(kind === "free"\);/);
  const line = prompt.indexOf('{aiDown && <AiDownNote className="mt-3" text={t("upgrade.aiDownNote")} />}');
  const buy = prompt.indexOf("<CheckoutLink");
  assert.ok(line > 0 && buy > 0 && line < buy, "the line, before the button");
  assert.equal(prompt.slice(line, buy).replace(/\s/g, "").indexOf("</div>"), -1, "and in the same block as it");
  // Nothing but the line reads the verdict: the wall, its count and its button are as they were.
  assert.equal((prompt.match(/\baiDown\b/g) ?? []).length, 2);
  assert.match(prompt, /useFunnelOnce\("upgrade_shown", kind === "free", \{/);
});

test("/upload never asks on arrival: the hook's argument is an AI failure on screen", () => {
  assert.match(upload, /import \{ isAiOutageCode, useAiDown \} from "@\/lib\/use-ai-health";/);
  assert.equal(upload.split("useAiDown(").length - 1, 1);
  assert.match(upload, /const aiDown = useAiDown\(error !== null && !quota && error === aiFailure\);/);
  assert.match(upload, /const \[aiFailure, setAiFailure\] = useState<string \| null>\(null\);/);

  // Written in exactly three places, each one behind the failure's code:
  // a file or photo read, a YouTube import, and Generate.
  const writes = upload.split("\n").filter((l) => l.includes("setAiFailure(") && !l.includes("useState"));
  assert.equal(writes.length, 3);
  for (const l of writes) {
    assert.match(l, /^\s*if \((?:!r\.ok && )?isAiOutageCode\(r\.code\)\) setAiFailure\(message\);$/);
  }
  // And each of the three sits between a failed read and the throw that puts
  // that same sentence on screen.
  const guarded = upload.match(/isAiOutageCode\(r\.code\)\) setAiFailure\(message\);\s+throw new UserFacingError\(message\);/g) ?? [];
  assert.equal(guarded.length, 3);
});

test("/upload draws the note under the alert, outside the red box, with the way to Daily Review", () => {
  const alert = upload.indexOf('<p role="alert" className="text-sm" style={{ color: "#F87171" }}>{error}</p>');
  const drawn = upload.search(/\{aiDown && \(\s*<AiDownNote className="mt-3" text=\{t\("errors\.aiDownNote"\)\}>/);
  assert.ok(alert > 0 && drawn > alert, "after the alert");
  const between = upload.slice(alert, drawn).split("\n").slice(1).join("\n");
  assert.equal(between.replace(/[\s{}]/g, ""), "</div>)", "nothing between the alert's box closing and the note");
  assert.equal((upload.match(/\baiDown\b/g) ?? []).length, 2);
  // What a student can still do, as the note's own last words.
  const inside = upload.slice(drawn, upload.indexOf("</AiDownNote>", drawn));
  assert.match(inside, /<Link href="\/review" className="inline-block py-1 [^"]*underline[^"]*"/);
  assert.match(inside, /\{t\("review\.dailyReview"\)\}/);
});

test("the note is a status, not a second alert, and names no screen of its own", () => {
  assert.match(note, /<p role="status" data-ai-down /);
  assert.doesNotMatch(note, /role="alert"/);
  // /upgrade draws it for a visitor who may have no account, so a link to a
  // signed-in screen written here would be a way out that ends at /auth.
  assert.doesNotMatch(note, /href=|<Link|next\/link/);
  assert.match(note, /\{children && <> \{children\}<\/>\}/);
  assert.doesNotMatch(upgrade.slice(upgrade.indexOf("{aiDown &&"), upgrade.indexOf("{cards.map((p) => (")), /href=/);
});

test("no other screen fetches the health route", () => {
  const askers = sources()
    .filter(([rel]) => !rel.startsWith("app/api/"))
    .filter(([, source]) => /health\/ai|AI_HEALTH_PATH|readAiHealth|aiHealth\(/.test(withoutComments(source)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(askers, ["lib/use-ai-health.ts"]);
  // Who may draw by the answer. A list a screen has to be on, not a list every
  // one of these has to be using: each of them shows an offer to buy or an AI
  // failure, and a file that is neither has no business asking.
  const allowed = new Set([
    "lib/use-ai-health.ts",
    "app/upgrade/page.tsx",
    "app/signed-in-home.tsx",
    "app/upload/page.tsx",
    "components/UpgradeNudge.tsx",
    "components/UpgradePrompt.tsx",
    "app/pack/[id]/page.tsx",
    "app/quiz/[id]/page.tsx",
    "app/ai-tutor-chrome.tsx",
    "app/solve/page.tsx",
    "app/voice-tutor/page.tsx",
    "app/try/page.tsx",
    "components/UseCaseDemo.tsx",
    "app/notes/page.tsx",
    "app/deepdive/page.tsx",
    "app/podcast/page.tsx",
    // Onboarding's one-time plans step: hides its buy buttons on the verdict.
    "components/OnboardingPlans.tsx",
    // The daily review's finish: its one Pro line is drawn on the verdict.
    "components/ReviewFinishOffer.tsx",
  ]);
  const users = sources()
    .filter(([, source]) => /\b(?:useAiDown|useAiVerdict|useOfferClear|useOfferVerdict|watchAiHealth)\(/.test(withoutComments(source)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(users.filter((rel) => !allowed.has(rel)), []);
  for (const mine of ["lib/use-ai-health.ts", "app/upgrade/page.tsx", "app/upload/page.tsx", "components/UpgradeNudge.tsx", "components/UpgradePrompt.tsx", "app/pack/[id]/page.tsx"]) {
    assert.ok(users.includes(mine), mine);
  }
});

// ── the sentences ────────────────────────────────────────────────────────────

test("both sentences exist in all ten languages, as plain sentences", async () => {
  type Dict = { errors: Record<string, string>; upgrade: Record<string, unknown>; review: Record<string, unknown> };
  const en = (await import("../lib/i18n/dictionaries/en")).default as unknown as Dict;
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    const d = (await import(`../lib/i18n/dictionaries/${locale}`)).default as unknown as Dict;
    for (const s of [d.errors.aiDownNote, d.upgrade.aiDownNote]) {
      assert.equal(typeof s, "string", locale);
      const line = s as string;
      assert.ok(line.length > 40, `${locale}: a sentence, not a stub`);
      assert.doesNotMatch(line, /[—–]/, `${locale}: no dash`);
      assert.doesNotMatch(line, /[{}]/, `${locale}: no placeholder`);
      assert.ok(!seen.has(line), `${locale}: its own words`);
      seen.add(line);
    }
    if (locale !== "en") {
      assert.notEqual(d.errors.aiDownNote, en.errors.aiDownNote, locale);
      assert.notEqual(d.upgrade.aiDownNote, en.upgrade.aiDownNote, locale);
    }
    assert.equal(typeof d.review.dailyReview, "string", `${locale}: the link's words`);
  }
  // What the English promises, because each clause is a fact about the routes:
  // a refused call is refunded (app/api/generate/route.ts), the input is kept,
  // and /review needs no model.
  assert.match(en.errors.aiDownNote, /on our side/);
  assert.match(en.errors.aiDownNote, /not counted/);
  assert.match(en.errors.aiDownNote, /still here/);
  assert.match(en.errors.aiDownNote, /saved cards still work/);
  assert.match(en.upgrade.aiDownNote as string, /paused on our side/);
  assert.match(en.upgrade.aiDownNote as string, /subscribe now or wait/);
});

test("each language names a pack by the noun the rest of its file uses", async () => {
  const NOUN: Record<string, RegExp> = {
    en: /packs/, ko: /팩/, si: /පැකේජ/, es: /packs/, fr: /packs/, pt: /pacotes/, de: /Pakete/, zh: /学习包/, ja: /パック/, hi: /पैक/,
  };
  assert.deepEqual(Object.keys(NOUN).sort(), [...LOCALES].sort());
  for (const locale of LOCALES) {
    const d = (await import(`../lib/i18n/dictionaries/${locale}`)).default as unknown as { upgrade: { aiDownNote: string } };
    assert.match(d.upgrade.aiDownNote, NOUN[locale], locale);
  }
});
