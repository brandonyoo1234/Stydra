/**
 * "This month" was four different months.
 *
 * The window was written out four times — twice on the server in
 * lib/rate-limit.ts, twice in the browser on /upload and /podcast — and every
 * copy was the same three statements:
 *
 *     const m = new Date(); m.setDate(1); m.setHours(0, 0, 0, 0);
 *
 * which is midnight on the 1st *in whatever timezone the process is running
 * in*. On Vercel that is UTC; in a browser it is the student's own. Those are
 * not hours apart at the boundary, they are a month apart, and both directions
 * cost something real: in Tokyo at 02:00 on the 1st the screen counts nothing
 * and invites the student to paste in a lecture the server then refuses; in
 * Los Angeles at 18:00 on the 31st the screen shows an upgrade wall for packs
 * the server reset six hours ago.
 *
 * So there is one window, stated in UTC rather than inherited from the process,
 * in lib/usage-month.ts. What is held here is the four ways that decays: the
 * window drifting back to local time, a fifth copy of it appearing somewhere,
 * a failed count being read as an empty month, and a screen drawing a meter
 * from a number it worked out itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { monthStartIso, countThisMonth } from "../lib/usage-month";
import { LOCALES } from "../lib/i18n/config";
import { closeParen, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = "lib/usage-month.ts";
const DICT_DIR = "lib/i18n/dictionaries";

const dictionaries = () =>
  readdirSync(`${import.meta.dirname}/../${DICT_DIR}`)
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => [f.replace(/\.ts$/, ""), src(`${DICT_DIR}/${f}`)] as const);

/**
 * Run `f` with the process pinned to `tz`.
 *
 * Node re-reads process.env.TZ on the next Date operation, so this actually
 * moves local time rather than only claiming to — which is the point: the
 * assertions below have to fail on a machine in Seoul, on one in UTC, and in
 * CI, and a test that only exercises the runner's own timezone would pass for
 * the local implementation on any box that happened to be set to UTC.
 */
function inTimezone<T>(tz: string, f: () => T): T {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    return f();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** Two extremes, 25 hours apart: Kiritimati is +14 and Niue is −11. */
const EAST = "Pacific/Kiritimati";
const WEST = "Pacific/Niue";

test("the timezone switch this file relies on actually moves local time", () => {
  // Everything below is worthless if setting TZ is a no-op — the two answers
  // would agree because nothing moved, not because the window is UTC.
  const d = new Date("2026-08-01T02:00:00+09:00");
  assert.equal(inTimezone(EAST, () => d.getDate()), 1);
  assert.equal(inTimezone(WEST, () => d.getDate()), 31);
});

// ── the window ──────────────────────────────────────────────────────────────

test("the month opens at the same instant in every timezone", () => {
  // Both worked examples from the docblock, and a mid-month instant that no
  // boundary rule can get wrong, so a mutant has to break all three.
  for (const iso of [
    "2026-08-01T02:00:00+09:00", // Tokyo, just after midnight on the 1st
    "2026-07-31T18:00:00-07:00", // Los Angeles, still the 31st
    "2026-02-14T12:00:00Z",
    "2026-01-01T00:00:00Z",
    "2026-12-31T23:59:59Z",
  ]) {
    const d = new Date(iso);
    const east = inTimezone(EAST, () => monthStartIso(d));
    const west = inTimezone(WEST, () => monthStartIso(d));
    assert.equal(east, west, `${iso} opened two different months`);
    // And the month it opened is the one the instant is in *in UTC*, which is
    // the month the `created_at` column it will be compared against is stamped
    // in. Derived from the instant rather than written out, so this stays a
    // statement about the rule and not about five dates.
    assert.equal(east, `${d.toISOString().slice(0, 8)}01T00:00:00.000Z`, iso);
  }
});

test("the two worked examples land where the docblock says they do", () => {
  // The whole bug in two lines: these two instants are seven hours apart and
  // belong to different months, and the local implementation put them the
  // wrong way round on the machines that mattered.
  assert.equal(monthStartIso(new Date("2026-08-01T02:00:00+09:00")), "2026-07-01T00:00:00.000Z");
  assert.equal(monthStartIso(new Date("2026-07-31T18:00:00-07:00")), "2026-08-01T00:00:00.000Z");
});

test("the window is a midnight, on a 1st, in ISO", () => {
  // PostgREST compares strings here. A window that stringified to anything but
  // this would filter on a value the column never matches.
  for (const iso of ["2026-03-09T04:05:06.789Z", "2027-11-30T23:00:00Z"]) {
    assert.match(monthStartIso(new Date(iso)), /^\d{4}-\d{2}-01T00:00:00\.000Z$/);
  }
});

test("with no argument the window is the month it is now", () => {
  const now = new Date();
  assert.equal(monthStartIso(), monthStartIso(now));
  assert.ok(monthStartIso() <= now.toISOString(), "the month has not started yet");
});

// ── the count ───────────────────────────────────────────────────────────────

type Answer = { count: number | null; error: PostgrestError | null };

/** Records the query it was asked for, so the filters can be asserted on. */
function fakeClient(answer: Answer) {
  const seen: { table?: string; select?: unknown[]; eq: [string, unknown][]; gte: [string, unknown][] } =
    { eq: [], gte: [] };
  const chain = {
    select: (...args: unknown[]) => {
      seen.select = args;
      return chain;
    },
    eq: (col: string, val: unknown) => {
      seen.eq.push([col, val]);
      return chain;
    },
    gte: (col: string, val: unknown) => {
      seen.gte.push([col, val]);
      return Promise.resolve(answer);
    },
  };
  const client = {
    from: (table: string) => {
      seen.table = table;
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, seen };
}

const BOOM = {
  message: "permission denied for table api_usage",
  details: "",
  hint: "",
  code: "42501",
} as PostgrestError;

test("a count that came back is the number of requests this month", async () => {
  const { client, seen } = fakeClient({ count: 2, error: null });
  const r = await countThisMonth(client, "u1", "generate", new Date("2026-08-15T00:00:00Z"));
  assert.deepEqual(r, { used: 2, error: null });
  assert.equal(seen.table, "api_usage");
  assert.deepEqual(seen.eq, [
    ["user_id", "u1"],
    ["route", "generate"],
  ]);
  assert.deepEqual(seen.gte, [["created_at", "2026-08-01T00:00:00.000Z"]]);
});

test("the count is a count, not a download of the rows", async () => {
  // `head: true` means no body comes back. Without it this pulls every usage
  // row of the month over the wire to look at its length — on the server, per
  // metered request.
  const { client, seen } = fakeClient({ count: 0, error: null });
  await countThisMonth(client, "u1", "solve");
  assert.deepEqual(seen.select, ["id", { count: "exact", head: true }]);
});

test("an empty month is nothing used, not nothing known", async () => {
  // PostgREST's exact total for a read that matched no rows is 0. `null` means
  // there was no readable total in the response at all, and is tested at the
  // shared Supabase boundary rather than being made to impersonate emptiness.
  const { client } = fakeClient({ count: 0, error: null });
  assert.deepEqual(await countThisMonth(client, "u1", "podcast"), { used: 0, error: null });
});

test("a count that failed is not a month with nothing used", async () => {
  // The whole reason `used` is a union and not a number. supabase-js reports a
  // failure in `error` rather than by throwing, so the old `count ?? 0` turned
  // a denied read into a full allowance — on the server, that is a quota that
  // silently stopped existing.
  const { client } = fakeClient({ count: null, error: BOOM });
  const r = await countThisMonth(client, "u1", "generate");
  assert.equal(r.used, null);
  assert.equal(r.error, BOOM);
});

// ── one copy of the window ──────────────────────────────────────────────────

/** `new Date(…, getMonth(), 1)` and `d.setDate(1)`: first-of-the-month, by hand. */
const MONTH_START = /\.setUTCDate\(\s*1\s*\)|\.setDate\(\s*1\s*\)|getUTCMonth\(\)\s*,\s*1\s*\)|getMonth\(\)\s*,\s*1\s*\)/;

function handRolledWindows(files: [string, string][]): string[] {
  return files
    .filter(([rel]) => rel !== HOME)
    .flatMap(([rel, code]) => {
      const hit = MONTH_START.exec(withoutComments(code));
      return hit ? [`${rel} — ${hit[0]}`] : [];
    });
}

test("the hand-rolled-window scan finds one, and doesn't invent them", () => {
  assert.deepEqual(
    handRolledWindows([
      ["a.tsx", "const m = new Date(); m.setDate(1); m.setHours(0, 0, 0, 0);"],
      ["b.ts", "const m = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1));"],
      // The real near-misses in this repo: relative day arithmetic, which
      // moves a date by a number and never to the 1st.
      ["c.tsx", "cursor.setDate(cursor.getDate() + 1);"],
      ["d.ts", "d.setDate(from.getDate() - n);"],
      ["e.tsx", "end.setDate(end.getDate() + (6 - end.getDay()));"],
      // Quoting the bug is what the docblock in lib/usage-month.ts does.
      ["f.ts", "// the old code said m.setDate(1) and meant local midnight"],
      [HOME, "m.setDate(1)"],
    ]),
    ["a.tsx — .setDate(1)", "b.ts — getUTCMonth(), 1)"],
  );
});

test("nothing outside lib/usage-month.ts works out when the month started", () => {
  assert.deepEqual(handRolledWindows(sources()), []);
});

/** Who is allowed to ask the database how much of the month is spent. */
const COUNTERS = [HOME, "lib/rate-limit.ts"];

function usageQueries(files: [string, string][]): string[] {
  return files
    .filter(([rel]) => !COUNTERS.includes(rel))
    .filter(([, code]) => /\.from\(\s*"api_usage"/.test(withoutComments(code)))
    .map(([rel]) => rel);
}

test("the usage-query scan reads code, not table names in a list", () => {
  assert.deepEqual(
    usageQueries([
      ["a.tsx", 'const { count } = await supabase.from("api_usage").select("id");'],
      // app/api/delete-account/route.ts names the table in an array of tables
      // to clear. That is not a second count.
      ["b.ts", 'for (const table of ["packs", "api_usage"]) await admin.from(table).delete();'],
      // Quoting the query is what the note in app/upload/page.tsx does.
      ["c.ts", '// this used to be supabase.from("api_usage").select("id", …)'],
      ["lib/rate-limit.ts", 'client.from("api_usage").insert({ user_id, route })'],
    ]),
    ["a.tsx"],
  );
});

test("no screen counts the month for itself", () => {
  // A screen that queries api_usage directly has, by construction, a second
  // copy of the window in it — and it is the copy a student reads.
  assert.deepEqual(usageQueries(sources()), []);
});

// ── one meter ───────────────────────────────────────────────────────────────

const METER = "components/UsageMeter.tsx";

/**
 * Every screen that draws a usage meter, found by the fact that it draws one.
 *
 * This was a written list of two, and the app has three such screens. The
 * missing one was /podcast, whose count was a plain `useState(0)` — so between
 * the plan landing and the count doing, it painted "0 of 7 used" from a number
 * nobody had taken, which is the exact thing the rule below forbids, in the
 * file the rule below was not looking at. Setting its meter to a literal `0`
 * left this file 20/20 green.
 *
 * A screen that renders the component is, by construction, a screen that draws
 * a count. That is the property; the list was a guess at who had it.
 */
function meterScreens(): string[] {
  return sources()
    .filter(([rel]) => rel !== METER)
    .filter(([, code]) => /<UsageMeter\b/.test(withoutComments(code)))
    .map(([rel]) => rel)
    .sort();
}

/**
 * The names /upload, /solve and /podcast have had a meter under since it
 * shipped. The scan above may find more than this and should; it may never
 * find fewer. A derived population has the opposite failure of a written one —
 * it shrinks in silence when its last source is rewritten, and an empty
 * population passes every assertion below it.
 */
const METERED_BEFORE = ["app/podcast/page.tsx", "app/solve/page.tsx", "app/upload/page.tsx"];

test("no screen has quietly stopped being found by the meter scan", () => {
  const gone = METERED_BEFORE.filter((rel) => !meterScreens().includes(rel));
  assert.deepEqual(gone, [], "this screen draws no meter any more — or the scan stopped seeing it");
});

test("the server and the screens share the window, by importing it", () => {
  for (const rel of ["lib/rate-limit.ts", ...meterScreens()]) {
    assert.match(
      withoutComments(src(rel)),
      /from "@\/lib\/usage-month"/,
      `${rel} stopped reading the window from ${HOME}`,
    );
  }
});

test("the metered screens draw the same meter", () => {
  // Three screens, one component. The bar, the amber warning before the wall
  // and the red at it are a judgement about how a limit should be introduced,
  // and it should not be made three times.
  const drawers = sources()
    .filter(([, code]) => /t\(\s*"common\.usedThisMonth"/.test(withoutComments(code)))
    .map(([rel]) => rel);
  assert.deepEqual(drawers, [METER]);
});

/**
 * The state a screen's `used=` prop is drawn from — `used={usage.used}` gives
 * `usage`, `used={podcastsUsed}` gives itself.
 *
 * The root rather than the whole expression, because that is what `useState`
 * names, and the initialiser is the thing worth reading.
 */
function usedFrom(code: string): string[] {
  return [...code.matchAll(/<UsageMeter\b[^>]*?\bused=\{\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
}

test("no meter is drawn from a count nobody could take", () => {
  // The count is null until one comes back. The alternative — a number
  // defaulting to 0 — reads as "nothing used", and is wrong in the direction
  // that costs the student the work: they are shown a full allowance and
  // offered every button, and the number jumps under them a round trip later.
  //
  // Checking the initialiser is enough, and the render gate needs no rule of
  // its own: `UsageMeter` takes `used: number`, so a nullable count that is
  // not gated does not compile. The type checker is the second half of this.
  const offenders: string[] = [];
  for (const rel of meterScreens()) {
    const s = withoutComments(src(rel));
    const names = usedFrom(s);
    assert.ok(names.length > 0, `${rel} renders a meter this scan can't read the count of`);
    for (const name of names) {
      const decl = new RegExp(`\\b(?:const|let)\\s*\\[\\s*${name}\\s*,[^\\]]*\\]\\s*=\\s*useState`).exec(s);
      if (!decl) {
        offenders.push(`${rel} — ${name} is not state, so nothing says when it was counted`);
        continue;
      }
      // Walked rather than matched to the next `;`: the type argument of the
      // shape /upload and /solve use has a semicolon inside it.
      const open = s.indexOf("(", decl.index + decl[0].length);
      const init = s.slice(open + 1, closeParen(s, open) - 1).trim();
      if (init !== "null") offenders.push(`${rel} — ${name} starts at ${init || "nothing"}, not null`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("an unlimited plan is given no bar to fill", () => {
  // "1 of ∞" is noise, and a bar that never moves invents a ceiling a Pro
  // subscriber has paid not to have. Asserted on the component rather than on
  // its callers: it was a per-caller rule, two of the three callers had it,
  // and the third — whose quota is a constant today — is one repackaging away
  // from needing it. PLAN_PACK_QUOTA has already made that move for packs.
  assert.match(withoutComments(src(METER)), /if \(!isFinite\(quota\)\) return null;/);
});

// ── the sentence ────────────────────────────────────────────────────────────

/**
 * What is wrong with each counter sentence it is given.
 *
 * Two placeholders and no digits of its own: the denominator is a plan's quota,
 * which changes, and a locale that wrote it down would keep saying 7 after the
 * plan started giving 10. translate() localises both numerals, so neither is
 * the caller's to format.
 */
function badCounters(entries: [string, string][]): string[] {
  const out: string[] = [];
  for (const [locale, text] of entries) {
    for (const want of ["{used}", "{quota}"]) {
      if (!text.includes(want)) out.push(`${locale} — drops ${want}`);
    }
    const digit = /\d/.exec(text);
    if (digit) out.push(`${locale} — spells out ${digit[0]}`);
  }
  return out;
}

test("the counter check knows a good sentence from a bad one", () => {
  assert.deepEqual(
    badCounters([
      ["en", "{used}/{quota} this month"],
      ["ja", "今月 {used}/{quota}"],
      ["a", "{used} this month"],
      ["b", "{quota} this month"],
      ["c", "{used}/{quota} of 5 this month"],
      ["d", "5 this month"],
    ]),
    [
      "a — drops {quota}",
      "b — drops {used}",
      "c — spells out 5",
      "d — drops {used}",
      "d — drops {quota}",
      "d — spells out 5",
    ],
  );
});

test("every locale's counter is handed both numbers", () => {
  const counters = dictionaries().map(([locale, code]) => {
    const m = /\busedThisMonth:\s*"((?:[^"\\]|\\.)*)"/.exec(code);
    assert.ok(m, `${locale} has no common.usedThisMonth`);
    return [locale, m[1]] as [string, string];
  });
  // LOCALES.length, not a number written here. A literal is right the day it
  // is written and silently short from the next locale onwards — it said 9,
  // and Korean was the tenth. Deriving it also makes this the check that a
  // dictionary on disk and a locale in the config are the same set: a file
  // nobody registered, or a locale with no file, fails here.
  assert.equal(counters.length, LOCALES.length);
  assert.deepEqual(badCounters(counters), []);
});

test("every locale names what the two new meters are counting", () => {
  // The bar has no accessible text of its own — it is aria-hidden, because it
  // is the sentence redrawn. So on the two screens that show more than one
  // number, the label is the only thing saying which one this is.
  for (const [locale, code] of dictionaries()) {
    for (const key of ["packsMeter", "solvesMeter"]) {
      const m = new RegExp(`\\b${key}:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(code);
      assert.ok(m, `${locale} has no ${key}`);
      assert.ok(m[1].trim().length > 0, `${locale}: ${key} is empty`);
    }
  }
});
