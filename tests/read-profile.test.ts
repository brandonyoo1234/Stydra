/**
 * readProfile / readPlan — the one place the client reads a profile.
 *
 * Nine screens used `.single()` for this. PostgREST answers .single() with
 * PGRST116 for "more than one row" exactly as it does for "no rows", so a user
 * with duplicate profile rows was read as having no profile — and shown the
 * upgrade wall for features they'd paid for, on every screen at once.
 *
 * The cases below are about which row wins when there's more than one, and
 * about keeping "the read failed" distinguishable from "they're on free".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { readProfile, readProfiles, readPlan, isUsernameTaken, oneRowPerUser } from "../lib/profile";
import { chunkIds, ID_CHUNK } from "../lib/paged";
import { block, skipString, src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Row = Record<string, unknown>;

/** A client whose profiles select resolves to the given rows or error. */
function fakeClient(result: { data: Row[] | null; error: PostgrestError | null }) {
  const seen: { table?: string; columns?: string; filters: [string, unknown][] } = { filters: [] };

  const client = {
    from(table: string) {
      seen.table = table;
      return {
        select(columns: string) {
          seen.columns = columns;
          const chain = {
            eq(col: string, val: unknown) {
              seen.filters.push([col, val]);
              return chain;
            },
            neq(col: string, val: unknown) {
              seen.filters.push([`not:${col}`, val]);
              return chain;
            },
            in(col: string, vals: unknown[]) {
              seen.filters.push([`in:${col}`, vals]);
              return chain;
            },
            limit(n: number) {
              seen.filters.push(["limit", n]);
              return chain;
            },
            then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, seen };
}

const ok = (data: Row[]) => fakeClient({ data, error: null });

test("a single profile row is returned, scoped to the user", async () => {
  const { client, seen } = ok([{ plan: "pro", username: "brandon" }]);
  const { row, error } = await readProfile(client, "user-1", "plan, username");

  assert.equal(error, null);
  assert.deepEqual(row, { plan: "pro", username: "brandon" });
  assert.equal(seen.table, "profiles");
  assert.equal(seen.columns, "plan, username");
  assert.deepEqual(seen.filters, [["user_id", "user-1"]]);
});

test("no profile row is not an error — it's a user who hasn't got one yet", async () => {
  const { row, error } = await readProfile(ok([]).client, "user-1");
  assert.equal(row, null);
  assert.equal(error, null);
  assert.equal(await readPlan(ok([]).client, "user-1"), "free");
});

test("with duplicate rows the paid one wins, whichever order they arrive in", async () => {
  // This is the case .single() turned into "no profile at all". A free row
  // sitting next to a paid one is not evidence of a refund.
  assert.equal(await readPlan(ok([{ plan: "free" }, { plan: "pro" }]).client, "u"), "pro");
  assert.equal(await readPlan(ok([{ plan: "pro" }, { plan: "free" }]).client, "u"), "pro");
  assert.equal(await readPlan(ok([{ plan: "free" }, { plan: "max" }]).client, "u"), "max");
  assert.equal(await readPlan(ok([{ plan: "max" }, { plan: "pro" }]).client, "u"), "max");
});

test("a plan name we don't recognise outranks Max", async () => {
  // Adding a tier above Max shouldn't lock its subscribers out of everything
  // until this file is taught about it. Callers gate on >= a known rank, so an
  // unknown name passes every gate rather than failing all of them.
  assert.equal(await readPlan(ok([{ plan: "max" }, { plan: "ultra" }]).client, "u"), "ultra");
});

test("a row with a null or missing plan never beats a real one", async () => {
  assert.equal(await readPlan(ok([{ plan: null }, { plan: "pro" }]).client, "u"), "pro");
  assert.equal(await readPlan(ok([{}, { plan: "free" }]).client, "u"), "free");
  // Nothing usable anywhere still reads as free rather than as a failure.
  assert.equal(await readPlan(ok([{ plan: null }]).client, "u"), "free");
});

test("a failed read is null, not free", async () => {
  // The distinction the whole thing turns on. supabase-js returns { data: null,
  // error } rather than throwing, so a `?? \"free\"` on the data made every
  // outage look like a downgrade — locking subscribers out of what they pay for
  // for as long as it lasted.
  const err = { code: "57014", message: "canceling statement due to statement timeout" };
  const { client } = fakeClient({ data: null, error: err as PostgrestError });

  const { row, error } = await readProfile(client, "u");
  assert.equal(row, null);
  assert.deepEqual(error, err);
  assert.equal(await readPlan(fakeClient({ data: null, error: err as PostgrestError }).client, "u"), null);
});

test("a column list without plan still resolves duplicates by plan", async () => {
  // The ordering above is over a column the caller never asked for. Left to the
  // caller to remember, three screens didn't — including the username check
  // that decides whether somebody is marched back through onboarding — and the
  // read quietly went back to taking whichever row came first.
  const { client, seen } = ok([{ username: "brandon" }]);
  await readProfile(client, "u", "username");
  assert.equal(seen.columns, "username, plan");

  const dupes = ok([
    { username: "old", plan: "free" },
    { username: "new", plan: "pro" },
  ]);
  const { row } = await readProfile<{ username: string }>(dupes.client, "u", "username");
  assert.equal(row?.username, "new");
});

test("a caller who already asked for plan doesn't ask twice", async () => {
  // `select("plan, plan")` is not an error, but a column list that grows every
  // time it passes through here is.
  for (const columns of ["plan", "plan, username", "username, plan", "username, plan, avatar_url"]) {
    const { client, seen } = ok([{ plan: "pro" }]);
    await readProfile(client, "u", columns);
    assert.equal(seen.columns, columns);
  }
  // Not a substring match: `plan_updated_at` is a column on this table.
  const { client, seen } = ok([{}]);
  await readProfile(client, "u", "plan_updated_at");
  assert.equal(seen.columns, "plan_updated_at, plan");
});

test("the whole row already includes the plan", async () => {
  const { client, seen } = ok([{ plan: "pro" }]);
  await readProfile(client, "u");
  assert.equal(seen.columns, "*");
});

test("readPlan asks only for the plan column", async () => {
  const { client, seen } = ok([{ plan: "pro" }]);
  await readPlan(client, "u");
  assert.equal(seen.columns, "plan");
});

test("a username held by somebody else is taken", async () => {
  const { client, seen } = ok([{ user_id: "someone-else" }]);
  const { taken, error } = await isUsernameTaken(client, "brandon");

  assert.equal(taken, true);
  assert.equal(error, null);
  // The bound belongs on the read, not on the count afterwards: the question is
  // whether anyone holds the name, and `profiles.username` has no unique index
  // to keep the answer to one row on its own.
  assert.deepEqual(seen.filters, [["username", "brandon"], ["limit", 1]]);
});

test("a username nobody holds is free", async () => {
  const { taken, error } = await isUsernameTaken(ok([]).client, "brandon");
  assert.equal(taken, false);
  assert.equal(error, null);
});

test("a name held twice reads as taken, not as available", async () => {
  // The .single() this replaces answered two matching rows with PGRST116 —
  // indistinguishable from no rows — so a name already taken twice reported as
  // free and the save then died on the unique index.
  const { taken } = await isUsernameTaken(ok([{ user_id: "a" }, { user_id: "b" }]).client, "brandon");
  assert.equal(taken, true);
});

test("keeping your own username isn't a collision with yourself", async () => {
  const { client, seen } = ok([]);
  await isUsernameTaken(client, "brandon", "me");
  assert.deepEqual(seen.filters,
    [["username", "brandon"], ["not:user_id", "me"], ["limit", 1]],
    "and the bound stays last, because `.limit()` hands back a builder with no `.neq()` on it");
});

test("a failed check is reported rather than read as available", async () => {
  // Telling someone a name is free because the lookup timed out sends them
  // into a write that fails on the unique index with nothing to act on.
  const err = { code: "57014", message: "statement timeout" };
  const { client } = fakeClient({ data: null, error: err as PostgrestError });
  const { taken, error } = await isUsernameTaken(client, "brandon");

  assert.equal(taken, false);
  assert.deepEqual(error, err);
});

test("readProfiles keys the batch by user id", async () => {
  const { client, seen } = ok([
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
  ]);
  const { rows, error } = await readProfiles<{ user_id: string; username: string }>(
    client, ["a", "b"], "user_id, username"
  );

  assert.equal(error, null);
  assert.equal(rows.get("a")?.username, "ana");
  assert.equal(rows.get("b")?.username, "bo");
  assert.deepEqual(seen.filters, [["in:user_id", ["a", "b"]]]);
});

test("readProfiles asks for each id once", async () => {
  // The friends list derives these ids from rows that can name the same person
  // twice — a pending request and an accepted one, say.
  const { client, seen } = ok([]);
  await readProfiles(client, ["a", "b", "a"], "user_id");
  assert.deepEqual(seen.filters, [["in:user_id", ["a", "b"]]]);
});

test("readProfiles asks nothing at all for an empty list", async () => {
  // `.in("user_id", [])` is a real query that always matches nothing — a round
  // trip to learn what the caller already knew.
  const { client, seen } = ok([{ user_id: "a" }]);
  const { rows } = await readProfiles(client, []);
  assert.equal(rows.size, 0);
  assert.equal(seen.table, undefined);
});

test("readProfiles resolves duplicates the same way readProfile does", async () => {
  // .find(), which this replaces, took whichever row PostgREST returned first.
  const paidFirst = ok([
    { user_id: "a", plan: "pro", username: "paid" },
    { user_id: "a", plan: "free", username: "free" },
  ]);
  const freeFirst = ok([
    { user_id: "a", plan: "free", username: "free" },
    { user_id: "a", plan: "pro", username: "paid" },
  ]);

  const a = await readProfiles<{ username: string }>(paidFirst.client, ["a"], "user_id, plan, username");
  const b = await readProfiles<{ username: string }>(freeFirst.client, ["a"], "user_id, plan, username");
  assert.equal(a.rows.get("a")?.username, "paid");
  assert.equal(b.rows.get("a")?.username, "paid");
});

test("readProfiles skips rows with no usable user_id rather than keying on undefined", async () => {
  const { rows } = await readProfiles(ok([{ username: "orphan" }, { user_id: "a" }]).client, ["a"], "user_id, username");
  assert.deepEqual([...rows.keys()], ["a"]);
});

test("a failed batch read is an error and an empty map, never a partial answer", async () => {
  // Same rule as readProfile: a screen must not read a timeout as "nobody has
  // a username" and render a list of placeholders as though that were the data.
  const err = { code: "57014", message: "statement timeout" };
  const { client } = fakeClient({ data: null, error: err as PostgrestError });
  const { rows, error } = await readProfiles(client, ["a"]);

  assert.equal(rows.size, 0);
  assert.deepEqual(error, err);
});

/** A profiles table that answers each `in` list with the rows that list names. */
function fakeBatch(rows: Row[], failOn?: (ids: string[]) => PostgrestError | null) {
  const asked: string[][] = [];
  const client = {
    from: () => ({
      select: () => ({
        in(_col: string, vals: unknown[]) {
          const ids = vals as string[];
          asked.push(ids);
          const error = failOn?.(ids) ?? null;
          const result = {
            data: error ? null : rows.filter((r) => ids.includes(r.user_id as string)),
            error,
          };
          return { then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res) };
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { client, asked };
}

const manyIds = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);

test("a long id list is split across requests, not named all at once", async () => {
  // This is the read whose id list is somebody's friend list, and every id in it
  // rides in the request URL as a 36-character UUID. Past a few hundred, the
  // request line is longer than Supabase's proxy accepts and the answer is a 414
  // with no rows — on the accounts with the most friends, on the two screens
  // that are about having friends.
  const ids = manyIds(250);
  const { client, asked } = fakeBatch(ids.map((id) => ({ user_id: id, username: id })));
  const { rows, error } = await readProfiles<{ user_id: string; username: string }>(
    client, ids, "user_id, username"
  );

  assert.ok(asked.length > 1, "250 ids went out in one request");
  assert.deepEqual(asked.map((c) => c.length), chunkIds(ids).map((c) => c.length));
  assert.ok(asked.every((c) => c.length <= ID_CHUNK));
  assert.deepEqual(asked.flat(), ids);
  // And the map is the whole set, not the last chunk of it.
  assert.equal(error, null);
  assert.equal(rows.size, 250);
  assert.equal(rows.get("u0")?.username, "u0");
  assert.equal(rows.get("u249")?.username, "u249");
});

test("one failed chunk empties the map rather than answering for the rest", async () => {
  // The partial answer is the dangerous one. Every caller now treats an error as
  // "I don't know who these people are" and says so; a map missing a hundred
  // entries alongside an error invites reading the part that arrived, and a
  // missing entry renders as "No username set" next to a rank and a medal.
  const ids = manyIds(250);
  const err = { code: "57014", message: "statement timeout" } as PostgrestError;
  const { client, asked } = fakeBatch(
    ids.map((id) => ({ user_id: id, username: id })),
    (chunk) => (chunk.includes("u150") ? err : null),
  );
  const { rows, error } = await readProfiles(client, ids, "user_id, username");

  assert.equal(rows.size, 0);
  assert.deepEqual(error, err);
  assert.equal(asked.length, 2, "kept asking after a chunk failed");
});

// ── the reads that can't be keyed by id ────────────────────────────────────

test("a person matched twice is drawn once", () => {
  // The friends search matches on the name, not the id, so a duplicate row is
  // two cards for one person — each with its own Add button, of which the
  // second appears to do nothing — and two of the ten result slots.
  const rows = [
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
    { user_id: "a", username: "ana" },
  ];
  assert.deepEqual(oneRowPerUser(rows), [
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
  ]);
});

test("a person is drawn from the row the rest of the app draws them from", () => {
  // Not "the first one". This read has no ORDER BY, so first is whichever row
  // PostgREST reached first, and the row that survives is the name and the
  // avatar on the card. These rows carry no `plan` to rank by, deliberately —
  // another student's tier is not this browser's business — and there is still
  // a decision to make out of them: the row that says something beats the blank
  // one beside it, which is also the row db/profiles-unique.sql keeps.
  const named = { user_id: "a", username: "ana", avatar_url: "https://cdn/a.png" };
  const blank = { user_id: "a", username: "ana", avatar_url: null };
  assert.deepEqual(oneRowPerUser([blank, named]), [named], "drew a friend without her avatar");
  assert.deepEqual(oneRowPerUser([named, blank]), [named], "the answer moved with the arrival order");
});

test("the people come back in the order they were first seen", () => {
  // Whatever the caller sorts by afterwards has to still see the list it handed
  // over, and nobody's place in it may move because a duplicate row of theirs
  // arrived before or after another.
  const rows = [
    { user_id: "b", username: "bo", avatar_url: null },
    { user_id: "a", username: "ana", avatar_url: null },
    { user_id: "a", username: "ana", avatar_url: "https://cdn/a.png" },
  ];
  assert.deepEqual(oneRowPerUser(rows).map((r) => r.user_id), ["b", "a"]);
});

test("a row with no usable user_id is dropped rather than drawn", () => {
  // That field is the React key and it is what the Add button sends back, so a
  // card without one is a row that can't be acted on.
  const rows = [{ username: "orphan" }, { user_id: "", username: "blank" }, { user_id: "a" }];
  assert.deepEqual(oneRowPerUser(rows), [{ user_id: "a" }]);
});

test("collapsing the duplicates leaves the caller's list alone", () => {
  const rows = [{ user_id: "a" }, { user_id: "a" }];
  oneRowPerUser(rows);
  assert.equal(rows.length, 2);
});

// ── nothing reads profiles around this file ────────────────────────────────

/**
 * Every read of `profiles` that doesn't go through this module, and the reason
 * it is allowed to.
 *
 * `profiles` has its unique index now — db/profiles-unique.sql has been run,
 * which stops a *new* duplicate on that one database and promises nothing about
 * any other this ships against, and the write racing the Lemon Squeezy webhook
 * is what makes them —
 * so a read that just takes what came back takes whichever row PostgREST
 * happened to return first. That is not a tie-break, it is a coin flip, and on
 * this table one side of it says `free`.
 *
 * app/profile/page.tsx is the reason this guard exists rather than a comment:
 * it ordered by `created_at` ascending and took row 0, so on the one screen
 * that exists to show somebody their subscription, a customer whose paid row
 * arrived second was shown the Free badge and a button to buy what they had
 * already bought.
 */
const DIRECT_READS: Record<string, { why: string; resolves: RegExp }> = {
  "lib/profile.ts": {
    why: "the implementation — readProfile, the one read of the caller's own row. readProfiles, searchProfiles and isUsernameTaken read other students through PUBLIC_PROFILES, and only fall back to profiles here.",
    resolves: /planRank\(/,
  },
  "lib/rate-limit.ts": {
    why: "planOf reads every row for the id and takes the strongest plan across them inline.",
    resolves: /planRank\(/,
  },
  "app/api/cron/reminders/route.ts": {
    why: "reads the whole table by page rather than by id, so it cannot be keyed by one.",
    resolves: /profilesByUser\(/,
  },
};

/** Every file whose `.from("profiles")` chain goes on to `.select(`. */
function filesReadingProfiles(): string[] {
  const found = new Set<string>();
  for (const [file, source] of sources()) {
    const s = withoutComments(source);
    for (const m of s.matchAll(/\.from\(\s*"profiles"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      if (s.slice(m.index, end === -1 ? s.length : end).includes(".select(")) found.add(file);
    }
  }
  return [...found].sort();
}

test("a profile is read through lib/profile.ts, or the reason is written down", () => {
  assert.deepEqual(
    filesReadingProfiles(),
    Object.keys(DIRECT_READS).sort(),
    "a profiles read that neither goes through this file nor says why it can't",
  );
});

test("a read that had to go around this file still resolves the duplicates itself", () => {
  // The exemption is from the helper, not from the problem. Writing a reason in
  // the table above and then taking whichever row came first is the same defect
  // with a note attached.
  for (const [file, { resolves }] of Object.entries(DIRECT_READS)) {
    assert.match(withoutComments(src(file)), resolves, `${file} reads profiles and just takes what it gets`);
  }
});

test("the screen that shows a subscription reads the row the same way the paywalls do", () => {
  // Ordering by created_at and taking the first row is what showed a paying
  // customer the free badge. readProfile ranks by plan instead.
  const page = withoutComments(src("app/profile/page.tsx"));
  assert.match(page, /readProfile</, "the profile screen reads profiles by hand again");
  assert.doesNotMatch(page, /order\("created_at"/, "the profile screen is back to whichever row is oldest");
});

// ── a read that failed is not a fact ───────────────────────────────────────

/**
 * Both readers answer with an `error` beside the row, and telling the two
 * apart is the whole reason they do. A null row with a null error is an
 * account that genuinely has no profile row yet. A null row with an error is a
 * question nobody answered — and rendering the first as an answer to the
 * second is how a screen states a guess as a fact.
 *
 * The two guesses this app had. `?? "free"` on the screen every signed-in
 * visit starts on: one dropped request drew a Max subscriber the Free badge,
 * an upgrade nudge, a banner selling them Pro with two live checkout buttons
 * on it, and padlocks on the three features they were paying for — with no
 * banner anywhere saying anything had failed, because the failure had been
 * dropped on the floor. And `?? null` for a username on the leaderboard, the
 * friends list and the members panel, where the fallback for a name we haven't
 * got is "no username set": a failed read drew a column of identical anonymous
 * rows, one of them wearing the "You" badge, under medals and ranks that were
 * perfectly real.
 *
 * Twelve callers take the error and four drop it. The four each had a comment
 * saying why, which is a convention rather than a guard, so the callers are
 * counted out of the tree instead: the census below pins what this rule can
 * see, and the exemptions pin what it lets through. A seventeenth caller cannot
 * join either set by being new.
 */
const TAKES_THE_ERROR = [
  // Account deletion reads the plan before it deletes anything, and a failed
  // read refuses with cancel_billing_first rather than passing as free.
  "app/api/delete-account/route.ts",
  // The dashboard's greeting still falls back to the email local-part on a
  // failed read, which is cosmetic; the value with money on it is the plan
  // the upgrade nudge reads off the same row, and that goes null — the one
  // value the nudge stays hidden on — rather than "free".
  "app/dashboard/page.tsx",
  // Reads the plan and the portal URL together so the wall it may draw can
  // send a subscriber to their billing page instead of a second checkout. It
  // used to read the plan alone, through readPlan.
  "app/deepdive/page.tsx",
  "app/friends/page.tsx",
  // A failed read writes nothing and leaves the language this device chose;
  // it used to be taken as "never set" and this device's guess written over
  // the account's own (tests/profile-read-error.test.ts).
  "app/language-provider.tsx",
  "app/leaderboard/page.tsx",
  // A failed username read is asked again and then said, with a Retry; it
  // used to be taken as "no name yet" and offered a suggested one over the
  // handle the account already had (tests/profile-read-error.test.ts).
  "app/onboarding/page.tsx",
  "app/podcast/page.tsx",
  "app/profile/page.tsx",
  "app/settings/page.tsx",
  "app/signed-in-home.tsx",
  "app/solve/page.tsx",
  "app/upgrade/page.tsx",
  "lib/pack-members.ts",
];

const MAY_DROP_IT: Record<string, string> = {
  "app/claim/page.tsx":
    "the same fall-through, to onboarding, which reads the profile again itself.",
  "lib/purchase.ts":
    "signupClick and purchaseAttribution attribute a settled purchase to the advert it came from; a row neither can read and a row that isn't there are both a click they don't know, and the row and the relay both go out with what the webhook did have either way.",
};

/**
 * Whether each profile read in a file takes its error, in the order they are
 * written. Two shapes to follow.
 *
 * `const { row, error: profileError } = await readProfile(…)` names it at the
 * call, and a name that is bound here is a name that is used: an unused one is
 * a lint error and the lint baseline is zero.
 *
 * Inside a `Promise.all` there is no name at the call at all — it is
 * positional — so it is counted out of the array literal the call sits in, one
 * top-level comma per element already passed, and then looked for as
 * `<name>.error`.
 */
function profileReadsTakingTheError(code: string): boolean[] {
  const out: boolean[] = [];
  for (const m of code.matchAll(/\breadProfiles?\s*[<(]/g)) {
    const bind = code.slice(code.lastIndexOf("const ", m.index), m.index);

    const direct = bind.match(/^const \{([^}]*)\} = await $/);
    if (direct) {
      out.push(direct[1].split(",").some((field) => /^error\b/.test(field.trim())));
      continue;
    }

    const spread = bind.match(/^const \[([^\]]*)\] = await Promise\.all\(\[([\s\S]*)$/);
    // Anything else — a bare call, a read handed straight to something — is
    // reported as dropping it, so it lands in the census and gets looked at.
    if (!spread) { out.push(false); continue; }

    const names = spread[1].split(",").map((s) => s.trim());
    const before = spread[2];
    let depth = 0;
    let index = 0;
    for (let i = 0; i < before.length; i++) {
      const c = before[i];
      if (c === '"' || c === "'" || c === "`") { i = skipString(before, i); continue; }
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      // A type argument is a bracket too. `fetchAllRows<Omit<Row, "ease">>(…)`
      // sits in one of these arrays, and its comma belongs to the type, not to
      // the array — miscount it and the name that comes back is a sibling
      // read's. Opened by a `<` written against an identifier, which is what
      // separates it from a comparison; closed by a `>` that isn't the tail of
      // an arrow.
      else if (c === "<" && /\w/.test(before[i - 1] ?? "")) depth++;
      else if (c === ">" && before[i - 1] !== "=" && depth > 0) depth--;
      else if (c === "," && depth === 0) index++;
    }
    const name = names[index];
    out.push(!!name && new RegExp(`\\b${name}\\.error\\b`).test(code));
  }
  return out;
}

test("the walk finds the error's name at the call, and counts it out of a Promise.all", () => {
  // The walker's own fixture, because the two things it can get wrong are both
  // invisible on today's tree: reading "somewhere in this file there is an
  // .error" as "this read's error is taken", and losing count of which element
  // of the array the call actually is.
  const sample = [
    `const { row, error: profileError } = await readProfile<X>(db, id, "plan");`,
    `if (profileError) setLoadFailed(true);`,
    `const { row: profile } = await readProfile<Y>(db, id, "language");`,
    `const [packsRes, profileRes] = await Promise.all([`,
    `  db.from("packs").select("id, title"),`,
    `  readProfile<Z>(db, id, "username"),`,
    `]);`,
    `if (profileRes.error) setLoadFailed(true);`,
    `const [namesRes, deckRes] = await Promise.all([`,
    `  readProfiles<W>(db, ids, "user_id, username"),`,
    `  db.from("packs").select("id"),`,
    `]);`,
    `if (deckRes.error) setLoadFailed(true);`,
    `const [rowsRes, mineRes] = await Promise.all([`,
    `  fetchAllRows<Omit<Row, "ease"> & { ease: string }>(() => db.from("card_progress")),`,
    `  readProfile<V>(db, id, "plan"),`,
    `]);`,
    `if (mineRes.error) setLoadFailed(true);`,
  ].join("\n");
  assert.deepEqual(profileReadsTakingTheError(sample), [true, false, true, false, true]);
});

/** Every file that reads a profile through this module, and whether it takes the error. */
function profileReaders(): { all: string[]; dropping: string[] } {
  const all: string[] = [];
  const dropping: string[] = [];
  for (const [file, source] of sources()) {
    if (file === "lib/profile.ts") continue;
    const taken = profileReadsTakingTheError(withoutComments(source));
    if (taken.length === 0) continue;
    all.push(file);
    if (taken.some((t) => !t)) dropping.push(file);
  }
  return { all: all.sort(), dropping: dropping.sort() };
}

test("every screen that reads a profile is one this rule has looked at", () => {
  assert.deepEqual(
    profileReaders().all,
    [...TAKES_THE_ERROR, ...Object.keys(MAY_DROP_IT)].sort(),
    "a profile reader this rule has never been told about",
  );
});

test("a profile read that failed is told apart from a profile that isn't there", () => {
  assert.deepEqual(
    profileReaders().dropping,
    Object.keys(MAY_DROP_IT).sort(),
    "a screen that renders a dropped read as an answer, with no reason written down",
  );
});

/**
 * The two lists of people. The fallback for a name we haven't got is
 * `t("friends.noUsername")` — "No username set" — which is the true thing to
 * say about one person who never picked a name, and a lie about a column of
 * them. A failed names read drew exactly that: identical anonymous rows under
 * medals, ranks, XP and pack counts that were all perfectly real, with Accept
 * and Remove buttons beside them, and the "You" badge on one of the strangers.
 */
const NAME_LISTS = [
  ["app/leaderboard/page.tsx", "[leaderboard] couldn't load the names:"],
  ["app/friends/page.tsx", "[friends] couldn't load your friends' names:"],
] as const;

test("the two lists of people say so when they couldn't read the names", () => {
  for (const [file, log] of NAME_LISTS) {
    const code = withoutComments(src(file));
    assert.match(
      code, /if \(profilesError\) \{[^}]*setLoadFailed\(true\);[^}]*return;\s*\}/,
      `${file}: a failed names read is rendered as a list of people with no names`,
    );
    assert.ok(code.includes(log), `${file}: the failure goes nowhere a developer will see it`);
  }
});

test("the friends list looks for the failure before it clears the banner", () => {
  // The banner used to be switched off two lines above the read — which, once
  // the guard above returns, is only a tidiness: both calls land in the same
  // batch and the raise wins. What isn't tidiness is the `return` in that
  // guard, which is why it is asserted above rather than here. Lose it and the
  // clear below runs straight after the raise and the banner never appears.
  //
  // `retry()` clears the flag too, and is supposed to — hence the walk into
  // the loader rather than a file-wide indexOf.
  const code = withoutComments(src("app/friends/page.tsx"));
  const loader = block(code, code.indexOf("{", code.indexOf("async function loadFriends(")));
  const guard = loader.indexOf("if (profilesError) {");
  const cleared = loader.indexOf("setLoadFailed(false)");
  assert.ok(guard !== -1, "the friends loader stopped checking the names read");
  assert.ok(cleared !== -1, "the friends loader never clears the banner, so it never comes down");
  assert.ok(guard < cleared, "the loader clears the banner before it has looked for a failure");
});
