/**
 * The all-clear home names the day of the next review. It has to offer the
 * reminder for that day too, there and nowhere else on the screen.
 *
 * Until this, `<PushAsk>` was drawn on a session summary and on /continue and
 * that was all. Nobody held a push subscription, and the screen a returning
 * student actually opens — "All clear · Next review: Sun, Oct 4 · 6 cards" —
 * gave them a calendar link and no way to be told. The offer goes under that
 * line.
 *
 * There is no DOM in this suite, so these read the wiring. Each one is a way
 * the offer could be on the wrong screen, or move the screen it is on:
 *
 *   - with cards due, where the button under the heading is the reminder;
 *   - in an in-app browser, which feature detection cannot tell from Chrome;
 *   - mounted from the home's own first render, where PushAsk's lazy read of
 *     the browser would disagree with the server's markup;
 *   - without room held for it, so "Not now" pulls the hero's buttons up under
 *     the thumb that pressed it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, closeParen, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = withoutComments(src("app/signed-in-home.tsx"));

/** How many times `needle` is written in `hay`. */
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

/** The `{comeBack && ( … )}` branch of the hero, parens included. */
function comeBackBranch(): { start: number; end: number; text: string } {
  const at = HOME.indexOf("{comeBack && (");
  assert.ok(at >= 0, "the hero no longer has a `{comeBack && (` branch to put the reminder in");
  const open = HOME.indexOf("(", at);
  const end = closeParen(HOME, open);
  return { start: open, end, text: HOME.slice(open, end) };
}

/** The body of the wrapper that holds the offer. */
function reminderAsk(): string {
  const at = HOME.indexOf("function ReminderAsk(");
  assert.ok(at >= 0, "the home has no ReminderAsk component");
  // Past the parameter list, whose `{ userId }` is a brace too.
  const open = HOME.indexOf("{", closeParen(HOME, HOME.indexOf("(", at)));
  return HOME.slice(open, blockEnd(HOME, open));
}

test("the home imports the one push offer the app has", () => {
  assert.match(HOME, /import \{ PushAsk \} from "@\/components\/PushAsk";/);
});

test("the offer is drawn once on the home, inside its wrapper", () => {
  assert.equal(count(HOME, "<PushAsk"), 1, "the home should draw <PushAsk> exactly once");
  assert.equal(count(reminderAsk(), "<PushAsk"), 1, "<PushAsk> is drawn outside ReminderAsk, with no room held for it");
  assert.match(reminderAsk(), /<PushAsk userId=\{userId\} \/>/, "the offer needs the account the subscription is stored against");
});

test("the wrapper is on the next-review branch and nowhere else", () => {
  const branch = comeBackBranch();
  assert.equal(count(HOME, "<ReminderAsk"), 1, "the home should offer the reminder in exactly one place");
  const at = HOME.indexOf("<ReminderAsk");
  assert.ok(
    at > branch.start && at < branch.end,
    "the reminder offer is outside `{comeBack && (…)}`: it would show with cards due, or on a screen that could not read the schedule",
  );
});

test("it sits under the day line, not above it", () => {
  const branch = comeBackBranch().text;
  const day = branch.indexOf('t("home.nextReviewOn"');
  const ask = branch.indexOf("<ReminderAsk");
  assert.ok(day >= 0, "the branch lost its day line");
  assert.ok(ask > day, "the offer is drawn before the day it is a reminder for");
});

test("it is not drawn in an in-app browser", () => {
  // PushAsk asks `pushSupport()`, which is feature detection: an in-app
  // browser on a Chromium engine reports every push API. The home already
  // knows whose app it is in, and holds the calendar link back the same way.
  assert.match(comeBackBranch().text, /\{!inApp && <ReminderAsk userId=\{userId\} \/>\}/);
});

test("the row is there only where PushAsk has a question, and keeps its height once it is", () => {
  const body = reminderAsk();
  // The same question PushAsk asks, read once: a row that follows PushAsk's
  // live state would close on "Not now", which is the shift this prevents.
  assert.match(
    body,
    /const \[offered\] = useState\(\(\) => pushSupport\(\) === "ready" && !pushDismissed\(userId\)\);/,
    "the wrapper no longer decides once, at mount, from PushAsk's own two conditions",
  );
  assert.match(body, /if \(!offered\) return null;/, "an unsupported, granted, refused or dismissed browser gets an empty row");
  const row = body.slice(body.indexOf("<div"), body.indexOf("<PushAsk"));
  assert.match(row, /className="[^"]*\bmin-h-11\b[^"]*"/, "the row holding the offer has no height of its own");
});

test("the row is pinned at the height it had under the press, not at one line", () => {
  // `min-h-11` is the offer on one line. At 320px the two buttons wrap in
  // English and Sinhala and the row is 58.8px, so "Not now" dropped it to 44
  // and the hero's bright button rose 14.8px under the thumb. The wrapped
  // height depends on the strings and the font, so it is measured, and it is
  // measured on the way down — in the capture phase, before PushAsk's own
  // handler empties the row — and for every press, because a grant swaps the
  // two-line offer for one line of "Reminders on" just the same.
  const body = reminderAsk();
  assert.match(
    body,
    /const \[held, setHeld\] = useState<number \| null>\(null\);/,
    "the wrapper no longer remembers a measured height",
  );
  const row = body.slice(body.indexOf("<div"), body.indexOf("<PushAsk"));
  assert.match(
    row,
    /onClickCapture=\{\(e\) => setHeld\(e\.currentTarget\.getBoundingClientRect\(\)\.height\)\}/,
    "the row is not measured on the way down to PushAsk, where no handler of PushAsk's has run yet and none can stop the event",
  );
  assert.match(
    row,
    /style=\{held === null \? undefined : \{ minHeight: held \}\}/,
    "the measured height is not applied to the row, so it falls back to one line",
  );
  // The pin has to be on the element that stays. Inside PushAsk it would go
  // with the offer; on a parent it would hold the day line's row too.
  assert.equal(count(body, "<div"), 1, "the wrapper grew a second element: which one is measured, and which one stays?");
});

test("the offer cannot mount before the home's reads land", () => {
  // PushAsk reads the browser in a state initializer. That is only safe on
  // something the server never renders, and what makes it so here is that the
  // whole home returns nothing until `ready`, above the JSX that mounts it.
  const gate = HOME.indexOf("if (!ready) return null;");
  assert.ok(gate >= 0, "the home no longer waits for `ready` before it draws");
  assert.ok(gate < HOME.indexOf("{comeBack && ("), "the next-review branch is drawn before the `ready` gate");
});
