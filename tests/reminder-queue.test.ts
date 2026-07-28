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
  outOfTime,
  sendOrder,
  REMINDER_BUDGET_MS,
  REMINDER_HEADROOM_MS,
  REMINDER_MAX_DURATION_S,
} from "../lib/reminder-queue";

const ROOT = join(import.meta.dirname, "..");

/** The same code with its comments taken out, so prose can't satisfy a guard. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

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
  const spend = CRON.indexOf("await buildSubject(");
  assert.ok(stop !== -1 && spend !== -1, "the check or the spend is gone");
  assert.ok(stop < spend, "the clock is checked after the money is spent");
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
  assert.match(CRON, /fetchAllPages<\{ id: string; email\?: string \}>\(/);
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
