/**
 * The retention email — the one message that leaves the product.
 *
 * It was written inline in English for everyone, in an app that ships in nine
 * languages and was built for a Sinhala-speaking audience: someone who chose
 * their language on every screen got the re-engagement nudge in a language
 * they may not read, and bringing them back is its entire job.
 *
 * The failure mode these cover is silent in every direction. `translate` falls
 * back to English per key, so a locale whose dictionary was never loaded sends
 * a perfectly ordinary English email and logs nothing. A cron that forgets to
 * select `profiles.language` does the same. And every link in here is the only
 * evidence this channel will ever produce that somebody came back.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  activationHtml,
  activationText,
  buildSubject,
  copyFor,
  dueCampaign,
  emailHtml,
  emailText,
  EXAM_SUBJECT_WITHIN_DAYS,
  hasStreak,
  noPackHtml,
  noPackText,
  reminderUrl,
  sendActivationEmail,
  sendNoPackEmail,
  sendReminderEmail,
  type ReminderCtx,
} from "../lib/reminders";
import { dueMinutes } from "../lib/home-hero-sub";
import { SUPPORT_EMAIL } from "../lib/support";
import { bcp47, localeFromSearch, LOCALES, LOCALE_ENGLISH_NAMES, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(import.meta.dirname, "..");

// Deliberately left set where a run already has one. Nothing in this file may
// reach the network any more, and the test below is what holds that.


function ctx(over: Partial<ReminderCtx> = {}): ReminderCtx {
  return { due: 12, streak: 0, username: "Nimal", locale: "en", ...over };
}

// ── The subject is a mail header ───────────────────────────────────────────

/*
 * This used to be a page of tests about reading a model's answer: folding the
 * newlines out of it, stripping the quotes it wrapped itself in, taking the
 * emoji back out of a header on a domain that had 65 of 66 sends refused. The
 * call is gone — `buildSubject` says why — and with it the only thing in this
 * app that could put an unreviewed sentence in a mail header.
 *
 * The guarantee is worth keeping, so it moved down a level. Every subject that
 * ships is one of ours, written into ten dictionaries, and these hold the
 * dictionaries to the rules the cleaner used to enforce a sentence at a time —
 * once, at no cost per send.
 */

/**
 * Every `email.subject*` key, rendered, in every language we ship — at one
 * card and at four.
 *
 * Both counts, because six of these keys are counted sentences and the
 * singular is a different sentence, not the plural with a smaller number in
 * it. A sweep at one count checks half the copy and reports a clean run.
 */
async function everySubject(): Promise<{ locale: string; key: string; subject: string }[]> {
  const out: { locale: string; key: string; subject: string }[] = [];
  const keys = Object.keys(en.email).filter((k) => k.startsWith("subject"));
  assert.ok(keys.length >= 10, `only ${keys.length} subject keys — did the section move?`);
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    for (const count of [1, 4]) {
      for (const key of keys) {
        out.push({ locale, key: `${key} at ${count}`, subject: t(key, { count, due: count, streak: 6, next: 7, days: 3 }) });
      }
    }
  }
  return out;
}

test("no subject line in any locale carries an emoji", async () => {
  // One of them opened with a flame in all ten locales until Gmail started
  // refusing them, and a daily glyph in a subject line is part of what a
  // reputation score reads. Every key, not the random pick `templateSubject`
  // makes — a one-in-three subject line is not a covered one.
  for (const { locale, key, subject } of await everySubject()) {
    assert.ok(subject.length > 0, `email.${key} is missing in ${locale}`);
    assert.doesNotMatch(
      subject,
      /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u,
      `email.${key} in ${locale} still carries an emoji`,
    );
  }
});

test("no subject line is a header with two lines in it", async () => {
  // What `cleanSubject` was for. A newline in a mail header is not a cosmetic
  // problem: it is where the header ends and something else begins.
  for (const { locale, key, subject } of await everySubject()) {
    assert.doesNotMatch(subject, /[\r\n\t]/, `email.${key} in ${locale} has a line break in it`);
    assert.doesNotMatch(subject, /^["'].*["']$/, `email.${key} in ${locale} is wrapped in quotes`);
    assert.doesNotMatch(subject, /\{\w+\}/, `email.${key} in ${locale} left a placeholder unrendered`);
  }
});

test("writing a subject line costs nothing and asks nobody", async () => {
  // The point of the deletion, and the one assertion that can prove it: with a
  // key set — which is production — the subject still comes back without a
  // request being made. A reinstated model call fails here rather than in the
  // bill.
  const realFetch = globalThis.fetch;
  const realKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = (async () => {
    throw new Error("the reminder subject went to the network");
  }) as typeof fetch;
  try {
    const subject = await buildSubject(ctx({ due: 12, streak: 6 }));
    assert.ok(subject.length > 0);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = realKey;
  }
});

// ── The fallback subject speaks the student's language ─────────────────────

test("the templated subject is localised for every locale", async () => {
  // Rendered, not the raw templates: substituting {due} is exactly what makes
  // an English subject stop looking like the English string it came from.
  const t = await copyFor("en");
  const vars = { count: 12, streak: 6, next: 7 };
  const english = new Set(
    Object.keys(en.email)
      .filter((k) => k.startsWith("subject"))
      .map((k) => t(k, vars)),
  );
  for (const locale of LOCALES) {
    const subject = await buildSubject(ctx({ locale, due: 12, streak: 6 }));
    assert.ok(subject.length > 0, `${locale}: empty subject`);
    assert.ok(!subject.includes("{"), `${locale}: unrendered placeholder in ${subject}`);
    assert.ok(!subject.includes("email."), `${locale}: raw key leaked as ${subject}`);
    if (locale === "en") assert.ok(english.has(subject), `en: ${subject}`);
    else assert.ok(!english.has(subject), `${locale}: got the English subject "${subject}"`);
  }
});

/** The six subject lines that count something. The exam pair does not — see the dictionary. */
const COUNTED_SUBJECTS = [
  "subjectStreak",
  "subjectStreakNext",
  "subjectStreakShort",
  "subjectDue",
  "subjectForget",
  "subjectReady",
];

test("a one-card night is a sentence about one card", async () => {
  // Not an edge: the send gate is only "something is due", and most accounts
  // here have built one pack. All six of these were written in their plural
  // and nothing else, so an ordinary night shipped "1 cards are due" as a mail
  // header — and, because `runPushSends` reuses this subject as the
  // notification title, on a lock screen as well, over a body that said
  // "1 card due today" two lines further down.
  //
  // Digits removed before comparing: the sentence has to change, not the
  // number inside it.
  const bare = (s: string) => s.replace(/\p{N}+/gu, "#");
  const wrong: string[] = [];
  for (const locale of LOCALES) {
    if (!new Intl.PluralRules(bcp47(locale)).resolvedOptions().pluralCategories.includes("one")) continue;
    const t = await copyFor(locale);
    for (const key of COUNTED_SUBJECTS) {
      const one = t(key, { count: 1, streak: 6, next: 7 });
      const four = t(key, { count: 4, streak: 6, next: 7 });
      if (bare(one) === bare(four)) wrong.push(`${locale} email.${key}: the same sentence at 1 and at 4`);
    }
  }
  assert.deepEqual(wrong, []);

  // And the path that ships it. `pickForm` reads the count from `count` and
  // from nowhere else, so a `templateSubject` that sends it as `due` resolves
  // all six to `other` and leaves the singulars above as decoration — which is
  // exactly the state this test was written in.
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    const singular = new Set(COUNTED_SUBJECTS.map((k) => t(k, { count: 1, streak: 6, next: 7 })));
    for (const streak of [0, 6]) {
      // Three keys picked at random per send, so once is not a covered branch.
      for (let i = 0; i < 20; i++) {
        const subject = await buildSubject(ctx({ locale, due: 1, streak }));
        assert.ok(singular.has(subject), `${locale}: a one-card night shipped "${subject}"`);
      }
    }
  }
});

test("the streak subjects render both the streak and the one after it", async () => {
  const t = await copyFor("en");
  const rendered = ["subjectStreak", "subjectStreakNext", "subjectStreakShort"].map((k) =>
    t(k, { count: 3, streak: 6, next: 7 }),
  );
  for (const s of rendered) assert.ok(!s.includes("{"), s);
  assert.ok(rendered.some((s) => s.includes("7")), "no subject mentions the next streak day");
});

test("a student with no streak is never offered one they don't have — templated", async () => {
  const t = await copyFor("en");
  const plain = new Set(
    ["subjectDue", "subjectForget", "subjectReady"].map((k) => t(k, { count: 4 })),
  );
  const seen = new Set<string>();
  // Random pick of three, so run it enough times to see all three and nothing else.
  for (let i = 0; i < 60; i++) {
    const subject = await buildSubject(ctx({ streak: 0, due: 4 }));
    assert.ok(plain.has(subject), `offered a streak to someone without one: ${subject}`);
    seen.add(subject);
  }
  assert.equal(seen.size, 3, "the same nudge lands in the inbox every day");
});

test("the subject and the paragraph under it can't disagree", async () => {
  // One day is not a streak, and the body has always said so — `freshLine` at
  // 1, `streakLine` at 2. The subject has to turn over on the same number or
  // the email argues with itself in the two lines a student reads first.
  assert.equal(hasStreak(0), false);
  assert.equal(hasStreak(1), false);
  assert.equal(hasStreak(2), true);
  const t = await copyFor("en");
  const streaky = new Set(
    ["subjectStreak", "subjectStreakNext", "subjectStreakShort"].map((k) => t(k, { count: 4, streak: 1, next: 2 })),
  );
  for (let i = 0; i < 60; i++) {
    assert.ok(!streaky.has(await buildSubject(ctx({ streak: 1, due: 4 }))), "a one-day streak was sold as a streak");
  }
});

test("nothing in the email decides what a streak is on its own", () => {
  // Four places render this fact and they drifted once. A bare comparison is
  // how: it reads as obviously right in isolation, which is the problem.
  const src = readFileSync(join(ROOT, "lib", "reminders.ts"), "utf8");
  assert.doesNotMatch(
    src.replace(/return streak >= 2;/, ""),
    /streak\s*>=\s*2/,
    "a second copy of the rule — call hasStreak()",
  );
  // Four: the three call sites and the declaration they all point at. It was
  // five while a prompt was one of the readers. They ask `streakAtStake` now,
  // which is `hasStreak` and "not already kept today", so a reader that went
  // back to the bare `hasStreak` would warn a student about a safe streak.
  assert.ok(
    (src.match(/streakAtStake\(/g) ?? []).length >= 4,
    "the subject, the HTML body and the text body all ask this",
  );
  assert.match(
    src,
    /function streakAtStake\([^)]*\): boolean \{\s*return hasStreak\(ctx\.streak\) && !ctx\.studiedToday;/,
    "the gate the three share no longer rests on hasStreak",
  );
  assert.equal(
    (src.match(/hasStreak\(/g) ?? []).length, 2,
    "something reads hasStreak past the gate — it would warn about a streak kept today",
  );
});

// ── The body ───────────────────────────────────────────────────────────────

test("the HTML declares the language it is written in", async () => {
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    const html = emailHtml(ctx({ locale }), "tok", t);
    assert.ok(html.includes(`<html lang="${locale}">`), `${locale}: missing lang attribute`);
  }
});

test("no locale leaves an unrendered placeholder in the body", async () => {
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    for (const streak of [0, 5]) {
      for (const due of [1, 12]) {
        const args = ctx({ locale, streak, due });
        const html = emailHtml(args, "tok", t);
        const text = emailText(args, "tok", t);
        assert.ok(!/\{\w+\}/.test(html), `${locale}/${streak}/${due}: placeholder in html`);
        assert.ok(!/\{\w+\}/.test(text), `${locale}/${streak}/${due}: placeholder in text`);
        assert.ok(!text.includes("email."), `${locale}: raw key in text`);
      }
    }
  }
});

test("the body is translated, not just the subject", async () => {
  const t = await copyFor("si");
  const text = emailText(ctx({ locale: "si" }), "tok", t);
  assert.ok(!text.includes(en.email.why), "the English footer survived into Sinhala");
  assert.ok(!text.includes("cards due today"), "the English count label survived");
  assert.ok(/[඀-෿]/.test(text), "no Sinhala anywhere in the Sinhala email");
});

test("one card is singular, twelve are plural", async () => {
  const t = await copyFor("en");
  assert.ok(emailHtml(ctx({ due: 1 }), "tok", t).includes(en.email.cardDue));
  assert.ok(emailHtml(ctx({ due: 12 }), "tok", t).includes(en.email.cardsDue));
});

test("a streak is mentioned only when there is one", async () => {
  const t = await copyFor("en");
  const withStreak = emailHtml(ctx({ streak: 9 }), "tok", t);
  const without = emailHtml(ctx({ streak: 1 }), "tok", t);
  assert.ok(withStreak.includes(">9</b>"), "the streak count is not in the body");
  assert.ok(without.includes(en.email.freshLine.other), "no streak, so no streak line");
  assert.ok(!without.includes("<b style"), "a streak was styled into a streakless email");
});

test("the username is escaped into the HTML and left alone in the text", async () => {
  const t = await copyFor("en");
  const args = ctx({ username: '<script>alert("x")</script>' });
  const html = emailHtml(args, "tok", t);
  assert.ok(!html.includes("<script>"), "the username went into the markup unescaped");
  assert.ok(html.includes("&lt;script&gt;"), "the username is missing from the greeting");
  assert.ok(emailText(args, "tok", t).includes('<script>alert("x")</script>'));
});

test("the greeting is skipped for a student with no username", async () => {
  const t = await copyFor("en");
  const args = ctx({ username: null });
  assert.ok(!emailHtml(args, "tok", t).includes("Hi "), "greeted a nameless student");
  assert.ok(!emailText(args, "tok", t).includes("Hi "));
});

test("both parts carry the unsubscribe link", async () => {
  const t = await copyFor("en");
  const args = ctx();
  const url = "/api/reminders/unsubscribe?token=tok";
  assert.ok(emailHtml(args, "tok", t).includes(url), "no unsubscribe link in the HTML");
  assert.ok(emailText(args, "tok", t).includes(url), "no unsubscribe link in the text");
});

test("the plain-text part is actually plain text", async () => {
  const t = await copyFor("en");
  const text = emailText(ctx({ streak: 4 }), "tok", t);
  assert.ok(!/<[a-z/][^>]*>/i.test(text), `markup in the text part: ${text}`);
  assert.ok(!text.includes("→"), "the button arrow was carried into the text part");
  assert.ok(text.includes("12"), "the due count is missing");
  // /review, not /dashboard: `buildReviewQueue` deals exactly the cards this
  // email counted, and the dashboard is one more screen between a student who
  // opened the mail and the thing it asked them to do.
  assert.ok(text.includes("/review?utm_source=reminder"), "nothing to click, or nothing that counts");
});

test("the send helper puts a text part in the Resend payload", () => {
  const src = readFileSync(join(ROOT, "lib", "reminders.ts"), "utf8");
  const payload = src.slice(src.indexOf("api.resend.com"));
  assert.match(payload, /\bhtml,/, "no html part");
  assert.match(payload, /\btext,/, "html-only mail is scored as bulk by Gmail and Yahoo");
});

// ── The exam countdown ────────────────────────────────────────────────────

/*
 * The one thing this email can say that a student cannot argue with. Everything
 * else in the subject line is a number we chose to show them; the exam is a
 * date they typed in themselves, and it is the strongest reason anybody on this
 * list has to come back tonight rather than at the weekend.
 *
 * Which makes the bounds the whole test. A countdown that runs too early says
 * the same thing every night for a month; one that runs past the day is
 * counting down to a date that has gone.
 */

test("an exam inside the fortnight becomes the subject line", async () => {
  const t = await copyFor("en");
  const subject = await buildSubject(ctx({ due: 12, streak: 6, examDays: 3 }));
  assert.equal(subject, t("subjectExam", { days: 3, due: 12 }));
  assert.ok(subject.includes("3"), subject);
});

test("the day before the exam is its own sentence", async () => {
  // "Exam in 1 days" is the seam a student reads as a machine talking, on the
  // single highest-value night this email has.
  const t = await copyFor("en");
  assert.equal(await buildSubject(ctx({ due: 12, examDays: 1 })), t("subjectExamTomorrow", { due: 12 }));
});

test("an exam too far off, on the day, or already past is not a countdown", async () => {
  const t = await copyFor("en");
  const templates = new Set(
    Object.keys(en.email)
      .filter((k) => k.startsWith("subject") && !k.startsWith("subjectExam") && k !== "subjectNoPack")
      .map((k) => t(k, { count: 12, streak: 6, next: 7 })),
  );
  // 0 is the morning of the exam — by then it is not news — and a date stays
  // set after it passes, so `getDaysUntilExam` answering a negative is routine.
  for (const examDays of [EXAM_SUBJECT_WITHIN_DAYS + 1, 60, 0, -3, null, undefined, NaN]) {
    const subject = await buildSubject(ctx({ due: 12, streak: 6, examDays }));
    assert.ok(templates.has(subject), `examDays=${examDays} wrote a countdown: ${subject}`);
  }
});

test("one card is not worth an exam countdown", async () => {
  // The subject has to still be worth opening next week. A student with a
  // single card due, told their exam is in three days, learns that this email
  // will say that whatever is behind it.
  const t = await copyFor("en");
  const templates = new Set(
    Object.keys(en.email)
      .filter((k) => k.startsWith("subject") && !k.startsWith("subjectExam") && k !== "subjectNoPack")
      .map((k) => t(k, { count: 1, streak: 6, next: 7 })),
  );
  assert.ok(templates.has(await buildSubject(ctx({ due: 1, streak: 6, examDays: 3 }))));
});

test("every locale can count down to an exam", async () => {
  for (const locale of LOCALES) {
    for (const examDays of [1, 5]) {
      const subject = await buildSubject(ctx({ locale, due: 9, examDays }));
      assert.ok(!subject.includes("{"), `${locale}: unrendered placeholder in ${subject}`);
      assert.ok(!subject.includes("email."), `${locale}: raw key leaked as ${subject}`);
      assert.ok(subject.includes("9"), `${locale}: the due count is missing from ${subject}`);
      if (examDays === 5) assert.ok(subject.includes("5"), `${locale}: no countdown in ${subject}`);
    }
  }
});

// ── Tagged links ──────────────────────────────────────────────────────────

/*
 * Every link this channel sends went out untagged until now, which is why the
 * question it exists to answer — does any of this mail bring anybody back —
 * has never had anything behind it. An untagged link is not one missing a
 * decoration: it is a student who came back and was recorded as arriving from
 * nowhere.
 */

test("a reminder link says which message it came out of", () => {
  const url = reminderUrl("/review", "due");
  assert.ok(url.includes("/review?"), url);
  const q = new URLSearchParams(url.slice(url.indexOf("?") + 1));
  assert.equal(q.get("utm_source"), "reminder");
  assert.equal(q.get("utm_medium"), "email");
  assert.equal(q.get("utm_campaign"), "due");
  assert.equal(q.get("pack"), null);
});

test("the same builder tags the push half, which is why it takes a medium", () => {
  // The seam P lands on: the messages are the same, and telling the two
  // channels apart is the entire point of the tag.
  const q = new URLSearchParams(reminderUrl("/review", "activation", { medium: "push", packId: 42 }).split("?")[1]);
  assert.equal(q.get("utm_medium"), "push");
  assert.equal(q.get("utm_campaign"), "activation");
  assert.equal(q.get("pack"), "42");
});

test("a pack id that isn't one is left off rather than written as junk", () => {
  for (const packId of [null, undefined, NaN, Infinity]) {
    const url = reminderUrl("/review", "activation", { packId });
    assert.ok(!url.includes("pack="), `${packId} reached the link as ${url}`);
  }
  assert.ok(reminderUrl("/review", "activation", { packId: 7.9 }).includes("pack=7"));
});

// ── The link opens in the language the email was written in ────────────────

test("a reminder link opens the app in the language the email was written in", () => {
  // Read back the way the app reads it — lib/i18n/config's own parser, which
  // app/language-provider.tsx runs on every load — not by string match.
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    for (const url of [
      reminderUrl("/review", "due", { locale }),
      reminderUrl("/review", "activation", { packId: 3, locale }),
      reminderUrl("/upload", "nopack", { locale, medium: "push" }),
    ]) {
      const search = url.slice(url.indexOf("?"));
      assert.equal(localeFromSearch(search), locale, `${locale}: ${url}`);
      // Beside the tags, not instead of any of them.
      assert.ok(new URLSearchParams(search).get("utm_campaign"), `${locale}: the campaign fell off ${url}`);
    }
  }
});

test("English, and no language at all, leave the reader's own browser to decide", () => {
  // English is also the cron's answer for a NULL profiles.language, and
  // `?lang=` overwrites the stored choice of whoever opens it — a guess must
  // not beat a Sinhala reader's own browser.
  for (const url of [reminderUrl("/review", "due", { locale: "en" }), reminderUrl("/review", "due")]) {
    assert.equal(new URLSearchParams(url.slice(url.indexOf("?"))).has("lang"), false, url);
  }
});

test("every link to the app in every message carries the student's language", async () => {
  const t = await copyFor("si");
  const parts: [string, string][] = [
    ["due html", emailHtml(ctx({ locale: "si" }), "tok", t)],
    ["due text", emailText(ctx({ locale: "si" }), "tok", t)],
    ["exam html", emailHtml(ctx({ locale: "si", examDays: 3 }), "tok", t)],
    ["activation html", activationHtml({ packTitle: "Cells", packId: 9, locale: "si" }, "tok", t)],
    ["activation text", activationText({ packTitle: "Cells", packId: 9, locale: "si" }, "tok", t)],
    ["nopack html", noPackHtml({ locale: "si" }, "tok", t)],
    ["nopack text", noPackText({ locale: "si" }, "tok", t)],
  ];
  for (const [name, body] of parts) {
    // Every address into the product, unsubscribe included: that one has
    // carried the language since it was written.
    const links = (body.match(/https?:\/\/[^\s"<>]+/g) ?? []).map((u) => u.replace(/&amp;/g, "&"));
    const app = links.filter((u) => /\/(review|upload|api\/reminders\/unsubscribe)\?/.test(u));
    assert.ok(app.some((u) => /\/(review|upload)\?/.test(u)), `${name}: no link into the app at all`);
    for (const u of app) {
      assert.equal(localeFromSearch(u.slice(u.indexOf("?"))), "si", `${name}: ${u} opens in the phone's language`);
    }
  }
});

test("the subject and the link agree about which night this is", async () => {
  // Two halves of one message, one rule. A subject that names an exam over a
  // link filed under `due` is how the strongest reason anybody came back
  // becomes invisible in the numbers.
  assert.equal(dueCampaign(ctx({ due: 12, examDays: 3 })), "exam");
  assert.equal(dueCampaign(ctx({ due: 12, examDays: 30 })), "due");
  assert.equal(dueCampaign(ctx({ due: 12, examDays: null })), "due");
  assert.equal(dueCampaign(ctx({ due: 1, examDays: 3 })), "due");
  const t = await copyFor("en");
  const html = emailHtml(ctx({ due: 12, examDays: 3 }), "tok", t);
  assert.ok(html.includes("utm_campaign=exam"), "the exam night's link is filed as an ordinary one");
});

test("the HTML escapes the query string it now has", async () => {
  // A bare `&` in an href is an entity reference that never closed, and it is
  // the character a query string is made of.
  const t = await copyFor("en");
  const html = emailHtml(ctx(), "tok", t);
  assert.ok(html.includes("utm_source=reminder&amp;utm_medium=email"), "unescaped & in the href");
  for (const href of html.match(/href="[^"]*"/g) ?? []) {
    assert.ok(!href.replace(/&amp;/g, "").includes("&"), `a raw & survived into ${href}`);
  }
});

test("the text part keeps the query string raw", async () => {
  const t = await copyFor("en");
  const text = emailText(ctx(), "tok", t);
  assert.ok(text.includes("utm_source=reminder&utm_medium=email&utm_campaign=due"), text);
  assert.ok(!text.includes("&amp;"), "an HTML entity reached the plain-text part");
});

// ── The plumbing that makes any of it reach a real inbox ───────────────────

test("every locale has an English name", () => {
  // No longer read from here — the subject line is written, not prompted — but
  // lib/i18n/content-language.ts and lib/llms-txt.ts both index this table by
  // locale, and a missing entry there is `undefined` in a shipped sentence.
  for (const locale of LOCALES) {
    const name = LOCALE_ENGLISH_NAMES[locale as Locale];
    assert.ok(name && /^[A-Za-z ]+$/.test(name), `${locale}: ${name}`);
  }
  assert.equal(Object.keys(LOCALE_ENGLISH_NAMES).length, LOCALES.length);
});

test("the cron reads the student's language and passes it on", () => {
  const src = readFileSync(join(ROOT, "app", "api", "cron", "reminders", "route.ts"), "utf8");
  const selects = src.match(/\.select\("user_id,[^"]*"\)/g) ?? [];
  assert.ok(
    selects.some((s) => s.includes("language")),
    `profiles.language is never read: ${selects.join(" ")}`,
  );
  // `prof` is optional since a profile row that didn't arrive stopped counting
  // as consent — see tests/reminder-prefs.test.ts — so the access may be
  // chained. What matters is that the locale is this student's, not the run's.
  assert.match(src, /const locale = isLocale\(prof\??\.language\)/, "language is not read per student");
  // Shorthand, so `locale: DEFAULT_LOCALE` — passing a locale while ignoring
  // the one the student picked — reads as the defect it is rather than a pass.
  for (const fn of ["buildSubject", "sendReminderEmail"]) {
    const call = new RegExp(`${fn}\\(\\{([^}]*)\\}\\)`).exec(src)?.[1] ?? "";
    assert.match(call, /\blocale\s*[,}]?\s*$|\blocale\s*,/, `${fn} is not passed the student's locale: ${call}`);
  }
});

test("the copy helper loads the dictionary before it binds", async () => {
  const src = readFileSync(join(ROOT, "lib", "reminders.ts"), "utf8");
  const body = src.slice(src.indexOf("export async function copyFor"));
  assert.match(body.slice(0, 260), /await loadDictionary\(locale\)/);
});

// ── A reply reaches somebody ───────────────────────────────────────────────

/*
 * The From address is a sending domain with no mailbox behind it, so a student
 * who answers a reminder ("stop", "I can't log in") used to get a bounce, and
 * the next thing they press is Spam. Every mail carries the monitored address
 * as its Reply-To. Compared to the import, and never printed.
 */
async function postedBodies(): Promise<Record<string, unknown>[]> {
  const realFetch = globalThis.fetch;
  const realResend = process.env.RESEND_API_KEY;
  const realUnsub = process.env.UNSUB_SECRET;
  const bodies: Record<string, unknown>[] = [];
  process.env.RESEND_API_KEY = "test-key";
  process.env.UNSUB_SECRET = "test-signing-key";
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    assert.equal(String(input), "https://api.resend.com/emails", "a send went somewhere other than the stub");
    bodies.push(JSON.parse(String(init?.body)));
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    const common = { to: "student@example.test", userId: "user-1", subject: "s", locale: "en" as const };
    assert.equal(await sendReminderEmail({ ...common, due: 3, streak: 0 }), "sent");
    assert.equal(await sendActivationEmail({ ...common, packTitle: "Cells" }), "sent");
    assert.equal(await sendNoPackEmail({ ...common }), "sent");
  } finally {
    globalThis.fetch = realFetch;
    if (realResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = realResend;
    if (realUnsub === undefined) delete process.env.UNSUB_SECRET;
    else process.env.UNSUB_SECRET = realUnsub;
  }
  return bodies;
}

test("a reply to any of the three mails goes to the support address", async () => {
  const bodies = await postedBodies();
  assert.equal(bodies.length, 3);
  for (const [i, body] of bodies.entries()) {
    assert.ok(body.reply_to === SUPPORT_EMAIL, `mail ${i + 1} of 3 has no reply_to, or one that is not the support address`);
    assert.ok(typeof body.from === "string" && !body.from.includes(SUPPORT_EMAIL), "the sender address changed");
    const headers = body.headers as Record<string, string>;
    assert.ok(headers["List-Unsubscribe"] && headers["List-Unsubscribe-Post"], "the one-click unsubscribe pair is gone");
  }
});

// ── Five minutes is said only where it is true ─────────────────────────────

test("a backlog the app calls longer than five minutes is not sold as five", async () => {
  // `subjectDue` says five minutes; the home says `dueMinutes(due)`. At 31 due
  // the home says six, and at 340 it says 57.
  assert.equal(dueMinutes(30), 5);
  assert.equal(dueMinutes(31), 6);
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    for (const due of [31, 340]) {
      const five = t("subjectDue", { count: due });
      const seen = new Set<string>();
      for (let i = 0; i < 300; i++) seen.add(await buildSubject(ctx({ due, locale })));
      assert.ok(!seen.has(five), `${locale}: ${due} cards went out under the five-minute subject`);
      assert.equal(seen.size, 2, `${locale}: ${due} cards should still rotate the other two subjects`);
    }
    const five = t("subjectDue", { count: 30 });
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) seen.add(await buildSubject(ctx({ due: 30, locale })));
    assert.ok(seen.has(five), `${locale}: 30 cards is five minutes, and the subject that says so never came up`);
  }
});

// ── One card is "it" ───────────────────────────────────────────────────────

test("the line under one card speaks of one card", async () => {
  const t = await copyFor("en");
  const plural = /\bthem\b|they’re/;
  assert.doesNotMatch(emailHtml(ctx({ due: 1 }), "tok", t), plural);
  assert.doesNotMatch(emailText(ctx({ due: 1 }), "tok", t), plural);
  assert.match(emailHtml(ctx({ due: 7 }), "tok", t), plural);
  assert.match(emailText(ctx({ due: 7 }), "tok", t), plural);
  for (const locale of LOCALES) {
    const tl = await copyFor(locale);
    for (const due of [1, 7]) {
      const line = tl("freshLine", { count: due });
      assert.ok(emailHtml(ctx({ due, locale }), "tok", tl).includes(line), `${locale}: the HTML at ${due} lost its line`);
      assert.ok(emailText(ctx({ due, locale }), "tok", tl).includes(line), `${locale}: the text at ${due} lost its line`);
    }
  }
  // The four that mark number on the pronoun or the verb say two sentences.
  for (const locale of ["en", "es", "fr", "de"] as const) {
    const tl = await copyFor(locale);
    assert.notEqual(tl("freshLine", { count: 1 }), tl("freshLine", { count: 7 }), `${locale}: one card and seven read the same`);
  }
});
