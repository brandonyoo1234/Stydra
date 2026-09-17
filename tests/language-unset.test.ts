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
  assert.match(body, /saveProfile\([^)]*language:\s*chosen/,
    "the provider reads an empty language without writing back what this browser is reading");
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
