/**
 * "Nobody has told us" has to be a thing this database can say.
 *
 * `profiles.language` was created `not null default 'en'` (db/language.sql),
 * and for its first two months the only writer was the language picker. So a
 * visitor who arrived on `/try?lang=si` from an advert, read every screen in
 * Sinhala and signed up had `en` in that column — put there by nothing, on an
 * account made entirely in another language. The column could not tell a
 * default from a choice, and two readers acted on it as a choice:
 *
 *  - the retention emails go out in `profiles.language`, so that account got
 *    English mail;
 *  - the language provider treats the profile as the cross-device preference
 *    and adopts it whenever it differs from the local one — so the same
 *    reader, signed in, watched the page flip out of Sinhala a second after
 *    every load, because a column default outranked the language they had
 *    actually asked for.
 *
 * db/language-unset.sql makes NULL sayable. This file guards the three things
 * that have to stay true around it, because none of them fails visibly in
 * English and the audience they fail for is the one the first campaign is
 * aimed at.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { languageForEmptyProfile, withReadersLanguage } from "../lib/i18n/account-language";

/** A `--` comment is never a statement; the SQL here is read for statements. */
const withoutSqlComments = (sql: string) => sql.replace(/^\s*--.*$/gm, "");

const CREATE = withoutSqlComments(src("db/language.sql"));
const UNSET = withoutSqlComments(src("db/language-unset.sql"));
const PROVIDER = withoutComments(src("app/language-provider.tsx"));
const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));
const CRON = withoutComments(src("app/api/cron/reminders/route.ts"));
const QUEUE = withoutComments(src("lib/reminder-queue.ts"));
const HANDOFF = src("HANDOFF-CONVERSION.md");

/**
 * The shape db/language.sql actually creates, read rather than typed.
 *
 * Written this way so that editing the create in place — a different default,
 * dropping the `not null` there instead — is caught here rather than leaving a
 * migration that undoes something nobody creates any more.
 */
function createdShape() {
  const decl = /add column if not exists\s+language\s+text([^;]*);/i.exec(CREATE);
  assert.ok(decl, "db/language.sql no longer adds profiles.language");
  const rest = decl[1];
  return {
    notNull: /\bnot\s+null\b/i.test(rest),
    default: /\bdefault\s+'([^']*)'/i.exec(rest)?.[1] ?? null,
  };
}

test("the migration undoes exactly what db/language.sql creates", () => {
  const shape = createdShape();
  assert.ok(shape.notNull || shape.default !== null, "nothing left to undo; delete this migration");
  if (shape.default !== null) {
    assert.match(UNSET, /alter\s+column\s+language\s+drop\s+default/i,
      "the 'en' default is still there, so a fresh row still claims English");
  }
  if (shape.notNull) {
    assert.match(UNSET, /alter\s+column\s+language\s+drop\s+not\s+null/i,
      "the column is still not null, so NULL is still unsayable");
  }
});

test("the one-time clear only clears rows that can only be the default", () => {
  const shape = createdShape();
  const clear = /update\s+profiles\s+set\s+language\s*=\s*null([\s\S]*?);/i.exec(UNSET);
  assert.ok(clear, "the migration never clears the masquerading rows");
  const where = clear[1];
  assert.ok(
    new RegExp(`language\\s*=\\s*'${shape.default}'`, "i").test(where),
    `the clear doesn't scope to the default ('${shape.default}'); it would erase real choices`,
  );
  assert.match(where, /created_at\s*</i,
    "the clear isn't bounded by a date, so it erases choices made since onboarding started writing this column");
});

test("the migration destroys nothing", () => {
  // It is a paste into a production SQL editor by someone who is not reading
  // it line by line. Clearing a masquerading default is the whole job; a row,
  // a column or a table going with it is not recoverable from this file.
  for (const verb of [/delete\s+from/i, /drop\s+table/i, /truncate/i, /drop\s+column/i]) {
    assert.doesNotMatch(UNSET, verb, `db/language-unset.sql contains ${verb}`);
  }
});

test("the date in the migration is the date the handoff tells the owner", () => {
  // The cutoff is an argument, not a constant: it is the deploy that made
  // onboarding write this column, and so the date before which an 'en' cannot
  // be evidence of anything. If the two drift, one of them is lying to whoever
  // is deciding whether to run it.
  const dates = [...UNSET.matchAll(/date\s+'(\d{4}-\d{2}-\d{2})'/gi)].map((m) => m[1]);
  assert.ok(dates.length > 0, "the migration names no cutoff date");
  assert.equal(new Set(dates).size, 1, `the migration uses two cutoffs: ${[...new Set(dates)].join(", ")}`);
  const section = HANDOFF.slice(HANDOFF.indexOf('<a id="language-unset">'));
  assert.ok(section.length > 0, "the handoff has no step for db/language-unset.sql");
  assert.ok(section.includes(dates[0]), `the handoff's step 6 never says ${dates[0]}`);
});

test("an absent language is filled in, and never adopted over the reader's own", () => {
  // The ordering is the defect, not the branch. `remote !== chosen` came
  // first, so an absence — which is what 'en'-by-default was — overrode the
  // language the reader had asked for. A refactor that puts the adopt back on
  // top passes every other assertion in this file.
  const fill = PROVIDER.indexOf("if (!isLocale(remote))");
  // Without the `)`: the adopt carries a second condition now — the pick made
  // while this sync is in flight, tests/language-pick-race.test.ts — and what
  // this test is asking is where the adopt sits, not what else it checks.
  const adopt = PROVIDER.indexOf("if (remote !== chosen");
  assert.ok(fill > 0, "the provider no longer checks whether the stored language is a locale");
  assert.ok(adopt > 0, "the provider no longer adopts a cross-device preference");
  assert.ok(fill < adopt, "the provider adopts the stored value before checking it is one");
  const body = PROVIDER.slice(fill, adopt);
  // `answer`, which is `chosen` unless this device knew nothing and the signup
  // did — the precedence is languageForEmptyProfile's, tested below.
  assert.match(body, /saveProfile\([^)]*language:\s*answer\b/,
    "the provider reads an empty language without writing back the language it settled on");
});

test("signing up says what language it was done in", () => {
  // The migration's date exists because of this call: after it, an 'en' in the
  // column is a fact about the person. If it stops writing the column, the
  // NULLs this migration creates are never filled and the cutoff is a fiction.
  const call = /saveProfileWithOptional\(([\s\S]{0,400}?)\)/.exec(ONBOARDING);
  assert.ok(call, "onboarding no longer saves a profile through saveProfileWithOptional");
  assert.match(call[1], /language:/, "onboarding creates an account without recording its language");
});

test("English is reached by an absence, not by a claim", () => {
  assert.match(CRON, /isLocale\(prof\?\.language\)\s*\?\s*prof\.language\s*:\s*DEFAULT_LOCALE/,
    "the reminder cron no longer guards the stored language before sending in it");
  // The type is the other half. Narrowing this back to `string` makes the
  // guard above look redundant to the next reader, and NULL is a value this
  // column really holds now.
  assert.match(QUEUE, /language\?:\s*string\s*\|\s*null/,
    "ReminderProfile.language no longer admits the NULL the column can hold");
});

/*
 * The next device.
 *
 * Paid traffic signs up in Sinhala inside the Instagram webview and opens the
 * confirmation email in the Gmail app, which hands the link to Chrome: empty
 * storage, an English phone. Before this, the link carried no language, the
 * page came up English, and the provider wrote that English into the empty
 * column — the one the reminder mail reads — for good. Measured on a local
 * build against a fake GoTrue: `redirect_to` was `/onboarding` bare, and a
 * signed-in account with `user_metadata.language = "si"` and a NULL row got an
 * English dashboard and `PATCH profiles {language: "en"}`.
 */

const AUTH = withoutComments(src("app/auth/page.tsx"));

test("an empty profile adopts the signup's language on a device that knows nothing", () => {
  assert.equal(
    languageForEmptyProfile({ asked: null, stored: null, signedUpIn: "si", reading: "en" }),
    "si",
    "the browser's guess outranked the language the account was made in",
  );
});

test("a link that names a language still wins over the signup", () => {
  assert.equal(languageForEmptyProfile({ asked: "ko", stored: "es", signedUpIn: "si", reading: "en" }), "ko");
});

test("this device's own stored choice wins over the signup", () => {
  // A pick from the menu here is the later word from the same person.
  assert.equal(languageForEmptyProfile({ asked: null, stored: "es", signedUpIn: "si", reading: "en" }), "es");
});

test("with nothing from the signup, the page's own language is what gets written", () => {
  // A Google signup has none of our metadata; an old one may hold a dropped locale.
  for (const signedUpIn of [undefined, null, "", "xx", 42, { language: "si" }]) {
    assert.equal(languageForEmptyProfile({ asked: null, stored: null, signedUpIn, reading: "hi" }), "hi",
      `metadata ${JSON.stringify(signedUpIn)} was taken for a language`);
  }
});

test("the provider asks the signup, and keeps this device's storage apart from its guess", () => {
  const fill = PROVIDER.indexOf("if (!isLocale(remote))");
  const adopt = PROVIDER.indexOf("if (remote !== chosen");
  const body = PROVIDER.slice(fill, adopt);
  const call = /languageForEmptyProfile\(\{([\s\S]*?)\}\);/.exec(body);
  assert.ok(call, "the empty-profile branch no longer asks languageForEmptyProfile");
  assert.match(call[1], /signedUpIn:[^\n]*user_metadata[^\n]*\.language,/, "the signup's metadata is not what it is asked about");
  // `stored` has to be storage alone. Passing `chosen` there would hand it the
  // browser's guess dressed as this person's choice, and the signup would
  // never be reached.
  assert.match(call[1], /^\s*stored,$/m, "the provider passes something other than storage as the stored choice");
  assert.match(call[1], /reading:\s*chosen/);
  const saved = PROVIDER.slice(PROVIDER.indexOf("if (isLocale(saved))"), PROVIDER.indexOf("} else if (typeof navigator"));
  assert.match(saved, /stored = saved;/, "the provider no longer remembers what storage said");
  assert.doesNotMatch(PROVIDER, /stored = (?!saved;)/, "something other than storage is written into `stored`");
  // The page turns before the row is written, and the turn is remembered here.
  const turn = body.indexOf("adoptLocale(answer)");
  const write = body.indexOf("saveProfile(");
  assert.ok(turn > 0, "the signup's language is written down but the page never turns to it");
  assert.ok(turn < write, "the row is written before the page turns");
  assert.match(body.slice(turn, write), /localStorage\.setItem\(STORAGE_KEY, answer\)/,
    "the next load on this device paints the phone's language again before the sync turns it");
});

test("the emailed links say the language the reader asked for", () => {
  // Both links Supabase sends open a fresh page, often in another browser.
  const reset = /resetPasswordForEmail\([^,]+,\s*\{\s*redirectTo:\s*([^\n]*)\n/.exec(AUTH);
  assert.ok(reset, "the reset call moved");
  // The path is /reset-password plus the vetted destination (lib/auth-way-back.ts).
  assert.match(reset[1], /^withReadersLanguage\(`\$\{window\.location\.origin\}\$\{resetLandingPath\(redirect\)\}`, wanted\),$/,
    "the password-reset link carries no language");
  const confirm = /emailRedirectTo:\s*([^\n]*)\n/.exec(AUTH);
  assert.ok(confirm, "the signup call no longer sets emailRedirectTo");
  assert.match(confirm[1], /^withReadersLanguage\(`\$\{window\.location\.origin\}\$\{signupDestination\(redirect\)\}`, wanted\),$/,
    "the confirmation link carries no language");
  assert.match(AUTH, /function AuthForm\(\) \{\s*const \{ locale, wanted, t \} = useI18n\(\);/,
    "the form reads `wanted` from somewhere other than the provider");
});

test("a link gets the reader's language only once somebody has said what it is", () => {
  assert.equal(withReadersLanguage("https://stydra.xyz/onboarding", "si"), "https://stydra.xyz/onboarding?lang=si");
  assert.equal(withReadersLanguage("https://stydra.xyz/claim?x=1", "ko"), "https://stydra.xyz/claim?x=1&lang=ko");
  assert.equal(withReadersLanguage("https://stydra.xyz/reset-password?lang=en", "si"), "https://stydra.xyz/reset-password?lang=si");
  // Before the provider has looked there is nothing asked for. `lang=en`
  // would outrank everything on the far side; a bare link asks it to decide.
  // The cases that tell `wanted` from the language on screen are run in
  // tests/signup-lang-wanted.test.ts.
  assert.equal(withReadersLanguage("https://stydra.xyz/onboarding", null), "https://stydra.xyz/onboarding");
});
