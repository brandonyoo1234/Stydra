/**
 * Who gets a push tonight, what it says, and what it must not disturb.
 *
 * The rules are pure functions on purpose — the cron's own send loop has no
 * harness (tests/reminder-due.test.ts says so at the top) and reaching
 * Supabase and four push services to answer "does a student with nothing due
 * and a live streak get the streak message" would be a mountain of doubles
 * around one `if`. What cannot be reached that way is asserted against the
 * route's source instead, which is how the email half's own guards are tested.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NOPACK_DAYS, daysSinceSignup, nopackStepDue, pushKindFor, pushNotificationFor, type PushDecision } from "../lib/push-send";
import { reminderUrl, type ReminderCampaign } from "../lib/reminders";
import { DEFAULT_LOCALE, LANG_PARAM, LOCALES, localeFromSearch } from "../lib/i18n/config";
import { translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));
const SEND = withoutComments(readFileSync(join(ROOT, "lib/push-send.ts"), "utf8"));

const NOBODY: PushDecision = {
  due: 0,
  streak: 0,
  studiedToday: false,
  holdsPack: true,
  holdersKnown: true,
  daysSinceSignup: 30,
  step: 0,
};

// ── the three kinds ───────────────────────────────────────────────────────
test("cards due beats everything else", () => {
  // It is the only one of the three about work actually waiting.
  assert.equal(pushKindFor({ ...NOBODY, due: 4, streak: 9, holdsPack: false, daysSinceSignup: 1 }), "due");
});

test("a streak is only at risk if today is still unstudied", () => {
  const atRisk = { ...NOBODY, streak: 5 };
  assert.equal(pushKindFor(atRisk), "streak");
  // Telling a student their streak is about to break on a day they have
  // already studied is a lie they can check on their own dashboard.
  assert.equal(pushKindFor({ ...atRisk, studiedToday: true }), null);
  assert.equal(pushKindFor({ ...NOBODY, streak: 1 }), null, "one day is not a streak worth defending");
});

test("the no-pack nudge needs a complete read saying there is no pack", () => {
  const fresh = { ...NOBODY, holdsPack: false, daysSinceSignup: 1, step: 0 };
  assert.equal(pushKindFor(fresh), "nopack");
  assert.equal(pushKindFor({ ...fresh, holdsPack: true }), null);
  // A short page of pack rows must not tell a student with packs that they
  // have none — the same rule the email half's `startersKnown` follows.
  assert.equal(pushKindFor({ ...fresh, holdersKnown: false }), null);
  assert.equal(pushKindFor({ ...fresh, daysSinceSignup: null }), null);
});

test("the nudge is day 1, then 3, then 7, then never again", () => {
  assert.deepEqual([...NOPACK_DAYS], [1, 3, 7]);
  assert.equal(nopackStepDue(0, 0), false, "the day they signed up is not day one");
  assert.equal(nopackStepDue(0, 1), true);
  assert.equal(nopackStepDue(1, 2), false);
  assert.equal(nopackStepDue(1, 3), true);
  assert.equal(nopackStepDue(2, 7), true);
  assert.equal(nopackStepDue(3, 90), false, "three ever, then silence");
  assert.equal(nopackStepDue(-1, 90), false);
});

test("a missed night delays the nudge rather than skipping it", () => {
  // The step is stored, not computed from the date. An account that had no
  // subscription on day 3 still gets the day-3 message — as its second one,
  // the next night it qualifies.
  assert.equal(nopackStepDue(1, 20), true);
  assert.equal(pushKindFor({ ...NOBODY, holdsPack: false, daysSinceSignup: 20, step: 2 }), "nopack");
});

test("days since signup counts whole days, and gives up honestly", () => {
  // Local noon, built from local parts: `now` is what decides today's key, so
  // an instant written as UTC would make this assertion say something
  // different on a machine east of Greenwich than on one west of it. The
  // signup side has no such problem — a stored timestamp's day is the prefix
  // of the string, the same characters everywhere.
  const now = new Date(2026, 8, 18, 12, 0, 0);
  assert.equal(daysSinceSignup("2026-09-17T23:30:00Z", now), 1);
  assert.equal(daysSinceSignup("2026-09-18T01:00:00Z", now), 0);
  assert.equal(daysSinceSignup("2026-09-11T01:00:00Z", now), 7, "day 7 lands on day 7");
  assert.equal(daysSinceSignup(undefined, now), null);
  assert.equal(daysSinceSignup("not a date", now), null);
});

// ── what the notification says ────────────────────────────────────────────
test("every push link is tagged as a push, with a campaign", async () => {
  // The whole point of a return channel nobody can measure is lost. `push` and
  // not `reminder` as the source, because these are not the emails.
  const kinds = ["due", "streak", "nopack"] as const;
  await Promise.all(
    kinds.map(async (kind) => {
      const note = await pushNotificationFor(kind, { locale: "en", due: 3, streak: 4, examDays: null });
      const url = new URL(note.url, "https://stydra.xyz");
      assert.equal(url.searchParams.get("utm_source"), "push", kind);
      assert.equal(url.searchParams.get("utm_medium"), "push", kind);
      assert.ok(url.searchParams.get("utm_campaign"), `${kind} has no campaign`);
      assert.ok(note.title && note.body, `${kind} is missing its text`);
      // One tag per kind: today's reminder replaces yesterday's unread one
      // rather than stacking a column of them on a lock screen.
      assert.match(note.tag, /^stydra-/);
    }),
  );
});

test("the notification speaks the student's language", async () => {
  const en = await pushNotificationFor("streak", { locale: "en", due: 0, streak: 6 });
  const ko = await pushNotificationFor("streak", { locale: "ko", due: 0, streak: 6 });
  assert.notEqual(en.body, ko.body);
  assert.ok(en.title.includes("6") && ko.title.includes("6"), "the streak number is in both titles");
});

test("the page a push opens is in the language the push was written in", async () => {
  // The email links have carried `?lang=` since the reminders learned to
  // speak it (tests/reminder-email); until w24 the push links did not. A
  // Sinhala lock-screen line opened /review in whatever the phone was set to,
  // and a push is the link most likely to be tapped in a fresh browser tab
  // with nothing stored. Read back with the app's own parser, the one
  // app/language-provider.tsx runs on every load, not by string match.
  const kinds = ["due", "streak", "nopack"] as const;
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    for (const kind of kinds) {
      const note = await pushNotificationFor(kind, { locale, due: 3, streak: 4, examDays: null });
      const search = new URL(note.url).search;
      assert.equal(localeFromSearch(search), locale, `${locale} ${kind}: ${note.url}`);
      // Beside the tags, not instead of any of them.
      assert.equal(new URLSearchParams(search).get("utm_source"), "push", `${locale} ${kind}: ${note.url}`);
    }
  }
});

test("an English push leaves the reader's own browser to decide", async () => {
  // Exactly the email half's rule. English is also what the cron sends when
  // profiles.language is NULL, and `?lang=` overwrites the stored choice of
  // whoever opens it, so a guess must not outrank the browser.
  for (const kind of ["due", "streak", "nopack"] as const) {
    const note = await pushNotificationFor(kind, { locale: DEFAULT_LOCALE, due: 3, streak: 4, examDays: null });
    assert.equal(new URL(note.url).searchParams.has(LANG_PARAM), false, `${kind}: ${note.url}`);
  }
});

test("a push link is the email's link with the push tags", async () => {
  // Mirror, not a second rule: for every locale and kind, the push URL is
  // what reminderUrl builds for the email with medium "push".
  for (const locale of LOCALES) {
    const due = await pushNotificationFor("due", { locale, due: 3, streak: 0, examDays: null });
    const campaign = new URL(due.url).searchParams.get("utm_campaign") as ReminderCampaign;
    assert.equal(due.url, reminderUrl("/review", campaign, { medium: "push", locale }), `${locale} due`);
    const streak = await pushNotificationFor("streak", { locale, due: 0, streak: 4 });
    assert.equal(streak.url, reminderUrl("/review", "streak", { medium: "push", locale }), `${locale} streak`);
    const nopack = await pushNotificationFor("nopack", { locale, due: 0, streak: 0 });
    assert.equal(nopack.url, reminderUrl("/upload", "nopack", { medium: "push", locale }), `${locale} nopack`);
  }
});

// ── what push must not touch ──────────────────────────────────────────────
test("a push send cannot change who gets an email", () => {
  // This is the constraint the whole shape of the pass exists for. The email
  // loop decides on `last_reminder_sent`, which is also the queue's sort key
  // and the one-nudge-ever cap; a push writing it would silence an email for
  // an account nobody emailed. Push marks its own day in its own store.
  assert.ok(!SEND.includes("last_reminder_sent"), "push-send writes the email's mark");
  assert.ok(!SEND.includes("saveProfile"), "push-send writes profiles");
  assert.match(SEND, /push_sent|notePushSent/, "push has no once-a-day mark of its own");

  // And it runs after the email loop rather than inside it, over maps that
  // loop already built — so there is no ordering in which a push changes an
  // email decision, rather than a careful set of conditions saying it doesn't.
  const emailLoop = CRON.indexOf("sendOrder(");
  const pushPass = CRON.indexOf("runPushSends(");
  assert.ok(emailLoop > 0 && pushPass > emailLoop, "the push pass moved into the email loop");
});

test("the cron route stays on the Node runtime", () => {
  // web-push signs a VAPID JWT with node:crypto's ECDSA. On the edge runtime
  // the whole route fails to build, taking the email half down with it.
  assert.match(CRON, /export const runtime = "nodejs"/);
});

test("push is not gated on the email sender's key", () => {
  // `dryRun` and RESEND_API_KEY are email's. Push has its own key pair and its
  // own failure mode; tying them together would mean the blacklisted domain
  // switching off the channel that exists because of it.
  // The call itself, not the lines after it: the `return` that follows does
  // read `dryRun`, and a slice of fixed length would swallow it and fail for
  // the wrong reason.
  const from = CRON.indexOf("runPushSends(");
  const call = CRON.slice(from, CRON.indexOf("});", from));
  assert.ok(!call.includes("dryRun"), "the push pass reads dryRun");
  assert.ok(!call.includes("RESEND"), "the push pass reads the email key");
});

// ── The line under the title is true of the number in it ───────────────────

test("one due card gets a body about one card and one minute", async () => {
  const t = (key: string, vars?: Record<string, string | number>) => translate("en", `email.${key}`, vars);
  const one = await pushNotificationFor("due", { locale: "en", due: 1, streak: 0 });
  const seven = await pushNotificationFor("due", { locale: "en", due: 7, streak: 0 });
  assert.equal(one.body, t("pushDueBody", { count: 1 }));
  assert.equal(seven.body, t("pushDueBody", { count: 7 }));
  assert.notEqual(one.body, seven.body, "one card and seven read the same");
  assert.doesNotMatch(one.body, /\bthey|\bthem\b|five|5/i, "one card under a plural five-minute line");
});

test("a backlog longer than five minutes gets a body with no time in it", async () => {
  await Promise.all(
    LOCALES.map(async (locale) => {
      const t = (key: string, vars?: Record<string, string | number>) => translate(locale, `email.${key}`, vars);
      const thirty = await pushNotificationFor("due", { locale, due: 30, streak: 0 });
      const many = t("pushDueBodyMany");
      assert.notEqual(many, "email.pushDueBodyMany", `${locale} has no time-free body`);
      assert.doesNotMatch(many, /\p{N}|\{\w+\}/u, `${locale}: the time-free body has a number or a hole in it`);
      for (const due of [31, 340]) {
        const note = await pushNotificationFor("due", { locale, due, streak: 0 });
        assert.equal(note.body, many, `${locale}: ${due} due`);
      }
      assert.equal(thirty.body, t("pushDueBody", { count: 30 }), `${locale}: 30 due is still five minutes`);
      assert.notEqual(thirty.body, many);
    }),
  );
  const big = await pushNotificationFor("due", { locale: "en", due: 340, streak: 0 });
  assert.doesNotMatch(big.body, /five|5|minute/i);
  // A streak or an exam in the title changes nothing about how long 340 cards take.
  const streak = await pushNotificationFor("due", { locale: "en", due: 340, streak: 6, examDays: 3 });
  assert.equal(streak.body, big.body);
});
