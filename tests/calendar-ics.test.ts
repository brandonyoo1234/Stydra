/**
 * `/api/calendar`: the next review as a file Apple's calendar reads.
 *
 * The route has no credential, so what it will print is the whole of its
 * safety. These call the handler itself: a link this app wrote gets one timed
 * event with an alarm, in the wire format the RFC asks for, and anything else
 * gets a 400 rather than a file with somebody else's words or host in it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GET } from "../app/api/calendar/route";
import { foldLine, icsText } from "../lib/calendar-ics";
import { calendarFileHref } from "../lib/calendar-link";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import ja from "../lib/i18n/dictionaries/ja";
import si from "../lib/i18n/dictionaries/si";
import { withoutComments } from "./strip-comments";

const GOOD = { date: "2026-10-04", hour: "18", title: "review", path: "/pack/12?study=1", lang: "en" };

function ask(params: Record<string, string> | string): Promise<Response> {
  const query = typeof params === "string" ? params : new URLSearchParams(params).toString();
  return GET(new Request(`http://localhost:3830/api/calendar?${query}`));
}

/** The file with its folds undone, as the lines a calendar reads. */
function unfolded(body: string): string[] {
  return body.replace(/\r\n /g, "").split("\r\n");
}

const octets = (s: string) => new TextEncoder().encode(s).length;

// ── a link this app wrote ─────────────────────────────────────────────

test("a review link answers a calendar file with a timed event and an alarm at its start", async () => {
  const res = await ask(GOOD);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/calendar; charset=utf-8");
  const lines = unfolded(await res.text());
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.ok(lines.includes("VERSION:2.0"));
  for (const want of [
    "BEGIN:VEVENT",
    "DTSTART:20261004T180000",
    "DTEND:20261004T181500",
    "SUMMARY:Review: Stydra",
    "URL:https://stydra.xyz/pack/12?study=1",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ]) {
    assert.ok(lines.includes(want), `the file has no ${want} line:\n${lines.join("\n")}`);
  }
  // The alarm belongs to the event: inside it, and it says what the event is.
  const order = ["BEGIN:VEVENT", "BEGIN:VALARM", "END:VALARM", "END:VEVENT"].map((l) => lines.indexOf(l));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "the alarm is outside the event");
  assert.ok(lines.slice(order[1], order[2]).includes("DESCRIPTION:Review: Stydra"));
});

test("the time is floating, so it is the student's own 18:00", async () => {
  const lines = unfolded(await (await ask(GOOD)).text());
  const start = lines.find((l) => l.startsWith("DTSTART"));
  const end = lines.find((l) => l.startsWith("DTEND"));
  assert.equal(start, "DTSTART:20261004T180000", "an all-day, UTC or zoned start");
  assert.equal(end, "DTEND:20261004T181500");
  assert.ok(!lines.some((l) => l.startsWith("BEGIN:VTIMEZONE")));
});

test("every line ends CRLF, and none is longer than 75 octets", async () => {
  // The longest path the route takes, so the URL and the description fold.
  const path = `/pack/12?study=1&x=${"a".repeat(180)}`;
  const body = await (await ask({ ...GOOD, path })).text();
  assert.doesNotMatch(body, /(^|[^\r])\n/, "a bare LF: Apple's parser reads the rest of the file as one line");
  assert.doesNotMatch(body, /\r(?!\n)/);
  assert.ok(body.endsWith("END:VCALENDAR\r\n"));
  const physical = body.split("\r\n");
  for (const line of physical) assert.ok(octets(line) <= 75, `${octets(line)} octets: ${line}`);
  assert.ok(physical.some((l) => l.startsWith(" ")), "nothing folded, so this checked nothing");
  assert.ok(unfolded(body).includes(`URL:https://stydra.xyz${path}`), "the fold did not undo to the URL");
});

test("the same link is the same bytes, and may be cached by anyone", async () => {
  const [a, b] = [await ask(GOOD), await ask(GOOD)];
  assert.equal(await a.text(), await b.text());
  assert.match(a.headers.get("cache-control") ?? "", /^public, max-age=\d+$/);
  assert.equal(a.headers.get("x-content-type-options"), "nosniff");
  assert.match(a.headers.get("content-disposition") ?? "", /^inline; filename="stydra-review\.ics"$/);
  // A different event is a different UID, or the second replaces the first.
  const uid = async (p: Record<string, string>) => unfolded(await (await ask(p)).text()).find((l) => l.startsWith("UID:"));
  assert.notEqual(await uid(GOOD), await uid({ ...GOOD, date: "2026-10-05" }));
  assert.match((await uid(GOOD)) ?? "", /^UID:[0-9a-f]{32}@stydra\.xyz$/);
});

test("the title is written in the language the link names, for all ten", async () => {
  for (const lang of LOCALES) {
    const res = await ask({ ...GOOD, lang });
    assert.equal(res.status, 200, lang);
    const summary = unfolded(await res.text()).find((l) => l.startsWith("SUMMARY:"));
    assert.ok(summary && summary.endsWith("Stydra"), `${lang}: ${summary}`);
    assert.doesNotMatch(summary, /\{pack\}/, `${lang} printed the placeholder`);
  }
  const summary = async (lang: string) =>
    unfolded(await (await ask({ ...GOOD, lang })).text()).find((l) => l.startsWith("SUMMARY:"));
  assert.equal(await summary("ja"), `SUMMARY:${ja.pack.calendarReviewTitle.replace("{pack}", "Stydra")}`);
  assert.equal(await summary("si"), `SUMMARY:${si.pack.calendarReviewTitle.replace("{pack}", "Stydra")}`);
  assert.equal(await summary("en"), `SUMMARY:${en.pack.calendarReviewTitle.replace("{pack}", "Stydra")}`);
});

test("every link the app builds is one the route answers", async () => {
  for (let h = 0; h < 24; h++) {
    const href = calendarFileHref(
      { day: "2026-10-04", path: "/pack/12?study=1", locale: "si" },
      new Date(2026, 9, 1, h, 30),
    );
    assert.ok(href !== null);
    const res = await GET(new Request(`http://localhost:3830${href}`));
    assert.equal(res.status, 200, `the link built at ${h}:30 is refused: ${href}`);
  }
});

// ── anything else ─────────────────────────────────────────────────────

async function refused(params: Record<string, string> | string, why: string) {
  const res = await ask(params);
  assert.equal(res.status, 400, why);
  assert.match(res.headers.get("content-type") ?? "", /^application\/json/, why);
  assert.equal(res.headers.get("cache-control"), "no-store", why);
  assert.doesNotMatch(await res.text(), /VCALENDAR/, why);
}

test("a path that is not on this site is refused", async () => {
  for (const path of [
    "//evil.com",
    "//evil.com/pack/12",
    "/\\evil.com",
    "https://evil.com/",
    "pack/12",
    "",
    " /pack/12",
    "/pack/12 ",
    "/pack/1\\2",
    "/pack/복습",
    `/${"a".repeat(200)}`,
  ]) {
    await refused({ ...GOOD, path }, `path=${JSON.stringify(path)} was written into a calendar file`);
  }
});

test("a path cannot add a line to the file", async () => {
  // The one way a query could put its own words in the event: a line break,
  // then a property of its own.
  for (const path of ["/pack/12\r\nSUMMARY:You have won", "/pack/12\nBEGIN:VALARM", "/pack/12\tx", "/pack/12\u007f"]) {
    await refused({ ...GOOD, path }, `path=${JSON.stringify(path)} was accepted`);
  }
});

test("a day that is not on the calendar is refused", async () => {
  for (const date of ["soon", "", "20261004", "2026-10-4", "2026-13-01", "2026-02-31", "2026-10-04T00:00:00Z", "1999-10-04", "2100-01-01"]) {
    await refused({ ...GOOD, date }, `date=${JSON.stringify(date)} was accepted`);
  }
});

test("an hour the app never sends is refused", async () => {
  for (const hour of ["7", "22", "0", "23", "-8", "18.5", "18x", "", "018", "1e1"]) {
    await refused({ ...GOOD, hour }, `hour=${JSON.stringify(hour)} was accepted`);
  }
  assert.equal((await ask({ ...GOOD, hour: "8" })).status, 200);
  assert.equal((await ask({ ...GOOD, hour: "08" })).status, 200);
  assert.equal((await ask({ ...GOOD, hour: "21" })).status, 200);
});

test("the title is a name of ours and never a sentence of theirs", async () => {
  for (const title of ["Your account is locked", "exam", "", "Review", "constructor", "toString", "__proto__"]) {
    await refused({ ...GOOD, title }, `title=${JSON.stringify(title)} was accepted`);
  }
  await refused({ ...GOOD, lang: "xx" }, "an unknown language was accepted");
  await refused({ ...GOOD, lang: "" }, "an empty language was accepted");
  await refused({ ...GOOD, lang: "EN" }, "a language we do not spell that way was accepted");
});

test("a parameter missing, extra or given twice is refused", async () => {
  for (const key of Object.keys(GOOD)) {
    const rest: Record<string, string> = { ...GOOD };
    delete rest[key];
    await refused(rest, `a link without ${key} was answered`);
  }
  await refused("", "an empty query was answered");
  await refused({ ...GOOD, name: "Cell biology" }, "an unknown parameter was accepted");
  await refused({ ...GOOD, user: "5627749d" }, "the route takes an account");
  const twice = `${new URLSearchParams(GOOD).toString()}&path=%2F%2Fevil.com`;
  await refused(twice, "a second path rode in behind the first");
});

// ── the wire format's two helpers ─────────────────────────────────────

test("text is escaped the way the RFC spells it", () => {
  assert.equal(icsText("a,b;c\\d"), "a\\,b\\;c\\\\d");
  assert.equal(icsText("one\ntwo\r\nthree\rfour"), "one\\ntwo\\nthree\\nfour");
  assert.equal(icsText("tab\there\u0000"), "tabhere");
  // French's title has a space before the colon and nothing to escape.
  assert.equal(icsText("Révision : Stydra"), "Révision : Stydra");
});

test("a long line in a three-byte script folds on whole characters", () => {
  const line = `SUMMARY:${"පුනරීක්ෂණය ".repeat(12)}`;
  const folded = foldLine(line);
  const parts = folded.split("\r\n");
  assert.ok(parts.length > 2);
  for (const part of parts) {
    assert.ok(octets(part) <= 75, `${octets(part)} octets`);
    // Each physical line is whole characters: it survives a strict decode.
    const bytes = new TextEncoder().encode(part);
    assert.equal(new TextDecoder("utf-8", { fatal: true }).decode(bytes), part);
    assert.doesNotMatch(part, /�/);
  }
  for (const part of parts.slice(1)) assert.ok(part.startsWith(" "), "a continuation without its space");
  assert.equal(folded.replace(/\r\n /g, ""), line);
  // And a line that fits is left alone.
  assert.equal(foldLine("TRIGGER:PT0M"), "TRIGGER:PT0M");
  assert.equal(foldLine("x".repeat(75)), "x".repeat(75));
  assert.equal(foldLine("x".repeat(76)), `${"x".repeat(75)}\r\n x`);
});

// ── what the route is allowed to touch ────────────────────────────────

test("the route reads the query string and nothing else", () => {
  const route = withoutComments(readFileSync(join(import.meta.dirname, "../app/api/calendar/route.ts"), "utf8"));
  const lib = withoutComments(readFileSync(join(import.meta.dirname, "../lib/calendar-ics.ts"), "utf8"));
  for (const [name, code] of [["the route", route], ["lib/calendar-ics.ts", lib]] as const) {
    assert.doesNotMatch(code, /supabase|requireAuth|cookies|process\.env|\bfetch\s*\(|user_?id/i,
      `${name} reaches an account, the network or the environment`);
  }
  assert.doesNotMatch(route, /request\.headers|\.json\(\)|\.formData\(\)/, "the route reads more of the request than its URL");
  assert.match(route, /calendarFile\(new URL\(request\.url\)\.searchParams\)/);
  assert.doesNotMatch(route, /\bawait\b/, "the route waits on something, and there is nothing for it to wait on");
  // The clock is not in the file either: that is what makes it cacheable.
  assert.doesNotMatch(lib, /Date\.now\(\)|new Date\(\)/);
});
