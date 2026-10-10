/**
 * The way back, after a generation on /upload stops partway.
 *
 * One red panel has always answered two different failures. It was written for
 * the second one — a pack that generated fine and whose insert didn't land —
 * and says so: "This pack isn't saved yet", "It generated fine but didn't save
 * to My Packs", and one button, Retry save. That is the right panel for that
 * failure and the wrong one for the other.
 *
 * A stream that dies at card twenty of twenty-four leaves the same shape on
 * screen — cards, no row — and got the same words. It did not generate fine.
 * Pressing Retry save saves twenty cards as if they were the pack. And the
 * thing the student actually wants, another go at the generation, was not
 * reachable: `hasContent` hides the whole input view the moment a card lands,
 * so the notes — or the extraction that cost a minute of a phone's upstream —
 * sat behind exactly one control, "New pack", whose job is to clear them.
 *
 * The route metered the pack when it answered 200, so this is a free account's
 * month going one lighter for a partial pack and no way to finish it.
 *
 * So the panel now knows which failure it is describing, and when it is the
 * generation it offers the generation. That button asks once before it fires,
 * for the reason "New pack" does: it replaces a pack that exists on this screen
 * and in no database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICT = { en, de, es, fr, hi, ja, ko, pt, si, zh };
const UPLOAD = withoutComments(src("app/upload/page.tsx"));

/** The red panel that both failures land in. */
const PANEL = (() => {
  const at = UPLOAD.indexOf("{!saved && !streaming && (");
  assert.ok(at > 0, "the not-saved panel moved");
  // `at` is the `{` itself. Handing `block` the *next* one walks a nested
  // expression and hands back a fragment, which is a scan that passes by not
  // looking — it found neither headline and reported the fix as missing.
  return block(UPLOAD, at);
})();

const GENERATE = (() => {
  const at = UPLOAD.indexOf("async function runGenerate(");
  assert.ok(at > 0, "the generate function moved");
  return block(UPLOAD, UPLOAD.indexOf("{", at));
})();

test("the panel says which of the two failures happened", () => {
  assert.ok(
    PANEL.includes("upload.genStoppedTitle") && PANEL.includes("upload.notSavedTitle"),
    "a stream that died and an insert that failed are back under one headline",
  );
  assert.match(
    PANEL,
    /genFailed \? t\("upload\.genStoppedTitle"\) : t\("upload\.notSavedTitle"\)/,
    "the headline no longer switches on which failure it was",
  );
});

test("the two headlines are two sentences, in every locale", () => {
  for (const [loc, d] of Object.entries(DICT)) {
    assert.ok(d.upload.genStoppedTitle, `${loc} has no genStoppedTitle`);
    assert.notEqual(
      d.upload.genStoppedTitle,
      d.upload.notSavedTitle,
      `${loc} gives both failures the same headline, which is the defect`,
    );
  }
  // The English one is the source the other nine are written from, and the
  // claim it must not make is the one the old headline made: that saving is
  // what went wrong.
  assert.doesNotMatch(en.upload.genStoppedTitle, /sav/i, "the source headline still blames the save");
});

test("a generation that stopped can be asked for again", () => {
  assert.ok(PANEL.includes("handleGenerate"), "the panel offers no way back to Generate");
  // Through the single-flight wrapper, not the raw function. Two streams at
  // once is two packs off the month for one lecture — the reason that wrapper
  // exists on this button everywhere else.
  assert.ok(!PANEL.includes("runGenerate("), "the retry bypasses the one-at-a-time guard");
  // And only for the failure it belongs to. On a pack that generated and
  // failed to insert, a Generate button next to Retry save is an invitation to
  // spend a second pack fixing a database write.
  assert.match(PANEL, /\{genFailed && \(/, "the regenerate button shows on a save failure too");
});

test("the second press is the one that spends the pack", () => {
  // Same idiom as "New pack" a few hundred lines down, and the same sentence:
  // the press replaces cards that are on this screen and nowhere else.
  assert.match(PANEL, /if \(!confirmRegen\) \{ setConfirmRegen\(true\); return; \}/,
    "the regenerate button fires on the first press, taking an unsaved pack with it");
  assert.ok(PANEL.includes("upload.newPackConfirm"), "the confirm press has no sentence on it");
  assert.ok(UPLOAD.includes('{asking && confirmNew ? t("upload.newPackConfirm")'),
    "the sentence this shares with New pack moved, so the two are no longer the same question");
});

test("the flag is cleared by the attempt, not left to be cleared by hand", () => {
  assert.ok(GENERATE.includes("setGenFailed(false)"), "a new generation starts still flagged as failed");
  assert.ok(GENERATE.includes("setGenFailed(true)"), "nothing marks a generation as having failed");
  assert.ok(GENERATE.includes("setConfirmRegen(false)"), "the confirm survives into the next attempt");
  // Before the stream, not after it: the flag drives a panel that is on screen
  // when the press happens, and a reset that runs at the end would leave the
  // old failure's headline over the new attempt.
  const set = GENERATE.indexOf("setGenFailed(false)");
  assert.ok(set < GENERATE.indexOf("setStreaming(true)"), "the reset runs after the stream opens");
});

// ── What the first button says it does ────────────────────────────────────
//
// Over a stream the provider stopped partway, the panel read "That pack
// stopped partway", then "Something went wrong. Please try again." (the stop
// throws a plain Error, so userMessage fell back to common.error), then a
// button reading "Retry save" — over a pack nothing had ever tried to save.
// The button saves what arrived, so it now says that, with the number; "Retry
// save" is left to the insert that failed, which is the one thing it describes.

/** The first button's label, run for a given state of the panel. */
const firstLabel = (() => {
  // `{retrying\s*?`, not `{retrying`: that is the button's `disabled={retrying}`.
  const at = PANEL.search(/\{retrying\s*\?/);
  assert.ok(at > 0, "the save button's label moved");
  const expr = block(PANEL, at).slice(1, -1);
  return new Function("retrying", "genFailed", "flashcards", "t", `return ${expr};`) as (
    retrying: boolean,
    genFailed: boolean,
    flashcards: unknown[],
    t: (key: string, vars?: Record<string, number>) => string,
  ) => string;
})();
const echo = (key: string, vars?: Record<string, number>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

test("after a stopped stream the first button keeps the cards that arrived, and counts them", () => {
  assert.equal(firstLabel(false, true, new Array(9).fill({}), echo), 'upload.keepCards:{"count":9}');
  assert.equal(firstLabel(false, true, [{}], echo), 'upload.keepCards:{"count":1}');
  // Steps or concepts and no card yet: there is nothing to count, and "Keep
  // these 0 cards" over a study guide would be false.
  assert.equal(firstLabel(false, true, [], echo), "upload.keepPartial");
  assert.equal(firstLabel(true, true, [{}, {}], echo), "common.saving");
});

test("Retry save is still what a pack that generated whole and didn't insert is offered", () => {
  assert.equal(firstLabel(false, false, new Array(12).fill({}), echo), "upload.retrySave");
  assert.equal(firstLabel(true, false, [], echo), "common.saving");
});

test("the stopped stream says what stopped, and only when part of a pack is on screen", () => {
  const catchAt = GENERATE.indexOf("} catch (err) {");
  assert.ok(catchAt > 0, "runGenerate's catch moved");
  const handler = block(GENERATE, GENERATE.indexOf("{", catchAt + 2));
  assert.match(
    handler,
    /const partway = acc\.steps\.length > 0 \|\| acc\.concepts\.length > 0 \|\| acc\.cards\.length > 0;/,
    "the catch no longer asks whether anything arrived"
  );
  assert.match(
    handler,
    /setError\(userMessage\(err, partway \? t\("upload\.genStoppedBody"\) : t\(nothingArrivedKey\(err\)\)\)\);/,
    "a stream that stopped partway is back to 'Something went wrong'"
  );
  // The panel reads `error` for its body, so this is the sentence under the
  // headline — and a failure that has a sentence of its own (the deadline,
  // a refusal) still says that one, through userMessage.
  // (A pack put back after a reload has no `error`, so the fallback follows
  // the headline; and the arrival wall's sentence is not this panel's.)
  assert.match(PANEL, /\{\(quota && wallAtTop \? null : error\)\s*\?\? \(genFailed \? t\("upload\.genStoppedBody"\) : t\("upload\.notSavedBody"\)\)\}/);
});

test("the three new sentences exist in every locale, and none is the save failure's", () => {
  for (const [loc, d] of Object.entries(DICT)) {
    const other = (d.upload.keepCards as { other: string }).other;
    assert.match(other, /\{count\}/, `${loc}'s keep button doesn't say how many`);
    assert.notEqual(other, d.upload.retrySave, `${loc} keeps "Retry save" under a new name`);
    assert.ok(d.upload.keepPartial, `${loc} has no keepPartial`);
    assert.notEqual(d.upload.genStoppedBody, d.upload.notSavedBody, `${loc} says the stream stopped the way it says a save failed`);
  }
  assert.doesNotMatch(en.upload.genStoppedBody, /generated fine|sav/i, "the source body still blames the save");
});
