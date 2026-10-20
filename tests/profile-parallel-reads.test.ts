/**
 * /profile used to wait for each of its reads before asking for the next:
 * the session, then the profile row, then the packs, then the streak, then the
 * mastered cards and memberships together, then the shared packs. Nothing
 * after the profile row needs the profile row — the packs, the streak and the
 * card_progress/pack_members pair need only the user id — so on a phone with
 * a few hundred milliseconds a round trip, three of those waits were the
 * student watching a spinner for no reason. Profile was the slowest signed-in
 * screen measured (about 4 s to "Edit username" on a slow phone).
 *
 * These run the screen's own `load()` — lifted out of app/profile/page.tsx
 * with the TypeScript parser and transpiled, not re-written here — against
 * stubbed reads, so what they pin is the order the page really asks in, and
 * that the reads started early change nothing about what the screen shows,
 * on the way it succeeds or on any of the ways it fails.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const PAGE = join(import.meta.dirname, "..", "app/profile/page.tsx");

/** The `async function load()` inside the page's load effect, as plain JS. */
function loadSource(): string {
  const text = readFileSync(PAGE, "utf8");
  const file = ts.createSourceFile(PAGE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found: string | null = null;
  const visit = (node: ts.Node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === "load") {
      found = node.getText(file);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, "app/profile/page.tsx has no `async function load()` any more");
  return ts.transpileModule(found, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
}

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

type Paged = { rows: unknown[]; complete: boolean; error: unknown };

/**
 * One run of the page's load(), with every read held until the test answers
 * it. `log` is the order the reads were asked for and the state was set in.
 */
function harness() {
  const log: string[] = [];
  const sets: [string, unknown][] = [];
  const profile = deferred<{ row: unknown; error: unknown }>();
  const rows = new Map<string, Deferred<Paged>>();
  const streaks = deferred<{ current: number; best: number } | null>();
  const joined = deferred<Paged>();
  const rowsFor = (table: string) => {
    if (!rows.has(table)) rows.set(table, deferred<Paged>());
    return rows.get(table)!;
  };

  const chain = (table: string) => {
    const q = {
      table,
      select: () => q,
      eq: () => q,
      in: () => q,
    };
    return q;
  };
  const supabase = { from: (table: string) => chain(table) };

  const scope: Record<string, unknown> = {
    alive: true,
    supabase,
    sharedGetUser: async () => ({ data: { user: { id: "u1", email: "s@example.test" } }, error: null }),
    isSessionOutage: () => false,
    readProfile: () => { log.push("read:profiles"); return profile.promise; },
    fetchAllRows: (build: () => { table: string }) => {
      const { table } = build();
      log.push(`read:${table}`);
      return rowsFor(table).promise;
    },
    getStreaks: () => { log.push("read:study_sessions"); return streaks.promise; },
    fetchAllIn: (ids: unknown[]) => { log.push(`read:shared(${ids.join(",")})`); return joined.promise; },
    coerceStoredPacks: (data: unknown) => data,
    xpFromCards: (cards: number) => cards * 10,
    ratedCardsByPack: (_decks: unknown, easy: unknown[]) => easy,
    flattenCards: (cards: unknown[]) => cards,
  };
  const scopeProxy = new Proxy(scope, {
    has: (target, key) => typeof key === "string" && (key in target || /^set[A-Z]/.test(key)),
    get: (target, key) => {
      if (typeof key === "string" && key in target) return target[key];
      if (typeof key === "string" && /^set[A-Z]/.test(key)) {
        return (value: unknown) => { sets.push([key, value]); log.push(key); };
      }
      return undefined;
    },
  });
  // `with` is what lets the lifted function find the page's imports and state
  // setters by name; Function bodies are sloppy-mode, where it is allowed.
  const make = new Function("scope", `with (scope) { ${loadSource()}\n return load; }`);
  const load = make(scopeProxy) as () => Promise<void>;
  /** Fail a read the page asked for, the way a dropped connection would; a read
   * it never asked for has nobody to fail to. */
  const fail = (table: string) => {
    if (!log.includes(`read:${table}`)) return;
    const err = new Error(`${table} threw`);
    if (table === "study_sessions") streaks.reject(err);
    else rowsFor(table).reject(err);
  };
  return { log, sets, profile, rowsFor, streaks, joined, load, scope, fail };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

const ok = (rowsIn: unknown[]): Paged => ({ rows: rowsIn, complete: true, error: null });

test("the packs, the streak and the badge counts are asked for while the profile row is still on its way", async () => {
  const h = harness();
  const run = h.load();
  await settle();
  // The profile row has not come back. Every read that needs only the user id
  // should already be on the wire beside it rather than queued behind it.
  for (const read of ["read:profiles", "read:packs", "read:study_sessions", "read:card_progress", "read:pack_members"]) {
    assert.ok(h.log.includes(read), `${read} waits for the profile row before it is asked: ${h.log.join(" → ")}`);
  }
  // The shared packs are the one read that really does depend on another:
  // their ids come from pack_members.
  assert.ok(!h.log.some((l) => l.startsWith("read:shared")), "the shared-pack read went out before the memberships came back");
  assert.ok(!h.sets.some(([k]) => k === "setLoading"), "the screen stopped loading with the profile unanswered");

  h.profile.resolve({ row: { username: "ana", plan: "pro" }, error: null });
  h.rowsFor("packs").resolve(ok([{ id: 1, flashcards: [{}, {}] }, { id: 2, flashcards: [{}] }]));
  h.streaks.resolve({ current: 4, best: 9 });
  h.rowsFor("card_progress").resolve(ok([{ pack_id: 1, card_index: 0 }]));
  h.rowsFor("pack_members").resolve(ok([{ pack_id: 7 }, { pack_id: 7 }, { pack_id: 8 }]));
  await settle();
  assert.ok(h.log.includes("read:shared(7,8)"), "the shared packs are asked for by the de-duplicated member ids");
  h.joined.resolve(ok([{ id: 7 }]));
  await run;

  // What the screen shows, and the order it is told it — the same as when
  // every read waited for the one before it.
  assert.deepEqual(h.sets, [
    ["setEmail", "s@example.test"],
    ["setUserId", "u1"],
    ["setUsername", "ana"],
    ["setNewUsername", "ana"],
    ["setAvatarUrl", ""],
    ["setPlan", "pro"],
    ["setPortalUrl", null],
    ["setPacks", 2],
    ["setTotalCards", 3],
    ["setXp", 30],
    ["setStreak", 4],
    ["setBestStreak", 9],
    ["setMastered", 1],
    ["setSharedJoined", 1],
    ["setLoading", false],
  ]);
});

/** Every early read failing as loudly as it can, after the screen has given up. */
async function noUnhandled(fn: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const onRejection = (reason: unknown) => { seen.push(reason); };
  process.on("unhandledRejection", onRejection);
  try {
    await fn();
    await settle();
  } finally {
    process.off("unhandledRejection", onRejection);
  }
  return seen;
}

test("a failed profile read still shows the banner and nothing else, and the reads it no longer needs fail quietly", async () => {
  const h = harness();
  const unhandled = await noUnhandled(async () => {
    const run = h.load();
    await settle();
    h.profile.resolve({ row: null, error: { code: "500" } });
    await run;
    h.fail("packs");
    h.fail("study_sessions");
    h.fail("card_progress");
  });
  assert.deepEqual(unhandled, [], "a read nobody waits for any more surfaced as an unhandled rejection");
  assert.deepEqual(h.sets.slice(2), [["setLoadFailed", true], ["setLoading", false]],
    "a failed profile read shows the banner, not a screen half-filled from the reads beside it");
});

test("a failed packs read still shows the banner without a streak or a badge count", async () => {
  const h = harness();
  const unhandled = await noUnhandled(async () => {
    const run = h.load();
    await settle();
    h.profile.resolve({ row: { username: "ana" }, error: null });
    h.rowsFor("packs").resolve({ rows: [], complete: false, error: { code: "500" } });
    h.streaks.resolve({ current: 4, best: 9 });
    await run;
    h.fail("pack_members");
  });
  assert.deepEqual(unhandled, []);
  const keys = h.sets.map(([k]) => k);
  assert.ok(!keys.includes("setStreak") && !keys.includes("setMastered") && !keys.includes("setPacks"),
    `a failed packs read went on to fill the screen: ${keys.join(", ")}`);
  assert.deepEqual(h.sets.slice(-2), [["setLoadFailed", true], ["setLoading", false]]);
});

test("a failed badge read still says so, after the streak it does not depend on", async () => {
  const h = harness();
  const run = h.load();
  await settle();
  h.profile.resolve({ row: null, error: null });
  h.rowsFor("packs").resolve(ok([]));
  h.streaks.resolve(null);
  h.rowsFor("card_progress").resolve({ rows: [], complete: false, error: { code: "500" } });
  h.rowsFor("pack_members").resolve(ok([]));
  await settle();
  h.joined.resolve(ok([]));
  await run;
  const keys = h.sets.map(([k]) => k);
  assert.deepEqual(keys.slice(keys.indexOf("setStreak")),
    ["setStreak", "setBestStreak", "setMastered", "setSharedJoined", "setLoadFailed", "setLoading"]);
  assert.deepEqual(h.sets.find(([k]) => k === "setStreak"), ["setStreak", null],
    "an unknown streak stays unknown rather than becoming a zero");
});

test("a run that was replaced while its reads were out writes nothing", async () => {
  const h = harness();
  const run = h.load();
  await settle();
  const before = h.sets.length;
  // The effect's cleanup flips `alive`; the lifted load() reads it by name.
  h.scope.alive = false;
  h.profile.resolve({ row: { username: "ana" }, error: null });
  h.rowsFor("packs").resolve(ok([{ id: 1, flashcards: [{}] }]));
  h.streaks.resolve({ current: 1, best: 1 });
  h.rowsFor("card_progress").resolve(ok([]));
  h.rowsFor("pack_members").resolve(ok([]));
  await settle();
  h.joined.resolve(ok([]));
  await run;
  assert.deepEqual(h.sets.slice(before), [], "a replaced run wrote over the screen");
});
