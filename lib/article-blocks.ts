/**
 * The shape of a deep-dive article, read from its markers rather than its words.
 *
 * A deep dive is the longest document this app puts on a screen — 500 to 750
 * words, a month's Pro count spent on it, and saved to the `deepdives` table so
 * the student reads the same one back for as long as the account keeps it. It
 * was drawn as `content.split("\n\n").map(para => <p>{para}</p>)`, which is not
 * a renderer: it is a paragraph splitter standing in for one.
 *
 * Two things happened to a student because of that, and the second is the one
 * that matters.
 *
 * The visible one is the markup. The three other screens that show this model's
 * prose — the photo solver, the tutor and the pack study plan — all draw it a
 * line at a time and run it through `stripEmphasis`, because a model asked for
 * an article about photosynthesis ends it with `**Key takeaway:** …` whatever
 * the prompt said about plain paragraphs. On this screen those markers reached
 * the reader as characters: literal asterisks in the body, a literal `##` in
 * front of a section, and — on the branch of lib/deepdive-answer.ts that keeps
 * a model's prose when it skipped the JSON envelope, fences and all — a line
 * reading ``` at the top of the article and again at the bottom.
 *
 * The one that changes the document is the newline. HTML collapses a newline to
 * a space, so every line the model separated with a single `\n` was drawn as
 * one running line: a three-item list came out as `- Light is absorbed - The
 * electron is excited - ATP is made`, one sentence long, and a heading was
 * glued to the front of the paragraph under it. The article did not lose its
 * formatting; it lost its structure, which is the part that says which of those
 * three things happens first. That is the same harm lib/study-plan-text.ts was
 * written for, arriving by a different road.
 *
 * So the structure is read here, once, out of the markers — `#`, `-`, `1.`, a
 * blank line, a fence — and never out of a word. Nothing in this file is
 * spelled in a language. An article written in Sinhala has the same shape as
 * the same article written in English, because the shape is in the punctuation
 * the model reaches for in every one of the ten, and a renderer that looked for
 * "Summary" or "Key takeaway" would have found the structure of exactly one
 * language and flattened the other nine.
 *
 * Nothing here deletes a sentence. Markers are dropped once they have been read
 * — that is what reading them means — and a fence on a line of its own is
 * dropped because it is the wrapper the model drew around the article rather
 * than anything it wrote. Every other character the student was sent survives
 * into a block, in the order it arrived, including the asterisks that are
 * multiplication signs: see lib/markdown-inline.ts, which is the reason this
 * file unwraps emphasis through that file rather than deleting every asterisk
 * it can find. `proseLine` there is the unwrap plus the marks a sentence
 * cannot mean: backticks, and the bold in `**미토콘드리아**는`, which a Korean
 * or Japanese particle sits against and the plain unwrap leaves on purpose.
 */

import { fenceParts, isRuleLine, proseLine, withoutQuoteMark } from "./markdown-inline";
import { rowText, tableLines } from "./table-row";

export type ArticleBlock =
  | { kind: "heading"; text: string }
  /**
   * `code` is set on the lines a fenced block held. They are a paragraph so
   * that the screen draws them with the breaks and the indentation they came
   * with, and they were never read as markdown: a `# comment` in them is not a
   * heading and a `- 1` is not a bullet.
   */
  | { kind: "paragraph"; text: string; code?: true }
  /**
   * Consecutive items of one kind, kept together so the article can be drawn
   * with a real list element and list spacing. A bullet after a numbered item
   * starts a second list rather than joining the first — two different markers
   * are two different lists, and merging them would make up an ordering the
   * model did not write.
   */
  | { kind: "list"; ordered: boolean; items: string[] };

/**
 * `## Section`, and `###### ` too. The space is required: `#3 is prime` is a
 * sentence about a number, and a heading marker that does not separate itself
 * from its heading is not one this file will claim.
 */
const HEADING = /^[ \t]*#{1,6}[ \t]+(\S.*)$/;

/**
 * A whole line wrapped in `**`, which is how a model writes a section title
 * when it has been told to return plain paragraphs. `.trim()`ed first, so
 * trailing spaces do not hide it. `(.+)` rather than `(.*)`, because `****` is
 * four asterisks and not an empty heading.
 */
const BOLD_LINE = /^\*\*(.+)\*\*$/;

/**
 * `- item`, `* item`, `• item`. The space is required for the same reason it is
 * on the heading, and it is what keeps `-5 °C is the freezing point` a
 * sentence. The list of markers is short on purpose: an em dash opening a line
 * is ordinary prose in several of these languages, and a renderer that read it
 * as a bullet would put a dot in front of a sentence in nine of them.
 */
const BULLET = /^[ \t]*[-*•][ \t]+(\S.*)$/;

/**
 * `1. item`, `2) item`, and the same in any script's digits — `\p{Nd}`, because
 * a Devanagari or Sinhala article may number its steps in its own numerals and
 * `[0-9]` would read those as prose.
 *
 * The numeral is kept in the item's text. It is the model's numbering, not
 * ours: a list that skips from 2 to 4 is a list that skips, and renumbering it
 * on the way to the screen would state something about the article that the
 * article does not say.
 */
const NUMBERED = /^[ \t]*(\p{Nd}{1,3}[.)][ \t]+\S.*)$/u;

/** A quote mark with nothing quoted: the blank line inside a blockquote. */
const QUOTE_ONLY = /^[ \t]*>[ \t]*$/;

/** Nothing but whitespace: the end of a paragraph, and not a block of its own. */
const BLANK = /^\s*$/;

/**
 * A line that is nothing but markers: `-`, `---`, `***`, `#`, `###`, `1.`, an
 * `___` rule. A marker is a marker because of what follows it, and one with
 * nothing after it delimits nothing — the same reading lib/markdown-inline.ts
 * gives an asterisk. These lines end a paragraph and carry none of their own;
 * printing the leftover character was how a thematic break the model drew
 * between two sections arrived on the screen as a sentence reading `---`.
 *
 * Only the run-on forms are listed, so nothing here can swallow a sentence:
 * `-5 °C` has digits after the dash and `#3` has one after the hash, and
 * neither is only a marker.
 */
const MARKER_ONLY = /^[ \t]*(?:#{1,6}|[-*\u2022_]+|\p{Nd}{1,3}[.)])[ \t]*$/u;

/**
 * The article as blocks, in the order the model wrote them.
 *
 * Lines that carry no marker gather into one paragraph until a blank line, a
 * fence or a marker ends it, and they are joined with the newline they arrived
 * with rather than a space — a break inside a paragraph is the model's, and in
 * a language that does not put spaces between words, swapping one for the other
 * is a space in the middle of a sentence. The screen draws a paragraph
 * `whitespace-pre-wrap` so that break is what the reader sees.
 *
 * A fence is read by `fenceParts` in lib/markdown-inline.ts, the one reading
 * every screen shares. The fence line itself ends a paragraph and carries
 * nothing. What it wraps is prose when the fence is the wrapper a model drew
 * around its whole article, and code otherwise: one paragraph marked `code`,
 * its lines as written.
 *
 * A table is read by lib/table-row.ts, strictly, so a sentence with a pipe in
 * it stays a sentence. Its rows are one paragraph of their own, a row to a
 * line with the cells joined by a middle dot, and the line of dashes under the
 * header is dropped: no grid, and nothing a narrow screen could not wrap.
 *
 * @param content the article as stored in `deepdives.content`, or as it has
 *   just come back from the model. Anything at all: an empty string, one line,
 *   or a document with no markers in it, which is the common case and comes
 *   back as one paragraph per blank-line-separated chunk, exactly as before.
 */
export function articleBlocks(content: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  let paragraph: string[] = [];

  const closeParagraph = () => {
    const text = paragraph.join("\n").trim();
    paragraph = [];
    if (text) blocks.push({ kind: "paragraph", text });
  };

  const addItem = (ordered: boolean, item: string) => {
    const last = blocks[blocks.length - 1];
    if (last?.kind === "list" && last.ordered === ordered) last.items.push(item);
    else blocks.push({ kind: "list", ordered, items: [item] });
  };

  let code: string[] | null = null;
  const closeCode = () => {
    if (!code) return;
    // Blank lines off both ends; the indentation of the first line stays,
    // because the lines under it are indented against it.
    while (code.length && BLANK.test(code[0])) code.shift();
    while (code.length && BLANK.test(code[code.length - 1])) code.pop();
    if (code.length) blocks.push({ kind: "paragraph", text: code.join("\n"), code: true });
    code = null;
  };

  const lines = content.split(/\r?\n/);
  const parts = fenceParts(lines);
  // A `> ` in front of a line is the model setting a note apart, and the
  // note is the line. Read off first, so a quoted bullet is still a bullet
  // and a quoted heading still a heading.
  const unquoted = lines.map((sent, i) => (parts[i] === "prose" ? withoutQuoteMark(sent) : null));
  const table = tableLines(unquoted);
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const sent = lines[i];
    // A table's rows are a paragraph to themselves: the sentence above the
    // header is not its first row, and the one below is not its last.
    if (inTable !== (table[i] != null)) {
      closeParagraph();
      inTable = !inTable;
    }
    if (parts[i] === "code") {
      closeParagraph();
      (code ??= []).push(sent.trimEnd());
      continue;
    }
    closeCode();
    if (parts[i] === "fence") {
      closeParagraph();
      continue;
    }
    const line = unquoted[i] ?? "";
    const row = table[i];
    if (row) {
      const text = row.kind === "row" ? rowText(row.cells, proseLine) : "";
      if (text) paragraph.push(text);
      continue;
    }
    if (BLANK.test(line) || MARKER_ONLY.test(line) || isRuleLine(line) || QUOTE_ONLY.test(line)) {
      closeParagraph();
      continue;
    }

    const heading = HEADING.exec(line) ?? BOLD_LINE.exec(line.trim());
    if (heading) {
      closeParagraph();
      const text = proseLine(heading[1]).trim();
      if (text) blocks.push({ kind: "heading", text });
      continue;
    }

    const bullet = BULLET.exec(line);
    if (bullet) {
      closeParagraph();
      const text = proseLine(bullet[1]).trim();
      if (text) addItem(false, text);
      continue;
    }

    const numbered = NUMBERED.exec(line);
    if (numbered) {
      closeParagraph();
      const text = proseLine(numbered[1]).trim();
      if (text) addItem(true, text);
      continue;
    }

    // Trimmed, like every marker line is by the captures above: a paragraph is
    // drawn `whitespace-pre-wrap` so that the model's own line breaks reach the
    // reader, and that same setting would otherwise put the two spaces in front
    // of a wrapped continuation line on the screen as an indent nobody wrote.
    paragraph.push(proseLine(line).trim());
  }

  closeCode();
  closeParagraph();
  return blocks;
}

/**
 * The two lines of the article shown under its title on the saved shelf.
 *
 * The shelf drew `content.split("\n\n")[0]`, which is the first chunk of the
 * document whatever that chunk is — so a dive whose article opens with a fence
 * was listed as ``` , and one that opens with its own heading was listed under
 * that heading twice, since the card prints `dive.title` directly above. The
 * first paragraph is the sentence a reader can tell two saved dives apart by,
 * so it is the first paragraph that is shown (a sentence, not the lines of a
 * code block), and the first block of any kind only when the article has no
 * paragraph in it at all.
 */
export function articleOpening(content: string): string {
  const blocks = articleBlocks(content);
  for (const b of blocks) if (b.kind === "paragraph" && !b.code) return b.text;
  const first = blocks.find((b) => !(b.kind === "paragraph" && b.code)) ?? blocks[0];
  if (!first) return "";
  return first.kind === "list" ? first.items[0] : first.text;
}
