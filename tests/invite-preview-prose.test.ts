/**
 * The invite page draws its three preview cards as words.
 *
 * w47 and w48 took the model's marks off the pack page, the study card,
 * /upload, /notes, the shared-pack page and the daily review, and a later wave
 * did /try. The invite page was left: it put `card.question` and `card.answer`
 * into the page as stored. Those three cards are the only thing on that page
 * that is not Stydra's own claim, and they sit directly above "Create a free
 * account" — so a classmate invited to a chemistry pack read
 * "$\frac{d[P]}{dt} = k[Nu^-][RX]$" and "**Define** `nucleophile`" at the
 * moment of deciding, where /share and /pack showed the same card clean.
 *
 * The cards are not a component of their own: they are a `preview.map(…)`
 * inside InviteView. So the map is taken out of the page's source and run here
 * as the page wrote it, with the things it closes over handed in: the theme
 * tokens, `t`, the real `fpText` and the real components/ModelProse.tsx.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelProse } from "../components/ModelProse";
import { fpText } from "../lib/i18n/first-paint";
import { S } from "../lib/theme-tokens";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const VIEW = withoutComments(src("app/invite/[token]/InviteView.tsx"));

/** `preview.map((card, index) => ( … ))`, whole, as the page wrote it. */
function previewMapSource(): string {
  const at = VIEW.indexOf("{preview.map(");
  assert.ok(at > 0, "the invite page no longer maps its preview cards");
  assert.equal(VIEW.indexOf("{preview.map(", at + 1), -1, "the preview is mapped twice");
  return block(VIEW, at).slice(1, -1);
}

type Card = { question: string; answer: string };

/** What stands in a slot when the wrap is missing: the field, drawn as stored. */
const Raw = ({ text }: { text: unknown }) => createElement("i", { "data-raw": "" }, String(text));

function draw(preview: Card[], prose: unknown = ModelProse): string {
  const js = ts.transpileModule(`exports.cards = () => ${previewMapSource()};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: { cards?: () => ReactElement[] } = {};
  new Function("exports", "React", "preview", "S", "t", "fpText", "ModelProse", js)(
    exported,
    { createElement },
    preview,
    S,
    (key: string) => key,
    fpText,
    prose,
  );
  assert.ok(exported.cards, "the preview map did not come out of the page");
  return renderToStaticMarkup(createElement("div", null, exported.cards()));
}

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

/** The text a classmate reads, tags off. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&lt;/g, "<");

// The auditor's two strings, off a real chemistry pack.
const FORMULA = "rate = k[Nu][R-X], so $\\frac{d[P]}{dt} = k[Nu^-][RX]$";
const MARKED = "**Define** `nucleophile`";
const LONG = "https://example.com/" + "a".repeat(180);

const Q_CLASS = "text-sm font-medium wrap-anywhere";
const A_CLASS = "mt-1.5 text-sm leading-relaxed wrap-anywhere";
const LABEL = /^<span class="label mr-2" data-fp="pack\.answer">pack\.answer<\/span>/;

/** The inside of the nth card's question and answer paragraphs. */
function faces(html: string, n = 0): { question: string; answer: string } {
  const q = [...html.matchAll(new RegExp(`<p class="${Q_CLASS}"[^>]*>([\\s\\S]*?)</p>`, "g"))][n];
  const a = [...html.matchAll(new RegExp(`<p class="${A_CLASS}"[^>]*>([\\s\\S]*?)</p>`, "g"))][n];
  assert.ok(q, `card ${n}: the question's paragraph is not "${Q_CLASS}": ${html}`);
  assert.ok(a, `card ${n}: the answer's paragraph is not "${A_CLASS}": ${html}`);
  return { question: q[1], answer: a[1] };
}

test("the auditor's two cards are drawn without $, \\frac, ** or backticks, on either face", () => {
  for (const [question, answer] of [[MARKED, FORMULA], [FORMULA, MARKED]]) {
    const text = words(draw([{ question, answer }]));
    for (const mark of ["$", "\\frac", "**", "`"]) {
      assert.equal(count(text, mark), 0, `${JSON.stringify(mark)} is on the invite's card: ${text}`);
    }
    assert.match(text, /Define nucleophile/, "the marked face lost more than its marks");
    assert.match(text, /\(d\[P\]\)\/\(dt\) = k\[Nu⁻\]\[RX\]/, "the formula is not the one /share draws");
  }
});

test("what the invite draws for a face is what ModelProse draws for it, as on /share", () => {
  // The shared-pack page is `<ModelProse text={question} />` inside its own
  // paragraph. Same component, same field, so the same words: a card cannot
  // read one way on the link a friend sent and another on the invitation.
  for (const field of [FORMULA, MARKED, "A plain answer.", "Two lines:\n- one\n- two"]) {
    const own = renderToStaticMarkup(createElement(ModelProse, { text: field }));
    const { question, answer } = faces(draw([{ question: field, answer: field }]));
    assert.equal(question, own);
    assert.equal(answer.replace(LABEL, ""), own);
  }
});

test("both paragraphs break inside a word, so a formula or an address stays in the panel", () => {
  const html = draw([{ question: LONG, answer: LONG }, { question: "q", answer: "a" }]);
  assert.equal(count(html, "<p "), 4, "two cards are two paragraphs each");
  assert.equal(count(html, `<p class="${Q_CLASS}"`), 2);
  assert.equal(count(html, `<p class="${A_CLASS}"`), 2);
  assert.ok(words(html).includes(LONG), "the address itself is not shortened");
});

test("the Answer label stays first in the answer's paragraph, marked for the first paint", () => {
  const { answer } = faces(draw([{ question: "Q", answer: "It is 4." }]));
  assert.match(answer, LABEL);
  assert.equal(answer.replace(LABEL, ""), "It is 4.", "an ordinary answer is the bare text it was, after the label");
});

test("an answer of several lines is a block per line, and nothing a <p> may not hold", () => {
  const { question, answer } = faces(draw([{ question: "One line", answer: "**Two ways:**\n- $x^2$\n- `pow(x, 2)`" }]));
  assert.equal(question, "One line");
  assert.equal(count(answer, '<span class="block">'), 3, "three lines were written and not three are drawn");
  // A <p> inside a <p> is closed by the parser and then hydrated as a mismatch.
  assert.doesNotMatch(answer, /<(p|div|ul|ol|li|br|h\d)\b/);
});

test("each face goes through ModelProse in its own slot, and is drawn nowhere else", () => {
  // Tied to the slot, not to "ModelProse appears in the file": with a marker
  // in ModelProse's place, the question is the marker inside the question's
  // paragraph and the answer is the marker after the label inside the
  // answer's, and neither field is anywhere else on the card.
  const Marker = ({ text }: { text: unknown }) => createElement("b", { "data-prose": String(text) });
  const html = draw([{ question: "Q-FIELD", answer: "A-FIELD" }], Marker);
  const { question, answer } = faces(html);
  assert.equal(question, '<b data-prose="Q-FIELD"></b>');
  assert.equal(answer.replace(LABEL, ""), '<b data-prose="A-FIELD"></b>');
  assert.equal(count(html, "Q-FIELD"), 1, "the question is drawn a second time, raw");
  assert.equal(count(html, "A-FIELD"), 1, "the answer is drawn a second time, raw");
  assert.equal(count(draw([{ question: MARKED, answer: FORMULA }], Raw), "data-raw"), 2);
});

test("the page takes ModelProse from the shared component, not a copy of its own", () => {
  assert.match(VIEW, /import \{ ModelProse \} from "@\/components\/ModelProse";/);
  assert.doesNotMatch(VIEW, /function ModelProse|proseLinesOf|plainProse/);
});
