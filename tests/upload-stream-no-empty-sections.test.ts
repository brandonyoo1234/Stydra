/**
 * /upload does not draw a section of the pack before its first row exists.
 *
 * Measured at 390×844 with a paced stream before this: "Key concepts" and
 * "Flashcards", each an empty bordered box under its heading, were on the page
 * from the first frame of the run and were pushed 204 px down by every step
 * that arrived above them — a layout shift of 0.12 on every Generate, the
 * first pack included. A heading with nothing under it is also a claim the
 * page cannot keep yet. So while a pack is being written each of the two
 * comes in with its first row, and a finished pack draws both as before,
 * empty or not.
 *
 * The scroll to the first card (tests/reveal-cards.test.ts) reads `cardsRef`
 * in an effect that waits for `flashcards.length > 0`, which is the render
 * this gate lets the section into, so the ref is set by the time it is read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/upload/page.tsx"));

/** The JSX from a section's gate to the heading it opens with. */
function gateOf(heading: string): string {
  const at = PAGE.indexOf(`{t("upload.${heading}")}</h2>`);
  assert.ok(at > 0, `the ${heading} heading is gone`);
  const before = PAGE.slice(0, at);
  const section = before.lastIndexOf("<section");
  const previous = before.lastIndexOf("</section>");
  assert.ok(section > previous && previous > 0, `${heading} is not the heading of its own section`);
  return PAGE.slice(previous + "</section>".length, at);
}

test("Key concepts is drawn while a pack streams only once a concept has arrived", () => {
  assert.match(
    gateOf("keyConceptsHeading"),
    /^\s*(?:\{\s*\}\s*)?\{\(!streaming \|\| keyConcepts\.length > 0\) && \(\s*<section className="mb-10">\s*<h2[^>]*>$/,
    "the Key concepts heading and its empty box are back on the page before the first concept",
  );
});

test("Flashcards is drawn while a pack streams only once a card has arrived, and is still what the page scrolls to", () => {
  assert.match(
    gateOf("flashcardsHeading"),
    /^\s*\)\}\s*\{\(!streaming \|\| flashcards\.length > 0\) && \(\s*<section ref=\{cardsRef\} className="scroll-mt-4">\s*<h2[^>]*>$/,
    "the Flashcards heading and its empty box are back on the page before the first card, or cardsRef moved off the section",
  );
});

test("each gated section is closed by its own gate, so the rows stay inside it", () => {
  for (const [list, heading] of [["keyConcepts", "keyConceptsHeading"], ["flashcards", "flashcardsHeading"]] as const) {
    const from = PAGE.indexOf(`{(!streaming || ${list}.length > 0) && (`);
    assert.ok(from > 0, `${list} has no gate`);
    const rest = PAGE.slice(from);
    const close = rest.indexOf("</section>");
    assert.match(rest.slice(close, close + 40), /^<\/section>\s*\)\}/, `${list}'s gate does not end with its section`);
    const inside = rest.slice(0, close);
    assert.ok(inside.includes(`{t("upload.${heading}")}`), `${list}'s gate holds some other heading`);
    assert.ok(inside.includes(`{${list}.map((`), `${list}'s rows are drawn outside its gate`);
  }
});

test("the scroll to the first card waits for the render the Flashcards section comes in with", () => {
  assert.match(
    PAGE,
    /if \(!streaming \|\| flashcards\.length === 0 \|\| cardsAsked\.current\) return;\s*cardsAsked\.current = true;\s*const section = cardsRef\.current;/,
  );
  assert.equal([...PAGE.matchAll(/ref=\{cardsRef\}/g)].length, 1, "cardsRef is on one element");
});

test("a finished pack draws all three sections whatever they hold", () => {
  // Neither gate may ask only for rows: a pack that ends with no concepts
  // keeps the heading it has always had, and the editor under it.
  assert.doesNotMatch(PAGE, /\{keyConcepts\.length > 0 && \(\s*<section/);
  assert.doesNotMatch(PAGE, /\{flashcards\.length > 0 && \(\s*<section/);
  assert.equal([...PAGE.matchAll(/\{\(!streaming \|\| \w+\.length > 0\) && \(\s*<section/g)].length, 2, "two sections wait for their first row");
});
