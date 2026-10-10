/**
 * The email that never came.
 *
 * An account bought by an advert lands on /try, claims what it made, and the
 * last write in that flow is one `packs` row. No `card_progress`, because
 * nothing has been rated; no `study_sessions`, because nothing has been
 * studied. The daily reminder counts `card_progress` rows due today, finds
 * none, and files that student under `skippedNoDue` — on their first night, and
 * on every night after. The one channel the app has for saying "come back"
 * could not reach the only people it was bought to reach.
 *
 * Two things had to be true at once for that to be a silent failure. The cron's
 * own numbers said it was working (it emailed the students who had cards due,
 * which it did), and the app disagreed with its own mail: `buildReviewQueue`
 * deals cards nobody has rated, so /review was never empty for these accounts —
 * only the email thought it was.
 *
 * So there is a second message, and this file is what keeps it from becoming a
 * mailing list. Three bounds, each tested below:
 *
 *   • it goes only to a student with no `card_progress` row at all,
 *   • only about a pack they own and made recently, and
 *   • only while `last_reminder_sent` is null — which the cron writes on a
 *     successful send and nothing ever writes back, so it is one send per
 *     account for the life of the account.
 *
 * And a fourth bound that is about the copy rather than the sending: it names
 * no number. The cards a starter has are the ones nobody has rated, and
 * counting those means reading the `flashcards` jsonb this job has always
 * refused to read — so a count in that mail would be a guess, printed next to a
 * screen that knows the answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACTIVATION_TITLE_MAX,
  ACTIVATION_WITHIN_DAYS,
  activationPack,
  activationWindowDays,
  dormantVerdict,
  startersByUser,
  type PackRow,
} from "../lib/reminder-queue";
import { activationHtml, activationSubject, activationText, copyFor, makeUnsubToken } from "../lib/reminders";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { LANG_PARAM } from "../lib/i18n";
import { localDateKey } from "../lib/dates";
import en from "../lib/i18n/dictionaries/en";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));

// Links are only made with a signing key; lib/reminders.ts has no default.
process.env.UNSUB_SECRET = "test-signing-key";

const ANA = "11111111-1111-1111-1111-111111111111";
const BEN = "22222222-2222-2222-2222-222222222222";
const TODAY = new Date("2026-08-13T09:00:00Z");
/**
 * A day key `n` days before TODAY, as `packs.created_at` stores it.
 *
 * Counted back from the key this process calls today, because that is the key
 * `activationPack` compares it with. It was cut from `toISOString()`, the UTC
 * day, which is the same day wherever the cron runs and a day ahead of this
 * process anywhere far enough west: at UTC-11 "yesterday" came out as today,
 * and the pack was held back for the night by the rule further down. Stepped on
 * the calendar rather than by 24 hours, so a clock change inside the window
 * cannot move it either.
 */
const daysAgo = (n: number) =>
  localDateKey(new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - n, 12));

const pack = (id: number, user: string, extra: Partial<PackRow> = {}): PackRow => ({
  id,
  user_id: user,
  title: "Biology 101",
  created_at: daysAgo(1),
  ...extra,
});

// ── Who counts as a starter ────────────────────────────────────────────────

test("a student who has rated a card is not a starter", () => {
  // The whole point of the gate. Ana has studied; whatever else is true of her,
  // she is not somebody who needs to be told her flashcards exist.
  const starters = startersByUser([pack(1, ANA), pack(2, BEN)], new Set([ANA]));
  assert.equal(starters.get(ANA), undefined);
  assert.deepEqual(starters.get(BEN), { id: 2, title: "Biology 101", createdAt: daysAgo(1) });
});

test("the pack named is the newest one they own", () => {
  const starters = startersByUser(
    [
      pack(1, ANA, { title: "Old", created_at: daysAgo(9) }),
      pack(2, ANA, { title: "New", created_at: daysAgo(2) }),
      pack(3, ANA, { title: "Middle", created_at: daysAgo(5) }),
    ],
    new Set(),
  );
  assert.equal(starters.get(ANA)?.title, "New");
});

test("a pack somebody else owns is somebody else's starter", () => {
  // `packs` is read whole — every row in the system — so the owner column is
  // the only thing separating one student's pack from another's. A pack Ana
  // joined has Ben's `user_id` and Ben's `created_at`, and naming it to Ana
  // would date her account to the day he made it.
  const starters = startersByUser([pack(1, BEN)], new Set());
  assert.equal(starters.get(ANA), undefined);
  assert.equal(starters.get(BEN)?.title, "Biology 101");
});

test("a pack with no created_at cannot be dated, so it is not offered", () => {
  // Without a date there is no window, and the window is the difference between
  // a nudge and a mailshot at every account that ever went quiet.
  for (const created of [null, undefined, "", 17 as unknown as string]) {
    const starters = startersByUser([pack(1, ANA, { created_at: created })], new Set());
    assert.equal(starters.get(ANA), undefined, `created_at ${String(created)} was accepted`);
  }
});

test("an untitled pack still qualifies its owner", () => {
  // The title is a line of the message, not the reason for it. A student who
  // left the field blank has the same empty queue as one who didn't.
  for (const title of [null, undefined, "   "]) {
    const starters = startersByUser([pack(1, ANA, { title })], new Set());
    assert.equal(starters.get(ANA)?.title, "", `title ${String(title)} leaked through`);
  }
});

test("a title long enough to be a paragraph is cut before it reaches an inbox", () => {
  // Nothing caps this at write time, and it is rendered into one line of an
  // email — so it is bounded here rather than trusted.
  const starters = startersByUser([pack(1, ANA, { title: "x".repeat(500) })], new Set());
  assert.equal(starters.get(ANA)?.title.length, ACTIVATION_TITLE_MAX);
});

// ── When it may be sent ────────────────────────────────────────────────────

test("one send per account, ever", () => {
  // `last_reminder_sent` is the entire cap. Any value at all means we have
  // written to this person once, and the nudge is a once.
  const starter = { id: 1, title: "Biology 101", createdAt: daysAgo(1) };
  assert.deepEqual(activationPack({ pack: starter, lastSent: null, today: TODAY }), starter);
  assert.equal(activationPack({ pack: starter, lastSent: "2026-08-12T22:00:00Z", today: TODAY }), null);
});

test("the pack has to be recent enough for the sentence to be true", () => {
  const inside = { id: 1, title: "a", createdAt: daysAgo(ACTIVATION_WITHIN_DAYS - 1) };
  const outside = { id: 2, title: "a", createdAt: daysAgo(ACTIVATION_WITHIN_DAYS + 1) };
  assert.deepEqual(activationPack({ pack: inside, lastSent: null, today: TODAY }), inside);
  assert.equal(activationPack({ pack: outside, lastSent: null, today: TODAY }), null);
});

// ── Not on the day the pack was made ───────────────────────────────────────
//
// The fixtures are written the way the column reads back, a UTC timestamp,
// and on the key this process calls today, so each one is the same case in
// whatever timezone the suite runs. In UTC, where the cron runs, the first is
// to the minute what the w52 audit measured: a pack made at 13:52 and a run at
// 14:00.

const RUN = new Date("2026-10-10T14:00:00Z");
const RUN_DAY = localDateKey(RUN);
const nightsLater = (n: number) => new Date(RUN.getTime() + n * 86_400_000);

test("a pack made eight minutes before the run is not mailed that evening", () => {
  const starter = { id: 1, title: "Biology 101", createdAt: `${RUN_DAY}T13:52:00.000Z` };
  assert.equal(activationPack({ pack: starter, lastSent: null, today: RUN }), null);
});

test("a pack made five minutes into the run's day waits as well", () => {
  for (const createdAt of [`${RUN_DAY}T00:05:00+00:00`, `${RUN_DAY}T00:05:00.000Z`, `${RUN_DAY} 00:05:00+00`, RUN_DAY]) {
    const starter = { id: 1, title: "Biology 101", createdAt };
    assert.equal(activationPack({ pack: starter, lastSent: null, today: RUN }), null, createdAt);
  }
});

test("the pack that waited is mailed by the next night's run", () => {
  const starter = { id: 1, title: "Biology 101", createdAt: `${RUN_DAY}T13:52:00.000Z` };
  assert.deepEqual(activationPack({ pack: starter, lastSent: null, today: nightsLater(1) }), starter);
  // And it was only ever a wait: the cap and the window still decide the rest.
  assert.equal(activationPack({ pack: starter, lastSent: "2026-10-11T14:00:03Z", today: nightsLater(1) }), null);
  assert.equal(activationPack({ pack: starter, lastSent: null, today: nightsLater(ACTIVATION_WITHIN_DAYS) }), null);
});

test("a pack dated after today is not mailed either", () => {
  // The window alone let tomorrow's key through, and a day two ahead was only
  // refused by it. One rule now says both.
  for (const ahead of [1, 3]) {
    const starter = { id: 1, title: "Biology 101", createdAt: `${localDateKey(nightsLater(ahead))}T00:05:00.000Z` };
    assert.equal(activationPack({ pack: starter, lastSent: null, today: RUN }), null, `${ahead} day(s) ahead`);
  }
});

test("waiting a night cannot carry a pack out of the window", () => {
  // Eligible from the day after it was made to the window's last day: every
  // night of the default but the first, and never none of them.
  const starter = { id: 1, title: "Biology 101", createdAt: `${RUN_DAY}T13:52:00.000Z` };
  const mailedOn: number[] = [];
  for (let n = 0; n <= ACTIVATION_WITHIN_DAYS + 1; n++) {
    if (activationPack({ pack: starter, lastSent: null, today: nightsLater(n) })) mailedOn.push(n);
  }
  assert.deepEqual(mailedOn, Array.from({ length: ACTIVATION_WITHIN_DAYS - 1 }, (_, i) => i + 1));
  assert.ok(ACTIVATION_WITHIN_DAYS >= 2, "a one-day window leaves no night on which this mail can be sent");
});

test("the dial's smallest useful value is two days", () => {
  // `REMINDER_ACTIVATION_WITHIN_DAYS=1` means today only, and today is the day
  // both nudges refuse. Said here so that nobody finds it out from a quiet run.
  const starter = { id: 1, title: "Biology 101", createdAt: `${RUN_DAY}T13:52:00.000Z` };
  for (let n = 0; n <= 3; n++) {
    assert.equal(activationPack({ pack: starter, lastSent: null, windowDays: 1, today: nightsLater(n) }), null);
  }
  assert.deepEqual(activationPack({ pack: starter, lastSent: null, windowDays: 2, today: nightsLater(1) }), starter);
  assert.equal(activationPack({ pack: starter, lastSent: null, windowDays: 2, today: nightsLater(2) }), null);
});

test("no pack, no mail", () => {
  assert.equal(activationPack({ pack: undefined, lastSent: null, today: TODAY }), null);
});

test("the cron never writes last_reminder_sent back to null", () => {
  // The claim the copy makes — "you get this once" — is only as good as this.
  // The exemptions in dormantVerdict and activationPack both key off the field
  // being null, so anything that cleared it would re-arm both of them.
  const clears = /last_reminder_sent\s*:\s*(null|undefined|"")/.exec(CRON);
  assert.equal(clears, null, `the cron clears the field: ${clears?.[0]}`);
  assert.match(CRON, /last_reminder_sent: new Date\(\)\.toISOString\(\)/);
});

// ── The dormancy gate, and its floor ───────────────────────────────────────

test("a student who studied inside the window is not dormant", () => {
  const verdict = dormantVerdict({
    windowDays: 14,
    studyDays: ["2026-08-12"],
    lastSent: null,
    today: TODAY,
  });
  assert.equal(verdict, null);
});

test("a lapsed student we have emailed before is held back", () => {
  // What the gate is for: mail to somebody who has had ours and ignored it is
  // what costs a domain its delivery.
  const verdict = dormantVerdict({
    windowDays: 14,
    studyDays: ["2026-06-01"],
    lastSent: "2026-06-02T09:00:00Z",
    today: TODAY,
  });
  assert.equal(verdict, "held");
});

test("a lapsed student we have never emailed gets one message", () => {
  // The floor. Re-entry to the window needs a `study_sessions` row, which only
  // the app writes — so without this, fifteen days away was permanent silence
  // from the only channel that could have ended it.
  const verdict = dormantVerdict({
    windowDays: 14,
    studyDays: ["2026-06-01"],
    lastSent: null,
    today: TODAY,
  });
  assert.equal(verdict, "first-contact");
});

test("the exemption cannot fire twice, because sending ends it", () => {
  // One send is what makes this a floor rather than a drip: the same student,
  // the same silence, one night later, with the field the send wrote.
  const lapsed = { windowDays: 14, studyDays: ["2026-06-01"], today: TODAY };
  assert.equal(dormantVerdict({ ...lapsed, lastSent: null }), "first-contact");
  assert.equal(dormantVerdict({ ...lapsed, lastSent: "2026-08-12T09:00:00Z" }), "held");
});

test("with the gate off, nobody is dormant", () => {
  // `activeWindowDays` returns null when REMINDER_ACTIVE_WITHIN_DAYS is unset,
  // and an unset gate is not a gate that holds everyone back.
  assert.equal(dormantVerdict({ windowDays: null, studyDays: [], lastSent: null, today: TODAY }), null);
});

// ── What the cron does with all of that ────────────────────────────────────

test("the nudge is only considered when nothing is due", () => {
  // Two messages on one night to one student is the failure this ordering
  // prevents, and it is cheap: a starter has no `card_progress` row, so their
  // due count is zero by construction.
  assert.match(CRON, /dueToday > 0 \|\| !stats\.activationKnown\s*\?\s*null/);
  // The third message is on the same rule, and under this one: a student with
  // no pack at all cannot have a starter pack, so the two can never both fire.
  assert.match(CRON, /if \(dueToday <= 0 && !starter && !nopack\)/);
});

test("a truncated read of who has studied stops the nudge instead of guessing", () => {
  // A page lost from the "ever rated" walk reads as "this student has never
  // rated a card", which is the one wrong answer that sends mail. Missing the
  // nudge for a night costs nothing; sending it to somebody mid-course costs
  // the only thing this domain has.
  assert.match(CRON, /activationKnown: dueRead\.startersKnown/);
  assert.match(CRON, /startersKnown: rated\.complete && owned\.complete/);
});

test("the dormancy gate is not asked of a starter", () => {
  // A starter has never rated a card, so they have usually never studied
  // either — the gate would hold back the one message that could get them to,
  // and hold it back for ever, since being away is what keeps them outside the
  // window.
  assert.match(CRON, /const dormant = starter \|\| nopack \? null : dormantVerdict\(\{/);
});

test("the run says which mail it sent, and how many of each", () => {
  // Both branches are new behaviour on a job that emails real people. The
  // response is the only place anyone can see which one fired.
  for (const stat of ["withActivation", "dormantFirstContact", "activationKnown"]) {
    assert.match(CRON, new RegExp(`stats\\.${stat}|${stat}:`), `${stat} is not reported`);
  }
  assert.match(CRON, /kind: starter \? "activation" : nopack \? "nopack" : "due"/);
});

test("the time budget is checked before the nudge is composed, like every other send", () => {
  assert.ok(
    CRON.indexOf("outOfTime(") < CRON.indexOf("await sendActivationEmail("),
    "the activation mail is sent after the budget check has been passed over",
  );
  assert.ok(
    CRON.indexOf("stats.skippedDormant++") < CRON.indexOf("await sendActivationEmail("),
    "a send happens above the gate that decides whether to send",
  );
});

// ── The copy ───────────────────────────────────────────────────────────────

const ctx = (over: Partial<{ packTitle: string; username: string | null; locale: Locale; packId: number | null }> = {}) => ({
  packTitle: "Biology 101",
  username: "Ana",
  locale: "en" as Locale,
  packId: 7,
  ...over,
});

test("every locale renders both bodies with nothing left unfilled", async () => {
  for (const locale of LOCALES) {
    const tr = await copyFor(locale as Locale);
    for (const title of ["Biology 101", ""]) {
      const args = ctx({ locale: locale as Locale, packTitle: title });
      const html = activationHtml(args, "tok", tr);
      const text = activationText(args, "tok", tr);
      assert.ok(!/\{\w+\}/.test(html), `${locale}: placeholder in html`);
      assert.ok(!/\{\w+\}/.test(text), `${locale}: placeholder in text`);
      assert.ok(!text.includes("email."), `${locale}: raw key in text`);
      assert.ok(!html.includes(">email."), `${locale}: raw key in html`);
      assert.ok(html.includes(`<html lang="${locale}">`), `${locale}: missing lang attribute`);
    }
  }
});

test("the nudge promises no number", async () => {
  // There is no honest count to print, so there is no count. A subject line
  // that names a number the screen disagrees with is the failure `dueByUser`
  // exists to stop, and here the number would not even have a source.
  const keys = [
    "subjectActivation",
    "activationHeadline",
    "activationPack",
    "activationLine",
    "activationCta",
    "activationWhy",
  ] as const;
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default;
    for (const key of keys) {
      const line = dict.email[key] as string;
      assert.ok(line && line.trim().length > 0, `${locale}.${key} is empty`);
      assert.ok(
        !/[\d٠-٩०-९]/.test(line),
        `${locale}.${key} names a number: ${line}`,
      );
    }
  }
});

test("the English copy offers nothing the product doesn't have", async () => {
  // There is no free trial and no email round trip to confirm — see
  // META-ADS-RUNBOOK.md. A message to somebody who has never opened the app is
  // exactly where an invented one would be written.
  const copy = [
    en.email.subjectActivation,
    en.email.activationHeadline,
    en.email.activationPack,
    en.email.activationLine,
    en.email.activationCta,
    en.email.activationWhy,
  ].join(" ").toLowerCase();
  for (const word of ["trial", "confirm your email", "verify your email", "expires", "hurry", "last chance"]) {
    assert.ok(!copy.includes(word), `the activation copy says "${word}"`);
  }
});

test("the subject is written, not generated", async () => {
  // `buildSubject` asks a model for a line about a card count. With no count to
  // give it, the same prompt would invent one — so this branch never reaches a
  // model at all, and the assertion is that the subject is the dictionary's.
  const subject = await activationSubject("si");
  const dict = (await import("../lib/i18n/dictionaries/si")).default;
  assert.equal(subject, dict.email.subjectActivation);
  assert.ok(!subject.includes("email."), "the key came back instead of the sentence");
});

test("a pack title from a student cannot become markup", async () => {
  const tr = await copyFor("en");
  const args = ctx({ packTitle: '<script>alert(1)</script>' });
  const html = activationHtml(args, "tok", tr);
  assert.ok(!html.includes("<script>"), "the title went into the markup unescaped");
  assert.ok(html.includes("&lt;script&gt;"), "the title is missing from the body");
});

test("an untitled pack leaves no dangling sentence", async () => {
  const tr = await copyFor("en");
  const html = activationHtml(ctx({ packTitle: "" }), "tok", tr);
  const text = activationText(ctx({ packTitle: "" }), "tok", tr);
  const stem = en.email.activationPack.split("{title}")[0].trim();
  assert.ok(!html.includes(stem), "the html says 'in your pack:' and then nothing");
  assert.ok(!text.includes(stem), "the text says 'in your pack:' and then nothing");
});

test("the plain-text part is actually plain text", async () => {
  const tr = await copyFor("en");
  const text = activationText(ctx(), "tok", tr);
  assert.ok(!/<[a-z/][^>]*>/i.test(text), `markup in the text part: ${text}`);
  assert.ok(!text.includes("→"), "the button arrow was carried into the text part");
  assert.ok(text.includes("/review"), "nothing to click");
});

test("both parts carry the unsubscribe link, in the reader's language", async () => {
  const tr = await copyFor("si");
  const token = makeUnsubToken(ANA);
  const args = ctx({ locale: "si" });
  for (const [what, body] of [
    ["html", activationHtml(args, token, tr)],
    ["text", activationText(args, token, tr)],
  ] as const) {
    assert.ok(body.includes(token), `the ${what} part has no unsubscribe token`);
    // Not decoded first: the HTML body is full of `width="100%"`, which is not
    // a percent-escape and makes decodeURIComponent throw. The parameter is
    // written plainly by `unsubPath`, so it is there to be read as it is.
    assert.ok(body.includes(`${LANG_PARAM}=si`), `the ${what} part's link drops the language`);
  }
});

test("the button goes where the cards are, and says where it came from", async () => {
  // /review, not /dashboard: `buildReviewQueue` deals cards nobody has rated,
  // which is every card this student has. A nudge that lands on a screen with
  // nothing to do on it is worse than no nudge.
  //
  // And it is tagged, in both parts. This message goes to the accounts adverts
  // bought, so whether it brings any of them back is the one number this whole
  // branch exists to produce — and an untagged link produces none of it.
  const tr = await copyFor("en");
  const html = activationHtml(ctx(), "tok", tr);
  assert.match(html, /href="[^"]*\/review\?utm_source=reminder&amp;utm_medium=email&amp;utm_campaign=activation/);
  // The pack it names, so a return can be credited to the pack that earned it.
  assert.match(html, /pack=7/);
  assert.ok(activationText(ctx(), "tok", tr).includes("utm_campaign=activation&pack=7"));
});

test("a starter with no pack id still gets a tagged link", async () => {
  // `packId` is the one field here that can be absent — it comes off a row the
  // read may not have reached — and a missing id must cost the credit, not the
  // link.
  const tr = await copyFor("en");
  const html = activationHtml(ctx({ packId: null }), "tok", tr);
  assert.match(html, /utm_campaign=activation/);
  assert.ok(!html.includes("pack="), html.slice(0, 300));
});

/* --------------------------------------------- the window as a dial */

/**
 * The fortnight is the right default and was the wrong permanent rule.
 *
 * Bounding this mail to accounts an advert is currently buying is what keeps
 * it from being a resurrection blast on a domain still earning its delivery.
 * But the bound is silent and permanent: every account older than it is out of
 * reach for ever, and here that set is most of the people who have ever made a
 * pack — one pack each, months ago, never sent this message, no way to send it
 * that did not involve editing a constant and shipping a deploy. A deploy to
 * send an email is a thing that does not happen.
 *
 * The dial fails the opposite way to `activeWindowDays`, and that asymmetry is
 * the part worth testing. A typo there turns a gate off and sends more mail to
 * people who asked for it; a typo here, read the same way, would mean "no
 * bound" — one bad character in a dashboard field and every dormant account
 * the product has ever had gets mail on the same night. So anything that is
 * not a positive whole number means fourteen: the answer that was true before
 * anybody touched it.
 */
test("the activation window is fourteen days until a deployment says otherwise", () => {
  assert.equal(activationWindowDays(undefined), ACTIVATION_WITHIN_DAYS);
  assert.equal(activationWindowDays("400"), 400);
  assert.equal(activationWindowDays(" 30 "), 30);
  assert.equal(activationWindowDays("1"), 1);
});

test("a value that is not a count of days means the default, never everyone", () => {
  for (const raw of ["", " ", "0", "-3", "14d", "two weeks", "3.5", "1e3", "NaN", "Infinity", "999999999999999999999"]) {
    assert.equal(
      activationWindowDays(raw),
      ACTIVATION_WITHIN_DAYS,
      `${JSON.stringify(raw)} widened the window instead of being refused`,
    );
  }
});

test("the dial is wired to both nudges, not just the one it is named after", () => {
  // The half-wired version is the plausible mistake and the expensive one: the
  // owner sets the variable, the run reaches back months for students who made
  // a pack, and the students who never made one — the other half of the same
  // audience, sent by the same job under the same cap — stay unreachable, with
  // nothing in the response saying so.
  const route = readFileSync(join(process.cwd(), "app/api/cron/reminders/route.ts"), "utf8");
  const read = /const (\w+) = activationWindowDays\(process\.env\.REMINDER_ACTIVATION_WITHIN_DAYS\)/.exec(route);
  assert.ok(read, "the route no longer reads the window from the environment");
  const name = read[1];
  for (const call of ["activationPack({", "noPackNudge({"]) {
    const at = route.indexOf(call);
    assert.ok(at > 0, `${call} is gone from the route`);
    const args = route.slice(at, route.indexOf("})", at));
    assert.match(args, new RegExp(`windowDays:\\s*${name}`), `${call} still uses the hard-coded fortnight`);
  }
});

test("a send that failed does not spend the one nudge the account gets", () => {
  // The cap and the mark are the same column. `last_reminder_sent` is what
  // makes this mail one-per-account-for-ever, so writing it on a send that
  // never left is not a logging mistake — it silently consumes the only
  // activation email that student was ever eligible for, and no later run can
  // give it back because nothing ever writes the column null again. Resend
  // failures are not rare on this domain; that is the whole reason the second
  // channel exists.
  const route = readFileSync(join(process.cwd(), "app/api/cron/reminders/route.ts"), "utf8");
  const at = route.indexOf('if (result === "sent")');
  assert.ok(at > 0, "the send result is no longer checked before marking");
  const open = route.indexOf("{", at);
  let depth = 0, end = open;
  for (let i = open; i < route.length; i++) {
    if (route[i] === "{") depth++;
    else if (route[i] === "}" && --depth === 0) { end = i; break; }
  }
  const sent = route.slice(open, end);
  assert.match(sent, /last_reminder_sent/, "the successful send stopped marking the account");
  const elsewhere = route.slice(0, open) + route.slice(end);
  assert.doesNotMatch(
    elsewhere,
    /last_reminder_sent:/,
    "something outside the successful-send branch writes the cap",
  );
});
