/**
 * A verdict on the notes does not outlive the notes.
 *
 * /try is the one screen in this product a stranger reaches before they trust
 * it, and its one input is a textarea. Press "Build my flashcards" with less
 * than the minimum in the box and the page answers with a count: "add 50 more
 * characters". That sentence is arithmetic done on one particular string. It is
 * true of that string and of nothing else — and nothing on the page dropped it
 * when the string changed.
 *
 * The page already knew the rule at two of the three places the notes are
 * replaced. "Use sample notes" cleared it. "Try other notes" under the pack
 * cleared it. Typing — the way somebody actually answers "add 50 more
 * characters" — did not. So a visitor who did the thing they were told to do
 * read, at the same moment and on the same screen: a live hint under the box
 * quoting one number, a red alert above it quoting a different one, and a
 * button that had gone from refusing the press to accepting it. Three claims
 * about the same textarea, at most one of them true.
 *
 * The rule is not "typing clears the error". Half of what that alert can say is
 * nothing to do with the box — both daily caps, an outage, a stream that
 * stopped — and none of that is made untrue by editing a paragraph. Worse, the
 * signup button that this whole funnel exists to reach is drawn *inside* that
 * same alert, so a blanket clear on keystroke is how "you've used all 3 free
 * demo packs today" and its one way forward vanish under the visitor's hands.
 *
 * So: **a message that is a verdict on what is in the demo's box may not
 * outlive the text it judged, and only that kind of message goes.** Which half
 * a sentence is has to travel with the sentence, because a fact kept in a
 * second variable beside it is a fact that stops matching it.
 *
 * `demoNotesHint` is the same rule in its live form — it re-reads the box every
 * keystroke, so it cannot describe text that is gone. This is that guarantee
 * extended to the sentence a press leaves behind. There is no DOM in this
 * suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { noticeSurvivingEdit, type DemoNotice } from "../lib/demo-limits";
import { src, blockEnd, pastString, skipString, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TRY = withoutComments(src("app/try/page.tsx"));

// ── the rule itself ────────────────────────────────────────────────────────

test("a count taken of the box does not survive the box being edited", () => {
  const press: DemoNotice = { text: "Add 50 more characters.", aboutNotes: true };
  assert.equal(
    noticeSurvivingEdit(press),
    null,
    "the number the press quoted is still on screen after the text it counted is gone",
  );
});

test("a failure the visitor did not cause survives the typing, and so does the way forward under it", () => {
  const cap: DemoNotice = {
    text: "You've used all 3 free demo packs for today.",
    aboutNotes: false,
  };
  // Identity, not equality. The cap sentence has to come back out untouched —
  // the alert it is drawn in is also where the signup button lives, and this is
  // the one screen whose whole job is getting a stranger to that button. A
  // rewrite here is a redraw of the one thing they can still do.
  assert.equal(
    noticeSurvivingEdit(cap),
    cap,
    "a daily cap is not something an edit can fix, and it went away when they typed",
  );
});

test("an empty screen stays empty", () => {
  // What the box's own handler passes in on every keystroke of a clean page.
  // Nothing shown, nothing to withdraw, and nothing to invent.
  assert.equal(noticeSurvivingEdit(null), null);
});

test("what goes is decided by what the sentence is about, not by which sentence it is", () => {
  // Deliberately uninformative text on both sides. A rule that reads the words
  // — matching "characters", say — is a rule that breaks in the other nine
  // languages, and Sinhala is a real audience here. The fact is carried, not
  // inferred.
  for (const text of ["one", "", "You've used all 3 free demo packs for today."]) {
    assert.equal(noticeSurvivingEdit({ text, aboutNotes: true }), null, `"${text}" outlived the edit`);
    const stays: DemoNotice = { text, aboutNotes: false };
    assert.equal(noticeSurvivingEdit(stays), stays, `"${text}" was dropped by an edit that cannot fix it`);
  }
});

test("it withdraws notices and never raises one", () => {
  // Totality, both ways: every answer is either nothing or exactly what it was
  // handed. A keystroke is not an event that can put a red alert on the screen.
  for (const shown of [
    null,
    { text: "a", aboutNotes: true },
    { text: "b", aboutNotes: false },
  ] as (DemoNotice | null)[]) {
    const out = noticeSurvivingEdit(shown);
    assert.ok(out === null || out === shown, "an edit produced a notice nobody raised");
  }
});

test("the second keystroke does not bring it back", () => {
  // Applied to its own output, it says the same thing — so a visitor who keeps
  // typing keeps not seeing the sentence, rather than watching it flicker.
  for (const shown of [
    null,
    { text: "a", aboutNotes: true },
    { text: "b", aboutNotes: false },
  ] as (DemoNotice | null)[]) {
    const once = noticeSurvivingEdit(shown);
    assert.equal(noticeSurvivingEdit(once), once);
  }
});

// ── the page runs it, everywhere the notes change ──────────────────────────

/**
 * The statements written at the same level as `index`, nested blocks dropped
 * whole and string bodies kept intact.
 *
 * The same walk tests/notice-outlives.test.ts uses for the places the pack is
 * thrown away, for the same reason: what happens inside a branch is what
 * happens sometimes, and a clear that happens sometimes is this defect with a
 * smaller footprint.
 */
function statementsAround(index: number): string {
  const opens: number[] = [];
  for (let i = 0; i < index; i++) {
    const c = TRY[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(TRY, i); continue; }
    if (c === "{") opens.push(i);
    else if (c === "}") opens.pop();
  }
  const open = opens.at(-1);
  assert.notEqual(open, undefined, "a site outside any block — the scan is lost");

  let out = "";
  for (let i = open! + 1; i < blockEnd(TRY, open!) - 1; i++) {
    const c = TRY[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = pastString(TRY, i);
      out += TRY.slice(i, end);
      i = end - 1;
      continue;
    }
    if (c === "{") { i = blockEnd(TRY, i) - 1; continue; }
    out += c;
  }
  return out;
}

test("every way the notes are replaced ends with no verdict about them on screen", () => {
  const sites = [...TRY.matchAll(/setNotes\(/g)];
  // Three today: the sample button, the box itself, and "Try other notes"
  // under the pack. Found rather than named, so a fourth way to change the
  // notes is in scope the day it is written — and asserted, so a scan that
  // quietly stops matching fails instead of passing by looking at nothing.
  assert.ok(sites.length >= 3, `only ${sites.length} place(s) write the notes — the scan stopped finding them`);

  const stale: string[] = [];
  for (const m of sites) {
    const statements = statementsAround(m.index);
    const line = TRY.slice(0, m.index).split("\n").length;
    if (!/setError\((?:null|noticeSurvivingEdit)\)/.test(statements)) {
      stale.push(`line ${line} replaces the notes and leaves the last press's verdict on them up`);
    }
  }
  assert.deepEqual(stale, [],
    "the text a sentence was measured against is gone and the sentence is still on screen, quoting a number off text nobody can read any more");
});

test("the box itself runs the shared rule, unconditionally, and takes nothing else down with it", () => {
  const at = TRY.indexOf("<textarea");
  assert.ok(at > 0, "the demo's textarea moved");
  const box = tag(TRY, at);
  assert.match(box, /id="try-notes"/, "the tag scan found some other textarea");

  const handler = box.indexOf("onChange=");
  assert.ok(handler > 0, "the textarea stopped handling its own edits");

  // Exactly two statements, both unguarded: write the notes, then withdraw
  // whatever the last press said about them. An `if` here — clear it only when
  // the box empties, only past some length — is the same defect with a smaller
  // footprint, and the smaller footprint is the one nobody reports.
  const statements = statementsAround(TRY.indexOf("setNotes(e.target.value)")).replace(/\s+/g, " ").trim();
  assert.equal(
    statements,
    "setNotes(e.target.value); setError(noticeSurvivingEdit);",
    "typing either stopped withdrawing the verdict on the notes, or started doing it conditionally",
  );

  // And not a blanket wipe: `setError(null)` here is how the daily cap and the
  // one signup button drawn under it disappear on a keystroke.
  assert.doesNotMatch(box, /setError\(null\)/,
    "typing clears every notice, including the ones an edit cannot make untrue");
});

// ── the page says, of each sentence, what it is about ──────────────────────

test("the press that measures the box says that is what it measured", () => {
  const start = TRY.indexOf("async function runGenerate()");
  assert.ok(start > 0, "runGenerate moved");
  // The too-short branch alone: it raises a notice on purpose and returns
  // before the reset, so the slice stops at the reset's own clear.
  const to = TRY.indexOf("setError(null);", start);
  assert.ok(to > start, "runGenerate's reset moved");
  const branch = TRY.slice(start, to);

  assert.match(branch, /aboutNotes: true/,
    "the count the press quotes is no longer marked as a verdict on the box, so it outlives the box again");
  assert.doesNotMatch(branch, /aboutNotes: false/);
});

test("a failure counts as a verdict on the notes exactly when an edit could fix it", () => {
  // `ours` is already the page's answer to a neighbouring question — whether to
  // offer an account, which it withholds on a 400 because pushing signup at
  // somebody told to write more is noise. It is the same question: the one
  // failure an account does not get you past is the one an edit can fix.
  //
  // This used to read `!== 400` alone, and the premise changed on purpose. A
  // 413 is the other failure an edit fixes: the paste is over TRY_MAX_CHARS,
  // and the page now says so in those words rather than borrowing
  // `errors.tooLarge`, which tells somebody at a textarea to "split it into
  // smaller files". Both halves are pinned separately, because the whole point
  // of the pair is that `aboutNotes` and the signup offer read one fact — a
  // 413 that stayed "ours" would draw a signup button under a sentence saying
  // the paste is too long, and would survive the edit that shortens it.
  assert.match(TRY, /const oversized = failure\.status === 413;/,
    "the oversized-paste signal moved");
  assert.match(TRY, /ours = failure\.status !== 400 && !oversized;/,
    "the 400 signal moved, or a 413 went back to counting as our failure");

  const start = TRY.indexOf("} catch (err) {", TRY.indexOf("async function runGenerate()"));
  assert.ok(start > 0, "runGenerate's catch moved");
  const body = TRY.slice(start, blockEnd(TRY, TRY.indexOf("{", start)));

  // Read off one fact, in one place. Two reads of it are two things that can
  // disagree — and they are drawn in the same box, one inside the other.
  assert.match(body, /aboutNotes: !ours/,
    "the failure message's subject stopped being derived from the same fact the signup offer reads");
  assert.match(body, /setOfferAccount\(ours\)/, "the account offer stopped reading it");
});

test("the notice on screen is a sentence and what it is about, not a sentence alone", () => {
  // `TryNotice` since w41 (try-empty-press): a DemoNotice that also keeps the
  // "add N more" count as a number, so the alert can say it in the reader's
  // language when the press beat the dictionary.
  assert.match(TRY, /const \[error, setError\] = useState<(?:DemoNotice|TryNotice) \| null>\(null\)/,
    "the demo's notice is a bare string again — there is nothing left to decide what may outlive an edit");
  assert.match(TRY, /type TryNotice = DemoNotice & \{ needMore\?: number \};/, "the page's notice is no longer a DemoNotice");

  const at = TRY.indexOf("{error && (");
  assert.ok(at > 0, "the demo's alert moved");
  const alert = TRY.slice(at, blockEnd(TRY, at));
  assert.match(alert, /\{error\.text\}|\? error\.text :/, "the alert stopped printing the notice's sentence");
});
