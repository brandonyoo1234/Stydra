// Dates and numbers, printed in the language the student picked.
//
// The bug this exists to end: every `toLocaleDateString()` and
// `toLocaleString()` in the app was called with no locale, which means the
// browser's. That is the language of the phone, not of the person holding it —
// the same mistake `?lang=` was added to fix. A student who picked German read
// German headings above "Monday, July 27", and the one place that did pass a
// locale hand-rolled `locale === "si" ? "si-LK" : "en-US"`: nine languages
// supported, two of them handled.
//
// Everything here takes the app's Locale, never a raw tag, so a call site can't
// reintroduce that by passing the wrong thing.
import { bcp47, DEFAULT_LOCALE, type Locale } from "./config";

// Intl formatters are expensive to construct and immutable once built, so they
// are worth keeping. The heatmap alone asks for one per month label on every
// render; the study screen prints numbers inside a list.
type Formatter =
  | Intl.DateTimeFormat
  | Intl.NumberFormat
  | Intl.PluralRules
  | Intl.ListFormat
  | Intl.Segmenter;

const cache = new Map<string, Formatter>();

function get<T extends Formatter>(key: string, build: () => T): T {
  const hit = cache.get(key);
  if (hit) return hit as T;
  const made = build();
  cache.set(key, made);
  return made;
}

/**
 * Run a formatter, falling back to English if the runtime can't do this locale.
 *
 * Intl throws RangeError only on a malformed tag, and every tag here is a
 * constant — but a formatted date is decoration on a page full of real content,
 * and a decoration must not be able to blank the screen it sits on.
 *
 * Missing locale *data* is a separate thing, and `safely` cannot see it: Intl
 * doesn't throw for it, it resolves to the runtime's default and formats in
 * English. For nine of the ten locales that never happens — they are in every
 * ICU build we've checked. Sinhala is the one that isn't, and it is handled
 * below (`hasLocaleData`, `siDate`, `siList`) rather than here.
 */
function safely<T>(run: () => T, fallback: () => T): T {
  try {
    return run();
  } catch {
    return fallback();
  }
}

// Sinhala, where the browser has no Sinhala.
//
// Desktop Chrome ships a trimmed ICU with no `si` in it (measured on Chrome 154
// for macOS: `Intl.DateTimeFormat.supportedLocalesOf(["si-LK"])` is empty, and
// so is `Intl.ListFormat`'s). Nothing throws. `new Intl.DateTimeFormat("si-LK")`
// quietly resolves to en-US, so a student reading the app in Sinhala was told to
// come back on "Wed, Oct 7" in the middle of a Sinhala sentence, and that a file
// has to be "JPG, PNG, or WebP". Hindi, Korean, Japanese, Chinese and the
// European five all format natively in that same browser; this is one locale's
// gap, and the reason there is one table here and not ten.
//
// So when — and only when — the runtime says it has no Sinhala data, dates and
// lists are composed from the tables below. They are copied from what Node 24
// (ICU 78) prints for `si-LK`, and tests/si-intl-fallback.test.ts holds every
// shape against that runtime's own Intl byte for byte, so a table that drifts
// from the data fails there. A runtime that has the data never reaches them:
// its Intl is the authority, including where its CLDR is older and names the
// months differently.
//
// The shapes covered are the ones the app asks for, read off the call sites:
//
//   { weekday: "short", month: "short", day: "numeric" }   lib/next-review.ts — the day to come back
//   { weekday: "long", month: "long", day: "numeric" }     app/signed-in-home.tsx — today
//   { year: "numeric", month: "long", day: "numeric" }     components/StudyHeatmap.tsx — a day's label
//   { year: "numeric", month: "short", day: "numeric" }    the default — /dashboard and /knowledge pack dates
//   { month: "short" }                                     formatMonthShort — the heatmap's columns
//   formatList(…, "disjunction")                           lib/image-mime.ts — "JPG, PNG, හෝ WebP"
//   formatList(…, "conjunction")                           app/upload/page.tsx — the files left out
//
// plus what falls out of the same rule for free: a short or long month with an
// optional numeric day and numeric year, a short or long weekday when the day
// is there, and an optional `timeZone`. Anything else — a numeric month, a time, a
// `dateStyle` — is not guessed at and stays with the runtime's Intl, exactly as
// before.

const localeData = new Map<string, boolean>();

/**
 * Whether this runtime can really format `locale`, for dates or for lists.
 *
 * Asked per constructor because ICU data is cut per service — a build can carry
 * a locale's dates and not its lists. Remembered because the answer cannot
 * change while the page is open and the heatmap asks once per day cell. A
 * runtime with no `Intl.ListFormat` at all lands in the catch and answers "no",
 * which is the truth.
 */
function hasLocaleData(kind: "date" | "list", locale: Locale): boolean {
  const key = `${kind}:${locale}`;
  const known = localeData.get(key);
  if (known !== undefined) return known;
  const has = safely(
    () => (kind === "date" ? Intl.DateTimeFormat : Intl.ListFormat).supportedLocalesOf([bcp47(locale)]).length > 0,
    () => false,
  );
  localeData.set(key, has);
  return has;
}

/**
 * Forget what `hasLocaleData` learned. For tests, which swap the runtime's
 * answer underneath it; nothing in the app has a reason to call this.
 */
export function forgetLocaleData(): void {
  localeData.clear();
}

// Sinhala's two words, for a runtime with no Sinhala. Desktop Chrome's ICU has
// no `si` (see hasLocaleData above), and
// `Intl.RelativeTimeFormat("si-LK")` there resolves quietly to English, which
// would print "tomorrow" inside a Sinhala sentence. Copied from what Node 24
// (ICU 78) prints for si-LK with `numeric: "auto"`; tests/next-review.test.ts
// holds them against that runtime's own Intl.
const SI_RELATIVE_DAY = ["අද", "හෙට"] as const;

const dayWords = new Map<Locale, Intl.RelativeTimeFormat | null>();

/**
 * "today" (0) or "tomorrow" (1) in the reader's language, or "" when this
 * runtime cannot say it in that language — the caller then prints the date,
 * never an English word in another language's sentence.
 */
export function formatRelativeDay(locale: Locale, offset: 0 | 1): string {
  let rtf = dayWords.get(locale);
  if (rtf === undefined) {
    try {
      const tag = bcp47(locale);
      rtf = Intl.RelativeTimeFormat.supportedLocalesOf([tag]).length > 0
        ? new Intl.RelativeTimeFormat(tag, { numeric: "auto" })
        : null;
    } catch {
      rtf = null;
    }
    dayWords.set(locale, rtf);
  }
  if (rtf) {
    try {
      return rtf.format(offset, "day");
    } catch {
      return "";
    }
  }
  return locale === "si" ? SI_RELATIVE_DAY[offset] : "";
}

/**
 * Forget which runtimes could name the day. For tests, which swap Intl's
 * answer underneath it; nothing in the app has a reason to call this.
 */
export function forgetDayWords(): void {
  dayWords.clear();
}

// Sunday first, the order `Date#getDay` counts in. Thursday carries a
// zero-width joiner inside its first letter, written as the escape so an editor
// cannot quietly drop it — it is part of the spelling.
const SI_WEEKDAY_LONG = ["ඉරිදා", "සඳුදා", "අඟහරුවාදා", "බදාදා", "බ්\u200dරහස්පතින්දා", "සිකුරාදා", "සෙනසුරාදා"] as const;
const SI_WEEKDAY_SHORT = ["ඉරිදා", "සඳුදා", "අඟහ", "බදාදා", "බ්\u200dරහස්", "සිකු", "සෙන"] as const;
// January first. ICU 78 abbreviates none of them, so short and long are one
// list; they are kept as two names so a later CLDR that splits them is a
// one-line change.
const SI_MONTH_LONG = ["දුරුතු", "නවම්", "මැදින්", "බක්", "වෙසක්", "පොසොන්", "ඇසළ", "නිකිණි", "බිනර", "වප්", "ඉල්", "උඳුවප්"] as const;
const SI_MONTH_SHORT = SI_MONTH_LONG;

const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * The calendar fields of `d`, in the browser's zone or the one asked for.
 *
 * A named zone still needs Intl — there is no other way to ask what day it is
 * in Colombo — but it needs only arithmetic from it, so it is asked in English,
 * which every runtime has. An unknown zone throws here exactly as it would
 * have thrown in the Sinhala formatter, and the caller treats that as "not
 * mine".
 */
function calendarFields(d: Date, timeZone: string | undefined): { y: number; m: number; day: number; wd: number } | null {
  if (timeZone === undefined) {
    return { y: d.getFullYear(), m: d.getMonth(), day: d.getDate(), wd: d.getDay() };
  }
  const parts = get(
    `z:${timeZone}`,
    () => new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", weekday: "short" }),
  ).formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const y = Number(part("year"));
  const m = Number(part("month")) - 1;
  const day = Number(part("day"));
  const wd = EN_WEEKDAYS.indexOf(part("weekday"));
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(day) || wd < 0) return null;
  return { y, m, day, wd };
}

/**
 * A date in Sinhala without Sinhala locale data, or null for a shape this
 * doesn't know how to write.
 *
 * CLDR's order for `si` is year, month, day, then the weekday — after a comma
 * when the year is there, after a space when it isn't. Digits are Latin, as
 * they are in the real data.
 */
function siDate(d: Date, opts: Intl.DateTimeFormatOptions): string | null {
  const o = opts as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (o[k] === undefined) continue;
    if (k !== "weekday" && k !== "month" && k !== "day" && k !== "year" && k !== "timeZone") return null;
  }
  const { weekday, month, day, year, timeZone } = opts;
  if (month !== "short" && month !== "long") return null;
  if (day !== undefined && day !== "numeric") return null;
  if (year !== undefined && year !== "numeric") return null;
  if (weekday !== undefined && weekday !== "short" && weekday !== "long") return null;
  // A weekday beside a month with no day between them is a shape CLDR has no
  // pattern for and ICU improvises ("සඳුදා (මාසය: දුරුතු)"). Nothing asks for it.
  if (weekday && !day) return null;
  if (timeZone !== undefined && typeof timeZone !== "string") return null;
  // Years before 1 are written with an era, which is not a thing to improvise.
  if (d.getUTCFullYear() < 2) return null;
  const f = calendarFields(d, timeZone);
  if (!f || f.y < 1 || f.m < 0 || f.m > 11) return null;

  let out: string = (month === "long" ? SI_MONTH_LONG : SI_MONTH_SHORT)[f.m];
  if (year) out = `${f.y} ${out}`;
  if (day) out = `${out} ${f.day}`;
  if (weekday) {
    const name = (weekday === "long" ? SI_WEEKDAY_LONG : SI_WEEKDAY_SHORT)[f.wd];
    out = year ? `${out}, ${name}` : `${out} ${name}`;
  }
  return out;
}

/**
 * A list in Sinhala without Sinhala locale data: "a හෝ b", "a, b, හෝ c".
 *
 * CLDR keeps the comma before the last word for three or more and drops it for
 * two, and uses one word — සහ — for both "and" lists and lists of units.
 */
function siList(items: readonly string[], type: Intl.ListFormatType): string {
  const word = type === "disjunction" ? "හෝ" : "සහ";
  const list = Array.from(items, String);
  if (list.length <= 1) return list[0] ?? "";
  if (list.length === 2) return `${list[0]} ${word} ${list[1]}`;
  return `${list.slice(0, -1).join(", ")}, ${word} ${list[list.length - 1]}`;
}

/**
 * A number with the reader's own grouping: 1,000 · 1.000 · 1 000 · 1,000 (hi).
 *
 * `options` is for the few numbers that aren't counts. A file size needs its
 * decimals pinned, and "4.20 MB" shown to a German reader is this same bug one
 * separator over — they write it "4,20".
 */
export function formatNumber(
  locale: Locale,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return "";
  // A small whole count is written the same way in every language we ship, so
  // it is answered without asking Intl. That is not a shortcut around the
  // formatter, it is a shortcut around *building* one: the first Intl object a
  // page constructs pays for the runtime's locale data, and on the landing page
  // that was `new Intl.NumberFormat("en-US")` for the "25 cards" in the pricing
  // note (Pro's count, `PLAN_CARDS.pro`) — 90–94 ms of a 4×-throttled phone's
  // main thread, inside the render that hydrates the page, to print two digits.
  //
  // Exact, not approximate: below a thousand there is no grouping separator to
  // place, and all ten locales default to Latin digits (Hindi and Sinhala
  // included — CLDR's default numbering system for both is `latn`, the native
  // one is only used when asked for). tests/i18n-first-render.test.ts holds
  // every locale's Intl output for 0–999 against this, so a locale added with
  // its own digits fails there rather than printing the wrong ones. Negative
  // zero is left to Intl, which prints its sign.
  if (!options && Number.isInteger(value) && value >= 0 && value < 1000 && !Object.is(value, -0)) {
    return String(value);
  }
  // Options are half the identity of a formatter, so they belong in the key.
  // One entry per locale would hand every later caller whatever decimals the
  // first one happened to ask for.
  const key = `n:${locale}:${options ? JSON.stringify(options) : ""}`;
  return safely(
    () => get(key, () => new Intl.NumberFormat(bcp47(locale), options)).format(value),
    () => String(value),
  );
}

/**
 * A date, in the reader's language and their region's field order.
 *
 * `opts` is passed straight through to Intl, so callers name the fields they
 * want rather than a format — which is the only way this works across nine
 * languages, three of which don't put the month before the day and two of which
 * don't use a Latin-script month name at all.
 */
export function formatDate(
  locale: Locale,
  date: unknown,
  opts: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" },
): string {
  // `unknown`, not `Date | string | number`, because database rows arrive at
  // runtime and not through this signature: a nullable `created_at` is null on
  // the wire however confidently a generated row type calls it a string. So the
  // three shapes that can *state* a date are checked for rather than assumed,
  // and everything else is absence.
  //
  // That distinction is the whole point. `new Date(x)` does not fail on the
  // values that mean "nobody wrote one" — it invents dates from them.
  // `new Date(null)` and `new Date(false)` are both the Unix epoch, `[0]`
  // parses as the year 2000, and anything with a numeric `valueOf` becomes
  // whatever number it hands over. Coercing first is therefore how a pack whose
  // creation date nobody could read ends up telling the student on /knowledge
  // that they made it on January 1, 1970. A bigint or a symbol doesn't even get
  // that far: `new Date` throws on those, and a date is decoration on a page
  // full of real content.
  const d =
    date instanceof Date ? date
    : typeof date === "string" || typeof date === "number" ? new Date(date)
    : null;
  // Two ways to have no date to print, and they stay separate deliberately.
  // `null` is a value that could not state one at all. A non-finite time is a
  // Date object that exists and means nothing — an unparseable string, NaN, an
  // out-of-range number — which formats as the literal "Invalid Date" and would
  // ship that string to the screen.
  //
  // Note what is *not* here: `0` is a real instant, and a caller that genuinely
  // holds the epoch is entitled to print it. Absence coerced into the epoch was
  // the lie; the epoch itself never was.
  if (d === null || !Number.isFinite(d.getTime())) return "";
  // Sinhala on a runtime with no Sinhala data: written from the tables above
  // rather than handed to an Intl that would answer in English. `null` is a
  // shape the tables don't cover, which stays the runtime's to print.
  if (locale === "si" && !hasLocaleData("date", locale)) {
    const own = safely(() => siDate(d, opts), () => null);
    if (own !== null) return own;
  }
  const key = `d:${locale}:${JSON.stringify(opts)}`;
  return safely(
    () => get(key, () => new Intl.DateTimeFormat(bcp47(locale), opts)).format(d),
    () => d.toLocaleDateString(bcp47(DEFAULT_LOCALE), opts),
  );
}

/**
 * Which grammatical form of a sentence `count` needs — "one", "other", and in
 * some languages "few" or "many".
 *
 * The app had no answer to this at all: every counted string was written in its
 * plural, so a student with one card due read "1 cards due" and a student the
 * day before an exam read "Exam in 1 days". The single place anyone noticed
 * chose a singular with `size === 1 ? tOne : tOther` at the call site, which is
 * the right answer for English and wrong for most of the locales we ship — it
 * is not a question call sites can answer, because the number of forms isn't
 * the same from one language to the next.
 *
 * Intl knows the rules, and they differ from locale to locale: some select
 * "one" and "other", some select only "other", some add "many", and French
 * counts 0 as "one". Nothing here needs to know which is which — no count of
 * locales is written down here, because that is the part that goes stale.
 */
export function pluralCategory(locale: Locale, count: number): Intl.LDMLPluralRule {
  // A NaN count would come back "other", which is a sentence rather than a
  // crash — but it would also be a sentence about nothing, and every caller
  // reaches here from a `.length`.
  if (!Number.isFinite(count)) return "other";
  // English, for a whole count, has two forms and one rule: "one" at 1 and -1,
  // "other" everywhere else. Answered here for the same reason as the small
  // numbers in `formatNumber` above — every first render is English, because
  // the provider hydrates in DEFAULT_LOCALE and only then loads the reader's
  // dictionary, so a counted sentence on any page was where that page built its
  // first Intl object. Whole counts only: Intl rounds a fraction to three
  // places before choosing, so 1.0001 is "one" to it, and that stays its call.
  // `"en"` by name rather than DEFAULT_LOCALE: the rule is English's, and would
  // not follow the default anywhere else.
  if (locale === "en" && Number.isInteger(count)) {
    return Math.abs(count) === 1 ? "one" : "other";
  }
  return safely(
    () => get(`p:${locale}`, () => new Intl.PluralRules(bcp47(locale))).select(count),
    () => (count === 1 ? "one" : "other"),
  );
}

/**
 * "JPG, PNG, GIF, or WebP" — the app's word for "or", not English's, and the
 * app's separator, which in Chinese and Japanese is not a comma at all.
 *
 * This one arrived from outside the file, which is the reason it now lives in
 * it: lib/image-mime.ts built the same sentence with `new Intl.ListFormat` on a
 * `locale: string` parameter, so all three of the things above were skipped.
 *
 * The tag is the smallest of the three and the least visible: every locale we
 * ship produces the same list from `pt` as from `pt-BR`, so nothing on screen
 * was wrong — but "same answer today" is what a second door always looks like
 * before it doesn't. The cache is a real cost: a new formatter per render, on
 * the two screens whose whole job is a file the student is waiting on.
 *
 * The third is a crash. `Intl` throws RangeError for a tag it can't parse, and
 * `""` and `"e"` both qualify — a `string` parameter is exactly the type that
 * can hold one. /upload calls this while it is already telling a student their
 * file was rejected, so the throw would replace a sentence about a bad file
 * with a blank screen, on the path a student only reaches when something has
 * already gone wrong. `bcp47` closes that by construction and `safely` catches
 * what a future caller finds anyway.
 */
export function formatList(
  locale: Locale,
  items: readonly string[],
  type: Intl.ListFormatType = "disjunction",
): string {
  // The same gap as `formatDate`'s, one constructor over: without Sinhala data
  // the list comes back "JPG, PNG, or WebP" in the middle of a Sinhala sentence.
  if (locale === "si" && !hasLocaleData("list", locale)) return siList(items, type);
  return safely(
    () => get(`l:${locale}:${type}`, () => new Intl.ListFormat(bcp47(locale), { type })).format(items),
    // A comma list reads in every language we ship. It loses the conjunction,
    // which is a worse sentence and still a sentence.
    () => items.join(", "),
  );
}

/**
 * The characters a reader sees, which is not the same list as the code units a
 * string is stored as.
 *
 * `"කො"` is two code units and one letter; `"📚"` is two code units and one
 * picture; `"👩‍🔬"` is five and one. Every place in the app that cuts a string
 * to fit somewhere is deciding where a reader's characters end, and `slice` is
 * an answer to a different question — it will happily hand back the first half
 * of an emoji or a Sinhala vowel sign with nothing to sit on. See
 * lib/display-width.ts for what is measured with these.
 *
 * Here because this is the file that speaks Intl: one cache, one fallback, one
 * place to be wrong. The locale is deliberately not a parameter — grapheme
 * boundaries are a property of the text, not of the reader, and asking per
 * locale would mean ten segmenters answering the same question.
 *
 * The fallback walks code points, which is half the guarantee: it cannot split
 * a surrogate pair even though it can split a cluster. `Intl.Segmenter` has
 * been in every runtime this app builds for since Node 16, so it is not
 * expected to run — but half beats what `slice` gives, which is neither.
 */
export function graphemes(text: string): readonly string[] {
  return safely(
    () => {
      const seg = get("g", () => new Intl.Segmenter(undefined, { granularity: "grapheme" }));
      return Array.from(seg.segment(text), (s) => s.segment);
    },
    () => Array.from(text),
  );
}

const HAN = /\p{Script=Han}/u;
const KANA = /\p{Script=Hiragana}|\p{Script=Katakana}/u;
const HANGUL = /\p{Script=Hangul}/u;

/**
 * How much material a string holds, in units where one unit is about one
 * English character — the measure for "is there enough here to study from".
 *
 * `String.length` answers that question only in alphabetic script. The same
 * study pack in lib/demo-packs — one title, seven steps, ten concepts, sixteen
 * cards, written out in all ten locales — measures 5,065 code units in English
 * and 1,664 in Chinese, 2,301 in Japanese, 2,522 in Korean, while Hindi and
 * Sinhala sit at 4,981 and 4,983 and French runs long at 6,070. A threshold
 * written in code units therefore asks a Chinese student for about three times
 * the material it asks an English one for, and answers the shortfall with a
 * sentence stating the page was unreadable.
 *
 * The weights are fitted against that corpus, in tenths so the arithmetic is
 * integer until the end — the same reason lib/i18n/content-language.ts keeps
 * its per-script table in tenths. Han 3.8, Hangul 2.5, Kana 1.8; the pack then
 * lands at 0.98x-1.20x of English in every locale the app ships.
 *
 * Graphemes were measured and rejected: they read Hindi at 0.65x and Sinhala at
 * 0.71x, which would tighten the gate on two audiences the app actually has
 * while doing nothing for CJK.
 *
 * Below U+1100 the loop skips the script tests entirely, and that fast path is
 * exact rather than approximate: Hangul Jamo starts at U+1100, so every
 * alphabetic script this app ships in — Latin, Devanagari (U+0900), Sinhala
 * (U+0D80) — lies underneath it. Pure-ASCII input returns its code-point count
 * unchanged, which is what every caller measuring English already assumed.
 *
 * Here rather than in the routes because it is the same kind of fact as
 * `graphemes` above it, and for the same reason: the locale is deliberately not
 * a parameter. How much material a page holds is a property of the page, not of
 * who is reading it — an English student pasting a Chinese source deserves the
 * same verdict as a Chinese one.
 */
export function materialChars(text: string): number {
  return Math.round(materialTenths(text) / 10);
}

/**
 * The same measure before the rounding, which is what arithmetic on it needs.
 *
 * `charsToGo` divides by "what one character has been worth so far", and a
 * single Han character rounds from 3.8 to 4 — a 5% error, upwards, in a
 * denominator. Ten of them then landed a character short of the floor, so the
 * app asked for nine more characters and still said no. Round once, at the end,
 * where a number is being shown to somebody.
 */
function materialTenths(text: string): number {
  let tenths = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    tenths +=
      cp < 0x1100 ? 10 : HAN.test(ch) ? 38 : KANA.test(ch) ? 18 : HANGUL.test(ch) ? 25 : 10;
  }
  return tenths;
}

/**
 * How many more characters of the same kind of text it takes to reach `floor`
 * material units — the number an "add N more" sentence has to quote.
 *
 * `floor - materialChars(text)` is the shortfall, but it is a shortfall in
 * material, and material is not what the reader is about to type. A Chinese
 * student a hundred units short is about twenty-six characters short, and a
 * sentence telling them to add a hundred is a sentence they can act on and
 * still be told no. So the shortfall is divided by what a character of their
 * own writing has been worth so far.
 *
 * In alphabetic script every character is worth one, so this is exactly
 * `floor - text.length` and every English number the app already showed is
 * unchanged. An empty string has no evidence to go on and falls back to one,
 * which is the same answer.
 */
export function charsToGo(text: string, floor: number): number {
  // Nothing to add exactly when the gate would let them through, so the
  // sentence and the button can never disagree about whether they are short.
  if (materialChars(text) >= floor) return 0;
  const tenths = materialTenths(text);
  const chars = Array.from(text).length;
  const perChar = chars > 0 ? tenths / chars : 10;
  return Math.ceil((floor * 10 - tenths) / perChar);
}

/** The short month name alone — the column headings on the study heatmap. */
export function formatMonthShort(locale: Locale, date: Date): string {
  return formatDate(locale, date, { month: "short" });
}

/**
 * The IANA zone this browser is in, or null when it won't say.
 *
 * A zone is not a format, but it comes out of the same object, and the rule
 * that keeps `Intl.` to this one file is deliberately a rule with no
 * exceptions — so the push client asks here rather than reaching for the
 * constructor itself. What it is for: a reminder is worth sending in the
 * evening, and the server has no other way to know when that is for a
 * particular student.
 */
export function browserTimeZone(): string | null {
  return safely(() => new Intl.DateTimeFormat().resolvedOptions().timeZone || null, () => null);
}

/**
 * Whether a string names a time zone this runtime knows.
 *
 * There is no list to check against — `Intl` throws a RangeError for a zone it
 * doesn't have, and that throw is the answer. The caller is a route storing
 * whatever a browser sent it, so the question is asked about a string from
 * outside, and "no" has to be an answer rather than a crash.
 */
export function isTimeZone(tz: string): boolean {
  return safely(() => {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  }, () => false);
}
