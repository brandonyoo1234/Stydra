/**
 * The world `usePlanRefresh` runs in, minus the browser and the database.
 *
 * The hook under test is the real one, reading through the real Supabase
 * client and `readPlan`. What is ours: a PostgREST stand-in on `fetch` whose
 * `profiles` row the test flips the way the Lemon Squeezy webhook would, a
 * tab-scoped `sessionStorage`, and a `document`/`window` that keep the
 * listeners the hook adds so a test can fire the click and the tab return
 * itself. Nothing leaves the process: any other host throws.
 *
 * The clock is the caller's. Tests enable node:test's mock timers for
 * `setTimeout` and `Date` and move them with `advance`, which also lets the
 * promises a read is made of settle between steps — so the post-checkout
 * schedule's ~29 seconds take a few milliseconds.
 */
import type { TestContext } from "node:test";

import { loadSupabase } from "../lib/supabase-lazy";

/** The one host the stand-in answers for; whatever the machine's env says, the client is built for this. */
export const STUB_HOST = "supabase.stub.test";

export const USER = "33333333-3333-4333-8333-333333333333";

/**
 * What the database says the plan is (`plan`), how many reads it answered
 * (`reads`), and how many of the next reads fail with a 500 (`failNext`).
 *
 * `portal` is the row's `customer_portal_url`, which the webhook writes with
 * the plan, and `selects` is the column list of each read in order. Like
 * PostgREST, the stand-in answers with the columns a read asked for and no
 * others: a read that selects `plan` alone gets no link, whatever the row has.
 */
export const db: { plan: string; reads: number; failNext: number; portal: string | null; selects: string[] } =
  { plan: "free", reads: 0, failNext: 0, portal: null, selects: [] };

type Listener = (e: unknown) => void;
const listeners = { document: new Map<string, Set<Listener>>(), window: new Map<string, Set<Listener>>() };
const store = new Map<string, string>();
const realFetch = globalThis.fetch;
const saved: Record<string, unknown> = {};

function target(which: keyof typeof listeners, extra: Record<string, unknown> = {}) {
  const map = listeners[which];
  return {
    ...extra,
    addEventListener(type: string, fn: Listener) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      map.get(type)?.delete(fn);
    },
  };
}

/** Install the stand-ins. Call from `before`. */
export async function installPlanStub(): Promise<void> {
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://${STUB_HOST}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-publishable";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== STUB_HOST) throw new Error(`unexpected request to ${url.origin}`);
    if (url.pathname === "/rest/v1/profiles") {
      db.reads++;
      const columns = (url.searchParams.get("select") ?? "*").split(",").map((c) => c.trim());
      db.selects.push(columns.join(","));
      if (db.failNext > 0) {
        db.failNext--;
        return new Response(JSON.stringify({ code: "XX000", message: "boom" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      const row: Record<string, unknown> = { plan: db.plan };
      if (columns.includes("customer_portal_url") || columns.includes("*")) row.customer_portal_url = db.portal;
      return new Response(JSON.stringify([row]), {
        status: 200,
        headers: { "content-type": "application/json", "content-range": "0-0/1" },
      });
    }
    return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  // The client is built and its auth settled while there is no `window`, so it
  // takes itself for a server and starts no refresh timer that would outlive
  // the test.
  //
  // Built through `loadSupabase`, the very loader the hook calls, and not by
  // importing ../lib/supabase directly. The loader caches its `import()`, and
  // only a call to it fills that cache: a direct import loads the module but
  // leaves the hook's first `loadSupabase()` to run an `import()` of its own.
  // Under tsx that import goes through module hooks on another thread even for
  // a module already loaded, and comes back after 35 to 65 turns of the event
  // loop on Node 22 here, while `advance(t, 0)` lets about 40 pass. So a
  // test's first read after a checkout landed in the step it was asserted in,
  // or did not, by the scheduler's whim: "the hook never read the plan after a
  // checkout" and "the wall is still up after the first poll back from
  // checkout" were that race, never the hook. Warmed here, every later call is
  // one turn (tests/plan-refresh-stub.test.ts holds it).
  const supabase = await loadSupabase();
  await supabase.auth.getSession();
  // The pin above has to be the URL the client was built with. A module that
  // imported ../lib/supabase statically before `before` ran would have built
  // it from whatever the machine's env held, and every read would then be
  // refused by the fetch above instead of answered — or, with a fetch that
  // did not refuse, sent to that project.
  const builtFor = String((supabase as unknown as { supabaseUrl: unknown }).supabaseUrl);
  if (new URL(builtFor).hostname !== STUB_HOST) {
    throw new Error("the Supabase client was built before the stub pinned its URL; import the code under test after installPlanStub");
  }

  for (const k of ["window", "document", "sessionStorage", "Element"]) saved[k] = (globalThis as Record<string, unknown>)[k];
  Object.assign(globalThis, {
    window: target("window"),
    document: target("document", { visibilityState: "visible" }),
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    },
    Element: FakeElement,
  });
}

/** Put the globals back. Call from `after`. */
export function removePlanStub(): void {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(saved)) (globalThis as Record<string, unknown>)[k] = v;
}

/** A fresh tab: empty storage, the database at `plan`, no reads yet. */
export function freshTab(plan: string): void {
  store.clear();
  db.plan = plan;
  db.reads = 0;
  db.failNext = 0;
  db.portal = null;
  db.selects = [];
}

/** What `sessionStorage` holds, for asserting on. */
export const storage: ReadonlyMap<string, string> = store;

/** An element inside an anchor with this href, as the click listener sees one. */
class FakeElement {
  constructor(private readonly href: string | null) {}
  closest(selector: string) {
    if (selector !== "a" || this.href === null) return null;
    return { getAttribute: (name: string) => (name === "href" ? this.href : null) };
  }
}

/**
 * A press on a link to `href`, delivered the way the browser would: one event
 * object, to every capture listener on the document.
 */
export function press(href: string): void {
  const e = { target: new FakeElement(href) };
  for (const fn of [...(listeners.document.get("click") ?? [])]) fn(e);
}

/** The student comes back to the tab: `visibilitychange`, as the browser fires it. */
export function tabReturn(): void {
  for (const fn of [...(listeners.document.get("visibilitychange") ?? [])]) fn({});
}

/** How many listeners of a type the hook has on the document. */
export function listening(type: string): number {
  return listeners.document.get(type)?.size ?? 0;
}

/** Let every promise that can settle without the clock settle. */
export async function settle(): Promise<void> {
  for (let n = 0; n < 20; n++) await new Promise((r) => setImmediate(r));
}

/** Move the mocked clock `ms` forward in small steps, settling between them. */
export async function advance(t: TestContext, ms: number, step = 250): Promise<void> {
  await settle();
  // A zero-delay timer still waits for a tick, so `advance(t, 0)` runs one.
  let done = 0;
  do {
    const by = Math.min(step, ms - done);
    t.mock.timers.tick(by);
    done += by;
    await settle();
  } while (done < ms);
}

/** Mock `setTimeout` and `Date`, starting the clock at the real now. */
export function mockClock(t: TestContext): void {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
}
