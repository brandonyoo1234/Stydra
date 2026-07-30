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
const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat | Intl.PluralRules>();

function get<T extends Intl.DateTimeFormat | Intl.NumberFormat | Intl.PluralRules>(key: string, build: () => T): T {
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
 * Missing locale *data* is a separate thing and needs no handling: Intl doesn't
 * throw for it, it resolves to the runtime's default and formats in English.
 * That is not hypothetical — `supportedLocalesOf(["si"])` comes back empty on
 * some Chromium builds, so a Sinhala reader there gets English dates however
 * this is written. Worth knowing rather than assuming, because it means the
 * absence of Sinhala month names on a page is a browser without the data, not
 * a bug here. Every other locale we ship is in every ICU build we've checked.
 */
function safely<T>(run: () => T, fallback: () => T): T {
  try {
    return run();
  } catch {
    return fallback();
  }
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
  date: Date | string | number,
  opts: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" },
): string {
  const d = date instanceof Date ? date : new Date(date);
  // An unparseable date formats as "Invalid Date" and would ship that string to
  // the screen. Callers pass rows from the database; a null created_at is a
  // realistic thing to get back.
  if (Number.isNaN(d.getTime())) return "";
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
  return safely(
    () => get(`p:${locale}`, () => new Intl.PluralRules(bcp47(locale))).select(count),
    () => (count === 1 ? "one" : "other"),
  );
}

/** The short month name alone — the column headings on the study heatmap. */
export function formatMonthShort(locale: Locale, date: Date): string {
  return formatDate(locale, date, { month: "short" });
}
