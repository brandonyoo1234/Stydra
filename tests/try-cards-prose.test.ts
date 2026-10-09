/**
 * /try draws its cards as words, the way every later screen does.
 *
 * w47 and w48 took the model's marks off the pack page, the study card,
 * /upload, /notes, the shared-pack page and the daily review. /try was left:
 * its `DemoCard` put `card.question` and `card.answer` into the page as the
 * model wrote them. That is the first card a visitor from an ad ever sees, so
 * a maths card read "What is \( x^2 \) when **x** = 3?" before the signup ask
 * and "What is x² when x = 3?" after it.
 *
 * `DemoCard` is not exported (a Next page may not export it), so it is taken
 * out of the page's source and run here as the page wrote it, with the things
 * it closes over handed in: React's `useState`, the theme tokens, `useI18n`
 * and the real components/ModelProse.tsx.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createElement, useState, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelProse } from "../components/ModelProse";
import { S } from "../lib/theme-tokens";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/try/page.tsx"));

/** `function DemoCard(…) { … }`, whole. */
function demoCardSource(): string {
  const at = PAGE.indexOf("function DemoCard(");
  assert.ok(at > 0, "DemoCard is gone from /try");
  assert.equal(PAGE.indexOf("function DemoCard(", at + 1), -1, "DemoCard is declared twice");
  const body = PAGE.indexOf(") {", at);
  return PAGE.slice(at, body + 2) + block(PAGE, body + 2);
}

type Card = { question: string; answer: string };
type Shown = { card: Card; index: number; revealAnswer?: boolean };

/** What stands in a slot when the wrap is missing: the field, drawn as stored. */
const Raw = ({ text }: { text: unknown }) => createElement("i", { "data-raw": "" }, String(text));

function demoCard(prose: unknown = ModelProse) {
  const js = ts.transpileModule(`exports.DemoCard = ${demoCardSource()};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: { DemoCard?: (p: Shown) => ReactElement } = {};
  new Function("exports", "React", "useState", "useI18n", "S", "ModelProse", js)(
    exported,
    { createElement },
    useState,
    () => ({ t: (key: string) => key }),
    S,
    prose,
  );
  assert.ok(exported.DemoCard, "DemoCard did not come out of the page");
  return exported.DemoCard;
}

const draw = (shown: Shown) => renderToStaticMarkup(createElement(demoCard(), shown));
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

/** The text a visitor reads on the card, tags off. */
const words = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#x27;/g, "'");

const MARKED: Card = {
  question: "What is \\( x^2 \\) when **x** = 3, using `pow`?",
  answer: "**Nine.** Two ways to see it:\n- \\( 3 \\times 3 \\)\n- `pow(3, 2)`",
};
const PLAIN: Card = {
  question: "What does the discriminant tell you?",
  answer: "How many real roots the quadratic has.",
};

test("a card with the model's marks on it is drawn without them, both faces", () => {
  const html = draw({ card: MARKED, index: 0, revealAnswer: true });
  const text = words(html);
  for (const mark of ["**", "\\(", "\\)", "`", "- "]) {
    assert.equal(count(text, mark), 0, `${JSON.stringify(mark)} is on the card: ${text}`);
  }
  assert.match(text, /What is x² when x = 3, using pow\?/, "the question lost more than its marks");
  assert.match(text, /Nine\./, "the answer lost its first line");
  assert.match(text, /3 × 3/);
  assert.match(text, /pow\(3, 2\)/);
});

test("the answer's lines are separate lines inside the card's own paragraph", () => {
  const html = draw({ card: MARKED, index: 0, revealAnswer: true });
  const answer = /<p class="mt-3 text-sm leading-relaxed wrap-anywhere"[^>]*>([\s\S]*?)<\/p>/.exec(html);
  assert.ok(answer, "the answer's paragraph changed its classes");
  assert.equal(count(answer[1], '<span class="block">'), 3, "three lines were written and not three are drawn");
  // The card is a <button>: a <p>, a <div> or a list inside the paragraph is
  // not valid there, and a margin would move a box that was measured.
  assert.doesNotMatch(answer[1], /<(p|div|ul|li|br)\b/);
  assert.doesNotMatch(answer[1], /style=|\bm[tbyx]?-\d/);
});

test("an ordinary one-line card is the same markup it was before", () => {
  // The same text node in the same <p>: nothing for a browser to lay out
  // differently, so the card's box at 320 and 390 px is the one it was.
  const html = draw({ card: PLAIN, index: 2, revealAnswer: true });
  assert.ok(html.includes(`wrap-anywhere" style="color:${S.text}">${PLAIN.question}</p>`), html);
  assert.ok(html.includes(`wrap-anywhere" style="color:${S.accent}">${PLAIN.answer}</p>`), html);
  assert.doesNotMatch(html, /<span class="block">/);
  // And the unturned side still asks for the tap instead of showing the answer.
  const unturned = draw({ card: PLAIN, index: 2 });
  assert.ok(!unturned.includes(PLAIN.answer));
  assert.match(unturned, /growth\.try\.tapToReveal/);
});

test("each face goes through ModelProse in its own slot", () => {
  // Tied to the slot, not to "ModelProse appears in the file": with a marker
  // in ModelProse's place, the question is the marker inside the question's
  // paragraph and the answer is the marker inside the answer's, and neither
  // field is anywhere else on the card.
  const Marker = ({ text }: { text: unknown }) => createElement("b", { "data-prose": String(text) });
  const html = renderToStaticMarkup(createElement(demoCard(Marker), { card: { question: "Q-FIELD", answer: "A-FIELD" }, index: 0, revealAnswer: true }));
  assert.ok(html.includes(`font-medium leading-relaxed wrap-anywhere" style="color:${S.text}"><b data-prose="Q-FIELD"></b></p>`), html);
  assert.ok(html.includes(`mt-3 text-sm leading-relaxed wrap-anywhere" style="color:${S.accent}"><b data-prose="A-FIELD"></b></p>`), html);
  assert.equal(count(html, "Q-FIELD"), 1, "the question is drawn a second time, raw");
  assert.equal(count(html, "A-FIELD"), 1, "the answer is drawn a second time, raw");
  assert.equal(count(renderToStaticMarkup(createElement(demoCard(Raw), { card: MARKED, index: 0, revealAnswer: true })), "data-raw"), 2);
});

test("the page imports the shared component and draws no card field around it", () => {
  assert.ok(PAGE.includes('import { ModelProse } from "@/components/ModelProse";'), "/try does not import ModelProse");
  // Every place the page's JSX puts a card's face on the screen. A read in
  // code (the copy text, the saved pack) is not a draw and is not counted.
  const raw = [...PAGE.matchAll(/(?<!=)\{\s*(?:card|c)\.(?:question|answer)\s*\}/g)].map((m) => m[0]);
  assert.deepEqual(raw, [], "a card face is put into the page as the model wrote it");
  assert.equal(count(PAGE, "<ModelProse text={card.question} />"), 1);
  assert.equal(count(PAGE, "<ModelProse text={card.answer} />"), 1);
  // The generated cards are still drawn by DemoCard and nothing else.
  assert.equal(count(PAGE, "<DemoCard"), 1);
});
