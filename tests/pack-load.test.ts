/**
 * The pack page's load, run for real: its own effect lifted out of
 * app/pack/[id]/page.tsx, a real supabase-js client, and a stub `fetch`
 * standing in for PostgREST and GoTrue.
 *
 * The load used to be three round trips in a row — the pack, then getUser(),
 * then the reader's ratings, exam date and plan keyed on getUser's answer.
 * Now all of it starts in one tick, the history keyed on the id the stored
 * session already holds (lib/pack-load.ts), and getUser() runs alongside as
 * the verification it always was. That is only safe with every rule the
 * sequential version kept still holding, so this file drives each of them
 * through the page's actual code rather than a copy of it:
 *
 *   • history read for the stored id is used only when getUser() confirms
 *     that id — a different account gets its own rows, read afresh;
 *   • a session outage stops the load on the "history" banner and nothing the
 *     early reads brought back reaches the screen;
 *   • a signed-out reader reads no history at all (the gate sends them away);
 *   • logStudySession fires for a pack that is here, never for "not found" or
 *     a read that failed;
 *   • a throw still ends on the Retry banner, and a replaced run (Retry, a new
 *     id) writes nothing;
 *   • and the part that is new: the history requests leave before the pack's
 *     reply arrives, which is the whole point.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { startPackLoad, speculate } from "../lib/pack-load";
import { sharedGetUser, withSharedUser } from "../lib/shared-user";
import { readPlan } from "../lib/profile";
import { isReadFailure, isSessionOutage } from "../lib/supabase-errors";
import { coerceConcepts, coerceSteps, coerceStoredCards } from "../lib/pack-shape";
import { toEase } from "../lib/spaced-repetition";
import { dayKey, localDateKey } from "../lib/dates";

/* ------------------------------------------------ unhandled rejections */

// Anything started early and then never awaited — a guess for the wrong
// account, the reads behind an outage, a run Retry replaced — must not reject
// into the void. Collected for the whole file and checked by the last test.
const unhandled: unknown[] = [];
process.on("unhandledRejection", (reason) => { unhandled.push(reason); });

/* ------------------------------------------------------------- the data */

const PACK_ID = 26026;
const HOST = "https://packload.supabase.co";
const STORAGE_KEY = "packload-key";

const userRow = (id: string, email: string) => ({
  id, aud: "authenticated", role: "authenticated", email,
  app_metadata: {}, user_metadata: {}, created_at: "2025-01-02T00:00:00Z",
});
const A = userRow("aaaaaaaa-0000-4000-8000-00000000000a", "a@example.com");
const B = userRow("bbbbbbbb-0000-4000-8000-00000000000b", "b@example.com");

const PACK = {
  id: PACK_ID, title: "Cell biology", share_id: null, user_id: A.id,
  study_guide: [{ title: "Cells", content: "The unit of life." }],
  key_concepts: [{ term: "Cell", definition: "The unit of life." }],
  flashcards: [{ question: "Q1?", answer: "A1." }, { question: "Q2?", answer: "A2." }],
};

/** Each account's own ratings, so whose rows reached the screen is legible. */
const PROGRESS: Record<string, { card_index: number; ease: string; review_count: number; next_review: string }[]> = {
  [A.id]: [{ card_index: 0, ease: "hard", review_count: 3, next_review: "2026-01-01" }],
  [B.id]: [{ card_index: 1, ease: "easy", review_count: 1, next_review: "2026-02-02" }],
};
const PLANS: Record<string, string> = { [A.id]: "pro", [B.id]: "max" };

function storedSession(user: typeof A) {
  return JSON.stringify({
    access_token: "header.payload.signature", refresh_token: "refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  });
}

function memoryStorage(seed: Record<string, string>) {
  const held = new Map(Object.entries(seed));
  return {
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => { held.set(k, v); },
    removeItem: (k: string) => { held.delete(k); },
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------ the stub server */

type Scenario = {
  /** Whose session is in storage; null is a signed-out browser. */
  stored: typeof A | null;
  /** What GET /auth/v1/user answers. */
  user: typeof A | "throw" | 401 | 500;
  /** What the pack select answers. */
  pack?: "ok" | "missing" | "failed";
};

type Sent = { at: number; method: string; table: string; userId: string | null };

/**
 * A real client over a stub `fetch`. Every request is logged in the order it
 * left, and so is the moment the pack's reply is handed back — which is held
 * until the history reads have gone out (or 200 ms have passed), so a load
 * that waits for the pack before asking for the history shows up as the
 * history leaving after the pack came back, not as a flaky race.
 */
function world(s: Scenario) {
  const events: string[] = [];
  const sent: Sent[] = [];
  let pending = 0;
  let lastActivity = Date.now();
  const historySeen = () => sent.some((r) => r.table === "card_progress");

  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    pending++;
    lastActivity = Date.now();
    try {
      await sleep(5);
      if (url.pathname === "/auth/v1/user") {
        events.push("request user");
        sent.push({ at: Date.now(), method, table: "auth/user", userId: null });
        await sleep(10);
        if (s.user === "throw") throw new TypeError("fetch failed");
        if (s.user === 401) return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
        if (s.user === 500) return json(500, { code: 500, msg: "upstream timeout" });
        return json(200, s.user);
      }
      const table = url.pathname.replace("/rest/v1/", "");
      const userId = url.searchParams.get("user_id")?.replace(/^eq\./, "") ?? null;
      events.push(`request ${table}`);
      sent.push({ at: Date.now(), method, table, userId });
      if (table === "packs") {
        const until = Date.now() + 200;
        while (!historySeen() && s.stored && Date.now() < until) await sleep(2);
        await sleep(10);
        events.push("reply packs");
        if (s.pack === "missing") {
          return json(406, { code: "PGRST116", details: "The result contains 0 rows", hint: null, message: "JSON object requested, multiple (or no) rows returned" });
        }
        if (s.pack === "failed") return json(500, { code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" });
        return json(200, PACK);
      }
      await sleep(10);
      if (table === "card_progress") return json(200, PROGRESS[userId ?? ""] ?? []);
      if (table === "exam_dates") return json(200, []);
      if (table === "profiles") return json(200, userId && PLANS[userId] ? [{ plan: PLANS[userId] }] : []);
      return json(200, []);
    } finally {
      pending--;
      lastActivity = Date.now();
    }
  };

  const client = createClient(HOST, "anon-key", {
    auth: {
      storage: memoryStorage(s.stored ? { [STORAGE_KEY]: storedSession(s.stored) } : {}),
      storageKey: STORAGE_KEY,
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });

  /** Resolves once nothing has been in flight for a while. */
  async function settle() {
    const until = Date.now() + 3000;
    while (Date.now() < until) {
      await sleep(5);
      if (pending === 0 && Date.now() - lastActivity > 40) return;
    }
    assert.fail("the load never went quiet");
  }

  return { client, events, sent, settle };
}

/* ----------------------------------------------------- the page's effect */

const CODE = withoutComments(src("app/pack/[id]/page.tsx"));

/** The load effect's body, exactly as the page has it. */
function effectBody(): string {
  const fn = CODE.indexOf("async function loadPack()");
  assert.ok(fn > 0, "the pack page no longer has a loadPack");
  const at = CODE.lastIndexOf("useEffect(() => {", fn);
  assert.ok(at > 0 && fn - at < 400, "loadPack is no longer the load effect's own function");
  const body = block(CODE, CODE.indexOf("{", at));
  assert.match(body, /loadPack\(\)\.catch\(/, "the lifted block is not the whole effect");
  return body;
}

const BODY = effectBody();
const SETTERS = [...new Set(BODY.match(/\bset[A-Z]\w*(?=\()/g) ?? [])];

/** Everything the effect closes over besides its setters, by name. */
const FREE = [
  "supabase", "startPackLoad", "withSharedUser", "readPlan", "isReadFailure", "isSessionOutage",
  "coerceSteps", "coerceConcepts", "coerceStoredCards", "toEase", "dayKey",
  "localDateKey", "logStudySession", "readStudyPlan", "fetchMembers", "readInvite",
  "localeFromSearch", "DEFAULT_LOCALE", "packId", "leaveSignal", "window",
  "process", "console", "require", "settleNavPrefetch", "unsettleNavPrefetch",
];

const make = (() => {
  const names = [...FREE, ...SETTERS];
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => () => ${BODY};`, {
    fileName: "pack-load-effect.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "the effect didn't compile");
  return { names, fn: exported.make as (...values: unknown[]) => () => () => void };
})();

type Run = {
  /** Every setter call, in order: [name, value]. */
  calls: [string, unknown][];
  /** The last value each setter was given. */
  last: Record<string, unknown>;
  logged: string[];
  errors: unknown[][];
  /**
   * What the load told the bottom nav (lib/nav-prefetch.ts), with how many
   * setter calls had been made at that moment — so "after the screen was up"
   * can be checked against the calls themselves.
   */
  nav: { what: string; afterCalls: number }[];
  cleanup: () => void;
};

/** Mounts the effect once against `client`, as React would. */
function mount(client: ReturnType<typeof world>["client"], id: number | null = PACK_ID): Run {
  const run: Run = { calls: [], last: {}, logged: [], errors: [], nav: [], cleanup: () => {} };
  const values: Record<string, unknown> = {
    supabase: client,
    startPackLoad, withSharedUser, readPlan, isReadFailure, isSessionOutage,
    coerceSteps, coerceConcepts, coerceStoredCards, toEase, dayKey, localDateKey,
    logStudySession: (_c: unknown, userId: string) => { run.logged.push(userId); return Promise.resolve(); },
    readStudyPlan: () => null,
    fetchMembers: async () => [],
    readInvite: async () => ({ ok: true, token: null, expiresAt: null }),
    localeFromSearch: () => null,
    DEFAULT_LOCALE: "en",
    packId: id,
    leaveSignal: () => undefined,
    window: { location: { origin: "https://stydra.test", search: "", pathname: `/pack/${id}` } },
    settleNavPrefetch: (path: string) => { run.nav.push({ what: `settle ${path}`, afterCalls: run.calls.length }); },
    unsettleNavPrefetch: (path: string) => { run.nav.push({ what: `unsettle ${path}`, afterCalls: run.calls.length }); },
    process: { env: { NODE_ENV: "production" } },
    console: { error: (...a: unknown[]) => { run.errors.push(a); }, warn: () => {}, log: () => {} },
    require: () => { throw new Error("the dev-only branch ran"); },
  };
  for (const name of SETTERS) {
    values[name] = (v: unknown) => { run.calls.push([name, v]); run.last[name] = v; };
  }
  const effect = make.fn(...make.names.map((n) => values[n]));
  run.cleanup = effect();
  return run;
}

const had = (run: Run, name: string) => run.calls.some(([n]) => n === name);
const setTo = (run: Run, name: string, v: unknown) => run.calls.some(([n, x]) => n === name && x === v);
const requests = (w: ReturnType<typeof world>, table: string) => w.sent.filter((r) => r.table === table);

/**
 * No crash reached the effect's catch. A name the lifted code closes over and
 * this file forgot to supply is a ReferenceError there, which would otherwise
 * read as a load that failed on purpose.
 */
function noCrash(run: Run) {
  const crashed = run.errors.find((e) => e[1] instanceof ReferenceError || e[1] instanceof TypeError);
  assert.equal(crashed, undefined, `the load threw: ${String(crashed?.[1])}`);
  assert.ok(!setTo(run, "setLoadFailed", true), "the load ended on the Retry banner");
}

/* ------------------------------------------------------------ the tests */

test("the lifted effect is the page's whole load, and its setters are all accounted for", () => {
  for (const name of ["setPack", "setCardProgress", "setPlan", "setHistoryFailed", "setLoadFailed", "setLoading", "setUserId", "setIsOwner"]) {
    assert.ok(SETTERS.includes(name), `${name} is no longer called by the load`);
  }
  assert.match(BODY, /startPackLoad\(/, "the load asks for the pack and the reader one after another again");
});

test("a confirmed reader's history is read once, before the pack comes back, and reaches the screen", async () => {
  const w = world({ stored: A, user: A });
  const run = mount(w.client);
  await w.settle();
  noCrash(run);

  // The whole point: the history left before the pack's reply was handed back.
  const historyOut = w.events.indexOf("request card_progress");
  const packBack = w.events.indexOf("reply packs");
  assert.ok(historyOut >= 0 && packBack >= 0, `events: ${w.events.join(", ")}`);
  assert.ok(historyOut < packBack, `the history waited for the pack: ${w.events.join(", ")}`);
  assert.ok(w.events.indexOf("request user") < packBack, "getUser waited for the pack");

  // And once each: the early reads are used, not repeated.
  assert.equal(requests(w, "card_progress").length, 1);
  assert.equal(requests(w, "exam_dates").length, 1);
  assert.equal(requests(w, "profiles").length, 1);
  assert.equal(requests(w, "auth/user").length, 1);
  assert.deepEqual(requests(w, "card_progress").map((r) => r.userId), [A.id]);

  assert.deepEqual((run.last.setPack as { id: number }).id, PACK_ID);
  assert.deepEqual(run.last.setCardProgress, [{ card_index: 0, ease: "hard", review_count: 3, next_review: "2026-01-01" }]);
  assert.equal(run.last.setPlan, "pro");
  assert.equal(run.last.setHistoryFailed, false);
  assert.equal(run.last.setLoadFailed, false);
  assert.equal(run.last.setUserId, A.id);
  assert.equal(run.last.setIsOwner, true);
  assert.equal(run.last.setLoading, false);
  assert.deepEqual(run.logged, [A.id], "the study day is logged once, for the confirmed reader");
});

test("the tutor chrome asking in the same tick shares the page's getUser instead of sending its own", async () => {
  // app/loading-wrapper.tsx mounts the tutor chrome on /pack/<id> in the same
  // commit as the page, and it asks who the reader is too. Two GET
  // /auth/v1/user, milliseconds apart, were both on the wait for the sample's
  // first card on Slow 4G. The chrome's own call is here, as it makes it.
  const w = world({ stored: A, user: A });
  const run = mount(w.client);
  const chrome = sharedGetUser(w.client);
  await w.settle();
  noCrash(run);
  assert.equal(requests(w, "auth/user").length, 1, "the page and the tutor chrome each asked the auth server");
  const { data } = await chrome;
  assert.equal(data.user?.id, A.id, "the chrome was handed someone other than the page's reader");
  assert.equal(run.last.setUserId, A.id);
});

test("a failed getUser is not handed on: the next caller asks the auth server again", async () => {
  const w = world({ stored: A, user: 500 });
  const run = mount(w.client);
  await w.settle();
  assert.equal(requests(w, "auth/user").length, 1);
  assert.ok(setTo(run, "setHistoryFailed", true), "an outage stopped the load on the history banner");
  // The chrome, arriving after the failure landed, gets a fresh question.
  await sharedGetUser(w.client);
  assert.equal(requests(w, "auth/user").length, 2, "an outage was remembered instead of retried");
});

test("a stored session for one account and a confirmed other account gets the confirmed account's rows", async () => {
  // The stored id is a guess. If the auth server names someone else, the rows
  // read for the guess are dropped and the reads go again for the real id.
  const w = world({ stored: A, user: B });
  const run = mount(w.client);
  await w.settle();
  noCrash(run);

  assert.deepEqual(requests(w, "card_progress").map((r) => r.userId), [A.id, B.id]);
  assert.deepEqual(run.last.setCardProgress, [{ card_index: 1, ease: "easy", review_count: 1, next_review: "2026-02-02" }],
    "the stored account's ratings were shown to the account the server confirmed");
  assert.equal(run.last.setPlan, "max");
  assert.equal(run.last.setUserId, B.id);
  assert.equal(run.last.setIsOwner, false, "B was made owner of A's pack");
  assert.equal(run.last.setHistoryFailed, false);
  assert.deepEqual(run.logged, [B.id]);
});

test("a signed-out reader reads no history and is left to the gate", async () => {
  const w = world({ stored: null, user: A });
  const run = mount(w.client);
  await w.settle();
  noCrash(run);

  assert.equal(requests(w, "card_progress").length, 0);
  assert.equal(requests(w, "exam_dates").length, 0);
  assert.equal(requests(w, "profiles").length, 0);
  // No session means auth-js answers AuthSessionMissingError itself, without
  // asking the server — and that is not an outage.
  assert.equal(requests(w, "auth/user").length, 0);
  assert.ok(!setTo(run, "setHistoryFailed", true), "a signed-out visitor was told their history failed to load");
  assert.ok(!had(run, "setUserId"));
  assert.ok(!had(run, "setCardProgress"));
  assert.equal(run.last.setLoading, false);
  assert.deepEqual(run.logged, []);
});

test("a pack that is not there says so, and logs no study day", async () => {
  const w = world({ stored: A, user: A, pack: "missing" });
  const run = mount(w.client);
  await w.settle();
  noCrash(run);

  assert.equal(run.last.setLoadFailed, false, "PGRST116 is not found, not a failure of ours");
  assert.ok(!had(run, "setPack"));
  assert.deepEqual(run.logged, [], "the streak grew while the student looked at 'not found'");
  assert.equal(run.last.setIsOwner, false);
  assert.equal(run.last.setLoading, false);
});

test("a pack read that failed raises Retry, and logs no study day", async () => {
  const w = world({ stored: A, user: A, pack: "failed" });
  const run = mount(w.client);
  await w.settle();

  assert.equal(run.last.setLoadFailed, true);
  assert.ok(run.errors.some((e) => e[0] === "[pack] couldn't load the pack:"), "the failure never reached the console");
  assert.ok(!had(run, "setPack"));
  assert.deepEqual(run.logged, [], "the streak grew while the student looked at an error");
  assert.equal(run.last.setLoading, false);
});

for (const [label, answer] of [
  ["a dropped connection", "throw"],
  ["a 500", 500],
  ["a 401 that isn't a missing session", 401],
] as const) {
  test(`a session read that failed with ${label} stops on the history banner, and nothing read early is shown`, async () => {
    const w = world({ stored: A, user: answer });
    const run = mount(w.client);
    await w.settle();
    noCrash(run);

    // The early reads went out — they were started on the stored id...
    assert.deepEqual(requests(w, "card_progress").map((r) => r.userId), [A.id]);
    // ...and not one of their answers reached the screen.
    assert.equal(run.last.setHistoryFailed, true, "the outage went to the console and the screen said nothing");
    assert.ok(!had(run, "setCardProgress"), "ratings read on an unconfirmed id were shown");
    assert.ok(!had(run, "setPlan"), "a plan read on an unconfirmed id was shown");
    assert.ok(!had(run, "setUserId"));
    assert.ok(!had(run, "setIsOwner"));
    assert.deepEqual(run.logged, [], "a study day was logged for an unconfirmed reader");
    assert.equal(run.last.setLoading, false, "the outage left the spinner running");
    assert.ok(run.errors.some((e) => e[0] === "[pack] couldn't read the session:"));
    // The pack itself needs no session, so it still renders under the banner.
    assert.equal((run.last.setPack as { id: number }).id, PACK_ID);
  });
}

test("a session read that throws outright still ends on the Retry banner", async () => {
  // Started early, with a rejection handler attached so a stale run can't
  // leak — which must not also swallow the throw for the run that awaits it.
  const w = world({ stored: A, user: A });
  (w.client.auth as { getUser: () => Promise<unknown> }).getUser = () => Promise.reject(new Error("boom"));
  const run = mount(w.client);
  await w.settle();
  await sleep(20);

  assert.equal(run.last.setLoadFailed, true, "the throw was swallowed and the screen sat on its spinner");
  assert.equal(run.last.setLoading, false);
  assert.ok(!had(run, "setCardProgress"));
  assert.deepEqual(run.logged, []);
});

test("a run that Retry replaced writes nothing, and the run that replaced it writes everything", async () => {
  const w = world({ stored: A, user: A });
  const first = mount(w.client);
  first.cleanup();
  const second = mount(w.client);
  await w.settle();
  noCrash(second);

  assert.deepEqual(first.calls, [], `the replaced run wrote ${first.calls.map(([n]) => n).join(", ")}`);
  assert.deepEqual(first.logged, []);
  assert.equal(second.last.setUserId, A.id);
  assert.equal(second.last.setLoading, false);
  assert.deepEqual(second.last.setCardProgress, [{ card_index: 0, ease: "hard", review_count: 3, next_review: "2026-01-01" }]);
});

test("an id that is not a number asks nothing at all", async () => {
  const w = world({ stored: A, user: A });
  const run = mount(w.client, null);
  await w.settle();
  assert.deepEqual(w.sent, []);
  assert.deepEqual(run.calls, [["setLoading", false]]);
});

/* ------------------------------------------- what the bottom nav is told */

// The tabs hold their prefetch on a pack until the load says it is done (see
// lib/nav-prefetch.ts), so the load has to say so however it ends — a load
// that forgot one exit would leave the tabs to the ten-second fallback — and
// never before its own reads are finished, which is the whole point.
const settled = (run: Run) => run.nav.filter((n) => n.what.startsWith("settle "));

test("the tabs are released after the load's last write, not before", async () => {
  const w = world({ stored: A, user: A });
  const run = mount(w.client);
  assert.deepEqual(run.nav, [], "the tabs were released before a single read came back");
  await w.settle();
  await sleep(5);
  noCrash(run);
  assert.deepEqual(settled(run).map((n) => n.what), [`settle /pack/${PACK_ID}`]);
  // After the invite panel's reads too: those are this screen's reads as well.
  assert.ok(had(run, "setInviteFailed"), "the owner's invite reads didn't run");
  assert.equal(settled(run)[0].afterCalls, run.calls.length, "the tabs were released with the load still writing");
});

for (const [name, scenario, id] of [
  ["a session outage", { stored: A, user: 500 }, PACK_ID],
  ["a pack that is gone", { stored: A, user: A, pack: "missing" }, PACK_ID],
  ["a signed-out reader", { stored: null, user: 401 }, PACK_ID],
  ["an id that is not a pack", { stored: A, user: A }, null],
] as const) {
  test(`the tabs are released when the load ends on ${name}`, async () => {
    const w = world(scenario as Scenario);
    const run = mount(w.client, id);
    await w.settle();
    await sleep(5);
    assert.equal(settled(run).length, 1, `told: ${run.nav.map((n) => n.what).join(", ")}`);
    assert.equal(run.last.setLoading, false);
    assert.equal(settled(run)[0].afterCalls, run.calls.length);
  });
}

test("the tabs are released when the load throws and ends on Retry", async () => {
  const w = world({ stored: A, user: A });
  (w.client.auth as { getUser: () => Promise<unknown> }).getUser = () => Promise.reject(new Error("boom"));
  const run = mount(w.client);
  await w.settle();
  await sleep(20);
  assert.equal(run.last.setLoadFailed, true);
  assert.equal(settled(run).length, 1, `told: ${run.nav.map((n) => n.what).join(", ")}`);
});

test("a replaced run never releases the tabs, and leaving takes its release back", async () => {
  const w = world({ stored: A, user: A });
  const first = mount(w.client);
  first.cleanup();
  const second = mount(w.client);
  await w.settle();
  await sleep(5);
  assert.deepEqual(first.nav.map((n) => n.what), [`unsettle /pack/${PACK_ID}`], "a replaced run spoke for the screen");
  assert.deepEqual(second.nav.map((n) => n.what), [`settle /pack/${PACK_ID}`]);
  second.cleanup();
  assert.deepEqual(second.nav.map((n) => n.what), [`settle /pack/${PACK_ID}`, `unsettle /pack/${PACK_ID}`]);
});

/* ------------------------------------------------- the helper by itself */

test("speculate hands back the early read for the same id and reads again for another", async () => {
  const reads: string[] = [];
  const read = async (id: string) => { reads.push(id); return `rows of ${id}`; };

  const same = speculate(Promise.resolve("u1"), read);
  assert.equal(await same("u1"), "rows of u1");
  assert.deepEqual(reads, ["u1"]);

  reads.length = 0;
  const other = speculate(Promise.resolve("u1"), read);
  assert.equal(await other("u2"), "rows of u2");
  assert.deepEqual(reads, ["u1", "u2"]);

  reads.length = 0;
  const none = speculate(Promise.resolve(null), read);
  assert.equal(await none("u3"), "rows of u3");
  assert.deepEqual(reads, ["u3"], "a read was started for nobody");

  reads.length = 0;
  const unreadable = speculate(Promise.reject(new Error("storage")), read);
  assert.equal(await unreadable("u4"), "rows of u4", "a storage error broke the load instead of reading as no id");
  assert.deepEqual(reads, ["u4"]);
});

test("a guess nobody asks for can fail without an unhandled rejection", async () => {
  const before = unhandled.length;
  // Never asked: the load stopped on an outage.
  speculate(Promise.resolve("u1"), () => Promise.reject(new Error("dropped")));
  // Asked for someone else: the guess is dropped.
  const other = speculate(Promise.resolve("u1"), (id) => (id === "u1" ? Promise.reject(new Error("dropped")) : Promise.resolve("ok")));
  assert.equal(await other("u2"), "ok");
  // A run Retry replaced, whose pack and user answers nobody awaits.
  startPackLoad(
    { auth: { getSession: () => Promise.reject(new Error("storage")), getUser: () => Promise.reject(new Error("user")) } },
    () => Promise.reject(new Error("pack")),
    () => Promise.reject(new Error("history")),
  );
  await sleep(30);
  assert.equal(unhandled.length, before, `unhandled: ${unhandled.slice(before).map(String).join("; ")}`);
});

test("the guess that is asked for still rejects to the one who asked", async () => {
  const same = speculate(Promise.resolve("u1"), () => Promise.reject(new Error("dropped")));
  await assert.rejects(same("u1"), /dropped/);
});

test("nothing in this file left a rejection unhandled", async () => {
  await sleep(50);
  assert.deepEqual(unhandled.map(String), []);
});
