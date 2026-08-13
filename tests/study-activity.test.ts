/**
 * The calendar that told a returning student they had never started.
 *
 * `study_sessions` is read in pages, and a page that fails takes days with it
 * without saying which. Both screens that draw the "don't break the chain"
 * calendar already knew that about the streak: `streakFromDays` is only called
 * when the read came back whole, and a short one shows a dash rather than a
 * number counted over an arbitrary prefix.
 *
 * The grid underneath it made no such distinction. It was filled from
 * `sessionsRes.rows` whatever those rows were, so a truncated read drew a
 * sparser history than the student has, and a read that failed on its first
 * page drew eighty-four empty squares — under a caption inviting them to study
 * on a day and light up their first square. On app/signed-in-home.tsx the
 * damage is plainest: the momentum rail sits outside that screen's failure
 * branch on purpose, so the honest "—" for the streak stood directly above a
 * calendar confidently claiming a blank year.
 *
 * A grid of any shade is still a grid of days, so the unknown state is said in
 * words. And it is said inside StudyHeatmap rather than at each call site,
 * because the third screen to draw one is the one that would forget.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";

const HEATMAP = withoutComments(src("components/StudyHeatmap.tsx"));

/** Every screen that renders the calendar, found rather than listed. */
function callers(): [string, string][] {
  return sources().filter(([, body]) => /<StudyHeatmap\b/.test(body));
}

test("the component takes an answer that can be \"we don't know\"", () => {
  // The prop's type is the whole guarantee. Narrow it back to `Set<string>`
  // and every caller below is forced to invent a set it hasn't got, which is
  // the empty one, which is the defect.
  assert.match(
    HEATMAP,
    /studiedDates: Set<string> \| null;/,
    "the calendar can no longer be told that the days weren't read",
  );
});

test("not knowing is drawn as a sentence, not as a blank grid", () => {
  // Derived from the prop rather than from the copy: what matters is that the
  // null case leaves before the squares are rendered, whatever it says.
  const branch = /if \(studiedDates === null\) \{([\s\S]{0,600}?)\n  \}/.exec(HEATMAP);
  assert.ok(branch, "nothing in the calendar branches on the days being unknown");
  assert.match(branch[1], /return \(/, "the unknown case falls through into the grid");
  assert.match(branch[1], /t\("common\.heatmapUnknown"\)/);
  assert.doesNotMatch(branch[1], /columns\.map/, "the unknown case is still drawing days");
});

test("the message it shows exists in every language", () => {
  // A screen that only appears when something else has already gone wrong is
  // exactly the screen whose missing translation nobody notices.
  for (const loc of LOCALES) {
    const dict = src(`lib/i18n/dictionaries/${loc}.ts`);
    assert.match(dict, /heatmapUnknown: "/, `${loc} has no sentence for an unreadable calendar`);
  }
});

test("every screen drawing a calendar fills it from a read that finished", () => {
  // The rule the two call sites have to keep, checked over whatever set of
  // screens draws one today. `setStudiedDates(new Set(rows.map(...)))` with
  // nothing asked about the read is the shape this replaces, and it is the
  // shape a new screen would copy off the old one.
  //
  // Keyed on the rows rather than on the call, because both screens also seed
  // this state from a hand-written set in their dev-only `?mock` preview,
  // where there is no read to have failed. What needs the question asked is a
  // set built out of a paged read.
  const found = callers();
  assert.ok(found.length >= 2, `only ${found.length} screens draw the calendar — the sweep found nothing`);
  for (const [path, body] of found) {
    const calls = [...withoutComments(body).matchAll(/setStudiedDates\(([\s\S]*?)\);/g)].map((m) => m[1]);
    assert.ok(calls.length > 0, `${path} renders a calendar it never fills`);
    const fromRead = calls.filter((a) => /\.rows\b/.test(a));
    assert.equal(fromRead.length, 1, `${path} fills the calendar from a read ${fromRead.length} times`);
    assert.match(
      fromRead[0],
      /\.complete\b/,
      `${path} fills the calendar from rows without asking whether they all arrived`,
    );
  }
});

test("and starts out not knowing rather than knowing nothing", () => {
  // The first paint. `useState(new Set())` is the empty-history screen shown
  // to everybody for as long as the read takes, which on a slow connection is
  // long enough to read.
  for (const [path, body] of callers()) {
    const stripped = withoutComments(body);
    assert.match(
      stripped,
      /useState<Set<string> \| null>\(null\)/,
      `${path} opens on a calendar claiming no study days`,
    );
  }
});

test("the caption doesn't invite a first square over days it couldn't count", () => {
  // The sentence the defect actually reached the student through. It lives on
  // the dashboard only; the home has no caption, which is why the guard is
  // written against whichever screens use the key rather than against a name.
  for (const [path, body] of callers()) {
    const stripped = withoutComments(body);
    if (!/firstSquare/.test(stripped)) continue;
    assert.match(
      stripped,
      /studiedDates !== null && \(/,
      `${path} offers the empty-history caption without checking the days were read`,
    );
  }
});
