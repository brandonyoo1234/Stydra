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
 * select `profiles.language` does the same. And a subject line is model output
 * going straight into a mail header.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  buildSubject,
  cleanSubject,
  copyFor,
  emailHtml,
  emailText,
  hasStreak,
  subjectPrompt,
  type ReminderCtx,
} from "../lib/reminders";
import { LOCALES, LOCALE_ENGLISH_NAMES, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(import.meta.dirname, "..");

/** No API key ⇒ no network; the templated subject is what we're asserting on. */
process.env.REMINDERS_AI = "0";
delete process.env.ANTHROPIC_API_KEY;

function ctx(over: Partial<ReminderCtx> = {}): ReminderCtx {
  return { due: 12, streak: 0, username: "Nimal", locale: "en", ...over };
}

// ── The subject is a mail header ───────────────────────────────────────────

test("cleanSubject folds a multi-line answer onto one line", () => {
  assert.equal(cleanSubject("Line one\nLine two"), "Line one Line two");
  assert.equal(cleanSubject("a\r\nb\tc d"), "a b c d");
});

test("cleanSubject strips the quotes a model wraps its answer in", () => {
  assert.equal(cleanSubject('"12 cards are waiting"'), "12 cards are waiting");
  assert.equal(cleanSubject("  'Don't lose the streak'  "), "Don't lose the streak");
});

test("cleanSubject leaves an apostrophe inside the sentence alone", () => {
  assert.equal(cleanSubject("You'll forget these"), "You'll forget these");
});

test("cleanSubject collapses runs of whitespace", () => {
  assert.equal(cleanSubject("12   cards    due"), "12 cards due");
});

test("cleanSubject takes the emoji out of the header", () => {
  // The prompt asks for none; this is the header itself. Gmail refused 65 of
  // the 66 reminders this app sent in fifteen days on the sending domain's
  // reputation, and a daily glyph in the subject is part of what it reads.
  assert.equal(cleanSubject("Your brain called—41 cards are evaporating 🧠"), "Your brain called—41 cards are evaporating");
  assert.equal(cleanSubject("🔥 Don't break your 6-day streak"), "Don't break your 6-day streak");
  // Two-part emoji: the joiner and the skin tone have to go with the glyph,
  // or what is left is a stray box rather than a clean sentence.
  assert.equal(cleanSubject("Review time 👩🏽‍🎓 today"), "Review time today");
  assert.equal(cleanSubject("Ready ❤️"), "Ready");
});

test("cleanSubject leaves the words and the punctuation of a sentence alone", () => {
  // The discrimination that matters: an em dash, an accent and a non-Latin
  // script are not decoration, and a rule that reached them would empty the
  // subject line of every locale this app ships in.
  assert.equal(cleanSubject("41 cards are due — five minutes"), "41 cards are due — five minutes");
  assert.equal(cleanSubject("Révisez vos 4 cartes aujourd'hui"), "Révisez vos 4 cartes aujourd'hui");
  assert.equal(cleanSubject("කාඩ්පත් 4ක් ඉතිරියි"), "කාඩ්පත් 4ක් ඉතිරියි");
  assert.equal(cleanSubject("{streak}日連続 — カードが4枚"), "{streak}日連続 — カードが4枚");
});

test("the model is told not to write the mail that got refused", async () => {
  // Every one of those bounces was the domain's reputation, not a bad
  // address, and the prompt is where the reputation was being spent: it used
  // to ask for casual, funny, urgent, with an emoji.
  const prompt = await promptSentFor({ streak: 6, due: 4 });
  assert.match(prompt, /No emoji/);
  assert.doesNotMatch(prompt, /funny/);
  assert.doesNotMatch(prompt, /urgency/);
});

test("no templated subject in any locale carries an emoji", async () => {
  // The other half of the same rule: cleanSubject covers what a model writes,
  // and these six keys are what the app sends when no model answers. One of
  // them opened with a flame in all ten locales until Gmail started refusing
  // them. Every key, not the random pick fallbackSubject makes — a one-in-
  // three subject line is not a covered one.
  const keys = ["subjectStreak", "subjectStreakNext", "subjectStreakShort", "subjectDue", "subjectForget", "subjectReady"];
  for (const locale of LOCALES) {
    const t = await copyFor(locale);
    for (const key of keys) {
      const subject = t(key, { due: 4, streak: 6, next: 7 });
      assert.ok(subject.length > 0, `email.${key} is missing in ${locale}`);
      assert.doesNotMatch(
        subject,
        /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u,
        `email.${key} in ${locale} still carries an emoji`,
      );
    }
  }
});

test("cleanSubject survives an empty answer", () => {
  assert.equal(cleanSubject(""), "");
  assert.equal(cleanSubject('""'), "");
});

// ── The subject the model writes ───────────────────────────────────────────

/**
 * Runs `buildSubject` against a Messages response instead of the network.
 *
 * Both switches are read at call time, so they are set here and put back: every
 * other test in this file asserts on the templated subject and would start
 * asserting on the stub. `anthropicFetch` goes through global `fetch`, which is
 * the only seam — and the only one worth having, since what is under test is
 * how the response is *read*.
 */
async function withModelReply(reply: unknown, run: () => Promise<string>): Promise<string> {
  const realFetch = globalThis.fetch;
  const realAi = process.env.REMINDERS_AI;
  process.env.ANTHROPIC_API_KEY = "test-key";
  delete process.env.REMINDERS_AI;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
    if (realAi === undefined) delete process.env.REMINDERS_AI;
    else process.env.REMINDERS_AI = realAi;
  }
}

test("a subject the model finished is the one that gets sent", async () => {
  const subject = await withModelReply(
    { content: [{ type: "text", text: '"12 cards are about to slip away"' }], stop_reason: "end_turn" },
    () => buildSubject(ctx({ due: 12 })),
  );
  assert.equal(subject, "12 cards are about to slip away");
});

test("a subject the model ran out of room for is thrown away", async () => {
  // The one truncation in the app that isn't labelled instead. Everywhere else
  // a cut answer is kept and `errors.partialAnswer` says so — but that note
  // needs a screen to sit on and a reader in front of it, and a subject line
  // has neither. The 80-character check below can't catch this either: a cut
  // subject is *shorter*, so it waves one through. The handwritten one wins
  // because it is whole.
  const t = await copyFor("en");
  const templated = new Set(
    Object.keys(en.email)
      .filter((k) => k.startsWith("subject"))
      .map((k) => t(k, { due: 12, streak: 6, next: 7 })),
  );
  const subject = await withModelReply(
    { content: [{ type: "text", text: "12 cards are about to sl" }], stop_reason: "max_tokens" },
    () => buildSubject(ctx({ due: 12, streak: 6 })),
  );
  assert.ok(templated.has(subject), `shipped a subject that stops mid-word: ${subject}`);
});

test("the subject is every text block, not whichever block came first", async () => {
  // `content[0]` is the prose today and a thinking block the day extended
  // thinking is switched on — at which point the subject reads as empty and
  // every reminder email quietly falls back, forever, with nothing logged.
  const subject = await withModelReply(
    {
      content: [
        { type: "thinking", thinking: "They have 12 due and a 6-day streak." },
        { type: "text", text: "Your 12 cards miss you" },
      ],
      stop_reason: "end_turn",
    },
    () => buildSubject(ctx({ due: 12 })),
  );
  assert.equal(subject, "Your 12 cards miss you");
});

// ── The fallback subject speaks the student's language ─────────────────────

test("the templated subject is localised for every locale", async () => {
  // Rendered, not the raw templates: substituting {due} is exactly what makes
  // an English subject stop looking like the English string it came from.
  const t = await copyFor("en");
  const vars = { due: 12, streak: 6, next: 7 };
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

test("the streak subjects render both the streak and the one after it", async () => {
  const t = await copyFor("en");
  const rendered = ["subjectStreak", "subjectStreakNext", "subjectStreakShort"].map((k) =>
    t(k, { due: 3, streak: 6, next: 7 }),
  );
  for (const s of rendered) assert.ok(!s.includes("{"), s);
  assert.ok(rendered.some((s) => s.includes("7")), "no subject mentions the next streak day");
});

test("a student with no streak is never offered one they don't have — templated", async () => {
  const t = await copyFor("en");
  const plain = new Set(
    ["subjectDue", "subjectForget", "subjectReady"].map((k) => t(k, { due: 4 })),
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

// ── …and the same rule on the path that actually runs ──────────────────────

/*
 * The test above is real and it covers nothing that ships. `buildSubject`
 * returns the template only when ANTHROPIC_API_KEY is unset, and in production
 * it is set — so the subject a student receives is written by a model, from a
 * prompt, and the prompt is where the rule was missing. It stated the streak
 * and asked for urgency about losing it at any number, including zero.
 *
 * Which is most of the list. The reminder goes to people who have cards due
 * and have not come back, and not having come back for two days is exactly
 * what a zero streak is. So the largest group of recipients got a subject line
 * about a streak they don't have, sitting directly above a body paragraph
 * written for someone starting from nothing.
 *
 * Reaching it means reading the request, not the answer.
 */

/** The prompt buildSubject actually puts on the wire. */
async function promptSentFor(over: Partial<ReminderCtx>): Promise<string> {
  let sent = "";
  const realFetch = globalThis.fetch;
  const realAi = process.env.REMINDERS_AI;
  process.env.ANTHROPIC_API_KEY = "test-key";
  delete process.env.REMINDERS_AI;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body)).messages[0].content;
    return new Response(
      JSON.stringify({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }),
      { headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    await buildSubject(ctx(over));
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
    if (realAi === undefined) delete process.env.REMINDERS_AI;
    else process.env.REMINDERS_AI = realAi;
  }
  assert.ok(sent.length > 80, "no prompt reached the request — the stub missed it");
  return sent;
}

test("the model is not asked to write about a streak that isn't there", async () => {
  const prompt = await promptSentFor({ streak: 0, due: 4 });
  assert.doesNotMatch(prompt, /\d+-day study streak/, "the prompt states a streak of zero");
  assert.doesNotMatch(prompt, /which they keep/, "the model is told to defend a streak of zero");
  // Not left to the absence of the word: urgency on a study app is a streak
  // unless the model is told otherwise, and it has the due count to build one.
  assert.match(prompt, /Do not mention a streak/);
});

test("the model is still asked to protect a streak there is one to protect", async () => {
  const prompt = await promptSentFor({ streak: 6, due: 4 });
  assert.match(prompt, /6-day study streak/);
  assert.match(prompt, /which they keep by reviewing today/);
  assert.doesNotMatch(prompt, /Do not mention a streak/);
});

test("the subject and the paragraph under it can't disagree", () => {
  // One day is not a streak, and the body has always said so — `freshLine` at
  // 1, `streakLine` at 2. The prompt has to turn over on the same number or
  // the email argues with itself in the two lines a student reads first.
  assert.equal(hasStreak(0), false);
  assert.equal(hasStreak(1), false);
  assert.equal(hasStreak(2), true);
  assert.doesNotMatch(subjectPrompt(ctx({ streak: 1 }), "English"), /1-day study streak/);
  assert.match(subjectPrompt(ctx({ streak: 2 }), "English"), /2-day study streak/);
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
  // Five: the four call sites and the declaration they all point at.
  assert.ok(
    (src.match(/hasStreak\(/g) ?? []).length >= 5,
    "the subject, the prompt, the HTML body and the text body all ask this",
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
  assert.ok(without.includes(en.email.freshLine), "no streak, so no streak line");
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
  assert.ok(text.includes("/dashboard"), "nothing to click");
});

test("the send helper puts a text part in the Resend payload", () => {
  const src = readFileSync(join(ROOT, "lib", "reminders.ts"), "utf8");
  const payload = src.slice(src.indexOf("api.resend.com"));
  assert.match(payload, /\bhtml,/, "no html part");
  assert.match(payload, /\btext,/, "html-only mail is scored as bulk by Gmail and Yahoo");
});

// ── The plumbing that makes any of it reach a real inbox ───────────────────

test("every locale has an English name to put in the prompt", () => {
  for (const locale of LOCALES) {
    const name = LOCALE_ENGLISH_NAMES[locale as Locale];
    assert.ok(name && /^[A-Za-z ]+$/.test(name), `${locale}: ${name}`);
  }
  assert.equal(Object.keys(LOCALE_ENGLISH_NAMES).length, LOCALES.length);
});

test("the subject prompt names the language to write in", () => {
  const src = readFileSync(join(ROOT, "lib", "reminders.ts"), "utf8");
  assert.match(src, /Write it in \$\{language\}/, "the model is never told the language");
  assert.match(src, /LOCALE_ENGLISH_NAMES\[ctx\.locale\]/);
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
