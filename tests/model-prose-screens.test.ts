/**
 * A just-made pack is drawn as words on every screen it is first seen on.
 *
 * w47 cleaned the pack page. The screens before it kept drawing the stored
 * fields as bare strings: /upload and /notes, where a new account watches its
 * first own pack stream in, and the public shared-pack page. Measured in a
 * browser on main with a canned stream whose first step is
 * "### The quadratic formula\n**Complete the square**\n- case one\n- case two"
 * and a card asking "What is **x**?": /upload and /notes each showed three
 * "###" and eight "**" and read the step as one run-on sentence, and the
 * shared page showed one "###" and four "**".
 *
 * components/ModelProse.tsx is rendered below. Where each screen asks it is
 * pinned against the source, the way tests/pack-summary-prose.test.ts pins the
 * pack page: the suite has no DOM to stream a pack into.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelProse } from "../components/ModelProse";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));
const NOTES = withoutComments(src("app/notes/page.tsx"));
const SHARE = withoutComments(src("app/share/[share_id]/SharePackView.tsx"));
const COMPONENT = withoutComments(src("components/ModelProse.tsx"));

const draw = (text: unknown) => renderToStaticMarkup(createElement(ModelProse, { text }));
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const IMPORT = 'import { ModelProse } from "@/components/ModelProse";';

const STEP = "### The quadratic formula\n**Complete the square**\n- case one\n- case two";

test("one line is drawn as the bare string, with no element around it", () => {
  assert.equal(draw("What does the discriminant tell you?"), "What does the discriminant tell you?");
  assert.equal(draw("What is **x**?"), "What is x?");
  assert.equal(draw("### The quadratic formula"), "The quadratic formula");
});

test("several lines are one block span each, in order, with nothing added around them", () => {
  assert.equal(
    draw(STEP),
    '<span class="block">The quadratic formula</span>'
      + '<span class="block">Complete the square</span>'
      + '<span class="block">case one</span>'
      + '<span class="block">case two</span>',
    "two marked lines are a list, and lib/model-prose.ts takes a list's markers off",
  );
  const markup = draw("**Two** roots:\n\n- x = 1\n- x = 2");
  assert.equal(count(markup, "<span"), 3, "a blank line between two lines is not a fourth");
  assert.doesNotMatch(markup, /<(p|div|br)\b/, "a <p> or a <div> is not valid inside the /upload button");
  assert.doesNotMatch(markup, /\bm[tbyx]?-\d|style=/, "the caller owns the spacing and the colour");
});

test("a row that is still arriving draws as nothing and never throws", () => {
  for (const partial of [undefined, null, {}, [], true, ""]) {
    assert.equal(draw(partial), "", `drew something for ${JSON.stringify(partial)}`);
  }
  assert.equal(draw(42), "42");
  assert.equal(draw("---"), "---", "a face that is only a rule keeps what was typed");
});

test("the component is the one decision in lib/model-prose.ts, not a second cleaner", () => {
  assert.match(COMPONENT, /import \{ proseLinesOf \} from "@\/lib\/model-prose";/);
  assert.match(COMPONENT, /export function ModelProse\(\{ text \}: \{ text: unknown \}\)/);
  assert.doesNotMatch(COMPONENT, /\.replace\(|new RegExp|"use client"/);
});

test("/upload draws all six fields of a streaming pack through ModelProse", () => {
  assert.ok(UPLOAD.includes(IMPORT));
  for (const field of ["step.heading", "step.content", "concept.term", "concept.definition", "card.question", "card.answer"]) {
    assert.equal(count(UPLOAD, `<ModelProse text={${field}} />`), 1, `${field} is not drawn through ModelProse exactly once`);
    assert.doesNotMatch(UPLOAD, new RegExp(`>\\{${field.replace(".", "\\.")}\\}<`), `${field} is still drawn as stored`);
  }
  assert.equal(count(UPLOAD, "<ModelProse "), 6);
});

test("/upload's edit boxes still bind the stored value, and a save stores what was typed", () => {
  for (const field of ["step.heading", "step.content", "concept.term", "concept.definition", "card.question", "card.answer"]) {
    assert.equal(count(UPLOAD, `value={${field}}`), 1, `the edit box for ${field} no longer binds the raw field`);
  }
  for (const write of [
    "u[i] = { ...u[i], heading: e.target.value }; setStudyGuide(u);",
    "u[i] = { ...u[i], content: e.target.value }; setStudyGuide(u);",
    "u[i] = { ...u[i], term: e.target.value }; setKeyConcepts(u);",
    "u[i] = { ...u[i], definition: e.target.value }; setKeyConcepts(u);",
    "u[i] = { ...u[i], question: e.target.value }; setFlashcards(u);",
    "u[i] = { ...u[i], answer: e.target.value }; setFlashcards(u);",
  ]) {
    assert.equal(count(UPLOAD, write), 1, `missing: ${write}`);
  }
  assert.doesNotMatch(UPLOAD, /proseLinesOf/, "the page cleans nothing itself, so nothing cleaned can reach a write");
  assert.doesNotMatch(UPLOAD, /(value|defaultValue)=\{<ModelProse|ModelProse[^\n]*<\/textarea>/);
});

test("/notes draws all six fields of the pack it just made through ModelProse", () => {
  assert.ok(NOTES.includes(IMPORT));
  for (const field of ["step.heading", "step.content", "concept.term", "concept.definition", "card.question", "card.answer"]) {
    assert.equal(count(NOTES, `<ModelProse text={${field}} /></p>`), 1, `${field} is not drawn through ModelProse exactly once`);
    assert.doesNotMatch(NOTES, new RegExp(`>\\{${field.replace(".", "\\.")}\\}<`), `${field} is still drawn as stored`);
  }
  assert.equal(count(NOTES, "<ModelProse "), 6);
  assert.doesNotMatch(NOTES, /proseLinesOf/);
});

test("the shared-pack page draws both card faces through ModelProse and keeps what each face had", () => {
  assert.ok(SHARE.includes(IMPORT));
  assert.equal(
    count(SHARE, '<p className="text-base font-medium leading-relaxed wrap-anywhere" style={{ color: S.text }}><ModelProse text={question} /></p>'),
    1,
    "the question face",
  );
  assert.equal(
    count(SHARE, '<p className="text-base leading-relaxed wrap-anywhere" style={{ color: S.text }}><ModelProse text={answer} /></p>'),
    1,
    "the answer face",
  );
  assert.equal(count(SHARE, "<ModelProse "), 2);
  assert.doesNotMatch(SHARE, />\{(question|answer)\}</);
  for (const key of ["pack.question", "pack.clickToReveal", "pack.answer", "share.clickToSeeQuestion"]) {
    assert.ok(SHARE.includes(`{...fpText("${key}")}>{t("${key}")}</span>`), `${key} lost its first-paint mark`);
  }
});

test("both faces of a shared card still share one grid cell, so more lines on one never moves the page on a flip", () => {
  assert.equal(count(SHARE, 'className="col-start-1 row-start-1 flex flex-col justify-between gap-2 rounded-xl p-6 [backface-visibility:hidden]'), 2);
  assert.match(SHARE, /className=\{`relative grid min-h-48 w-full rounded-xl /);
});
