/**
 * The retention email that only ever reached the same few students.
 *
 * The cron spends three sequential round trips per recipient — a Haiku call for
 * the subject, a Resend send, a write marking them done for the day — inside one
 * function invocation. It had no idea it was on a clock: it kept starting sends
 * until the platform killed the function, which is the expensive way to stop,
 * because the kill is abrupt and `Response.json(stats)` never runs. A truncated
 * run left a timeout in the log and no number anywhere.
 *
 * `export const maxDuration = 60` made it worse rather than better. The line was
 * written to raise the ceiling, but this project runs on Fluid compute, where
 * the platform's own default is 300 — so it was cutting the budget to a fifth.
 *
 * The part that actually costs subscriptions: `listUsers` returns a stable order
 * and the once-a-day guard only knows about today, so every run walked the same
 * list from the same end and stopped in roughly the same place. The same prefix
 * got a reminder daily and everyone past the cutoff got one never. Ordering by
 * who has waited longest — off the mark the cron already writes — turns that
 * cutoff into a rotation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  activeWindowDays,
  outOfTime,
  profilesByUser,
  sendOrder,
  REMINDER_BUDGET_MS,
  REMINDER_HEADROOM_MS,
  REMINDER_MAX_DURATION_S,
} from "../lib/reminder-queue";
import { studiedWithin } from "../lib/dates";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

const CRON = withoutComments(
  readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"),
);

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

// ── who goes first ────────────────────────────────────────────────────

test("a student we have never emailed goes before everyone we have", () => {
  // Ids ascending while the answer descends, so sorting on the tiebreak alone
  // can't pass this by coincidence. Both input orders, because a comparator is
  // called with its arguments either way round and one side can be wrong.
  const rows = [
    { id: "a", lastSent: "2020-01-01T00:00:00Z" },
    { id: "b", lastSent: null },
  ];
  assert.deepEqual(ids(sendOrder(rows)), ["b", "a"]);
  assert.deepEqual(ids(sendOrder([...rows].reverse())), ["b", "a"]);
});

test("a missing mark counts as never emailed, not as emailed just now", () => {
  // profiles.last_reminder_sent is nullable and a student may have no profile
  // row at all, so the field arrives as null and as undefined.
  const rows = [
    { id: "a-emailed", lastSent: "2026-01-01T00:00:00Z" },
    { id: "b-no-field" },
  ];
  assert.deepEqual(ids(sendOrder(rows)), ["b-no-field", "a-emailed"]);
  assert.deepEqual(ids(sendOrder([...rows].reverse())), ["b-no-field", "a-emailed"]);
});

test("the longest wait goes first", () => {
  // Ids alphabetical, dates not: sorted on the tiebreak alone this comes back
  // in exactly the wrong order, which is the point of naming them this way.
  const queue = sendOrder([
    { id: "a", lastSent: "2026-03-01T00:00:00Z" },
    { id: "b", lastSent: "2025-01-01T00:00:00Z" },
    { id: "c", lastSent: "2026-01-01T00:00:00Z" },
  ]);
  assert.deepEqual(ids(queue), ["b", "c", "a"]);
});

test("two students who have waited the same length are ordered the same way every run", () => {
  // Without a tiebreak a truncated run could cut the list in a different place
  // each day and pass over the same person twice running.
  const same = "2026-01-01T00:00:00Z";
  const rows = [
    { id: "c", lastSent: same },
    { id: "a", lastSent: same },
    { id: "b", lastSent: same },
  ];
  assert.deepEqual(ids(sendOrder(rows)), ["a", "b", "c"]);
  assert.deepEqual(ids(sendOrder([...rows].reverse())), ["a", "b", "c"]);
});

test("ordering the queue leaves the caller's list alone", () => {
  const rows = [{ id: "b", lastSent: "2026-01-01T00:00:00Z" }, { id: "a", lastSent: null }];
  sendOrder(rows);
  assert.deepEqual(ids(rows), ["b", "a"]);
});

test("the fields the cron carries survive the ordering", () => {
  // The route sorts the user objects themselves — email included — not a list
  // of ids it would then have to join back.
  const queue = sendOrder([{ id: "a", lastSent: null, email: "a@example.com" }]);
  assert.equal(queue[0].email, "a@example.com");
});

// ── the rotation ──────────────────────────────────────────────────────

test("a run that cannot reach everyone reaches a different set the next day", () => {
  // The bug, in miniature: ten students, a budget for three a day. In list
  // order the first three get an email every day and the other seven get one
  // never. Ordered by wait, everybody has heard from us inside four runs.
  const PER_RUN = 3;
  const lastSent = new Map<string, string | null>();
  for (let i = 0; i < 10; i++) lastSent.set(`u${i}`, null);

  const emails = new Map<string, number>();
  for (let day = 1; day <= 4; day++) {
    const stamp = `2026-01-0${day}T09:00:00Z`;
    const queue = sendOrder([...lastSent].map(([id, sent]) => ({ id, lastSent: sent })));
    for (const u of queue.slice(0, PER_RUN)) {
      emails.set(u.id, (emails.get(u.id) ?? 0) + 1);
      lastSent.set(u.id, stamp);
    }
  }

  assert.equal(emails.size, 10, "a student the rotation never reaches");
  assert.equal(emails.get("u9"), 1, "the student last in list order is still reached");
  assert.equal(emails.get("u0"), 2, "the longest waiting student comes back around");
});

// ── one entry per student ─────────────────────────────────────────────

test("a student with two profile rows is one entry, not whichever came back last", () => {
  const merged = profilesByUser([
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
    { user_id: "a", username: "ana" },
  ]);
  assert.deepEqual([...merged.keys()], ["a", "b"]);
});

test("reminders switched off on any row is off, whichever order the rows arrive in", () => {
  // The one setting on this screen whose failure lands in an inbox rather than
  // on a page they can reload. `new Map(rows.map(...))` kept the last row, so
  // an opt-out sitting next to a default row was a coin flip on the ordering
  // of a paged read nothing here controls.
  const off = { user_id: "a", reminders_enabled: false };
  const on = { user_id: "a", reminders_enabled: true };
  assert.equal(profilesByUser([off, on]).get("a")?.reminders_enabled, false);
  assert.equal(profilesByUser([on, off]).get("a")?.reminders_enabled, false);
  // A row that simply doesn't carry the field is not an opt-in either.
  assert.equal(profilesByUser([{ user_id: "a" }, off]).get("a")?.reminders_enabled, false);
});

test("somebody who never turned reminders off still gets them", () => {
  // Failing safe must not mean failing silent: the merge can't invent an
  // opt-out for a student who has two ordinary rows.
  assert.notEqual(profilesByUser([{ user_id: "a" }, { user_id: "a" }]).get("a")?.reminders_enabled, false);
  const on = profilesByUser([
    { user_id: "a", reminders_enabled: true },
    { user_id: "a", reminders_enabled: true },
  ]);
  assert.equal(on.get("a")?.reminders_enabled, true);
});

test("the mark the once-a-day guard reads is the latest of the rows, not the last of them", () => {
  // An older row winning is a second email the same day — and it also moves
  // this student back up the queue sendOrder builds, ahead of people who have
  // genuinely waited longer.
  const older = { user_id: "a", last_reminder_sent: "2026-01-01T09:00:00Z" };
  const newer = { user_id: "a", last_reminder_sent: "2026-06-01T09:00:00Z" };
  assert.equal(profilesByUser([older, newer]).get("a")?.last_reminder_sent, newer.last_reminder_sent);
  assert.equal(profilesByUser([newer, older]).get("a")?.last_reminder_sent, newer.last_reminder_sent);
  // A row with no mark at all is not evidence that nobody was emailed.
  assert.equal(profilesByUser([newer, { user_id: "a" }]).get("a")?.last_reminder_sent, newer.last_reminder_sent);
});

test("a blank name on one row doesn't cost the greeting on another", () => {
  // These two are only ever rendered, so the rule is the opposite of the one
  // above: take anything over nothing, rather than the strictest. Both orders,
  // because the empty row can arrive on either side and an assignment that
  // simply takes the later row passes one of them by coincidence.
  const blank = { user_id: "a" };
  const named = { user_id: "a", username: "ana", language: "si" };
  for (const rows of [[blank, named], [named, blank]]) {
    const merged = profilesByUser(rows);
    assert.equal(merged.get("a")?.username, "ana");
    assert.equal(merged.get("a")?.language, "si");
  }
});

test("a row with no user_id is skipped rather than keyed on undefined", () => {
  // It cannot be matched to an auth user, so there is nobody to email.
  const merged = profilesByUser([{ username: "orphan" } as never, { user_id: "a" }]);
  assert.deepEqual([...merged.keys()], ["a"]);
});

test("merging the rows leaves the caller's rows alone", () => {
  // The route hands over what fetchAll returned; nothing downstream should
  // find the opt-out it just resolved written back onto one of those rows.
  const rows = [
    { user_id: "a", reminders_enabled: true },
    { user_id: "a", reminders_enabled: false },
  ];
  profilesByUser(rows);
  assert.equal(rows[0].reminders_enabled, true);
});

// ── when to stop ──────────────────────────────────────────────────────

test("there is time for another send until the budget is spent", () => {
  assert.equal(outOfTime(1_000, 1_000, 10_000), false);
  assert.equal(outOfTime(1_000, 5_000, 10_000), false);
});

test("the budget is spent exactly when it is spent, not a tick later", () => {
  // The boundary itself, or >= survives being loosened to >.
  assert.equal(outOfTime(1_000, 10_999, 10_000), false);
  assert.equal(outOfTime(1_000, 11_000, 10_000), true);
  assert.equal(outOfTime(1_000, 11_001, 10_000), true);
});

test("a run with no budget left starts nothing at all", () => {
  assert.equal(outOfTime(0, 0, 0), true);
});

test("the budget defaults to the one derived from the ceiling", () => {
  assert.equal(outOfTime(0, REMINDER_BUDGET_MS - 1), false);
  assert.equal(outOfTime(0, REMINDER_BUDGET_MS), true);
});

test("the headroom leaves room for the send already in flight", () => {
  // A budget equal to the ceiling is no budget: the loop would start a send
  // with no time to finish it and the platform kill would land mid-request,
  // which is the failure this whole file exists to stop.
  assert.ok(REMINDER_HEADROOM_MS > 0, "no headroom at all");
  assert.equal(REMINDER_BUDGET_MS, REMINDER_MAX_DURATION_S * 1000 - REMINDER_HEADROOM_MS);
  assert.ok(REMINDER_BUDGET_MS < REMINDER_MAX_DURATION_S * 1000, "the budget is the whole ceiling");
});

// ── the route ─────────────────────────────────────────────────────────

test("the ceiling in the route is the one the budget was derived from", () => {
  // Route segment config is read without being run, so the route can't import
  // the constant. This is the only thing keeping the two in step.
  const declared = /export const maxDuration = (\d+);/.exec(CRON);
  assert.ok(declared, "the cron declares no maxDuration");
  assert.equal(Number(declared[1]), REMINDER_MAX_DURATION_S);
});

test("the ceiling is the platform's own default and not a fraction of it", () => {
  // 60 sat here, written as a raise. On Fluid compute the default is 300, so
  // the line was cutting the run to a fifth of the budget it already had.
  assert.equal(REMINDER_MAX_DURATION_S, 300);
});

test("the cron orders its recipients before it walks them", () => {
  assert.match(CRON, /sendOrder\(/);
  assert.match(CRON, /for \(const u of queue\)/);
  assert.doesNotMatch(CRON, /for \(const u of users\)/);
});

test("the wait a student is ranked by is the mark the cron already writes", () => {
  // Not a second column to keep in sync: the same field the once-a-day guard
  // reads and the send path writes.
  assert.match(CRON, /lastSent: pmap\.get\(u\.id\)\?\.last_reminder_sent \?\? null/);
  assert.match(CRON, /last_reminder_sent: new Date\(\)\.toISOString\(\)/);
});

test("the run stops starting sends rather than abandoning one", () => {
  assert.match(CRON, /outOfTime\(startedAt, Date\.now\(\)\)/);
  assert.match(CRON, /const startedAt = Date\.now\(\);/);
  const stop = CRON.indexOf("outOfTime(startedAt");
  // The subject line used to be a paid model call and this was the money. It
  // is a dictionary lookup now, and the ordering still matters: the send is
  // what the budget is for, and composing a message for somebody the run will
  // not reach is work done for nobody.
  const spend = CRON.indexOf("await buildSubject(");
  assert.ok(stop !== -1 && spend !== -1, "the check or the send is gone");
  assert.ok(stop < spend, "the clock is checked after the work is done");
});

test("a truncated run says so in its own response", () => {
  // The whole point of stopping early: the response comes back at all, and it
  // carries the count of who is still waiting.
  assert.match(CRON, /skippedOutOfTime: 0,/);
  assert.match(CRON, /truncated: false,/);
  assert.match(CRON, /stats\.skippedOutOfTime\+\+;/);
  assert.match(CRON, /stats\.truncated = true;/);
});

test("the read the whole run depends on goes through the paging helper", () => {
  // Not a hand-rolled loop that breaks on error: that is what dropped the
  // failure on the floor, and it was the read every other number derives from.
  // The three fields the run derives its numbers from, and the helper they
  // come through. Open at the end on purpose: the row type grows whenever this
  // job finds another use for a field `listUsers` already returns — the push
  // half reads `app_metadata` out of this same response — and a pin that spelt
  // out the whole shape would turn every such addition into a red test that
  // says nothing about paging.
  assert.match(CRON, /fetchAllPages<\{ id: string; email\?: string; createdAt\?: string[;}]/);
  assert.doesNotMatch(CRON, /for \(let page = 1; page <= 50; page\+\+\)/);
});

test("a run that could not read a single user fails instead of reporting a quiet day", () => {
  // Zero users and `sent: 0` has an ordinary explanation — nobody had cards
  // due — so a 200 here is indistinguishable from a slow Tuesday.
  assert.match(
    CRON,
    /if \(!userList\.complete && userList\.rows\.length === 0\) \{[\s\S]{0,400}?status: 500[\s\S]{0,40}?\}/,
  );
});

test("a user list read only partway through is recorded in the run's own stats", () => {
  // Emailing the prefix beats emailing nobody, but the tail of that list is
  // exactly who sendOrder exists to reach.
  assert.match(CRON, /truncatedUsers: !userList\.complete,/);
});

test("the page size asked for is the one the helper counts in", () => {
  // A short page is how the helper knows it has reached the end. If perPage
  // and the size it compares against ever differ, the read either stops after
  // one page or never stops at all — so both are spelled the same way.
  assert.match(CRON, /perPage: PAGE_SIZE/);
  assert.match(CRON, /\},\s*PAGE_SIZE\s*\);/);
});

test("the students the run could not reach are counted, not cut off mid-list", () => {
  // `continue`, not `break`: everything left is a map lookup, so finishing the
  // walk costs nothing and turns a guess into an exact tally.
  assert.match(
    CRON,
    /if \(outOfTime\(startedAt, Date\.now\(\)\)\) \{\s*stats\.skippedOutOfTime\+\+;\s*stats\.truncated = true;\s*continue;\s*\}/,
  );
});

test("the cron resolves its duplicate profile rows instead of keeping the last one", () => {
  // `new Map(profiles.map((p) => [p.user_id, p]))` is one row per user only if
  // the table has one row per user, which db/profiles-unique.sql enforces where
  // it has been run and nowhere else.
  // On the assignment rather than on one spelling of the argument: what the
  // read is called changed the day it stopped swallowing its own truncation
  // (tests/reminder-prefs.test.ts), and this guard is about what builds the
  // map, not what the rows are named on the way in.
  assert.match(CRON, /const pmap = profilesByUser\(/);
  assert.doesNotMatch(CRON, /new Map\(\s*profile/i);
});

// ── the warm-up gate ──────────────────────────────────────────────────
//
// Gmail refused 65 of the 66 reminders this domain has sent: 550-5.7.1, every
// one transient, no spam complaints. A new domain earns delivery by sending
// mail that gets opened, and a reminder to somebody who last studied in June
// is volume without signal. REMINDER_ACTIVE_WITHIN_DAYS holds those back
// during a warm-up. Unset is the behaviour the job has always had, because a
// gate that arrives switched on is a deploy that silently stops most of the
// retention mail.

test("with the window unset, nothing is held back", () => {
  assert.equal(activeWindowDays(undefined), null);
});

test("a window that isn't a positive whole number leaves the gate off", () => {
  // The direction matters more than the parse. Every one of these is an
  // environment typo, and falling back to some small default would read a typo
  // as an instruction to stop emailing most of the list — from a run that
  // still answers 200.
  for (const raw of ["", "  ", "0", "-7", "14d", "two weeks", "1.5", "NaN", "1e3"]) {
    assert.equal(activeWindowDays(raw), null, `"${raw}" should not switch the gate on`);
  }
});

test("a window is read as days, spaces and all", () => {
  assert.equal(activeWindowDays("14"), 14);
  assert.equal(activeWindowDays(" 14 \n"), 14);
  assert.equal(activeWindowDays("1"), 1);
  // Unbounded above on purpose: "everyone" is a legitimate thing to say with a
  // number, and it must not round down to a fortnight.
  assert.equal(activeWindowDays("3650"), 3650);
});

/**
 * Noon on 26 August 2026 where the suite runs. `studiedWithin` reads the day
 * off the process's own calendar, so an instant written in UTC is the 27th in
 * Kiritimati and the keys below would be a day out there.
 */
const NOON_26_AUG = () => new Date(2026, 7, 26, 12);

test("a window of 14 counts the fourteen days ending today, not fifteen", () => {
  const today = NOON_26_AUG();
  assert.equal(studiedWithin(["2026-08-26"], 14, today), true);
  assert.equal(studiedWithin(["2026-08-13"], 14, today), true, "the fourteenth day back is inside");
  assert.equal(studiedWithin(["2026-08-12"], 14, today), false, "the fifteenth is not");
  // Order is whatever the rows came back in, and one recent day is enough.
  assert.equal(studiedWithin(["2026-06-01", "2026-08-20", "2026-07-04"], 14, today), true);
});

test("a student who has never studied is never inside the window", () => {
  const today = NOON_26_AUG();
  assert.equal(studiedWithin([], 14, today), false);
  assert.equal(studiedWithin([], 3650, today), false);
});

test("tomorrow's key counts, because a browser east of us writes one", () => {
  // The same correction streakFromDays makes and for the same reason: this job
  // runs at 14:00 UTC, by which hour Auckland has turned the page. Refusing the
  // key would file the student who just finished studying as dormant.
  const today = NOON_26_AUG();
  assert.equal(studiedWithin(["2026-08-27"], 14, today), true);
  // A device with a badly wrong date is still not a study session.
  assert.equal(studiedWithin(["2027-01-01"], 14, today), false);
});

test("the cron asks the gate before it composes anything", () => {
  // A student held back should cost a map lookup and nothing else.
  assert.match(CRON, /activeWindowDays\(process\.env\.REMINDER_ACTIVE_WITHIN_DAYS\)/);
  const gate = CRON.indexOf("stats.skippedDormant++");
  const spend = CRON.indexOf("await buildSubject(");
  assert.ok(gate > 0 && spend > gate, "the gate must come before the send");
});

test("holding a student back is not the same as reminding them", () => {
  // The skip is a `continue`, so nothing writes last_reminder_sent — which is
  // what keeps them at the front of tomorrow's queue and gets them an email on
  // the day they come back. If the gate ever moved below the mark, a dormant
  // student would be recorded as reminded every day without one being sent.
  const gate = CRON.indexOf("stats.skippedDormant++");
  const mark = CRON.indexOf("last_reminder_sent: new Date().toISOString()");
  assert.ok(gate > 0 && mark > gate, "the gate must come before the once-a-day mark");
  assert.match(CRON, /skippedDormant: 0,/);
  assert.match(CRON, /activeWithin,/);
});

test("the streak and the gate come out of one read of study_sessions", () => {
  // Two questions of the same rows. A second walk of the table would be a full
  // extra pass inside an invocation that already has a clock on it.
  assert.match(CRON, /const studyDays = await studyDaysFor\(/);
  assert.equal(CRON.split("study_sessions").length - 1, 1);
});
