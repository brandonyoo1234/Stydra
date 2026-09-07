/**
 * The paywall column, and who is allowed to write it.
 *
 * `profiles.plan` is the whole subscription. Supabase grants `authenticated`
 * UPDATE on every column of every table by default, and the publishable key
 * carrying that role is in the client bundle — so until db/profiles-plan-grant
 * .sql runs, a student can PATCH their own row and hand themselves Max. A
 * row-level policy cannot say otherwise: `with_check` sees the row an update
 * would leave behind and nothing of the row it started from, so "you may edit
 * your profile, but not the part you paid for" is a column privilege or it is
 * nothing. Same reasoning, same shape, same file layout as db/friends-owner.sql
 * and tests/friends-owner.test.ts.
 *
 * What this file holds is the pair of failures that make such a grant rot:
 *
 *   * a column the client writes that is NOT granted — a settings save that
 *     works in every test and 403s in production, because tests have no grants;
 *   * a column granted that the client does NOT write — the grant widening back
 *     towards the default one statement at a time, which is how `plan` gets in.
 *
 * So neither list is written down here. The granted one is read out of the SQL,
 * the written one out of every `saveProfile` call made with the browser's own
 * client, and the test is that they are the same set.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sources, src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const FILE = "db/profiles-plan-grant.sql";
const ATTRIBUTION = "db/profile-attribution.sql";
const PREFLIGHT = "PRE-FLIGHT.md";

/**
 * The migration's statements, with its prose removed.
 *
 * The header explains the hole by quoting the PATCH that exploits it and shows
 * the verification query, and the column list itself is annotated line by line.
 * Reading the file whole would let a sentence about `plan` be read as a grant
 * of it, and would find the `select` in the trailing comment as a statement.
 */
const ddl = () =>
  src(FILE)
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

/** The columns `grant <verb> (…) on profiles` names. */
function grantedFor(verb: "update" | "insert"): string[] {
  const re = new RegExp(
    String.raw`grant\s+${verb}\s*\(([^)]*)\)\s*on\s+profiles\s+to\s+authenticated\s*;`,
    "i",
  );
  const m = re.exec(ddl());
  assert.ok(m, `${FILE} no longer grants ${verb} on named columns of profiles`);
  return m[1]
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

const granted = () => grantedFor("update");

/** Split an argument list on the commas that aren't inside something. */
function args(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let at = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      out.push(list.slice(at, i));
      at = i + 1;
    }
  }
  out.push(list.slice(at));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** The keys of an object literal, ignoring anything nested inside a value. */
function keysOf(literal: string): string[] {
  const inner = literal.slice(literal.indexOf("{") + 1, literal.lastIndexOf("}"));
  const out: string[] = [];
  for (const entry of args(inner)) {
    const key = /^(\w+)\s*:/.exec(entry);
    // `{ ...fields }` and shorthand are both real shapes; neither appears in a
    // client save today, and both would name a column this scan cannot see.
    assert.doesNotMatch(entry, /^\.\.\./, `a client profile save spreads ${entry} — this scan can't read it`);
    assert.ok(key, `a client profile save writes ${entry}, which is not \`column: value\``);
    out.push(key[1]);
  }
  return out;
}

/**
 * The eight columns `attributionFields()` can produce.
 *
 * Read from the migration that creates them rather than from lib/attribution's
 * `Attribution` type, because the migration is the authority on what the table
 * has: a key the type gained and the table didn't is a write that fails, not a
 * grant that is missing.
 */
function attributionColumns(): string[] {
  const cols = [...src(ATTRIBUTION).matchAll(/add\s+column\s+if\s+not\s+exists\s+(signup_\w+)/g)].map((m) => m[1]);
  assert.ok(cols.length >= 8, `${ATTRIBUTION} stopped listing the signup_ columns where this can read them`);
  return cols;
}

/**
 * Every column written to `profiles` from a browser, and the files that do it.
 *
 * The first argument is what tells a client save from a server one: the pages
 * pass their own `supabase` client, and the Lemon Squeezy webhook, the reminder
 * cron and lib/unsub pass an `admin` one signed with the service role. Only the
 * first kind is subject to a grant at all.
 *
 * Anything passed as fields that is neither an object literal nor an
 * attribution call fails the scan rather than being skipped, because a save
 * this cannot read is exactly the save whose column would be missing from the
 * grant — and it would be missing silently.
 */
function clientWrites(): { columns: Set<string>; files: Set<string> } {
  const columns = new Set<string>();
  const files = new Set<string>();

  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\bsaveProfile(?:WithOptional)?\s*\(/g)) {
      const open = code.indexOf("(", m.index);
      const call = code.slice(open + 1, closeParen(code, open) - 1);
      const parts = args(call);
      if (parts[0] !== "supabase") continue;
      files.add(rel);

      // (client, userId, fields) and (client, userId, fields, optional).
      for (const arg of parts.slice(2)) {
        if (arg.startsWith("{")) {
          for (const col of keysOf(arg)) columns.add(col);
          continue;
        }
        // `attributionFields(x)`, or a name bound to one earlier in the file.
        const bound = /^\w+$/.test(arg)
          ? new RegExp(String.raw`\b(?:const|let)\s+${arg}\s*=\s*attributionFields\s*\(`).test(code)
          : false;
        if (arg.startsWith("attributionFields(") || bound) {
          for (const col of attributionColumns()) columns.add(col);
          continue;
        }
        assert.fail(`${rel} saves \`${arg}\` to profiles from the browser, and this scan can't tell which columns that is`);
      }
    }
  }

  return { columns, files };
}

test("the scan finds every page that writes a profile from the browser", () => {
  // The floor. A rename that made the scan return nothing would leave the rule
  // below comparing two empty sets and passing loudly.
  const { files, columns } = clientWrites();
  for (const rel of [
    "app/settings/page.tsx",
    "app/profile/page.tsx",
    "app/language-provider.tsx",
    "app/onboarding/page.tsx",
    "app/claim/page.tsx",
  ]) {
    assert.ok(files.has(rel), `${rel} saves a profile from the browser and the scan didn't see it`);
  }
  assert.ok(columns.size >= 12, `only ${columns.size} client-written columns — the scan is not scanning`);
});

test("the grant is exactly the columns the browser writes", () => {
  // Both directions in one assertion, because both are defects and they read
  // very differently in the diff: a column on the left and not the right is a
  // save that 403s in production, and one on the right and not the left is the
  // grant creeping back towards the table-level default it replaced.
  const { columns } = clientWrites();
  assert.deepEqual(granted().sort(), [...columns].sort());
});

test("nothing a student pays for is writable by a student", () => {
  // Named individually, and not just implied by the equality above, so that the
  // failure says which column it is rather than printing two long lists. These
  // are the Lemon Squeezy webhook's columns; it signs with the service role,
  // which `revoke … from authenticated` does not touch.
  const list = granted();
  for (const col of ["plan", "plan_updated_at", "plan_subscription_id", "customer_portal_url"]) {
    assert.ok(!list.includes(col), `${FILE} grants a student update on ${col}`);
  }
  // Not a payment column, and the worst one. `saveProfile` uses `user_id` as
  // the filter of its UPDATE and never as a value it sets — filtering needs
  // SELECT, not UPDATE — so granting it buys nothing and allows a row to be
  // retargeted at somebody else's account, which is their plan rewritten by its
  // new owner.
  assert.ok(!list.includes("user_id"), `${FILE} lets a profile row be moved to another account`);
});

// PREMISE ADDED, 2026-09-04: this file used to lock UPDATE only, and said so in
// its own "WHAT THIS DOES NOT CLOSE" section. That is a green board over an open
// door: `updateOrInsert` (lib/upsert.ts:108) inserts from the browser whenever
// the update matched no row, which is every brand-new account until onboarding
// saves a username, so `POST /rest/v1/profiles {"user_id": "<mine>", "plan":
// "max"}` bought the same Max subscription by the other verb. The four gates
// cannot see a missing grant, so these are the assertions that can.
test("the insert grant is the update grant plus the owner, and nothing else", () => {
  const insert = grantedFor("insert").sort();
  const expected = [...granted(), "user_id"].sort();
  // Both directions again. A column on the left and not the right lets a
  // student put something on their first row they could never change
  // afterwards; one on the right and not the left is a signup that 403s in
  // production and passes every test here, because tests have no grants.
  assert.deepEqual(insert, expected);
});

test("nothing a student pays for is on the insert list either", () => {
  // The row is born free. Only the service role — the Lemon Squeezy webhook —
  // can move it off the free plan, on an insert exactly as on an update.
  const insert = grantedFor("insert");
  for (const col of ["plan", "plan_updated_at", "plan_subscription_id", "customer_portal_url"]) {
    assert.ok(!insert.includes(col), `${FILE} lets a student insert their own ${col}`);
  }
  // And the exception that has to be here: `user_id` is a filter on an update
  // and a value on an insert. lib/upsert.ts sends `{ ...match, ...fields }`
  // with `match` = `{ user_id }`, so leaving it out breaks every first save.
  assert.ok(insert.includes("user_id"), `${FILE} refuses the column every new row needs`);
});

test("the insert grant only means something because the table-level one is taken away", () => {
  // Same argument as the update revoke below, and the same failure mode: a
  // `grant insert (…)` on a table that already grants insert to `authenticated`
  // is a no-op that reads like a fix.
  const sql = ddl();
  const revoke = sql.search(/revoke\s+insert\s+on\s+profiles\s+from\s+authenticated\s*;/i);
  const grant = sql.search(/grant\s+insert\s*\(/i);
  assert.ok(revoke !== -1, `${FILE} grants insert columns without revoking the table-level insert`);
  assert.ok(revoke < grant, `${FILE} revokes insert after it grants, which leaves nothing granted`);
});

test("the grant only means something because the table-level one is taken away", () => {
  // Column privileges are additive and a table-level grant outranks all of
  // them, so this file without its `revoke` is a no-op that reads like a fix.
  // Order matters for the same reason: revoking after granting takes both away.
  const sql = ddl();
  const revoke = sql.search(/revoke\s+update\s+on\s+profiles\s+from\s+authenticated\s*;/i);
  const grant = sql.search(/grant\s+update\s*\(/i);
  assert.ok(revoke !== -1, `${FILE} grants columns without revoking the table-level update`);
  assert.ok(revoke < grant, `${FILE} revokes after it grants, which leaves nothing granted`);
  // One transaction, so a failure between the two can't leave the app unable to
  // save a username with nothing to say why.
  assert.match(sql, /^\s*begin\s*;/m, `${FILE} is not wrapped in a transaction`);
  assert.match(sql, /^\s*commit\s*;/m, `${FILE} never commits`);
});

test("the file is named in the runbook, with the check that proves it ran", () => {
  // Nothing in this repo can run it. It is one statement in a dashboard, and an
  // unmentioned migration is an open hole with a test suite that passes.
  const preflight = src(PREFLIGHT);
  assert.ok(preflight.includes(FILE), `${PREFLIGHT} doesn't tell anyone to run ${FILE}`);
  assert.match(
    preflight,
    /information_schema\.column_privileges/,
    `${PREFLIGHT} names the file without a way to check the grant landed`,
  );
});
