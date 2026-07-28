/**
 * Dates and numbers in the language the reader picked.
 *
 * The app has nine languages and a picker, and every date and number in it was
 * still being formatted with `navigator.language` — the phone's language, not
 * the reader's. It is the same mistake `?lang=` exists to fix, one layer down:
 * a student who chose German got German headings above "Monday, July 27", and
 * the single call site that did pass a locale handled two of the nine.
 *
 * These tests are mostly about what Intl does with our tags, which is worth
 * pinning: the failure mode is not an exception, it's a page that quietly
 * renders in the wrong language and looks fine to whoever wrote it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES, bcp47, speechLang, type Locale } from "../lib/i18n/config";
import { formatDate, formatMonthShort, formatNumber } from "../lib/i18n/format";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// ── The tags ───────────────────────────────────────────────────────────────

test("every language has a full BCP-47 tag, region included", () => {
  for (const l of LOCALES) {
    const tag = bcp47(l);
    assert.match(tag, /^[a-z]{2}-[A-Z]{2}$/, `${l} → ${tag}`);
    assert.ok(tag.startsWith(`${l}-`), `${l} is tagged as ${tag}`);
    // A bare language subtag is what makes Chrome transcribe in the OS
    // language and Intl pick the wrong field order; both callers need the
    // region, which is why they share one table.
    assert.equal(speechLang(l), tag);
  }
});

test("an unknown locale falls back to English rather than undefined", () => {
  // `locale` reaches these from a profile column and from ?lang=, both of
  // which are strings from outside. `undefined` into Intl is not an error —
  // it silently means "the runtime's locale", which is the bug.
  assert.equal(bcp47("xx" as Locale), "en-US");
});

// ── Numbers ────────────────────────────────────────────────────────────────

test("numbers are grouped the way the reader groups them", () => {
  assert.equal(formatNumber("en", 1234567), "1,234,567");
  assert.equal(formatNumber("de", 1234567), "1.234.567");
  // Indian grouping: two-digit groups above the thousand.
  assert.equal(formatNumber("hi", 1234567), "12,34,567");
});

test("every locale can format a number without throwing", () => {
  for (const l of LOCALES) {
    const out = formatNumber(l, 12345);
    assert.ok(out.length > 0, `${l} formatted nothing`);
    // Whatever the digits and separators, the value has to survive.
    assert.ok(/\d|[०-९]/u.test(out), `${l} → ${out}`);
  }
});

test("a number that isn't one prints nothing, not NaN", () => {
  // These come out of arithmetic on database columns: a null xp reaches here
  // as NaN, and "NaN XP" on the profile is worse than an empty space.
  assert.equal(formatNumber("en", Number.NaN), "");
  assert.equal(formatNumber("en", Number.POSITIVE_INFINITY), "");
  assert.equal(formatNumber("en", 0), "0");
});

// ── Dates ──────────────────────────────────────────────────────────────────

const JULY_27 = new Date(2026, 6, 27); // local midnight, like the heatmap's cells

test("the date order follows the reader's region, not ours", () => {
  // The whole point: en-US puts the month first and almost nobody else does.
  assert.match(formatDate("en", JULY_27, { month: "numeric", day: "numeric", year: "numeric" }), /^7\/27\/2026$/);
  assert.match(formatDate("de", JULY_27, { month: "numeric", day: "numeric", year: "numeric" }), /^27\.7\.2026$/);
  assert.match(formatDate("fr", JULY_27, { month: "numeric", day: "numeric", year: "numeric" }), /^27\/07\/2026$/);
});

test("month names come out in the reader's script", () => {
  assert.equal(formatMonthShort("en", JULY_27), "Jul");
  // Not a Latin transliteration — a Japanese dashboard with "Jan Feb Mar"
  // across the top of the calendar is what this replaces.
  assert.notEqual(formatMonthShort("ja", JULY_27), "Jul");
  assert.notEqual(formatMonthShort("zh", JULY_27), "Jul");
  assert.notEqual(formatMonthShort("hi", JULY_27), "Jul");
});

test("every locale can format a date without throwing", () => {
  for (const l of LOCALES) {
    assert.ok(formatDate(l, JULY_27).length > 0, `${l} formatted nothing`);
    assert.ok(formatMonthShort(l, JULY_27).length > 0, `${l} has no month name`);
  }
});

test("a locale the runtime has no data for degrades to English, not to nothing", () => {
  // Measured, not assumed: `supportedLocalesOf(["si"])` comes back empty on
  // some Chromium builds while Node's ICU has it, so the same code prints
  // Sinhala month names in one place and English ones in another. Nothing to
  // fix — Intl resolves to the default rather than throwing — but the guarantee
  // this file makes is "readable text, always", and that's what's pinned here.
  const supported = Intl.DateTimeFormat.supportedLocalesOf([bcp47("si")]).length > 0;
  const out = formatMonthShort("si", JULY_27);
  assert.ok(out.length > 0);
  if (!supported) assert.equal(out, formatMonthShort("en", JULY_27));
});

test("a date that isn't one prints nothing, not \"Invalid Date\"", () => {
  // pack.created_at is nullable, and these render straight into the pack list.
  assert.equal(formatDate("en", "not a date"), "");
  assert.equal(formatDate("en", Number.NaN), "");
  assert.equal(formatDate("en", ""), "");
});

test("a timestamp string is accepted, since that's what the database returns", () => {
  assert.match(formatDate("en", "2026-07-27T10:30:00Z", { year: "numeric", month: "short", day: "numeric" }), /2026/);
});

test("asking twice gives the same answer", () => {
  // The formatters are cached by locale and options; a cache keyed too loosely
  // would hand a German page the English formatter.
  assert.equal(formatNumber("de", 1000), formatNumber("de", 1000));
  assert.notEqual(formatNumber("de", 1000), formatNumber("en", 1000));
  assert.notEqual(
    formatDate("de", JULY_27, { month: "long" }),
    formatDate("fr", JULY_27, { month: "long" }),
  );
});

// ── Nobody reintroduces the browser's locale ───────────────────────────────

test("no screen formats a date or number with the browser's locale", () => {
  // The original bug is one keystroke away at every call site — `toLocaleString()`
  // with no argument compiles, runs, and looks right to whoever wrote it,
  // because their browser is set to the language they were testing in.
  const files = [
    "app/signed-in-home.tsx",
    "app/dashboard/page.tsx",
    "app/leaderboard/page.tsx",
    "app/knowledge/page.tsx",
    "components/StudyHeatmap.tsx",
  ];
  for (const f of files) {
    const code = src(f);
    assert.ok(
      !/\.toLocaleString\(\)|\.toLocaleDateString\(\)|toLocaleString\("default"/.test(code),
      `${f} formats with the browser's locale instead of the reader's`,
    );
  }
});

test("the heatmap names itself to a screen reader", () => {
  // Eighty-four bare divs announce as eighty-four nothings. One role="img"
  // with a sentence is the whole of what a non-sighted student can get from a
  // colour grid, and it's strictly more than silence.
  const code = src("components/StudyHeatmap.tsx");
  assert.match(code, /role="img"/);
  assert.match(code, /aria-label=\{t\("common\.heatmapLabel"/);
});
