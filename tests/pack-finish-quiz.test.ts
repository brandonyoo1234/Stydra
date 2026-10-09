/**
 * What a perfect pass over a pack ends on, what its header says on the way,
 * and how Recall draws a card.
 *
 * A student who rated every card Got it or Easy read "Perfect run — you knew
 * every card" over two buttons: Study again, glowing, and Done. Measured in a
 * browser on twelve cards: the only press forward dealt the same twelve again,
 * and the quiz on that material, which is free and ends on a score, was a tab
 * away on a page under the overlay. The first paid signup to study anything
 * rated 15 of 16 in three and a half minutes and left from that screen.
 *
 * So a perfect pass with a quiz to go to has a row of its own: the quiz first,
 * as a link, then Study again and Done as the two quiet buttons. A pass with a
 * Forgot in it, a paused one, a session dealt without a quiz (weak spots, the
 * due deal) and the pass over a quiz's misses all end as they did.
 *
 * The header's count gives way twice in a pass to a line that says where the
 * student is (lib/study-deck.ts, `deckMilestone`; its arithmetic is in
 * tests/study-deck.test.ts), in a slot that is one size whatever it reads.
 *
 * And Recall printed a card's two faces as stored, stars and LaTeX and all,
 * beside a Study mode that had been drawing the same cards as prose since the
 * forty-seventh wave.
 *
 * There is no DOM in this suite, so the wiring is pinned against the source
 * and the words are asked of every dictionary.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
/** The same source with every run of whitespace one space, for JSX that wraps. */
const flat = (text: string): string => text.replace(/\s+/g, " ");

function between(from: string, to: string): string {
  const a = PACK.indexOf(from);
  const b = PACK.indexOf(to, a + 1);
  assert.ok(a !== -1 && b > a, `${from} or ${to} has moved`);
  return flat(PACK.slice(a, b));
}
const STUDY = between("function StudyMode(", "function RecallMode(");
const RECALL = between("function RecallMode(", "export default function");

/** The perfect pass's row: from where it is asked for to every other session's. */
function perfectRow(): string {
  const at = STUDY.indexOf(") : quizNext ? (");
  assert.notEqual(at, -1, "a perfect pass has no row of its own");
  const end = STUDY.indexOf('<div className="mt-7 flex gap-3 justify-center">', at);
  assert.notEqual(end, -1, "every other session's row has moved");
  return STUDY.slice(at, end);
}

test("perfect is the pass the summary already calls perfect: every card rated, none Forgot", () => {
  assert.match(STUDY, /const perfect = passDone && tally\.hard === 0;/);
  // The line is the other branch of "any Forgot?", asked of a finished pass
  // (tests/summary-truth.test.ts): the same two facts as the row under it, so
  // the screen cannot congratulate a pass and then offer it the unperfect
  // buttons, or the reverse.
  assert.match(STUDY, /\{tally\.hard > 0 \? \( <p [^>]*> \{t\("pack\.focusNext", \{ count: tally\.hard \}\)\} <\/p> \) : passDone \? \( <p [^>]*>\{t\("pack\.perfectRun"\)\}<\/p> \) : null\}/);
});

test("the quiz is offered only with a quiz to go to, and never on the pass over a quiz's misses", () => {
  assert.match(STUDY, /const quizNext = perfect && quizHref && !missedFromQuiz \? quizHref : null;/);
  // The retake is asked first, so the two rows cannot both be drawn.
  assert.match(STUDY, /\{allDone && retake \? \( <div [^>]*> <Link href=\{retake\}/);
  assert.ok(STUDY.indexOf("{allDone && retake ? (") < STUDY.indexOf(") : quizNext ? ("));
  assert.equal(STUDY.split("quizNext ? (").length - 1, 1);
});

test("only the deal that can name its quiz passes one, so weak spots and the due deal end as they did", () => {
  assert.equal(PACK.split("<StudyMode").length - 1, 3);
  assert.equal(PACK.split("quizHref={").length - 1, 1);
  const at = PACK.indexOf("{studyDeal && studyDeal.pairs.length > 0 && (");
  const call = PACK.slice(at, PACK.indexOf("/>", at));
  assert.match(call, /quizHref=\{`\/quiz\/\$\{id\}`\}/);
});

test("its first button is the glowing one, a 44 px link to the quiz", () => {
  const row = perfectRow();
  assert.equal(row.split("btn-glow").length - 1, 1, "two buttons glow on one row");
  assert.equal(row.split("<Link").length - 1, 1);
  const link = row.slice(row.indexOf("<Link"), row.indexOf("</Link>"));
  // `onRetake` first, as on the retake: a quiz finished last week must have
  // nothing to redraw by the time the overlay is gone. `onExit`, not `leave`:
  // the link is navigating, and a history.back() in the same click races it.
  assert.match(link, /^<Link href=\{quizNext\} onClick=\{\(\) => \{ onRetake\?\.\(\); onExit\(\); \}\} prefetch=\{false\}/);
  assert.match(link, /className="btn-glow inline-flex min-h-11 items-center justify-center [^"]*"/,
    "an anchor has no button's box: without min-h-11 the press is as tall as its text");
  assert.match(link, /\{t\("pack\.quizNext"\)\}$/);
  assert.ok(row.indexOf("<Link") < row.indexOf("<button"), "the quiz is not the first press");
});

test("Study again and Done stay, as the two quiet buttons, on a row that can wrap", () => {
  const row = perfectRow();
  assert.match(row, /<\/Link> <button onClick=\{restart\} className="btn-ghost px-5 py-2\.5 text-sm">\{t\("pack\.studyAgain"\)\}<\/button> <button onClick=\{leave\} className="btn-ghost px-5 py-2\.5 text-sm">\{t\("pack\.done"\)\}<\/button> <\/div> \) : \( $/);
  // Three buttons are wider than a 320 px screen in most of the ten languages.
  assert.match(row, /^\) : quizNext \? \( <div className="mt-7 flex flex-wrap justify-center gap-3">/);
});

test("every other finish still opens on Study again, glowing, with Done beside it", () => {
  const rest = STUDY.slice(STUDY.indexOf('<div className="mt-7 flex gap-3 justify-center">'));
  assert.match(rest, /^<div [^>]*> \{allDone \? \( <button onClick=\{restart\} className="btn-glow px-5 py-2\.5 text-sm">\{t\("pack\.studyAgain"\)\}<\/button> \) : \(/);
  assert.match(rest, /\{passDone \? \( <button onClick=\{leave\} className="btn-ghost px-5 py-2\.5 text-sm">\{t\("pack\.done"\)\}<\/button> \) : \(/);
});

test("the header says halfway and last card in the count's place, in a slot of one size", () => {
  const at = STUDY.indexOf('<span className="tnum grid justify-items-end');
  assert.notEqual(at, -1, "the slot is not a grid cell, so it is as wide as whatever it reads");
  const slot = STUDY.slice(at, STUDY.indexOf("</div>", at));
  // The three things it can read, each laid in the one cell and not drawn.
  // The two lines are drawn in medium, so the room for them is measured in it.
  for (const [line, weight] of [['t("pack.rated", { done: total, total })', ""], ['t("pack.halfway")', " font-medium"], ['t("pack.lastCard")', " font-medium"]]) {
    assert.ok(slot.includes(`<span aria-hidden="true" className="invisible col-start-1 row-start-1${weight}">{${line}}</span>`),
      `nothing holds the room for ${line}`);
  }
  assert.match(slot, /\{milestone \? \( <span key=\{milestone\} className="study-fx-reveal col-start-1 row-start-1 [^"]*"[^>]*> \{milestone === "halfway" \? t\("pack\.halfway"\) : t\("pack\.lastCard"\)\} <\/span> \) : \( <span className="col-start-1 row-start-1">\{t\("pack\.rated", \{ done: deck\.done, total \}\)\}<\/span> \)\}/);
  assert.equal(slot.split("col-start-1 row-start-1").length - 1, 5, "something in the slot is outside the shared cell");
  // The motion is the overlay's own class, which app/globals.css defines
  // inside the no-preference query and nowhere else.
  const css = withoutCssComments(src("app/globals.css"));
  const rule = css.indexOf(".study-fx-reveal {");
  const query = css.lastIndexOf("\n@media (prefers-reduced-motion: no-preference) {", rule);
  assert.ok(rule !== -1 && query !== -1, "the rise is no longer under the motion query");
  assert.ok(!css.slice(query, rule).includes("\n}\n"), "the motion query closes before the rise");
  assert.equal(css.split(".study-fx-reveal {").length - 1, 1);
});

test("Recall draws the question and the model answer through ModelProse", () => {
  assert.ok(RECALL.includes('style={{ color: S.text }}><ModelProse text={card.question} /></p>'), "the question is drawn as stored");
  assert.ok(RECALL.includes('style={{ color: S.muted }}><ModelProse text={card.answer} /></p>'), "the model answer is drawn as stored");
  assert.ok(!RECALL.includes(">{card.question}</") && !RECALL.includes(">{card.answer}</"));
  // And nowhere in either session is a face a bare child of a paragraph.
  assert.ok(!STUDY.includes(">{card.question}</p>") && !STUDY.includes(">{card.answer}</p>"));
});

test("every locale can say the three lines, short enough for a header and a button", async () => {
  assert.equal(translate("en", "pack.quizNext"), "Test yourself: take the quiz");
  assert.equal(translate("en", "pack.halfway"), "Halfway there");
  assert.equal(translate("en", "pack.lastCard"), "Last card");
  const seen = new Map<string, Set<string>>();
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of ["pack.quizNext", "pack.halfway", "pack.lastCard"]) {
      const said = translate(locale, key);
      assert.notEqual(said, key, `${locale} has no ${key}`);
      assert.ok(!/[—–{}]/.test(said), `${locale}'s ${key} has a dash or a placeholder in it`);
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key)!.add(said);
    }
    // The two header lines share a slot with "12/12 rated"; a sentence there
    // would wrap the header of a 320 px phone.
    assert.ok([...translate(locale, "pack.halfway")].length <= 18, `${locale}'s halfway line is a sentence`);
    assert.ok([...translate(locale, "pack.lastCard")].length <= 18, `${locale}'s last-card line is a sentence`);
    assert.notEqual(translate(locale, "pack.quizNext"), translate(locale, "pack.retakeQuiz"), `${locale} offers a retake to a student who has taken no quiz`);
  }
  // Translated, not English copied ten times (Korean, Japanese and Chinese
  // could not have said it in Latin letters).
  for (const [key, said] of seen) assert.ok(said.size >= 8, `${key} reads the same in most locales`);
});
