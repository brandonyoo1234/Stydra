/**
 * Other students are read through `public_profiles`, and only five columns of
 * them exist there.
 *
 * `profiles` had a SELECT policy of `using (true)` for every signed-in account,
 * over a row that also holds the Lemon Squeezy billing portal link, the plan,
 * the subscription id and the advert the student clicked. db/public-profiles.sql
 * drops that policy and puts the part of the row anybody else may see into a
 * view of its own. lib/profile.ts reads other students through it —
 * `readProfiles`, `searchProfiles`, `isUsernameTaken` — and falls back to
 * `profiles` only while the view is not there yet.
 *
 * Checked here, against a stub that records every request:
 *
 *   1. None of those reads asks the view for a column, or filters on one, that
 *      is not in PUBLIC_PROFILE_COLUMNS. PostgREST would refuse the request, so
 *      this is not the leak coming back — it is the screen breaking the day the
 *      migration runs, which is caught here instead of there.
 *   2. The fallback fires on a missing view and on nothing else. Not a refused
 *      grant, not a timeout, and not "column public_profiles.plan does not
 *      exist", which names the view and says "does not exist" and is the one
 *      error whose fallback would be the leak itself.
 *   3. It fires once. Not once per chunk of a long id list.
 *
 * And against the source:
 *
 *   4. Every `readProfiles` call names only view columns, unless it reads
 *      `profiles` on purpose from a file listed below with the reason.
 *   5. The view's column list in the migration is PUBLIC_PROFILE_COLUMNS, the
 *      migration drops the open policy after creating the view, and `anon` is
 *      given nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import {
  PUBLIC_PROFILES,
  PUBLIC_PROFILE_COLUMNS,
  SEARCH_COLUMNS,
  fromPublicProfiles,
  isMissingPublicProfiles,
  isUsernameTaken,
  readProfiles,
  searchProfiles,
} from "../lib/profile";
import { ID_CHUNK } from "../lib/paged";
import { closeParen, sources, src, typeArgsEnd } from "./source-scan";
import { withoutComments, withoutSqlComments } from "./strip-comments";

type Row = Record<string, unknown>;
type Request = { table: string; columns: string; filters: [string, string, unknown][] };
type Answer = { data: Row[] | null; error: PostgrestError | null };

/**
 * A PostgREST that writes down what it was asked and answers with `answer`.
 * The answer is decided when the request is awaited, after every filter is on
 * it — which is when supabase-js sends it.
 */
function recordingClient(answer: (request: Request) => Answer) {
  const requests: Request[] = [];
  const client = {
    from(table: string) {
      return {
        select(columns: string) {
          const request: Request = { table, columns, filters: [] };
          requests.push(request);
          const chain = {
            eq: (column: string, value: unknown) => (request.filters.push(["eq", column, value]), chain),
            neq: (column: string, value: unknown) => (request.filters.push(["neq", column, value]), chain),
            in: (column: string, value: unknown) => (request.filters.push(["in", column, value]), chain),
            ilike: (column: string, value: unknown) => (request.filters.push(["ilike", column, value]), chain),
            limit: (n: number) => (request.filters.push(["limit", "", n]), chain),
            then: (resolve: (v: Answer) => unknown, reject?: (e: unknown) => unknown) =>
              Promise.resolve().then(() => answer(request)).then(resolve, reject),
          };
          return chain;
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, requests };
}

const failure = (code: string, message: string) =>
  ({ code, message, details: "", hint: "", name: "PostgrestError" }) as unknown as PostgrestError;

/** What a database the migration has not reached says, in each form it says it. */
const VIEW_MISSING: [string, PostgrestError][] = [
  ["PGRST205", failure("PGRST205", "Could not find the table 'public.public_profiles' in the schema cache")],
  ["42P01", failure("42P01", 'relation "public.public_profiles" does not exist')],
  ["no code, the message alone", failure("", "Could not find the table 'public.public_profiles' in the schema cache")],
];

/** Errors from a view that is there, or from a request that never got an answer. None of them is the view missing. */
const NOT_MISSING: [string, PostgrestError][] = [
  ["42501, the grant refused", failure("42501", "permission denied for view public_profiles")],
  ["57014, a timeout", failure("57014", "canceling statement due to statement timeout")],
  ["42703, a column the view does not have", failure("42703", "column public_profiles.plan does not exist")],
  ["PGRST204, the same from the schema cache", failure("PGRST204", "Could not find the 'plan' column of 'public_profiles' in the schema cache")],
  ["no code, a different table missing", failure("", "Could not find the table 'public.profiles' in the schema cache")],
  ["no code, a network failure", failure("", "TypeError: fetch failed")],
];

const VIEW = new Set<string>(PUBLIC_PROFILE_COLUMNS);
const columnsOf = (list: string) => list.split(",").map((c) => c.trim());

/** Every column a request to the view named — selected, or filtered on — that the view does not have. */
function outsideTheView(requests: readonly Request[]): string[] {
  const out: string[] = [];
  for (const r of requests) {
    if (r.table !== PUBLIC_PROFILES) continue;
    for (const c of columnsOf(r.columns)) if (!VIEW.has(c)) out.push(`select ${c}`);
    for (const [op, c] of r.filters) if (op !== "limit" && !VIEW.has(c)) out.push(`${op} ${c}`);
  }
  return out;
}

/** The three reads, each run once against `client`. */
const READS: [string, (client: SupabaseClient) => Promise<{ error: PostgrestError | null }>][] = [
  ["readProfiles, with its default columns", (c) => readProfiles(c, ["u1", "u2"])],
  ["readProfiles, as the friends list and the leaderboard call it", (c) =>
    readProfiles(c, ["u1", "u2"], "user_id, username, avatar_url")],
  ["searchProfiles", (c) => searchProfiles(c, "%ana%", "me")],
  ["isUsernameTaken", (c) => isUsernameTaken(c, "ana")],
  ["isUsernameTaken, excepting the asker", (c) => isUsernameTaken(c, "ana", "me")],
];

// ── the reads ask the view for what the view has ───────────────────────────

test("every read of other students goes to the view, for columns the view has", async () => {
  for (const [name, read] of READS) {
    const { client, requests } = recordingClient(() => ({ data: [], error: null }));
    const { error } = await read(client);
    assert.equal(error, null, name);
    assert.equal(requests.length, 1, `${name} made ${requests.length} requests`);
    assert.equal(requests[0].table, PUBLIC_PROFILES, `${name} read ${requests[0].table}`);
    assert.deepEqual(outsideTheView(requests), [], `${name} asks the view for a column it does not have`);
  }
});

test("the search reads the columns its cards are drawn from, and filters as it did", async () => {
  const { client, requests } = recordingClient(() => ({ data: [], error: null }));
  await searchProfiles(client, "%an\\_a%", "me");
  assert.deepEqual(requests, [{
    table: PUBLIC_PROFILES,
    columns: SEARCH_COLUMNS,
    filters: [["ilike", "username", "%an\\_a%"], ["neq", "user_id", "me"], ["limit", "", 50]],
  }]);
});

test("the search hands back the rows, and nothing on a failure", async () => {
  const rows = [{ user_id: "a", username: "ana", avatar_url: null }];
  assert.deepEqual(await searchProfiles(recordingClient(() => ({ data: rows, error: null })).client, "%a%", "me"),
    { data: rows, error: null });
  const timeout = NOT_MISSING[1][1];
  assert.deepEqual(await searchProfiles(recordingClient(() => ({ data: null, error: timeout })).client, "%a%", "me"),
    { data: null, error: timeout });
});

// ── the fallback: a missing view, and nothing else ─────────────────────────

test("the error test knows a missing view from everything else", () => {
  for (const [name, error] of VIEW_MISSING) assert.equal(isMissingPublicProfiles(error), true, name);
  for (const [name, error] of NOT_MISSING) assert.equal(isMissingPublicProfiles(error), false, name);
  assert.equal(isMissingPublicProfiles(null), false);
  assert.equal(isMissingPublicProfiles(undefined), false);
});

test("each read falls back to profiles once when the view is missing, asking for the same thing", async () => {
  for (const [why, missing] of VIEW_MISSING) {
    for (const [name, read] of READS) {
      const { client, requests } = recordingClient((r) =>
        r.table === PUBLIC_PROFILES ? { data: null, error: missing } : { data: [], error: null });
      const { error } = await read(client);
      assert.equal(error, null, `${name}, ${why}: the fallback's answer was not the one returned`);
      assert.deepEqual(requests.map((r) => r.table), [PUBLIC_PROFILES, "profiles"], `${name}, ${why}`);
      // The read it made before the view existed — not a wider one.
      assert.equal(requests[1].columns, requests[0].columns, `${name}, ${why}: the fallback asks for other columns`);
      assert.deepEqual(requests[1].filters, requests[0].filters, `${name}, ${why}: the fallback filters differently`);
    }
  }
});

test("no read falls back on an error that is not the view missing", async () => {
  for (const [why, error] of NOT_MISSING) {
    for (const [name, read] of READS) {
      const { client, requests } = recordingClient(() => ({ data: null, error }));
      const result = await read(client);
      assert.deepEqual(requests.map((r) => r.table), [PUBLIC_PROFILES], `${name} fell back on ${why}`);
      assert.equal(result.error, error, `${name} did not report ${why}`);
    }
  }
});

test("a fallback that fails too is reported, not retried", async () => {
  const [, missing] = VIEW_MISSING[0];
  const timeout = NOT_MISSING[1][1];
  const { client, requests } = recordingClient((r) =>
    r.table === PUBLIC_PROFILES ? { data: null, error: missing } : { data: null, error: timeout });
  const { rows, error } = await readProfiles(client, ["u1"]);
  assert.equal(error, timeout);
  assert.equal(rows.size, 0);
  assert.equal(requests.length, 2);
});

test("a long id list finds the view missing once, not once per chunk", async () => {
  const ids = Array.from({ length: ID_CHUNK * 2 + 1 }, (_, i) => `user-${i}`);
  const [, missing] = VIEW_MISSING[0];
  const { client, requests } = recordingClient((r) => {
    if (r.table === PUBLIC_PROFILES) return { data: null, error: missing };
    const inList = r.filters.find(([op]) => op === "in")?.[2] as string[];
    return { data: inList.map((user_id) => ({ user_id, username: user_id })), error: null };
  });
  const { rows, error } = await readProfiles(client, ids, "user_id, username");
  assert.equal(error, null);
  assert.equal(rows.size, ids.length, "a chunk after the fallback went unread");
  assert.deepEqual(requests.map((r) => r.table), [PUBLIC_PROFILES, "profiles", "profiles", "profiles"]);
});

test("relation: profiles reads profiles, and never falls back from it", async () => {
  const [, missing] = VIEW_MISSING[0];
  const { client, requests } = recordingClient(() => ({ data: null, error: missing }));
  const { error } = await readProfiles(client, ["u1"], "user_id, username, plan", { relation: "profiles" });
  assert.equal(error, missing);
  assert.deepEqual(requests.map((r) => r.table), ["profiles"]);

  const direct = await fromPublicProfiles(async (relation) => ({ error: null, relation }), "profiles");
  assert.equal(direct.relation, "profiles");
});

// ── the source keeps calling them that way ─────────────────────────────────

/**
 * The only files that may ask `readProfiles` for `profiles` itself, and why.
 * Each is the service role — a browser asking for `profiles` after the
 * migration gets its own row back and nobody else's — and each has a column the
 * view leaves out for a reason that stays on the server.
 */
const READS_PROFILES_ON_PURPOSE: Record<string, string> = {
  "lib/pack-members.ts":
    "the service role behind an owner-checked route; it ranks a member's duplicate rows by plan and toMemberList never returns it.",
};

/** The argument list of every `readProfiles(…)` call in `source`, split at its top-level commas. */
function readProfilesCalls(source: string): string[][] {
  const calls: string[][] = [];
  for (const m of source.matchAll(/\breadProfiles\b/g)) {
    let at = m.index + m[0].length;
    if (source[at] === "<") at = typeArgsEnd(source, at);
    if (source[at] !== "(") continue;
    const inner = source.slice(at + 1, closeParen(source, at) - 1);
    const args: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if (c === '"' || c === "'" || c === "`") {
        const close = inner.indexOf(c, i + 1);
        i = close === -1 ? inner.length : close;
      } else if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (c === "," && depth === 0) {
        args.push(inner.slice(start, i).trim());
        start = i + 1;
      }
    }
    args.push(inner.slice(start).trim());
    calls.push(args.filter((a) => a !== ""));
  }
  return calls;
}

test("every readProfiles call asks for view columns, or reads profiles from a file that says why", () => {
  let checked = 0;
  const problems: string[] = [];
  for (const [file, source] of sources()) {
    if (file === "lib/profile.ts") continue;
    for (const args of readProfilesCalls(withoutComments(source))) {
      checked++;
      const [, , columns, options] = args;
      const onPurpose = options !== undefined && /relation:\s*"profiles"/.test(options);
      if (onPurpose) {
        if (!(file in READS_PROFILES_ON_PURPOSE)) problems.push(`${file} reads profiles and does not say why here`);
        continue;
      }
      if (options !== undefined) problems.push(`${file} passes options this test cannot read: ${options}`);
      if (columns === undefined) continue;
      const literal = columns.match(/^"([^"]*)"$/);
      if (!literal) {
        problems.push(`${file} passes columns that are not a string literal: ${columns}`);
        continue;
      }
      for (const c of columnsOf(literal[1])) {
        if (!VIEW.has(c)) problems.push(`${file} asks public_profiles for ${c}`);
      }
    }
  }
  assert.deepEqual(problems, []);
  // The friends list, the leaderboard and the members panel.
  assert.ok(checked >= 3, `only ${checked} readProfiles calls were found — the scan has stopped seeing them`);
});

test("a file allowed to read profiles still does, and is not a browser file", () => {
  for (const file of Object.keys(READS_PROFILES_ON_PURPOSE)) {
    const source = withoutComments(src(file));
    assert.ok(
      readProfilesCalls(source).some((args) => /relation:\s*"profiles"/.test(args[3] ?? "")),
      `${file} no longer reads profiles — take it off the list`,
    );
    assert.doesNotMatch(source, /^\s*["']use client["']/m, `${file} runs in the browser`);
    assert.doesNotMatch(source, /from\s+["']@\/lib\/supabase["']/, `${file} reads with the browser's client`);
  }
});

test("the view is named in one place", () => {
  // Everything else says PUBLIC_PROFILES, so that the day the fallback goes,
  // there is one file to change — and so that a `.from("public_profiles")`
  // somewhere in a page cannot skip the column checks above.
  const naming = sources()
    .filter(([file, source]) => file !== "lib/profile.ts" && /public_profiles/.test(withoutComments(source)))
    .map(([file]) => file);
  assert.deepEqual(naming, []);
  assert.equal(PUBLIC_PROFILES, "public_profiles");
});

// ── the migration makes the view these reads expect ────────────────────────

const SQL = withoutSqlComments(src("db/public-profiles.sql")).replace(/\s+/g, " ");

test("the view's columns are the five the app reads, and none of them is about money", () => {
  const view = SQL.match(
    /create or replace view public\.public_profiles with \(security_invoker = false\) as select ([\w\s,]+?) from public\.profiles;/i,
  );
  assert.ok(view, "db/public-profiles.sql no longer creates the view in the shape this test reads");
  assert.deepEqual(columnsOf(view[1]), [...PUBLIC_PROFILE_COLUMNS], "the migration and lib/profile.ts disagree about the view");

  for (const c of PUBLIC_PROFILE_COLUMNS) {
    assert.doesNotMatch(c, /plan|portal|subscription|signup_|fbclid|utm/, `${c} is in the view`);
  }
});

test("the migration closes the open policy, after the view exists, and gives anon nothing", () => {
  const create = SQL.search(/create or replace view public\.public_profiles/i);
  const drop = SQL.search(
    /drop policy if exists "Public profiles are viewable by authenticated users" on public\.profiles;/i,
  );
  assert.ok(create >= 0, "no view");
  assert.ok(drop >= 0, "the open policy is not dropped");
  assert.ok(create < drop, "the policy is dropped before the view exists");
  assert.ok(SQL.search(/\bbegin;/i) < create && SQL.search(/\bcommit;/i) > drop, "not one transaction");

  assert.match(SQL, /revoke all on public\.public_profiles from public, anon, authenticated;/i,
    "the view keeps Supabase's default grants");
  const grant = SQL.match(/grant select on public\.public_profiles to ([\w\s,]+);/i);
  assert.ok(grant, "nobody is granted the view");
  assert.deepEqual(columnsOf(grant[1]).sort(), ["authenticated", "service_role"]);
  assert.doesNotMatch(SQL, /grant [^;]*\bto [^;]*\banon\b/i, "anon is granted something");
});

test("the reversal in the header puts back the policy the migration drops", () => {
  const header = src("db/public-profiles.sql");
  assert.match(
    header,
    /create policy "Public profiles are viewable by authenticated users"\s*\n--\s*on public\.profiles for select to authenticated using \(true\);/,
  );
});
