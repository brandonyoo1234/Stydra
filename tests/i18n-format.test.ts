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
import { formatDate, formatList, formatMonthShort, formatNumber } from "../lib/i18n/format";
import { loadDictionary, translate } from "../lib/i18n";
import { MAX_UPLOAD_BYTES, formatMb, overUploadLimit } from "../lib/upload-limits";
import { imageFormats } from "../lib/image-mime";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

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

test("only a readable date can state a date", () => {
  // These are the runtime shapes outside the formatter's boundary: absence,
  // unsupported values, blank or unparseable text, non-finite timestamps and
  // invalid Date objects. JavaScript turns several of them into plausible real
  // dates — most sharply, `new Date(null)` is January 1, 1970 — so the property
  // is checked over the whole boundary rather than one spelling of null.
  const unreadable: unknown[] = [
    null,
    undefined,
    false,
    true,
    [],
    [0],
    {},
    { valueOf: () => 0 },
    "",
    "   ",
    "not a date",
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    new Date(Number.NaN),
    // `new Date` throws on these two rather than inventing a date, and a date
    // is decoration on a page of real content — it must not be able to take
    // the page down with it.
    BigInt(10),
    Symbol("created_at"),
  ];
  for (const value of unreadable) {
    assert.equal(formatDate("en", value), "", `${String(value)} stated a date`);
  }

  // Said again on its own, because this is the whole defect and the loop above
  // would report it as one of sixteen: a pack row whose created_at nobody could
  // read said, on /knowledge, that the student made it on January 1, 1970.
  assert.equal(formatDate("en", null), "");
  assert.doesNotMatch(formatDate("de", null, { year: "numeric" }), /1970/);

  // Nor "Invalid Date", which is what reaches the screen if the formatter is
  // handed a Date that exists and means nothing. Both fallback paths in
  // `safely` have to agree about that, so the locale without ICU data for it is
  // worth asking as well as the one with.
  for (const locale of ["en", "si"] as const) {
    assert.equal(formatDate(locale, "not a date"), "");
    assert.equal(formatDate(locale, new Date(Number.NaN), { month: "long" }), "");
  }

  // Zero supplied as a number really is the epoch. The defect is the missing
  // database value JavaScript silently raises to zero, not that date itself —
  // a caller holding the actual instant is still entitled to print it.
  // Pinned to UTC, since the instant itself is 1969 for a reader west of it and
  // this assertion is about the value crossing the boundary, not about a zone.
  const epoch = { timeZone: "UTC", year: "numeric" } as const;
  assert.match(formatDate("en", 0, epoch), /1970/);
  assert.match(formatDate("en", new Date(0), epoch), /1970/);

  // /knowledge is the screen where the false date was visible. It must hand
  // the raw nullable field to the boundary above: defaulting or constructing a
  // Date first destroys the distinction between "missing" and epoch.
  const knowledge = withoutComments(src("app/knowledge/page.tsx"));
  assert.match(knowledge, /formatDate\(locale, pack\.created_at\)/);
  assert.doesNotMatch(
    knowledge,
    /formatDate\(locale,\s*(?:new Date|Number)\(/,
    "the knowledge map constructs a date before the formatter can see its absence",
  );
  assert.doesNotMatch(
    knowledge,
    /formatDate\(locale,\s*pack\.created_at\s*(?:\?\?|\|\|)/,
    "the knowledge map turns an unreadable created_at into a real date before formatting it",
  );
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

// ── Lists ──────────────────────────────────────────────────────────────────

test("a list is joined with the reader's own word for \"or\"", () => {
  // The separator is half of it and the conjunction is the other half. Two of
  // these don't use a comma at all, and one puts its word before the last item
  // rather than between the last two.
  assert.equal(formatList("en", ["JPG", "PNG", "GIF", "WebP"]), "JPG, PNG, GIF, or WebP");
  assert.equal(formatList("de", ["JPG", "PNG"]), "JPG oder PNG");
  assert.equal(formatList("fr", ["JPG", "PNG"]), "JPG ou PNG");
  assert.match(formatList("zh", ["JPG", "PNG", "GIF"]), /、/);
  assert.match(formatList("ja", ["JPG", "PNG", "GIF"]), /または/);
});

test("a list can also be an \"and\" list, since that is the other half of Intl's job", () => {
  assert.equal(formatList("en", ["a", "b"], "conjunction"), "a and b");
  // Keyed by type as well as locale: one cache entry per locale would hand the
  // next caller whichever conjunction the first one happened to ask for.
  assert.equal(formatList("en", ["a", "b"]), "a or b");
  assert.equal(formatList("en", ["a", "b"], "conjunction"), "a and b");
});

test("a list of one is that one, and a list of none is nothing", () => {
  assert.equal(formatList("en", ["JPG"]), "JPG");
  assert.equal(formatList("en", []), "");
  assert.equal(formatList("ja", ["JPG"]), "JPG");
});

test("every locale can join a list without throwing", () => {
  const seen = new Set<string>();
  for (const l of LOCALES) {
    const out = formatList(l, ["JPG", "PNG", "GIF", "WebP"]);
    for (const label of ["JPG", "PNG", "GIF", "WebP"]) {
      assert.ok(out.includes(label), `${l} dropped ${label}: ${out}`);
    }
    seen.add(out);
  }
  // Ten identical strings would mean the locale is being ignored — which is
  // what a raw `Intl` call with a tag it can't parse silently does.
  assert.ok(seen.size > 1, "every language joined the list the same way");
});

test("a tag Intl can't parse never reaches Intl", () => {
  // Worth pinning because the shape of this failure is not a wrong word. A tag
  // Intl can't parse is a RangeError, and `""` and `"e"` both are one — while
  // the two screens that build this sentence do it in the branch that tells a
  // student their file was rejected. A throw there replaces the explanation
  // with a blank screen, on the one path a student only reaches when something
  // has already gone wrong.
  assert.throws(() => new Intl.ListFormat("", { type: "disjunction" }), RangeError);
  assert.throws(() => new Intl.ListFormat("e", { type: "disjunction" }), RangeError);
  // Neither can get in: a Locale is a key into a table, and a value that isn't
  // one resolves to English before Intl sees it. That is the guarantee — not
  // "we catch it", but "there is nothing to catch".
  assert.equal(formatList("" as Locale, ["JPG", "PNG"]), "JPG or PNG");
  assert.equal(formatList("e" as Locale, ["JPG", "PNG"]), "JPG or PNG");
});

test("a runtime with no Intl.ListFormat prints a comma list, not nothing", () => {
  // The backstop under the guarantee above. Intl.ListFormat is ES2021 and the
  // newest thing this file asks for; a browser old enough to lack it throws a
  // TypeError on the constructor rather than a RangeError on the tag, which no
  // amount of care about tags prevents.
  const real = Intl.ListFormat;
  const slot = Intl as unknown as Record<string, unknown>;
  try {
    slot.ListFormat = () => {
      throw new TypeError("Intl.ListFormat is not a constructor");
    };
    // A locale and type nothing else here asks for, so the cache can't answer
    // with a formatter built before the stub went in.
    assert.equal(formatList("ko", ["JPG", "PNG"], "unit"), "JPG, PNG");
  } finally {
    slot.ListFormat = real;
  }
  // And the stub is gone — a leaked one would quietly make every later test in
  // the process assert against the fallback.
  assert.equal(formatList("ko", ["JPG", "PNG"], "conjunction"), "JPG 및 PNG");
});

test("the format sentence the two upload screens print is this one", () => {
  // The sentence is built rather than written down, so what a student reads is
  // whatever `IMAGE_MIME` says — the point of building it. This asserts the two
  // ends meet: the label list, and the joining.
  assert.equal(imageFormats("en"), "JPG, PNG, GIF, or WebP");
  assert.equal(imageFormats("de"), formatList("de", ["JPG", "PNG", "GIF", "WebP"]));
  assert.notEqual(imageFormats("ja"), imageFormats("en"));
});

// ── Nobody reintroduces the browser's locale ───────────────────────────────

/** The one file allowed to construct an Intl formatter. */
const INTL_HOME = "lib/i18n/format.ts";

/**
 * Reaching for Intl directly. Deliberately matches the type names too — an
 * `Intl.NumberFormatOptions` in a signature is one keystroke from the
 * constructor it belongs to, no call site outside the home has ever needed one,
 * and a rule with no exceptions is a rule nobody has to remember the shape of.
 */
const INTL_USE = /\bIntl\.[A-Za-z]+/;

/** A date or a number printed in whatever language the machine is set to. */
const BROWSER_LOCALE = /\.toLocale(?:Date|Time)?String\(\s*\)|toLocaleString\(\s*["']default["']/;

test("the two locale scans match the shapes they are named for", () => {
  // Both of the tests below are one regex holding a whole rule, and a regex
  // that stops matching fails by finding nothing — which is indistinguishable
  // from a clean tree. So the patterns are pinned against what they are for.
  assert.match("new Intl.ListFormat(locale, { type })", INTL_USE);
  assert.match('Intl.DateTimeFormat.supportedLocalesOf(["si"])', INTL_USE);
  assert.match("const opts: Intl.NumberFormatOptions = {};", INTL_USE);
  // A word that merely contains it is not a use of it.
  assert.doesNotMatch("internationalise(locale)", INTL_USE);
  assert.doesNotMatch("thisIntl.thing", INTL_USE);

  assert.match("d.toLocaleDateString()", BROWSER_LOCALE);
  assert.match("d.toLocaleTimeString()", BROWSER_LOCALE);
  assert.match("n.toLocaleString( )", BROWSER_LOCALE);
  assert.match('n.toLocaleString("default")', BROWSER_LOCALE);
  // An explicit tag is the whole difference, so it has to survive the scan.
  assert.doesNotMatch('n.toLocaleString("en-US")', BROWSER_LOCALE);
  assert.doesNotMatch("d.toLocaleDateString(bcp47(locale), opts)", BROWSER_LOCALE);
});

test("Intl is spoken in one file, and that file still speaks it", () => {
  // Not a style rule. Three things have to be true of every formatter in the
  // app — a region-tagged locale, a cache, and a fallback for a tag that won't
  // parse — and a call site that constructs its own gets none of them by
  // default. The last one to do it was lib/image-mime.ts, which was written
  // long after the rule and passed a raw `string` straight through.
  for (const [rel, code] of sources()) {
    if (rel === INTL_HOME) continue;
    const hit = INTL_USE.exec(withoutComments(code));
    assert.equal(hit, null, `${rel} reaches for ${hit?.[0]} itself — go through ${INTL_HOME}`);
  }
  // The reverse, so that renaming the home doesn't turn the rule above into a
  // sweep that passes because there is nothing left to find.
  const home = src(INTL_HOME);
  for (const kind of ["DateTimeFormat", "NumberFormat", "PluralRules", "ListFormat"]) {
    assert.match(home, new RegExp(`new Intl\\.${kind}\\(`), `${INTL_HOME} no longer builds an Intl.${kind}`);
  }
});

test("nothing in the app formats with the browser's locale", () => {
  // The original bug is one keystroke away at every call site — `toLocaleString()`
  // with no argument compiles, runs, and looks right to whoever wrote it,
  // because their browser is set to the language they were testing in.
  //
  // This used to name five files. Five is the number that were wrong when it
  // was written, and a rule that lists its own violations stops applying to the
  // sixth screen somebody adds.
  for (const [rel, code] of sources()) {
    const hit = BROWSER_LOCALE.exec(withoutComments(code));
    assert.equal(hit, null, `${rel} formats with the browser's locale: ${hit?.[0]}`);
  }
  // An explicit tag is a different thing and is allowed: lib/input-limits.ts
  // writes the English `error` sentence that goes to logs, where the reader is
  // us. The check above has to keep letting that through.
  assert.match(src("lib/input-limits.ts"), /toLocaleString\("en-US"\)/);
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
  // `sources()` and not a walk of `app` + `components`: the rule is about the
  // resolver's side of a `t()` call, and a `t()` call in lib/ has the same
  // resolver on the other end of it.
  for (const [rel, code] of sources()) {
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
    ["app/profile/page.tsx", [/<span>\{xp\} XP<\/span>/, /value: totalCards,/, /value: packs,/, /\$\{streak\}/, /\{l\.min\} XP/]],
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
  assert.deepEqual(overUploadLimit(files(over), "en"), {
    kind: "total",
    size: "4.3 MB",
    limit: "4.2 MB",
  });
  assert.deepEqual(overUploadLimit(files(3_000_000, 3_000_000), "en"), {
    kind: "total",
    size: "5.8 MB",
    limit: "4.2 MB",
  });
  assert.deepEqual(overUploadLimit(files(over), "de"), {
    kind: "total",
    size: "4,3 MB",
    limit: "4,2 MB",
  });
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
