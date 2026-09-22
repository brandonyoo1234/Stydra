/**
 * Asking the retention engine what it would do tonight, without it doing it.
 *
 * This is the only daily job the product has, and until `?preview=1` nothing
 * could interrogate it. It answers Vercel Cron with a detailed report — who
 * had nothing due, who the engagement gate held, how many mails and pushes
 * went out — and that report goes into a runtime log with no reader. The only
 * other way to see it was to curl the endpoint, which sends real mail to real
 * students on a domain whose reputation is already spent. So the question "is
 * the retention engine reaching anybody" had no safe answer on the one
 * deployment where the answer matters, which is how it stayed unanswered for
 * the whole life of the feature.
 *
 * `dryRun` was always there and always did the right thing; it was spelled as
 * a property of the environment ("no RESEND_API_KEY") rather than as something
 * a caller could ask for, so production could not take that branch. `preview`
 * is the same rehearsal with a door on it, behind the same Bearer secret.
 *
 * A rehearsal is only worth having if it is honest about being one, and that
 * cuts both ways: it must perform none of the run's effects, and it must not
 * report its decisions in the fields that count deliveries. Both halves are
 * below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runPushSends, type PushAudienceUser } from "../lib/push-send";
import { resetVapidKeys } from "../lib/push-keys";
import type { ReminderProfile } from "../lib/reminder-queue";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));
const SEND = withoutComments(readFileSync(join(ROOT, "lib/push-send.ts"), "utf8"));

// ── the route ─────────────────────────────────────────────────────────────

test("preview is read after the secret is checked, not before", () => {
  // A flag parsed above the 401 would be a way for a stranger to learn the
  // endpoint exists by watching it behave differently — and this route goes
  // to some length to make dormant and wrongly-guessed answer identically.
  const auth = CRON.indexOf('return new Response("Unauthorized"');
  const flag = CRON.indexOf('searchParams.get("preview")');
  assert.ok(auth > 0, "the route stopped answering 401 on a bad secret");
  assert.ok(flag > auth, "?preview=1 is parsed before the secret is checked");
});

test("a preview sends no mail, by being a dry run rather than by remembering to", () => {
  // Folded into the flag the email half already obeys, instead of a second
  // condition beside every send. There are three senders in that loop and a
  // fourth would have had to be found by whoever added it.
  assert.match(
    CRON,
    /const dryRun = preview \|\| !process\.env\.RESEND_API_KEY;/,
    "preview no longer folds into dryRun — the email half may now send on a rehearsal",
  );
});

test("a preview does not scrub fbclid", () => {
  // The one write in this route that is not about email at all. It is also the
  // one a rehearsal would most plausibly be allowed to keep — it is a promise
  // about data, it runs first, and it has nothing to do with sending. It is
  // still a write to production rows, and a read-only door that quietly
  // rewrites a column is not a read-only door.
  assert.match(
    CRON,
    /const scrubbed = preview \? null : await scrubFbclid\(/,
    "the fbclid scrub runs on a preview",
  );
});

test("the preview response does not report a scrub that never ran", () => {
  // `scrubbed: 0` and "we did not look" are different answers, and the whole
  // point of this endpoint is to stop that class of ambiguity. The key is left
  // out instead.
  const at = CRON.indexOf("preview: true");
  assert.ok(at > 0, "the response no longer says which mode produced it");
  // To the end of that object literal and no further: a fixed-length slice
  // runs into the `dryRun` branch below, which reports `scrubbed` correctly
  // and would fail this for the wrong reason.
  const body = CRON.slice(at, CRON.indexOf("}", at));
  assert.ok(!body.includes("scrubbed"), "the preview body reports a scrub it skipped");
  assert.ok(body.includes("wouldEmail"), "the preview body drops the listing that is its whole answer");
});

test("the push pass is told, rather than left to infer it from dryRun", () => {
  // A deployment with no Resend key still pushes every night — that is the
  // point of the second channel. Inferring the rehearsal from `dryRun` would
  // have switched push off permanently on exactly those deployments.
  const from = CRON.indexOf("runPushSends(");
  const call = CRON.slice(from, CRON.indexOf("});", from));
  assert.ok(call.includes("preview"), "runPushSends is not told about the rehearsal");
});

// ── the push half ─────────────────────────────────────────────────────────

/**
 * One student, due cards, a live subscription, and no database.
 *
 * `admin` is null on purpose and the cast is the assertion: every write in the
 * push pass goes through it — `notePushSent` and `removeSub` both — so a
 * preview that touched the database would throw here rather than quietly
 * passing. There is no mock to keep in step with the real client, because the
 * claim being tested is that nothing reaches it.
 */
function rehearse(overrides: Partial<Parameters<typeof runPushSends>[0]> = {}) {
  const user: PushAudienceUser = {
    id: "student-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    appMetadata: {
      push: [{ endpoint: "https://push.example/abc", p256dh: "pub", auth: "sec", tz: "Asia/Seoul", at: "2026-01-01T00:00:00.000Z" }],
    },
  };
  const profiles = new Map<string, ReminderProfile>([["student-1", { user_id: "student-1", language: "en" }]]);
  return runPushSends({
    admin: null as unknown as SupabaseClient,
    today: "2026-09-23",
    users: [user],
    profiles,
    prefsKnown: true,
    due: new Map([["student-1", 7]]),
    holders: new Set(["student-1"]),
    holdersKnown: true,
    studyDays: new Map([["student-1", []]]),
    examDays: new Map(),
    spent: () => false,
    preview: true,
    ...overrides,
  });
}

test("a preview decides a push and delivers none of it", async (t) => {
  const before = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "a-secret-that-derives-a-key-pair";
  resetVapidKeys();
  t.after(() => {
    if (before === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = before;
    resetVapidKeys();
  });

  const stats = await rehearse();

  assert.equal(stats.pushConfigured, true, "the derived key pair stopped resolving; nothing below was exercised");
  assert.equal(stats.pushSubscribed, 1);
  // The decision, reported where a decision belongs.
  assert.equal(stats.pushWouldSend, 1, "the rehearsal did not report the push it decided on");
  assert.equal(stats.pushDue, 1, "the rehearsal lost which of the three messages it chose");
  // And nothing in the fields that count what a push service accepted.
  assert.equal(stats.pushSent, 0, "a rehearsal reported a delivery");
  assert.equal(stats.pushGone, 0);
  assert.equal(stats.pushFailed, 0);
});

test("the rehearsal stops between the decision and the effects", () => {
  // The other half of the claim above. Without it, `pushWouldSend: 1` is also
  // consistent with a flag that returns early from somewhere harmless and a
  // student who was never going to be pushed at all — the assertions would
  // pass on a no-op. Asserted against the source rather than by letting a real
  // run reach a push service: the suite does not make network calls, and what
  // is actually being claimed is an ordering, which is a thing the source can
  // answer exactly.
  const decision = SEND.indexOf("const kind = pushKindFor(");
  const branch = SEND.indexOf("if (input.preview)");
  const network = SEND.indexOf("await sendOne(");
  assert.ok(decision > 0 && branch > 0 && network > 0, "one of the three landmarks is gone");
  assert.ok(branch > decision, "the rehearsal returns before it has decided anything to report");
  assert.ok(branch < network, "the rehearsal returns after the push has already gone out");

  // And the two writes are both downstream of it, which is what makes the null
  // `admin` above a real assertion rather than a lucky one.
  assert.ok(SEND.indexOf("removeSub(") > branch, "a rehearsal can prune a dead endpoint");
  assert.ok(SEND.indexOf("notePushSent(") > branch, "a rehearsal can mark a student as pushed today");
});
