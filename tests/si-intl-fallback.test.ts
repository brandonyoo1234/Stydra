/**
 * Sinhala dates and lists on a runtime that has no Sinhala.
 *
 * Desktop Chrome's ICU carries no `si`: `supportedLocalesOf(["si-LK"])` is
 * empty and `new Intl.DateTimeFormat("si-LK")` silently formats in English, so
 * a student reading the app in Sinhala was told to come back on "Wed, Oct 7".
 * lib/i18n/format.ts now writes those dates and lists from its own tables when
 * the runtime says it has no data.
 *
 * Node has the data, which is what makes this testable twice over: its own
 * Intl is the reference the tables are held against, byte for byte, and the
 * browser is simulated by putting a runtime in front of it that answers the way
 * Chrome does — no `si` in `supportedLocalesOf`, English from the constructor.
 * Nothing here calls the tables directly; every assertion goes through the
 * functions the pages call.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as format from "../lib/i18n/format";
import { formatDate, formatList, formatMonthShort } from "../lib/i18n/format";

const RealDateTimeFormat = Intl.DateTimeFormat;
const RealListFormat = Intl.ListFormat;
// Intl's own typing calls ListFormat read-only; a browser's is just a property, and these tests swap it.
const host = Intl as unknown as { DateTimeFormat: typeof Intl.DateTimeFormat; ListFormat?: typeof Intl.ListFormat };

/** What a runtime with the data prints — the thing the tables must equal. */
const real = (d: Date, opts: Intl.DateTimeFormatOptions) => new RealDateTimeFormat("si-LK", opts).format(d);
const realList = (items: string[], type: Intl.ListFormatType) => new RealListFormat("si-LK", { type }).format(items);

type Mode = "full" | "no-si";
let mode: Mode = "full";
/** Every tag a formatter was built with since the last reset. */
let built: string[] = [];

const isSi = (tag: unknown) => typeof tag === "string" && /^si\b/i.test(tag);
const tagsOf = (l: unknown): unknown[] => (Array.isArray(l) ? l : l === undefined ? [] : [l]);

/**
 * A stand-in for one Intl constructor that records what it is asked for and,
 * in "no-si" mode, behaves like Chrome: Sinhala is not a supported locale, and
 * asking for it anyway gets the default one.
 */
function runtime<T extends typeof Intl.DateTimeFormat | typeof Intl.ListFormat>(Real: T): T {
  const make = (args: unknown[]) => {
    const tags = tagsOf(args[0]);
    built.push(...tags.map(String));
    const locales = mode === "no-si" && tags.some(isSi) ? "en-US" : args[0];
    return Reflect.construct(Real, [locales, ...args.slice(1)]);
  };
  return new Proxy(Real, {
    construct: (_t, args) => make(args),
    apply: (_t, _this, args) => make(args),
    get(target, prop, receiver) {
      if (prop === "supportedLocalesOf") {
        return (l: unknown, o?: unknown) => {
          const kept = (Real.supportedLocalesOf as (l: unknown, o?: unknown) => string[])(l, o);
          return mode === "no-si" ? kept.filter((t) => !isSi(t)) : kept;
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function setRuntime(next: Mode) {
  mode = next;
  built = [];
  // On main there is nothing to forget, and nothing remembered either.
  (format as { forgetLocaleData?: () => void }).forgetLocaleData?.();
}

before(() => {
  // The whole file is meaningless on a small-ICU Node, so say so loudly.
  assert.deepEqual(RealDateTimeFormat.supportedLocalesOf(["si-LK"]), ["si-LK"], "this Node has no Sinhala ICU data to compare against");
  assert.deepEqual(RealListFormat.supportedLocalesOf(["si-LK"]), ["si-LK"]);
  host.DateTimeFormat = runtime(RealDateTimeFormat);
  host.ListFormat = runtime(RealListFormat);
});
after(() => {
  host.DateTimeFormat = RealDateTimeFormat;
  host.ListFormat = RealListFormat;
  setRuntime("full");
});
beforeEach(() => setRuntime("no-si"));

// Noon UTC, so the zone-less cases name the same calendar day wherever the
// suite runs between UTC−11 and UTC+11.
const noon = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12));
// Noon where the suite runs, for a case that names its day and passes no zone:
// noon UTC is already the next day in UTC+12 and beyond.
const localNoon = (y: number, m: number, d: number) => new Date(y, m, d, 12);

const DATES: Date[] = [
  // Every month, on days that also walk the week.
  ...Array.from({ length: 12 }, (_, m) => noon(2026, m, 5 + m)),
  // Seven days running: every weekday, Sunday 1 February 2026 first.
  ...Array.from({ length: 7 }, (_, i) => noon(2026, 1, 1 + i)),
  // A year boundary, a leap day, a three-digit year and a far one.
  noon(2026, 11, 31), noon(2027, 0, 1), noon(2028, 1, 29), noon(999, 5, 15), noon(2100, 11, 31),
];

/** Every shape the tables claim: a month, with or without a year, a day, and — beside a day — a weekday. */
const SHAPES: Intl.DateTimeFormatOptions[] = [];
for (const month of ["short", "long"] as const)
  for (const day of [undefined, "numeric"] as const)
    for (const year of [undefined, "numeric"] as const)
      for (const weekday of [undefined, "short", "long"] as const)
        if (!weekday || day) SHAPES.push({ ...(weekday && { weekday }), ...(year && { year }), month, ...(day && { day }) });

/** The five shapes the app's call sites pass today. */
const CALL_SITES: Intl.DateTimeFormatOptions[] = [
  { weekday: "short", month: "short", day: "numeric" },
  { weekday: "long", month: "long", day: "numeric" },
  { year: "numeric", month: "long", day: "numeric" },
  { year: "numeric", month: "short", day: "numeric" },
  { month: "short" },
];

test("the simulated browser really is one without Sinhala", () => {
  assert.deepEqual(Intl.DateTimeFormat.supportedLocalesOf(["si-LK"]), []);
  assert.deepEqual(Intl.ListFormat.supportedLocalesOf(["si-LK"]), []);
  assert.equal(new Intl.DateTimeFormat("si-LK", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(noon(2026, 9, 7)), "Wed, Oct 7");
  assert.equal(new Intl.ListFormat("si-LK", { type: "disjunction" }).format(["JPG", "PNG", "WebP"]), "JPG, PNG, or WebP");
  assert.deepEqual(Intl.DateTimeFormat.supportedLocalesOf(["hi-IN", "ko-KR"]), ["hi-IN", "ko-KR"]);
});

test("the day to come back is Sinhala where the browser has no Sinhala", () => {
  const d = localNoon(2026, 9, 7);
  assert.equal(formatDate("si", d, { weekday: "short", month: "short", day: "numeric" }), "වප් 7 බදාදා");
  assert.equal(formatDate("si", d, { weekday: "long", month: "long", day: "numeric" }), "වප් 7 බදාදා");
  assert.equal(formatDate("si", d), "2026 වප් 7");
  assert.equal(formatMonthShort("si", d), "වප්");
  assert.equal(formatDate("si", localNoon(2026, 1, 5), { weekday: "long", year: "numeric", month: "long", day: "numeric" }), "2026 නවම් 5, බ්‍රහස්පතින්දා");
});

test("every call-site shape equals a full-ICU runtime's Sinhala, byte for byte", () => {
  let n = 0;
  for (const opts of CALL_SITES) {
    for (const d of DATES) {
      assert.equal(formatDate("si", d, opts), real(d, opts), `${JSON.stringify(opts)} ${d.toISOString()}`);
      n++;
    }
  }
  assert.equal(n, CALL_SITES.length * DATES.length);
  assert.ok(DATES.length >= 14);
  assert.deepEqual(built.filter(isSi), [], "a covered shape asked the runtime for Sinhala");
});

test("every month-led shape equals it too, in the browser's zone and in a named one", () => {
  const zones = [undefined, "UTC", "Asia/Colombo", "America/Los_Angeles", "Pacific/Kiritimati"];
  // Instants where the calendar day depends on the zone, across a year's end.
  const edges = [new Date(Date.UTC(2026, 11, 31, 20)), new Date(Date.UTC(2027, 0, 1, 3)), new Date(Date.UTC(2026, 2, 1, 0, 30))];
  for (const timeZone of zones) {
    for (const shape of SHAPES) {
      const opts = timeZone ? { ...shape, timeZone } : shape;
      for (const d of [...DATES, ...edges]) {
        assert.equal(formatDate("si", d, opts), real(d, opts), `${JSON.stringify(opts)} ${d.toISOString()}`);
      }
    }
  }
  assert.equal(SHAPES.length, 16);
  assert.deepEqual(built.filter(isSi), []);
  // The zone arithmetic is asked in English, which every runtime has.
  assert.ok(built.every((t) => t === "en-US"), built.join(","));
});

test("every weekday and every month name is the runtime's own", () => {
  const weekdays = new Set<string>();
  const months = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const d = noon(2026, 1, 1 + i);
    for (const weekday of ["short", "long"] as const) {
      const got = formatDate("si", d, { weekday, month: "short", day: "numeric" });
      assert.equal(got, real(d, { weekday, month: "short", day: "numeric" }));
      assert.ok(got.endsWith(` ${real(d, { weekday })}`), got);
      weekdays.add(`${weekday}:${got}`);
    }
  }
  for (let m = 0; m < 12; m++) {
    const d = noon(2026, m, 15);
    for (const month of ["short", "long"] as const) {
      assert.equal(formatDate("si", d, { month }), real(d, { month }));
      months.add(`${month}:${formatDate("si", d, { month })}`);
    }
  }
  assert.equal(weekdays.size, 14);
  assert.equal(months.size, 24);
});

test("lists of one, two and three use Sinhala's or and and", () => {
  assert.equal(formatList("si", ["JPG", "PNG", "WebP"]), "JPG, PNG, හෝ WebP");
  assert.equal(formatList("si", ["a.pdf", "b.pdf"], "conjunction"), "a.pdf සහ b.pdf");
  const lists = [[], ["JPG"], ["JPG", "PNG"], ["JPG", "PNG", "WebP"], ["JPG", "PNG", "GIF", "WebP"], ["a, b", "c"]];
  for (const type of ["disjunction", "conjunction", "unit"] as const) {
    for (const items of lists) {
      assert.equal(formatList("si", items, type), realList(items, type), `${type} ${JSON.stringify(items)}`);
    }
  }
  // The default is "or", as it is for every other locale.
  assert.equal(formatList("si", ["JPG", "PNG"]), realList(["JPG", "PNG"], "disjunction"));
  assert.deepEqual(built.filter(isSi), []);
});

test("a shape the tables do not cover is left to the runtime, not guessed", () => {
  const d = noon(2026, 9, 7);
  const uncovered: Intl.DateTimeFormatOptions[] = [
    { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" },
    { month: "short", day: "2-digit", timeZone: "UTC" },
    { month: "narrow", timeZone: "UTC" },
    { weekday: "narrow", month: "short", day: "numeric", timeZone: "UTC" },
    { weekday: "short", month: "long", timeZone: "UTC" },
    { weekday: "long", year: "numeric", month: "short", timeZone: "UTC" },
    { weekday: "short", day: "numeric", timeZone: "UTC" },
    { dateStyle: "medium", timeZone: "UTC" },
    { month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" },
    { month: "short", year: "2-digit", timeZone: "UTC" },
    { month: "short", era: "short", timeZone: "UTC" },
  ];
  for (const opts of uncovered) {
    built = [];
    const got = formatDate("si", d, opts);
    // The simulated runtime answers Sinhala with English, so English it is.
    assert.equal(got, new RealDateTimeFormat("en-US", opts).format(d), JSON.stringify(opts));
    assert.deepEqual(built, ["si-LK"], JSON.stringify(opts));
  }
  // A year that needs an era is the runtime's to write as well.
  const bc = new Date(Date.UTC(-50, 5, 15, 12));
  built = [];
  formatDate("si", bc, { year: "numeric", month: "long", timeZone: "UTC" });
  assert.deepEqual(built, ["si-LK"]);
});

test("no date still prints nothing, and an unknown zone does not become a blank page", () => {
  assert.equal(formatDate("si", null), "");
  assert.equal(formatDate("si", "not a date"), "");
  assert.equal(formatDate("si", new Date(NaN), { month: "short" }), "");
  // The zone is asked of the runtime, which refuses it; what happens next is
  // whatever happened before this file existed, for Sinhala as for Hindi.
  const bad = { month: "short", timeZone: "Mars/Olympus" } as const;
  let hi: unknown, si: unknown;
  try { formatDate("hi", new Date(), bad); } catch (e) { hi = e; }
  try { formatDate("si", new Date(), bad); } catch (e) { si = e; }
  assert.equal(si instanceof RangeError, hi instanceof RangeError);
});

test("the other locales are untouched in the same browser", () => {
  const d = noon(2026, 9, 7);
  for (const [locale, tag] of [["hi", "hi-IN"], ["ko", "ko-KR"], ["ja", "ja-JP"], ["de", "de-DE"], ["en", "en-US"]] as const) {
    for (const opts of CALL_SITES) {
      const o = { ...opts, timeZone: "UTC" };
      assert.equal(formatDate(locale, d, o), new RealDateTimeFormat(tag, o).format(d));
    }
    for (const type of ["disjunction", "conjunction"] as const) {
      assert.equal(formatList(locale, ["JPG", "PNG", "WebP"], type), new RealListFormat(tag, { type }).format(["JPG", "PNG", "WebP"]));
    }
  }
  assert.equal(formatDate("ko", d, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }), "10월 7일 (수)");
  assert.equal(formatList("hi", ["JPG", "PNG", "WebP"]), "JPG, PNG या WebP");
  assert.ok(!built.some(isSi));
});

test("a runtime that has Sinhala is asked for it, and the tables are never used", () => {
  setRuntime("full");
  // Zones nothing above has formatted in, so the formatter cache cannot answer
  // for the runtime and every shape has to be built here.
  const d = new Date(Date.UTC(2026, 9, 7, 12));
  let expected = 0;
  for (const shape of CALL_SITES) {
    const opts = { ...shape, timeZone: "Asia/Tokyo" };
    assert.equal(formatDate("si", d, opts), real(d, opts));
    expected++;
  }
  assert.deepEqual(built, Array.from({ length: expected }, () => "si-LK"), "the runtime's own Sinhala formatter was not the one used");

  // Proof it is the runtime speaking and not a table that agrees with it: a
  // runtime whose Sinhala is different is believed.
  const proto = RealDateTimeFormat.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "format");
  assert.ok(original, "Intl.DateTimeFormat.prototype.format moved");
  const marker = "⟦runtime⟧";
  Object.defineProperty(proto, "format", { configurable: true, get: () => () => marker });
  try {
    assert.equal(formatDate("si", d, { weekday: "short", month: "short", day: "numeric", timeZone: "Asia/Seoul" }), marker);
    assert.equal(formatMonthShort("si", d), marker);
  } finally {
    Object.defineProperty(proto, "format", original);
  }
  assert.equal(real(d, { month: "short", timeZone: "UTC" }), "වප්");
});

test("a runtime that has Sinhala lists is asked for them too", () => {
  setRuntime("full");
  const seen: string[] = [];
  const original = RealListFormat.prototype.format;
  RealListFormat.prototype.format = function (this: Intl.ListFormat, items: Iterable<string>) {
    seen.push(this.resolvedOptions().locale);
    return original.call(this, items);
  };
  try {
    assert.equal(formatList("si", ["JPG", "PNG", "WebP"]), realList(["JPG", "PNG", "WebP"], "disjunction"));
    assert.equal(formatList("si", ["a", "b"], "conjunction"), realList(["a", "b"], "conjunction"));
  } finally {
    RealListFormat.prototype.format = original;
  }
  // realList formats once per assertion as well: two calls each.
  assert.equal(seen.length, 4);
  assert.ok(seen.every((l) => l.startsWith("si")), seen.join(","));
});

test("the answer is asked once per kind, not once per date", () => {
  let asked = 0;
  const Counting = new Proxy(Intl.DateTimeFormat, {
    get(target, prop, receiver) {
      if (prop === "supportedLocalesOf") return (l: string[]) => { asked++; return target.supportedLocalesOf(l); };
      return Reflect.get(target, prop, receiver);
    },
  });
  const outer = Intl.DateTimeFormat;
  Intl.DateTimeFormat = Counting;
  try {
    for (const d of DATES) formatDate("si", d, { month: "short" });
    for (const d of DATES) formatDate("hi", d, { month: "short", timeZone: "UTC" });
  } finally {
    Intl.DateTimeFormat = outer;
  }
  assert.equal(asked, 1);
});

test("a runtime with no Intl.ListFormat at all still gets a Sinhala list", () => {
  const outer = Intl.ListFormat;
  delete host.ListFormat;
  try {
    setRuntime("no-si");
    assert.equal(formatList("si", ["JPG", "PNG", "WebP"]), "JPG, PNG, හෝ WebP");
    // Everyone else keeps the comma list they had.
    assert.equal(formatList("pt", ["JPG", "PNG", "WebP"]), "JPG, PNG, WebP");
  } finally {
    host.ListFormat = outer;
  }
});
