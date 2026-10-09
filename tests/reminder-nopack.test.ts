/**
 * The message nobody had ever sent.
 *
 * Two of the three mails this app writes need something the student made: the
 * daily reminder needs cards with a date on them, the activation nudge needs a
 * pack. An account that signed up and built nothing has neither — so it was
 * filed under `skippedNoDue` on its first night and on every night after, for
 * the life of the account. That was most of the accounts this product had, and
 * the one channel it has for saying "come back" had never once said anything
 * to them.
 *
 * The bounds are the whole design, because the same sentence sent twice, or
 * sent to a stranger who signed up in March, is not a nudge — it is the volume
 * without signal that a sending domain with this one's reputation cannot
 * afford. Four of them, and each is tested here:
 *
 *   • only to a student who owns no pack and has joined none,
 *   • only while `last_reminder_sent` is null, which is one send for the life
 *     of the account,
 *   • never on the day they signed up, and never past the fortnight, and
 *   • only when the run could actually tell who has packs — `holdersKnown`.
 *
 * And, like the other nudge, it names no number. There is nothing of theirs to
 * count. What it offers instead is the size of the first step.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIVATION_WITHIN_DAYS, noPackEnabled, noPackNudge } from "../lib/reminder-queue";
import { localDateKey } from "../lib/dates";
import { copyFor, noPackHtml, noPackSubject, noPackText } from "../lib/reminders";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { LANG_PARAM } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));

// Links are only made with a signing key; lib/reminders.ts has no default.
process.env.UNSUB_SECRET = "test-signing-key";

/**
 * Nine in the morning on 13 August 2026 where the suite runs. `noPackNudge`
 * takes today from the process's own calendar and the signup day from the
 * first ten characters of the stamp; on the server both are UTC. Written as a
 * UTC instant, TODAY was the evening of the 12th in UTC-12 while every stamp
 * below still began with the 13th, so the two are built from one local day.
 */
const TODAY = new Date(2026, 7, 13, 9);
/** A timestamp whose day is `n` days before TODAY, as `auth.users.created_at` stores it. */
const daysAgo = (n: number) => `${localDateKey(new Date(2026, 7, 13 - n, 9))}T09:00:00.000Z`;

const nudge = (over: Parameters<typeof noPackNudge>[0]) =>
  noPackNudge({ today: TODAY, ...over });

// ── Who it may go to ──────────────────────────────────────────────────────

test("a student with a pack is not a student with no pack", () => {
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(2), lastSent: null }), true);
  assert.equal(nudge({ holdsPack: true, createdAt: daysAgo(2), lastSent: null }), false);
});

test("one send per account, ever", () => {
  // `last_reminder_sent` is the entire cap, and it is the same mark the other
  // two messages read: any value at all means we have written to this person
  // once already, whatever the message was.
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(2), lastSent: "2026-08-01T10:00:00Z" }), false);
});

test("nothing goes out on the day somebody signs up", () => {
  // They are in the product right now. A mail telling them to make their first
  // pack, on the afternoon they made an account, is the app talking over them.
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(0), lastSent: null }), false);
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(1), lastSent: null }), true);
});

test("the fortnight is the bound, and it is the same fortnight", () => {
  // Past it this is not a nudge, it is mail to a stranger — and the window is
  // the difference between the two. Shared with the activation nudge on
  // purpose: two windows is two numbers to keep in step.
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(ACTIVATION_WITHIN_DAYS - 1), lastSent: null }), true);
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(ACTIVATION_WITHIN_DAYS + 1), lastSent: null }), false);
  assert.equal(nudge({ holdsPack: false, createdAt: daysAgo(120), lastSent: null }), false);
});

test("a signup date that cannot be read is not a signup inside the window", () => {
  for (const createdAt of [null, undefined, "", "not a date", 17 as unknown as string]) {
    assert.equal(nudge({ holdsPack: false, createdAt, lastSent: null }), false, `${String(createdAt)} was accepted`);
  }
});

test("the switch is off only when somebody turns it off", () => {
  // A feature that ships off ships untested. The one line of environment is
  // there so the owner can stop this mail without a deploy, on a domain that
  // is still earning its delivery back.
  assert.equal(noPackEnabled(undefined), true);
  assert.equal(noPackEnabled(""), true);
  assert.equal(noPackEnabled("1"), true);
  assert.equal(noPackEnabled("0"), false);
});

// ── What it says ──────────────────────────────────────────────────────────

const ctx = (over: Partial<{ username: string | null; locale: Locale }> = {}) => ({
  username: "Ana",
  locale: "en" as Locale,
  ...over,
});

test("the message names no number", async () => {
  // There is nothing of theirs to count, and a made-up count next to a screen
  // that knows the answer is the failure `dueByUser` already exists to stop.
  const t = await copyFor("en");
  for (const body of [noPackHtml(ctx(), "tok", t), noPackText(ctx(), "tok", t)]) {
    assert.ok(!body.includes(en.email.cardsDue), "the no-pack mail counted cards");
    assert.ok(!/\{\w+\}/.test(body), `unrendered placeholder: ${body.slice(0, 200)}`);
  }
});

test("the button goes where a pack gets made, and says where it came from", async () => {
  // /upload, not /review: there is nothing to review. And tagged, because
  // whether any of these accounts comes back is the only number this branch
  // exists to produce.
  const t = await copyFor("en");
  const html = noPackHtml(ctx(), "tok", t);
  assert.match(html, /href="[^"]*\/upload\?utm_source=reminder&amp;utm_medium=email&amp;utm_campaign=nopack"/);
  assert.ok(noPackText(ctx(), "tok", t).includes("/upload?utm_source=reminder&utm_medium=email&utm_campaign=nopack"));
});

test("both parts carry the unsubscribe link, in the student's language", async () => {
  const t = await copyFor("si");
  const args = ctx({ locale: "si" });
  for (const [what, body] of [
    ["html", noPackHtml(args, "tok", t)],
    ["text", noPackText(args, "tok", t)],
  ] as const) {
    assert.ok(body.includes("tok"), `the ${what} part has no unsubscribe token`);
    assert.ok(body.includes(`${LANG_PARAM}=si`), `the ${what} part's link drops the language`);
  }
});

test("the username is escaped into the HTML and left alone in the text", async () => {
  const t = await copyFor("en");
  const args = ctx({ username: '<script>alert("x")</script>' });
  const html = noPackHtml(args, "tok", t);
  assert.ok(!html.includes("<script>"), "the username went into the markup unescaped");
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(noPackText(args, "tok", t).includes('<script>alert("x")</script>'));
});

test("the greeting is skipped for a student with no username", async () => {
  const t = await copyFor("en");
  const args = ctx({ username: null });
  assert.ok(!noPackHtml(args, "tok", t).includes("Hi "), "greeted a nameless student");
  assert.ok(!noPackText(args, "tok", t).includes("Hi "));
});

test("the plain-text part is actually plain text", async () => {
  const t = await copyFor("en");
  const text = noPackText(ctx(), "tok", t);
  assert.ok(!/<[a-z/][^>]*>/i.test(text), `markup in the text part: ${text}`);
  assert.ok(!text.includes("→"), "the button arrow was carried into the text part");
  assert.ok(!text.includes("&amp;"), "an HTML entity reached the plain-text part");
});

test("every locale can say all five lines of it", async () => {
  // The first mail these accounts ever get, in a product built for an audience
  // that does not read English. A missing key here is a silent fall back to it.
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    const html = noPackHtml(ctx({ locale }), "tok", t);
    const subject = await noPackSubject(locale);
    assert.ok(subject.length > 0 && !subject.includes("email."), `${locale}: ${subject}`);
    for (const key of ["noPackHeadline", "noPackLine", "noPackCta", "noPackWhy"] as const) {
      const line = t(key);
      assert.ok(line.length > 0, `email.${key} is missing in ${locale}`);
      if (locale !== "en") {
        assert.notEqual(line, en.email[key], `email.${key} in ${locale} is still the English line`);
      }
    }
    assert.ok(!/\{\w+\}/.test(html), `${locale}: unrendered placeholder`);
    assert.ok(!html.includes("email."), `${locale}: raw key leaked`);
  }
});

// ── What the cron does with it ────────────────────────────────────────────

test("a truncated read of who owns packs stops the nudge instead of guessing", () => {
  // A page lost from `packs` or `pack_members` reads as "this student has no
  // pack", which is the one wrong answer that sends mail — and sends it saying
  // they have never made anything, to somebody with a shelf of them.
  assert.match(CRON, /holdersKnown: owned\.complete && joined\.complete/);
  assert.match(CRON, /noPackKnown: dueRead\.holdersKnown && nopackOn/);
  assert.match(CRON, /!stats\.noPackKnown/);
});

test("the switch is read from the environment and nowhere else", () => {
  assert.match(CRON, /noPackEnabled\(process\.env\.REMINDER_NOPACK\)/);
});

test("the nudge reads the packs table, not the absence of a starter", () => {
  // `starters` is empty for everybody who is already studying, so inferring
  // "has no pack" from it would mail every student in the product.
  assert.match(CRON, /holdsPack: dueRead\.holders\.has\(u\.id\)/);
  assert.match(CRON, /createdAt: u\.createdAt/);
  assert.match(CRON, /lastSent: u\.lastSent/);
});

test("the run says how many of these it sent", () => {
  assert.match(CRON, /withNoPack: 0,/);
  assert.match(CRON, /stats\.withNoPack\+\+;/);
});

test("the time budget is checked before this mail is composed, like every other send", () => {
  assert.ok(
    CRON.indexOf("outOfTime(") < CRON.indexOf("await sendNoPackEmail("),
    "the no-pack mail is sent after the budget check has been passed over",
  );
});

test("a send is marked, so the cap is real", () => {
  // The cap is `last_reminder_sent`, and nothing in this branch writes it: the
  // shared mark at the end of the loop does, for all three messages at once.
  assert.match(CRON, /last_reminder_sent: new Date\(\)\.toISOString\(\)/);
  assert.equal((CRON.match(/last_reminder_sent: new Date/g) ?? []).length, 1);
});
