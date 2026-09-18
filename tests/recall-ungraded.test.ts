/**
 * "Flawless recall — you knew every card cold", over three tiles reading 0.
 *
 * Recall mode grades a typed answer with the model. When the grader can't be
 * reached the card comes back with `verdict: null`: feedback the student can
 * read, self-grade buttons underneath, and — immediately below those — the Next
 * button. Pressing Next is the obvious move, and `next()` records nothing, so
 * the card lands in none of the three tiles.
 *
 * The summary asked one question of that: is `tally.incorrect + tally.partial`
 * above zero? If yes, "cards to revisit". If no, flawless. But the complement
 * of "some were wrong" is not "all were right" — it also contains "nothing was
 * graded at all". With the grader down for a whole session the screen read
 * "0 of 10 recalled from memory", showed 0 / 0 / 0, and then congratulated the
 * student for knowing every card cold: two lines apart, the same screen said
 * both things.
 *
 * So the flawless claim now needs the whole deck behind it, and what nothing
 * graded is counted out loud rather than falling through the gap between the
 * two branches.
 *
 * Both of those now also wait for `done`. The summary is no longer only drawn
 * at the end — pressing Exit part-way through draws the same panel over a live
 * session — and on a paused deck the subtraction counts every card not reached
 * yet as ungraded. "17 answers weren't graded" is the wrong sentence for
 * seventeen cards nobody has seen, and "you knew every card cold" is a worse
 * one. The revisit branch deliberately stays ungated: a card the student
 * actually got wrong is a card to revisit whenever you say it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));

test("what nothing graded is the deck minus the verdicts", () => {
  // Derived, not counted. A fourth `setUngraded` alongside the tally would be a
  // fourth thing to remember to call, and `next()` is exactly the path that
  // forgets — the bug this file exists for. Subtraction can't be skipped.
  assert.match(
    PACK,
    /const ungraded = Math\.max\(0, total - tally\.correct - tally\.partial - tally\.incorrect\);/,
    "recall mode has stopped deriving the ungraded count from the deck",
  );
});

test("the flawless claim is made from one place, and only with the deck behind it", () => {
  const uses = [...PACK.matchAll(/t\("pack\.flawlessRecall"\)/g)];
  assert.equal(uses.length, 1, `the flawless claim is printed from ${uses.length} places`);
  assert.match(
    PACK,
    /\) : done && ungraded === 0 \? \(\s*\n\s*<p[^>]*>\{t\("pack\.flawlessRecall"\)\}<\/p>\s*\n\s*\) : null\}/,
    "the flawless claim no longer requires a finished deck with every card graded",
  );
});

test("the branch it used to fall out of still asks the same question", () => {
  // "Cards to revisit" was never wrong — a card the student got wrong is a card
  // to revisit whatever else happened. It is the *else* that was doing the
  // lying, so this one stays put and keeps the ungraded line from swallowing it.
  assert.match(
    PACK,
    /\{tally\.incorrect \+ tally\.partial > 0 \? \(/,
    "the revisit branch changed shape",
  );
});

test("the ungraded answers are said out loud, in the colour of a caveat", () => {
  const start = PACK.indexOf("{done && ungraded > 0 && (");
  assert.notEqual(start, -1, "the ungraded line moved, vanished, or stopped waiting for a finished deck");
  const block = PACK.slice(start, PACK.indexOf("</p>", start));
  assert.match(block, /color: "#F59E0B"/, "the caveat is painted as neutral chrome");
  assert.match(block, /t\("pack\.recallUngraded", \{ count: ungraded \}\)/,
    "the ungraded line stopped naming how many");
});

test("a card the student self-grades leaves the ungraded pile", () => {
  // The self-grade buttons call `record`, which is the same thing that fills the
  // tiles — so grading one's own answer moves it out of the subtraction rather
  // than counting it twice. Pinned because a self-grade that only set `result`
  // would leave the caveat on screen for a card the student had just graded.
  assert.match(
    PACK,
    /onClick=\{\(\) => \{ record\(v\); setResult\(\{ verdict: v, feedback: result\.feedback \}\); \}\}/,
    "the self-grade buttons no longer record the verdict they claim to set",
  );
});

test("every language has the caveat, counted, in each form it needs", () => {
  for (const loc of LOCALES) {
    const dict = src(`lib/i18n/dictionaries/${loc}.ts`);
    // Matched as a block against its neighbour so a locale can't answer this
    // with some other file's `recallUngraded` — and so the key stays where the
    // English one is, next to the claim it qualifies.
    const m = /\n {4}flawlessRecall: "[^"]+",(?:\n {4}\/\/[^\n]*)*\n {4}recallUngraded: \{\n([\s\S]*?)\n {4}\},/.exec(dict);
    assert.ok(m, `${loc} has no recallUngraded beside its flawlessRecall`);
    const forms = m[1].split("\n").map((l) => l.trim()).filter(Boolean);
    assert.ok(forms.length >= 1, `${loc}: recallUngraded has no plural forms`);
    for (const form of forms) {
      assert.match(form, /^(zero|one|two|few|many|other): ".*",$/u,
        `${loc}: "${form}" is not a plural form of the caveat`);
      assert.ok(form.includes("{count}"), `${loc}: a form of the caveat doesn't say how many`);
    }
    assert.ok(forms.some((f) => f.startsWith("other:")), `${loc}: recallUngraded has no "other" form`);
  }
});
