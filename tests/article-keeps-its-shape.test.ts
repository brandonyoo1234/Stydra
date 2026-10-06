/**
 * A generated article is drawn with the shape it was written in, in any of the
 * ten languages it may be written in.
 *
 * /deepdive spends a month's Pro count on one 500-750 word article and saves it
 * to the `deepdives` table, so whatever the screen makes of it is what the
 * student reads back for as long as the account keeps the article. It made
 * `content.split("\n\n")` of it: one `<p>` per blank-line-separated chunk, and
 * everything else — every single newline, every `#`, every `-`, every `**` —
 * handed to the browser as characters. HTML collapses a newline to a space, so
 * the three steps of a mechanism, written one per line, were drawn as one
 * running sentence with the hyphens still in it.
 *
 * The rule this file holds is in two halves, and the second is the one that
 * needs generated inputs rather than examples:
 *
 *  1. A line the model wrote as a line is a line. A marker is read and then it
 *     is gone; everything that is not a marker survives, in order, including
 *     the asterisks that are multiplication signs (lib/markdown-inline.ts).
 *  2. The shape is read from the markers and never from the words. The same
 *     article, written in each of the ten languages this app ships in, has to
 *     come apart into exactly the same blocks — because it is the same article.
 *     A renderer that found its sections by looking for "Summary" or "Key
 *     takeaway" would satisfy every English example anyone thought to write
 *     down and flatten nine languages in production, which is precisely what
 *     lib/study-plan-text.ts was written to undo on another screen.
 *
 * The documents below are generated from labelled pieces — each piece knows
 * what kind of line it is and what its words should look like once the markers
 * are off — so the expectation is built from the labels and never from a second
 * parse of the text. Nothing here reads the document the way the code under
 * test does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { articleBlocks, articleOpening, type ArticleBlock } from "../lib/article-blocks";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Deterministic, so a failure is a failure anyone can reproduce. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Words to build a sentence out of, in each of the ten languages. Three scripts
 * here put no spaces between words and two are abugidas, which is the point:
 * the markers are the same in all ten and nothing else is.
 */
const WORDS: Record<string, string[]> = {
  en: ["light", "the leaf", "absorbs", "an electron"],
  es: ["la luz", "la hoja", "absorbe", "un electrón"],
  fr: ["la lumière", "la feuille", "absorbe", "un électron"],
  pt: ["a luz", "a folha", "absorve", "um elétron"],
  de: ["das Licht", "das Blatt", "absorbiert", "ein Elektron"],
  hi: ["प्रकाश", "पत्ती", "अवशोषित", "इलेक्ट्रॉन"],
  zh: ["光线", "叶片", "吸收", "电子"],
  ja: ["光", "葉", "吸収する", "電子"],
  ko: ["빛", "잎", "흡수한다", "전자"],
  si: ["ආලෝකය", "පත්‍රය", "අවශෝෂණය", "ඉලෙක්ට්‍රෝනය"],
};
const LANGS = Object.keys(WORDS);

/**
 * One line's worth of words: what the model wrote, and what the reader should
 * be left with. They differ only where the piece carries emphasis or a sum.
 */
type Payload = { written: string; visible: string; arithmetic: boolean; emphasised: boolean };

function payload(rnd: () => number, lang: string): Payload {
  const w = WORDS[lang];
  const roll = rnd();
  // A sum. Every asterisk in it is an operator and every one of them has to
  // come out the other side — this is the corpus's half of lib/markdown-inline.
  if (roll < 0.16) {
    const sum = ["3 * 4 = 12", "Area = 1/2 * b * h", "2 ** 3 = 8", "4*3 and 2*x"][Math.floor(rnd() * 4)];
    return { written: `${w[0]}: ${sum}`, visible: `${w[0]}: ${sum}`, arithmetic: true, emphasised: false };
  }
  // Emphasis around one word, which is the form that reached the screen as
  // asterisks.
  if (roll < 0.38) {
    return {
      written: `${w[1]} **${w[2]}** ${w[3]}`,
      visible: `${w[1]} ${w[2]} ${w[3]}`,
      arithmetic: false,
      emphasised: true,
    };
  }
  // A line that opens with the English word a word-matching renderer would look
  // for — in every language, so that "the structure is in the markers" is
  // tested against the temptation and not only away from it.
  if (roll < 0.5) {
    const opener = ["Summary:", "Key takeaway:", "Note:", "Step 1:"][Math.floor(rnd() * 4)];
    const line = `${opener} ${w[0]} ${w[2]}`;
    return { written: line, visible: line, arithmetic: false, emphasised: false };
  }
  const line = `${w[0]} ${w[2]} ${w[3]}`;
  return { written: line, visible: line, arithmetic: false, emphasised: false };
}

type Kind = "heading" | "bullet" | "numbered" | "paragraph" | "blank" | "fence";

/**
 * One line of a document: how it was written, and what it was meant to be.
 * `code` is set by `document` on a line between an opening fence and its
 * close: that line is a line of a program, whatever it was generated as, and
 * it is meant to arrive as written.
 */
type Piece = { kind: Kind; line: string; text: string; body: Payload | null; code?: true };

function piece(rnd: () => number, kind: Kind, lang: string, n: number): Piece {
  if (kind === "blank") return { kind, line: rnd() < 0.5 ? "" : "   ", text: "", body: null };
  if (kind === "fence") {
    return { kind, line: ["```", "```json", "~~~", "``` "][Math.floor(rnd() * 4)], text: "", body: null };
  }
  const body = payload(rnd, lang);
  const pad = rnd() < 0.25 ? "  " : "";
  if (kind === "heading") {
    const marker = Math.floor(rnd() * 3);
    const line = marker === 0 ? `${pad}## ${body.written}`
      : marker === 1 ? `${pad}# ${body.written}`
      : `${pad}**${body.written}**`;
    // A whole line inside one pair of asterisks is a heading, and the emphasis
    // inside it comes off with the rest.
    return { kind, line, text: body.visible, body };
  }
  if (kind === "bullet") {
    const marker = ["- ", "* ", "• "][Math.floor(rnd() * 3)];
    return { kind, line: `${pad}${marker}${body.written}`, text: body.visible, body };
  }
  if (kind === "numbered") {
    const marker = rnd() < 0.5 ? `${n}. ` : `${n}) `;
    // The numeral belongs to the article, so it stays in front of the words.
    return { kind, line: `${pad}${marker}${body.written}`, text: `${marker.trim()} ${body.visible}`, body };
  }
  return { kind, line: `${pad}${body.written}`, text: body.visible, body };
}

/**
 * The blocks a document of these pieces has to come apart into.
 *
 * Built from the labels, which is what keeps this from being the code under
 * test written twice: consecutive plain lines are one paragraph, consecutive
 * items of one marker are one list, and a blank line or a fence ends whatever
 * was open. The lines a fenced block holds are one paragraph marked `code`,
 * as written, with the blank lines off its two ends.
 */
function expected(pieces: Piece[]): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  let para: string[] = [];
  const closePara = () => {
    if (para.length) blocks.push({ kind: "paragraph", text: para.join("\n") });
    para = [];
  };
  let code: string[] = [];
  const closeCode = () => {
    while (code.length && code[0].trim() === "") code.shift();
    while (code.length && code[code.length - 1].trim() === "") code.pop();
    if (code.length) blocks.push({ kind: "paragraph", text: code.join("\n"), code: true });
    code = [];
  };
  for (const p of pieces) {
    if (p.code) { code.push(p.line.trimEnd()); continue; }
    if (p.kind === "blank" || p.kind === "fence") { closePara(); closeCode(); continue; }
    if (p.kind === "paragraph") { para.push(p.text); continue; }
    closePara();
    if (p.kind === "heading") { blocks.push({ kind: "heading", text: p.text }); continue; }
    const ordered = p.kind === "numbered";
    const last = blocks[blocks.length - 1];
    if (last?.kind === "list" && last.ordered === ordered) last.items.push(p.text);
    else blocks.push({ kind: "list", ordered, items: [p.text] });
  }
  closePara();
  closeCode();
  return blocks;
}

type Doc = { lang: string; pieces: Piece[]; text: string; want: ArticleBlock[] };

function document(rnd: () => number, lang: string, kinds?: Kind[]): Doc {
  const shape: Kind[] = kinds ?? [];
  if (!kinds) {
    const lines = 4 + Math.floor(rnd() * 9);
    const menu: Kind[] = ["heading", "bullet", "bullet", "numbered", "paragraph", "paragraph", "blank", "fence"];
    for (let i = 0; i < lines; i++) shape.push(menu[Math.floor(rnd() * menu.length)]);
  }
  let n = 0;
  // A fence opens a block and the next one closes it, which is what a fence
  // is. The opener names a language when nothing has been said before it, so
  // that no document here is the other thing a fence can be (the wrapper a
  // model draws around its whole article, which has its own test below), and
  // a close is a bare fence because only a bare fence closes.
  let open = false;
  let said = false;
  const pieces = shape.map((kind) => {
    const p = piece(rnd, kind, lang, kind === "numbered" ? ++n : 0);
    if (kind === "fence") {
      if (open) p.line = p.line.replace("json", "");
      else if (!said) p.line = "```json";
      open = !open;
    } else if (open) p.code = true;
    if (kind !== "blank") said = true;
    return p;
  });
  return { lang, pieces, text: pieces.map((p) => p.line).join("\n"), want: expected(pieces) };
}

const RND = prng(20260819);
const DOCS: Doc[] = [];
for (let i = 0; i < 30; i++) for (const lang of LANGS) DOCS.push(document(RND, lang));

/**
 * The same article ten times over: one sequence of markers, one language each.
 * This is where "the shape is in the markers" is actually asked.
 */
const PARALLEL: Doc[][] = [];
for (let i = 0; i < 12; i++) {
  const lines = 5 + Math.floor(RND() * 6);
  const menu: Kind[] = ["heading", "bullet", "numbered", "paragraph", "blank", "fence"];
  const shape: Kind[] = [];
  for (let j = 0; j < lines; j++) shape.push(menu[Math.floor(RND() * menu.length)]);
  const seed = Math.floor(RND() * 1e9);
  // The same seed per language, so the ten differ in their words and in
  // nothing else.
  PARALLEL.push(LANGS.map((lang) => document(prng(seed), lang, shape)));
}

const ALL_PIECES = DOCS.flatMap((d) => d.pieces);
const counted = (kind: Kind) => ALL_PIECES.filter((p) => p.kind === kind).length;

test("the corpus holds the shapes the rule is about", () => {
  assert.equal(DOCS.length, 300, `${DOCS.length} documents`);
  assert.equal(new Set(DOCS.map((d) => d.lang)).size, 10, "not every language is represented");
  assert.ok(counted("heading") >= 40, `only ${counted("heading")} headings`);
  assert.ok(counted("bullet") >= 60, `only ${counted("bullet")} bullets`);
  assert.ok(counted("numbered") >= 30, `only ${counted("numbered")} numbered items`);
  assert.ok(counted("paragraph") >= 100, `only ${counted("paragraph")} plain lines`);
  assert.ok(counted("blank") >= 30, `only ${counted("blank")} blank lines`);
  assert.ok(counted("fence") >= 30, `only ${counted("fence")} fences`);
  // Lines a fence holds, of every kind: the ones that must not be read as
  // markdown, and the ones still outside a fence that must be.
  const inCode = (kind: Kind) => ALL_PIECES.filter((p) => p.code && p.kind === kind).length;
  assert.ok(inCode("heading") >= 15, `only ${inCode("heading")} heading-shaped lines of code`);
  assert.ok(inCode("bullet") >= 15, `only ${inCode("bullet")} bullet-shaped lines of code`);
  assert.ok(inCode("numbered") >= 10, `only ${inCode("numbered")} numbered lines of code`);
  const unclosed = DOCS.filter((d) => d.pieces.filter((p) => p.kind === "fence").length % 2 === 1).length;
  assert.ok(unclosed >= 30, `only ${unclosed} documents leave a fence open to the end`);
  // The two payload shapes the renderer can damage rather than merely mislay.
  const arithmetic = ALL_PIECES.filter((p) => !p.code && p.body?.arithmetic).length;
  const emphasised = ALL_PIECES.filter((p) => !p.code && p.body?.emphasised).length;
  assert.ok(arithmetic >= 100, `only ${arithmetic} sums`);
  assert.ok(emphasised >= 150, `only ${emphasised} emphasised lines`);
  // And the documents where a marker line follows a plain one with no blank
  // between them — the arrangement `split("\n\n")` ran into one line.
  const runOn = DOCS.filter((d) =>
    d.pieces.some((p, i) => i > 0 && !p.code && d.pieces[i - 1].kind === "paragraph" && (p.kind === "bullet" || p.kind === "heading")),
  ).length;
  assert.ok(runOn >= 40, `only ${runOn} documents put a marker line straight after a sentence`);
  // Documents that need more than one block, or the deep equality below would
  // pass for a renderer that returned the whole document as one paragraph.
  const many = DOCS.filter((d) => d.want.length >= 3).length;
  assert.ok(many >= 150, `only ${many} documents have three or more blocks`);
});

test("an article comes apart into the blocks it was written as", () => {
  for (const doc of DOCS) {
    assert.deepEqual(
      articleBlocks(doc.text),
      doc.want,
      `${doc.lang}: ${JSON.stringify(doc.text)}`,
    );
  }
});

test("a line the model wrote as a line is not run into the line after it", () => {
  // The failure that took the shape out of the document: with the lines merged,
  // an item's marker survives in the middle of somebody else's sentence.
  let items = 0;
  for (const doc of DOCS) {
    const blocks = articleBlocks(doc.text);
    items += blocks.reduce((n, b) => n + (b.kind === "list" ? b.items.length : 0), 0);
    const written = doc.pieces.filter((p) => !p.code && (p.kind === "bullet" || p.kind === "numbered")).length;
    const read = blocks.reduce((n, b) => n + (b.kind === "list" ? b.items.length : 0), 0);
    assert.equal(read, written, `${doc.lang}: ${written} items written, ${read} read`);
    for (const b of blocks) {
      // A fenced block is the one place a marker belongs inside a block.
      if (b.kind === "paragraph" && b.code) continue;
      const texts = b.kind === "list" ? b.items : [b.text];
      for (const text of texts) {
        assert.ok(!/\n\s*[-•]\s/.test(text), `a bullet ended up inside a block: ${JSON.stringify(text)}`);
        assert.ok(!/\n\s*#{1,6}\s/.test(text), `a heading ended up inside a block: ${JSON.stringify(text)}`);
      }
    }
  }
  assert.ok(items >= 90, `only ${items} list items read across the corpus`);
});

test("the same article in ten languages is the same article", () => {
  let compared = 0;
  for (const ten of PARALLEL) {
    const shapes = ten.map((doc) =>
      articleBlocks(doc.text).map((b) => (b.kind === "list" ? `list:${b.ordered}:${b.items.length}` : b.kind)).join("|"),
    );
    assert.equal(new Set(shapes).size, 1, `ten languages, ${new Set(shapes).size} shapes: ${[...new Set(shapes)].join(" ≠ ")}`);
    // And they really are ten different documents, not one repeated.
    assert.equal(new Set(ten.map((d) => d.text)).size, 10, "the ten renderings are not ten documents");
    assert.ok(shapes[0].includes("|"), "a one-block skeleton proves nothing about shape");
    compared += 1;
  }
  assert.equal(compared, 12, `${compared} skeletons compared`);
});

test("a marker is read once and then it is gone", () => {
  let texts = 0;
  for (const doc of DOCS) {
    for (const b of articleBlocks(doc.text)) {
      // In a fenced block a `#` is a comment and a `-` a minus: they stay.
      if (b.kind === "paragraph" && b.code) continue;
      for (const text of b.kind === "list" ? b.items : [b.text]) {
        texts += 1;
        assert.ok(text.trim() !== "", `an empty block from ${JSON.stringify(doc.text)}`);
        assert.ok(!/^\s*#{1,6}\s/.test(text), `a heading marker survived: ${JSON.stringify(text)}`);
        assert.ok(!/^\s*[-•]\s/.test(text), `a bullet marker survived: ${JSON.stringify(text)}`);
        assert.ok(!/^\s*(?:```|~~~)/.test(text), `a fence survived: ${JSON.stringify(text)}`);
        assert.ok(!/^\*\*.*\*\*$/.test(text.trim()), `a whole-line bold survived: ${JSON.stringify(text)}`);
      }
    }
  }
  assert.ok(texts >= 900, `only ${texts} block texts read`);
});

test("an asterisk that is a multiplication sign is still there", () => {
  let sums = 0;
  for (const doc of DOCS) {
    const wanted = doc.pieces.filter((p) => !p.code && p.body?.arithmetic);
    if (!wanted.length) continue;
    const read = articleBlocks(doc.text)
      .flatMap((b) => (b.kind === "list" ? b.items : [b.text]))
      .join("\n");
    for (const p of wanted) {
      const stars = (p.body!.visible.match(/\*/g) ?? []).length;
      if (!stars) continue;
      sums += 1;
      // The operator, in the words it was written beside — not just an
      // asterisk somewhere in the document.
      assert.ok(read.includes(p.body!.visible), `a sum was altered: ${JSON.stringify(p.body!.visible)}`);
    }
  }
  assert.ok(sums >= 60, `only ${sums} sums checked`);
});

test("the shelf shows a sentence, not the wrapper and not the title again", () => {
  let shown = 0;
  for (const doc of DOCS) {
    const opening = articleOpening(doc.text);
    const blocks = articleBlocks(doc.text);
    if (!blocks.length) {
      assert.equal(opening, "", "an article with no blocks has no opening");
      continue;
    }
    shown += 1;
    assert.ok(!/^\s*(?:```|~~~)/.test(opening), `the shelf showed a fence: ${JSON.stringify(opening)}`);
    if (blocks.every((b) => b.kind === "paragraph" && b.code)) continue;
    assert.ok(!/^\s*#/.test(opening), `the shelf showed a marker: ${JSON.stringify(opening)}`);
    const prose = blocks.filter((b) => !(b.kind === "paragraph" && b.code));
    // An article that is only a program has only the program to show.
    if (!prose.length) continue;
    const paragraph = prose.find((b) => b.kind === "paragraph");
    if (paragraph) assert.equal(opening, paragraph.text, "the opening is the first paragraph");
    else assert.ok(opening !== "", "an article with blocks has something to show");
  }
  assert.ok(shown >= 250, `only ${shown} openings checked`);
});

test("a document with nothing in it is nothing, not a block with nothing in it", () => {
  // The inputs that reach this from the table: a row saved before the column
  // was written, an article that was only ever a wrapper, a reply that arrived
  // with Windows line endings.
  assert.deepEqual(articleBlocks(""), []);
  assert.deepEqual(articleBlocks("\n\n\n"), []);
  assert.deepEqual(articleBlocks("   \n\t\n"), []);
  assert.deepEqual(articleBlocks("```\n```"), []);
  // A marker with nothing after it marks nothing, so it is not a sentence and
  // does not become one.
  assert.deepEqual(articleBlocks("- "), []);
  assert.deepEqual(articleBlocks("#"), []);
  assert.deepEqual(articleBlocks("---"), []);
  assert.deepEqual(articleBlocks("***"), []);
  assert.deepEqual(articleBlocks("one\n---\ntwo"), [
    { kind: "paragraph", text: "one" },
    { kind: "paragraph", text: "two" },
  ]);
  // An indent the model put in front of a continuation line is not an indent
  // the reader is shown, now that the paragraph keeps its whitespace.
  assert.deepEqual(articleBlocks("  one\n  two"), [{ kind: "paragraph", text: "one\ntwo" }]);
  assert.deepEqual(articleBlocks("#3 is prime"), [{ kind: "paragraph", text: "#3 is prime" }]);
  assert.deepEqual(articleBlocks("-5 °C is the freezing point"), [
    { kind: "paragraph", text: "-5 °C is the freezing point" },
  ]);
  assert.deepEqual(articleBlocks("one\r\ntwo"), [{ kind: "paragraph", text: "one\ntwo" }]);
  assert.equal(articleOpening(""), "");
  assert.equal(articleOpening("```json"), "");
  assert.equal(articleOpening("## Only a heading"), "Only a heading");
  assert.equal(articleOpening("- only an item"), "only an item");
});

test("the deep-dive screen no longer splits the article on blank lines", () => {
  const code = withoutComments(src("app/deepdive/page.tsx"));
  assert.ok(code.includes("articleBlocks(article.content)"), "the article is not read as blocks");
  assert.ok(code.includes("articleOpening(dive.content)"), "the shelf preview is not read as blocks");
  assert.ok(!/content\.split\(/.test(code), "the screen still splits an article's content by hand");
  // The paragraph's own line breaks only reach the reader if the element keeps
  // them; without this the block reader gives back a document whose shape the
  // browser then collapses anyway.
  assert.ok(code.includes("whitespace-pre-wrap"), "a paragraph's line breaks are still collapsed");
});

// ── w46: what a fence holds ─────────────────────────────────────────────────

test("a line of code in a fenced block is not a heading, a bullet or a rule, in any language", () => {
  // Every line a fence holds in the corpus, as the label says it was written:
  // it is in a block marked `code`, and no heading or list was made of it.
  let lines = 0;
  for (const doc of DOCS) {
    const held = doc.pieces.filter((p) => p.code && p.line.trim() !== "");
    if (!held.length) continue;
    const blocks = articleBlocks(doc.text);
    const code = blocks.flatMap((b) => (b.kind === "paragraph" && b.code ? b.text.split("\n") : []));
    for (const p of held) {
      lines += 1;
      assert.ok(code.includes(p.line.trimEnd()), `${doc.lang}: a line of code was rewritten: ${JSON.stringify(p.line)}`);
    }
    const headings = blocks.filter((b) => b.kind === "heading").length;
    assert.equal(headings, doc.pieces.filter((p) => !p.code && p.kind === "heading").length, `${doc.lang}: ${JSON.stringify(doc.text)}`);
  }
  assert.ok(lines >= 150, `only ${lines} lines of code checked`);
});

test("a comment in a program is kept as a comment, and a fence around the whole article is only its wrapper", () => {
  const blocks = articleBlocks("```python\nprint(1)\n  # comment\n```\ntext");
  assert.ok(!blocks.some((b) => b.kind === "heading"), "the comment was drawn as a heading");
  assert.deepEqual(blocks, [
    { kind: "paragraph", text: "print(1)\n  # comment", code: true },
    { kind: "paragraph", text: "text" },
  ]);
  // lib/deepdive-answer.ts keeps the fences of an article that came without
  // its envelope. That article is still an article.
  for (const wrapped of ["```\n## Title\n- one\n\nBody\n```", "```markdown\n## Title\n- one\n\nBody\n```", "```\n## Title\n- one\n\nBody"]) {
    assert.deepEqual(articleBlocks(wrapped), [
      { kind: "heading", text: "Title" },
      { kind: "list", ordered: false, items: ["one"] },
      { kind: "paragraph", text: "Body" },
    ], wrapped);
  }
  assert.equal(articleOpening("```js\nlet a = 1;\n```\n## Title\nBody"), "Body");
  assert.equal(articleOpening("```js\nlet a = 1;\n```\n## Title"), "Title");
  assert.equal(articleOpening("```js\nlet a = 1;"), "let a = 1;");
});
