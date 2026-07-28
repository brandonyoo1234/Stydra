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
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES, bcp47, speechLang, type Locale } from "../lib/i18n/config";
import { formatDate, formatMonthShort, formatNumber } from "../lib/i18n/format";
import { loadDictionary, translate } from "../lib/i18n";
import { MAX_UPLOAD_BYTES, formatMb, overUploadLimit } from "../lib/upload-limits";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** The same code with its comments taken out. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/** Every screen in the app, so a new one can't quietly opt out of these rules. */
function screenSources(): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of ["app", "components"]) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".tsx")) out.push([`${dir}/${rel}`, src(`${dir}/${rel}`)]);
    }
  }
  return out;
}

/**
 * The argument list of every `t(...)` call in `code`, parentheses balanced.
 *
 * A regex can't do this: the calls that matter span four lines and carry object
 * literals. Quotes are skipped rather than parsed — enough to keep a `)` inside
 * a string from closing the call, which is the only way our own source could
 * fool it, and a misparse here fails loudly rather than passing quietly.
 */
function tCallArgs(code: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < code.length - 1; i++) {
    if (code[i] !== "t" || code[i + 1] !== "(") continue;
    if (i > 0 && /[A-Za-z0-9_$.]/.test(code[i - 1])) continue; // `format(`, `.split(`
    let depth = 0;
    let quote = "";
    for (let j = i + 1; j < code.length; j++) {
      const c = code[j];
      if (quote) {
        if (c === "\\") j++;
        else if (c === quote) quote = "";
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "(") depth++;
      else if (c === ")" && --depth === 0) {
        out.push(code.slice(i + 2, j));
        break;
      }
    }
  }
  return out;
}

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

// ── Numbers inside sentences ───────────────────────────────────────────────
//
// The half of this the first pass missed. `translate(locale, key, vars)` filled
// its `{name}` holes with `String(vars[name])` — the browser's answer, which is
// English digits and English grouping in all nine languages. Forty-six `{count}`
// keys go through it, plus every xp, streak, achievement goal and character
// count in the app. Ten call sites had wrapped their value in `formatNumber`
// and forty-odd hadn't, which is the ratio a rule gets when nothing enforces
// it. The locale was already an argument; it just never reached the one line
// that turns a value into text.

test("a count inside a sentence is grouped the way the reader groups it", () => {
  assert.match(translate("en", "upload.charCount", { count: 48210 }), /48,210/);
  assert.match(translate("de", "upload.charCount", { count: 48210 }), /48\.210/);
  // U+202F, the narrow no-break space French groups with.
  assert.match(translate("fr", "upload.charCount", { count: 48210 }), /48[\s  ]210/);
});

test("a variable that is already text is passed through untouched", () => {
  // Names, titles and plans go through the same hole. Anything that reformats
  // them is a bug of its own — a pack called "1000 Words" must not come back
  // as "1,000 Words".
  const out = translate("de", "growth.pending.body", { title: "1000 Words", count: 1000 });
  assert.match(out, /1000 Words/);
  assert.match(out, /1\.000/);
});

test("a hole with no variable for it is left as it was written", () => {
  // Better a visible `{count}` than a silent gap: one is a missing argument,
  // the other looks like the sentence was always that way.
  assert.match(translate("en", "upload.charCount", { unrelated: 1 }), /\{count\}/);
  // And a sentence asked for with no variables at all is still the sentence —
  // in its plural, the form that is right for every number but one.
  assert.equal(translate("en", "upload.charCount"), "{count} characters");
});

test("a number that isn't one leaves a gap rather than the word NaN", () => {
  // xp arrives from arithmetic on a nullable column. "NaN characters" is worse
  // than a space, and it reaches the student either way.
  assert.doesNotMatch(translate("en", "upload.charCount", { count: Number.NaN }), /NaN/);
});

test("a real German sentence gets German numbers, not just a German-looking one", async () => {
  // The rest of these read English wording with German grouping, because only
  // English is bundled eagerly and nothing in a test process ever loads the
  // other eight. That is the fallback path, and passing on it alone would say
  // nothing about the path a German student is actually on.
  //
  // (`translate` uses the locale it was handed rather than the dictionary's,
  // deliberately: the reader is still the person the sentence is printed for
  // even on the fallback, so the numbers in it are still theirs. Key parity is
  // enforced by tests/i18n.test.ts, so that only ever applies mid-load.)
  await loadDictionary("de");
  const real = translate("de", "upload.charCount", { count: 48210 });
  assert.doesNotMatch(real, /characters/, "German never loaded — this proves nothing");
  assert.match(real, /48\.210/);
});

test("no screen formats a number before handing it to a translation", () => {
  // Now that the resolver does it, a `formatNumber` inside a `t()` call is a
  // call site carrying a rule that moved. Leaving them would say the rule is
  // still the caller's, which is exactly how forty of them came to be missing.
  for (const [rel, code] of screenSources()) {
    for (const args of tCallArgs(withoutComments(code))) {
      assert.ok(
        !args.includes("formatNumber("),
        `${rel} formats a number before passing it to t(): ${args.slice(0, 90)}`,
      );
    }
  }
});

test("the numbers a student accumulates are printed in their language", () => {
  // These never went through `t()` at all — bare `{xp}` and `{stat.value}` in
  // JSX, which no amount of work in the resolver can reach. Written as the
  // shapes that must be *gone*, because "somewhere in this file there is a
  // formatNumber" is satisfied by whichever call site is still correct.
  const raw: [string, RegExp[]][] = [
    ["app/knowledge/page.tsx", [/\{stat\.value\}/, /\{xp\} \//, /\?\? xp\} XP/]],
    ["app/profile/page.tsx", [/<span>\{xp\} XP<\/span>/, /value: totalCards,/, /value: packs,/, /\$\{streak\}/]],
    ["app/dashboard/page.tsx", [/\{streak\} <span/, /value: totalCards \}/, /value: masteredCount \}/, /\{sharedPacks\.length\}\n/]],
    ["app/signed-in-home.tsx", [/^\s*\{streak\}$/m]],
  ];
  for (const [rel, patterns] of raw) {
    const code = withoutComments(src(rel));
    for (const p of patterns) {
      assert.doesNotMatch(code, p, `${rel} prints a raw number: ${p}`);
    }
    assert.match(code, /formatNumber\(locale, /, `${rel} formats nothing at all`);
  }
});

test("the upload progress line is translated like the rest of the panel", () => {
  // It read "12 steps · 40 concepts · 60 cards so far", in English, in the
  // middle of a panel that is otherwise fully translated — and it is on screen
  // for the entire wait a student came to the app for.
  const code = withoutComments(src("app/upload/page.tsx"));
  assert.doesNotMatch(code, /cards so far/, "the streaming counts are still hardcoded English");
  assert.match(code, /t\("upload\.streamCounts"/, "nothing translates the streaming counts");
});

// ── Sizes ──────────────────────────────────────────────────────────────────

test("a file size uses the decimal mark the reader writes", () => {
  // `toFixed` writes a full stop in every language. Most of Europe reads one
  // as a thousands separator.
  assert.equal(formatMb("en", 4_500_000), "4.3 MB");
  assert.equal(formatMb("de", 4_500_000), "4,3 MB");
  assert.equal(formatMb("fr", 4_500_000), "4,3 MB");
});

test("a size always keeps its one decimal, even on a round number", () => {
  // Intl drops trailing zeros unless told not to, and "4 MB" next to "4.5 MB"
  // in a list of files reads as two different kinds of measurement.
  assert.equal(formatMb("en", 4 * 1024 * 1024), "4.0 MB");
});

test("the size a student is shown never prints equal to the cap they are shown", () => {
  // One byte over: rounding both to nearest produced "that file is 4.3 MB and
  // the limit is 4.3 MB", the app refusing something it had just allowed.
  const over = MAX_UPLOAD_BYTES + 1;
  assert.notEqual(formatMb("en", over, "up"), formatMb("en", MAX_UPLOAD_BYTES, "down"));
  assert.equal(formatMb("en", over, "up"), "4.3 MB");
  assert.equal(formatMb("en", MAX_UPLOAD_BYTES, "down"), "4.2 MB");

  // Through the function the screens actually call, because which way each of
  // the two numbers rounds is the whole point and only this reads them together.
  const files = (...sizes: number[]) => sizes.map((size) => ({ size }) as File);
  assert.equal(overUploadLimit(files(MAX_UPLOAD_BYTES), "en"), null);
  assert.equal(overUploadLimit(files(1_000_000, 1_000_000), "en"), null);
  assert.deepEqual(overUploadLimit(files(over), "en"), { size: "4.3 MB", limit: "4.2 MB" });
  assert.deepEqual(overUploadLimit(files(3_000_000, 3_000_000), "en"), {
    size: "5.8 MB",
    limit: "4.2 MB",
  });
  assert.deepEqual(overUploadLimit(files(over), "de"), { size: "4,3 MB", limit: "4,2 MB" });
});

test("a size is measured against the same locale the sentence around it uses", () => {
  const code = withoutComments(src("app/upload/page.tsx"));
  assert.doesNotMatch(code, /\.toFixed\(/, "a size is still formatted with toFixed");
  assert.match(code, /overUploadLimit\(chosen, locale\)/, "the too-big message ignores the locale");
});

test("asking for decimals doesn't change what the next caller gets", () => {
  // The formatters are cached, and options are half of what makes one. A key
  // that ignored them would hand every later call whatever the first one asked
  // for — one file size would silently re-format every count on the page.
  assert.equal(formatNumber("en", 4.25, { minimumFractionDigits: 2 }), "4.25");
  assert.equal(formatNumber("en", 1234), "1,234");
  assert.equal(formatNumber("en", 1234.5678, { maximumFractionDigits: 1 }), "1,234.6");
  assert.equal(formatNumber("en", 1234.5678), "1,234.568");
});
