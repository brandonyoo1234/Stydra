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
 *  - the wiring, read from the source: who asks, when, and what is drawn.
 *  - the two sentences, in all ten languages.
 */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  AI_HEALTH_PATH, AI_HEALTH_TTL_MS, aiHealth, forgetAiHealth, isAiOutageCode, readAiHealth,
} from "../lib/use-ai-health";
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

// ── the wiring ───────────────────────────────────────────────────────────────

const hook = withoutComments(src("lib/use-ai-health.ts"));
const upgrade = withoutComments(src("app/upgrade/page.tsx"));
const upload = withoutComments(src("app/upload/page.tsx"));
const note = withoutComments(src("components/AiDownNote.tsx"));

test("the hook asks only while its argument holds, and only a down draws", () => {
  const body = hook.slice(hook.indexOf("export function useAiDown("));
  assert.match(body, /useEffect\(\(\) => \{\s*if \(!when\) return;/);
  assert.match(body, /setDown\(v === "down"\)/);
  assert.match(body, /return when && down;/);
  assert.match(body, /\}, \[when\]\);/);
});

test("/upgrade asks once on arrival and draws the line above the plan cards, checkout untouched", () => {
  assert.match(upgrade, /import \{ useAiDown \} from "@\/lib\/use-ai-health";/);
  assert.equal(upgrade.split("useAiDown(").length - 1, 1);
  assert.match(upgrade, /const aiDown = useAiDown\(true\);/);
  const line = upgrade.indexOf('{aiDown && <AiDownNote className="mt-5" text={t("upgrade.aiDownNote")} />}');
  const grid = upgrade.indexOf("{cards.map((p) => (");
  assert.ok(line > 0 && grid > 0 && line < grid, "the line is drawn, and before the cards");
  // The line is the only thing `aiDown` decides: no button, link or price reads it.
  assert.equal((upgrade.match(/\baiDown\b/g) ?? []).length, 2);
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
  const users = sources()
    .filter(([, source]) => /\buseAiDown\(/.test(withoutComments(source)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(users, ["app/upgrade/page.tsx", "app/upload/page.tsx", "lib/use-ai-health.ts"]);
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
