/**
 * The morning the unsubscribe link stopped working for everybody at once.
 *
 * Every reason not to email a student lives in one table. `reminders_enabled`
 * is what the one-click unsubscribe writes; `last_reminder_sent` is what stops
 * a second email the same day. The cron read that table through a wrapper that
 * logged a failed page and returned whatever had arrived — which for the read
 * that failed on page one is an empty list.
 *
 * An empty list is not an error here. It is a map in which nobody has opted
 * out, nobody was emailed today, and nobody has a name or a language. The run
 * then walks every account in the system and finds no reason not to write, so
 * it writes: to the students who turned reminders off, in English, about a
 * streak it also couldn't read. Vercel Cron records a 200. The only people who
 * find out are the ones who had already told us to stop.
 *
 * The user list and the pack list had both been through this — a read the run
 * is built on, failing quietly, answering 200 with a number that looks like an
 * ordinary quiet day. This is the third and the last of them, and the one where
 * the failure is not a reminder that doesn't arrive but one that shouldn't
 * have. So: nothing read at all is a 500, and a short read only emails the
 * students it actually returned.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prefsVerdict, type ReminderProfile } from "../lib/reminder-queue";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));

const ANA: ReminderProfile = { user_id: "11111111-1111-1111-1111-111111111111" };

// ── what a missing row means ──

test("a student who never opened settings still gets reminders", () => {
  // The default, and the reason the absence can't simply be treated as a no:
  // most accounts have never touched the switch.
  assert.equal(prefsVerdict(undefined, true), null);
});

test("a student we couldn't read is held back rather than guessed at", () => {
  // The same absence, one failed page later. Tomorrow's run sends the reminder
  // this one didn't; no run can take back the one sent to somebody who opted
  // out.
  assert.equal(prefsVerdict(undefined, false), "prefs-unknown");
});

test("the opt-out is honoured whether or not the read finished", () => {
  const off: ReminderProfile = { ...ANA, reminders_enabled: false };
  assert.equal(prefsVerdict(off, true), "opted-out");
  assert.equal(prefsVerdict(off, false), "opted-out");
});

test("a row that arrived is enough to email on, short read or not", () => {
  // Otherwise a single failed page would hold back the whole list, and the
  // retention engine would answer a truncation by doing nothing at all.
  assert.equal(prefsVerdict(ANA, false), null);
  assert.equal(prefsVerdict({ ...ANA, reminders_enabled: true }, false), null);
});

test("reminders_enabled is only a no when it is false", () => {
  // Not falsy — `undefined` is a student who never chose, and a column added
  // to the table after their row was written reads exactly that way.
  assert.equal(prefsVerdict({ ...ANA, reminders_enabled: undefined }, true), null);
});

// ── and what the route does with it ──

test("nothing read at all is a 500, not a quiet morning", () => {
  // Derived from the call, not from the sentence: the guard has to turn on the
  // read's own `complete`, or it is a message in a branch nothing reaches.
  const guard = /\bif \(([^)]*\bprofileRead\.complete\b[^)]*)\) \{([\s\S]{0,400}?)\n  \}/.exec(CRON);
  assert.ok(guard, "nothing in the run turns on whether the preferences were read in full");
  assert.match(guard[1], /rows\.length === 0/, "a short read still emails the students it reached");
  assert.match(guard[2], /status: 500/, "a cheerful zero doesn't show up in the cron's history");
});

test("the preferences are read directly, not through the wrapper that logs and shrugs", () => {
  // `fetchAll` returns rows and drops `complete` on the floor. That trade is
  // fine for the streak walk and fatal here, and the difference is invisible at
  // the call site unless something checks.
  const read = /(fetchAll\w*)<ReminderProfile>/.exec(CRON);
  assert.ok(read, "the profiles read moved or changed shape");
  assert.equal(read[1], "fetchAllRows", "the completeness of this read is decided on, not logged");
});

test("every reason the preferences give is a reason not to send", () => {
  // One branch on the verdict rather than one `if` per name. A reason added to
  // PrefsSkip and not wired up here has to fall through to `continue`; falling
  // through to the send is how a rule gets added and quietly does nothing.
  const call = /const (\w+) = prefsVerdict\(([^)]*)\);/.exec(CRON);
  assert.ok(call, "the route no longer asks what the preferences say");
  assert.match(call[2], /\bprof\b/, "the verdict is about this student's row");

  const branch = new RegExp(`if \\(${call[1]}\\) \\{([\\s\\S]{0,400}?)\\n {4}\\}`).exec(CRON);
  assert.ok(branch, `nothing branches on ${call[1]} — a skip that skips nothing`);
  assert.match(branch[1], /continue;/, "the loop reads on to the send");
  assert.match(branch[1], /stats\.skippedOptOut\+\+/);
  assert.match(branch[1], /stats\.skippedPrefsUnknown\+\+/);
});

test("what the route calls a whole read is what the read said it was", () => {
  // The rule is only as good as the argument. Both sides derived rather than
  // named: the read's own variable, and whatever the call actually passes as
  // its second argument — a `true` sitting there is a run that trusts every
  // absence again, and every other guard in this file still passes.
  const read = /const (\w+) = await fetchAll\w*<ReminderProfile>\(/.exec(CRON);
  assert.ok(read, "the profiles read moved or changed shape");

  const call = /prefsVerdict\(([^)]*)\)/.exec(CRON);
  assert.ok(call, "the route no longer asks what the preferences say");
  const arg = call[1].split(",")[1]?.trim();
  assert.ok(arg, "prefsVerdict is told about a row and not about the read that missed it");

  const fromRead = arg.startsWith(`${read[1]}.`)
    ? arg === `${read[1]}.complete`
    : new RegExp(`const ${arg} = ${read[1]}\\.complete;`).test(CRON);
  assert.ok(fromRead, `${arg} is not ${read[1]}.complete — the rule is being told about a read that didn't happen`);
});

test("a run that couldn't read every preference says so in its own response", () => {
  // The three truncations fail differently and a run can do all three, so they
  // are counted apart: users it never listed, cards it couldn't count, and
  // preferences it couldn't read.
  for (const flag of ["truncatedUsers", "truncatedDue", "truncatedProfiles"]) {
    assert.match(CRON, new RegExp(`${flag}: !\\w+\\.complete`), `${flag} is not derived from a read`);
  }
  assert.match(CRON, /skippedPrefsUnknown: 0/, "the students held back aren't counted anywhere");
});
