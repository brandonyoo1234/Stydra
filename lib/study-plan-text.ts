/**
 * Finding the day headings in a study plan, in a plan written in any of the
 * ten languages this app ships in.
 *
 * The plan is prose from a model, and the only structure it has is the shape
 * the prompt asked for. app/api/study-plan/route.ts asks for each day to open
 * on its own line as `Day N: [date label]`, and then appends
 * `languageInstruction`, whose text is CRITICAL LANGUAGE REQUIREMENT: write
 * every sentence in the student's language. Both instructions are obeyed. What
 * comes back for a Spanish student is `Día 1: lunes 18 de agosto`, for a
 * Japanese one `1日目：8月18日(月)`, for a Sinhala one `දින 1: …`.
 *
 * Until w45 the prompt asked for `Day N — [Date label]: [2-3 concrete tasks]`,
 * and a plan is stored on the student's device and re-read every day until the
 * exam, so plans in that older shape (`Día 1 — lunes 18 de agosto: …`) are
 * still out there and still have to be read as headings. They are: the dash is
 * one separator among several below, and it was never load-bearing.
 *
 * The pack screen used to find those headings with `/^day\s*\d/i` — the English
 * word, spelled out. That predicate is true for exactly one of the ten locales,
 * so nine out of ten students got a plan with no headings in it at all: seven
 * days of tasks run together as one wall of muted body text, no pill, no break,
 * nothing saying where Tuesday starts. It was not a missing translation, which
 * a student can at least recognise; it was the document losing its shape, which
 * reads as the app having nothing to say about how the week is divided. The
 * line directly above it — "Day 2 of 5", drawn from `planDay` — was in their
 * language the whole time, which is the contradiction that makes it a defect
 * rather than a rough edge.
 *
 * There is no list of translations to reach for here, because the words are the
 * model's and not the dictionary's: the same locale can come back with "Día",
 * "DÍA" or "Día 1" spelled inside a bold run, and a table of ten nouns would be
 * a table that is wrong the first time a model phrases it differently. So this
 * reads the structure instead, and the structure is the part the prompt fixed:
 * a heading opens with a short label that carries the day's number, and then a
 * separator, and then the rest of the line. "Day 1 —", "Día 1 —", "第1天 —",
 * "1일차 —" are all that shape. A task line is not: it is either a bullet, or a
 * numbered item, or a sentence, and a sentence does not put a separator six
 * characters in.
 *
 * The two ceilings below are what "short label" means, and they are what keeps
 * this from claiming a day it hasn't got. `Chapter 3: mitosis` has a digit and
 * a separator; it has seven letters in front of the separator, and no locale
 * writes the word for "day" in seven. `20 - 30 cards` has a digit and a
 * separator and no letters at all. Both are body text and both are left as body
 * text.
 */

import { stripEmphasis } from "./markdown-inline";
import { mathToPlain } from "./math-plain";
import { proseEmDashes } from "./prose-dashes";
import { rowText, tableLines, tableRow } from "./table-row";

/**
 * What may stand between a day's label and the rest of its line.
 *
 * The prompt asks for a colon and used to ask for an em dash, and the models
 * mostly give what is asked, but "mostly" is not a thing to build a parse on:
 * a plain hyphen, an en dash and a colon all turn up, and Chinese and Japanese output uses the fullwidth colon because
 * that is the colon in those scripts. The first one to appear is the one that
 * ends the label, which is why `Dia 1 — segunda-feira, …` is read at the dash
 * and not at the hyphen inside the weekday.
 */
const SEPARATORS = ["—", "–", "―", ":", "：", "-"];

/**
 * How long a day label may be, in characters.
 *
 * Long enough for "Jour 1 " and "දින 1 " with the space the dash sits after,
 * short enough that a sentence which happens to contain a colon does not read
 * as a label. Counted in code points rather than UTF-16 units, because half of
 * these locales are outside the BMP's easy part and `"දින".length` is not the
 * number of characters anybody means.
 */
const MAX_LABEL_CHARS = 14;

/**
 * How many letters a day label may contain.
 *
 * The word for "day" is short in all ten: Day, Día, Jour, Dia, Tag, दिन, දින,
 * 天, 日目, 일차 — four letters at the outside, and this allows five. What it
 * rules out is the other kind of line that opens with a word and a number,
 * `Chapter 3:` and `Capítulo 3:` and `Kapitel 3:`, where the noun names the
 * material and not the day. Marks and digits are not letters, so the Devanagari
 * matra in "दिन" and the Sinhala vowel sign in "දින" cost nothing here.
 *
 * A ceiling is the honest tool for this and not a sharp one: a short noun in
 * front of a number is the same shape as a day in front of a number, and in an
 * abugida a short noun can be short in letters too. What is being traded is one
 * stray pill on a line that opens like a heading against nine languages in ten
 * losing every pill they have, and it is not a close trade.
 */
const MAX_LABEL_LETTERS = 5;

/**
 * Markdown the model wraps a heading in, which is decoration and not content.
 *
 * `**Day 1 — Monday**` and `## Day 1 — Monday` are both a day heading, and the
 * old English-only predicate missed even the English ones because it tested the
 * line from its first character. A leading `-` is deliberately not stripped: on
 * a bullet it is the first thing on the line, which makes the label empty, and
 * an empty label is how a bullet gets rejected.
 */
const LEADING_DECORATION = /^[\s*_#>]+/u;
const TRAILING_DECORATION = /[\s*_#]/u;

/**
 * The line without the decoration it ends on. Walked back from the end one
 * character at a time: `/[\s*_#]+$/` starts again at every space in a line,
 * and a long run of spaces that does not reach the end is then read once per
 * space in it.
 */
function withoutTrailingDecoration(text: string): string {
  let end = text.length;
  while (end > 0 && TRAILING_DECORATION.test(text[end - 1])) end--;
  return text.slice(0, end);
}

/** A numbered task — `1. Review chapter 3`, `2) 復習` — which opens with a digit. */
const NUMBERED_ITEM = /^\p{Nd}+[.)]/u;

/** Where the first separator on the line is, or -1 when it has none. */
function firstSeparator(text: string): number {
  let cut = -1;
  for (const separator of SEPARATORS) {
    const at = text.indexOf(separator);
    if (at !== -1 && (cut === -1 || at < cut)) cut = at;
  }
  return cut;
}

/**
 * Whether this line of a generated study plan begins a day.
 *
 * Language-independent by construction: it asks where the line's first
 * separator is, how much is in front of it, and whether that much contains the
 * day's number. Nothing in it is spelled in a particular language, so a plan
 * generated in Sinhala is read the same way as one generated in English.
 */
export function isPlanDayHeading(line: string): boolean {
  const text = withoutTrailingDecoration(line.replace(LEADING_DECORATION, ""));
  if (text === "" || NUMBERED_ITEM.test(text)) return false;

  const cut = firstSeparator(text);
  // `cut === 0` is a bullet: the separator is the whole of the label.
  if (cut <= 0) return false;

  const label = [...text.slice(0, cut)];
  if (label.length > MAX_LABEL_CHARS) return false;
  if (!label.some((c) => /\p{Nd}/u.test(c))) return false;

  const letters = label.filter((c) => /\p{L}/u.test(c)).length;
  return letters > 0 && letters <= MAX_LABEL_LETTERS;
}

/**
 * A rule a model draws between days: `---`, `***`, `___`, `===`, or a run of
 * dashes of any length. Three marks at least, and nothing else on the line.
 */
const RULE_LINE = /^\s*(?:[-*_=—–―─]\s*){3,}$/u;

/** `## `, `> ` and any run of the two a line opens with. */
const HEADING_OR_QUOTE = /^\s*(?:(?:#{1,6}|>)\s*)+/u;

/** A bullet: a marker and the space after it. `-5` and `*x*` are not bullets. */
const BULLET = /^\s*[-•*]\s+/u;

/**
 * Bold with a letter straight after it. `stripEmphasis` leaves that pair on
 * purpose, so `2**3 and 4**5` stay two powers; but Korean and Japanese put the
 * particle straight after the word, so a bolded term there is always
 * `**전자전달계**를`. A plan is prose and never a line of working, so here the
 * pair is bold. The same reading as `plainProse` in lib/model-json.ts.
 */
const BOLD_BEFORE_A_PARTICLE = /(?<![\p{L}\p{N}*])\*\*(?=[^\s*])([^*]*?[^\s*])\*\*(?=\p{L})/gu;

/**
 * The dash a day label ends on, when the label ends on one: an em or en dash
 * with or without spaces round it, or a hyphen with a space on each side. A
 * hyphen without them is a range (`Day 1-2`) or part of a word, and stays.
 */
const LABEL_DASH = /^(?:\s*[—–―]\s*|\s+-\s+)/u;

/**
 * One line with the markdown taken off, the bullet too unless told to keep it.
 * LaTeX is written out before a star is read as emphasis, the order
 * `proseLine` in lib/markdown-inline.ts uses.
 */
function plainLine(line: string, keepBullet: boolean): string {
  let text = line.replace(HEADING_OR_QUOTE, "");
  if (!keepBullet) text = text.replace(BULLET, "");
  return stripEmphasis(mathToPlain(text))
    .replace(BOLD_BEFORE_A_PARTICLE, "$1")
    .replace(/`+/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** A day heading with the dash after its label turned into a colon. */
function colonAfterLabel(heading: string): string {
  const cut = firstSeparator(heading);
  if (cut <= 0) return heading;
  // A spaced hyphen is found at the hyphen, so its leading space is label.
  const labelEnd = heading.slice(0, cut).trimEnd().length;
  const dash = LABEL_DASH.exec(heading.slice(labelEnd));
  if (!dash) return heading;
  return `${heading.slice(0, labelEnd)}: ${heading.slice(labelEnd + dash[0].length)}`.trimEnd();
}

/**
 * A generated study plan as plain text, which is what the screen draws it as.
 *
 * The prompt asks for plain text, no markdown and no dashes, and a prompt is a
 * request. When it is not honoured the pack screen has no renderer to hide
 * that: it prints `## Day 1 — Monday`, `# Study plan for Biology` and `---` as
 * typed, on a plan the student re-reads every day until the exam. So the route
 * runs the reply through here before it answers.
 *
 * Per line: a heading or quote marker, a bullet, emphasis markers and
 * backticks come off, and a line that is only a rule is dropped. On a day
 * heading, the dash after the label becomes a colon, so `Day 1 — Monday` reads
 * `Day 1: Monday` whichever way the model wrote it. Nothing is reworded and no
 * line is merged with another.
 *
 * Which lines are days does not change. A line that opened a day before still
 * does after (or it is passed through as it came), and a line that did not is
 * not made into one: `- Step 2: recall` keeps its hyphen, because without it
 * the screen would draw a day pill round a task.
 */
export function plainPlan(text: string): string {
  const lines = text.split("\n");
  // A rule ends a table as it ends anything else, and is never a row of one.
  const table = text.includes("|") ? tableLines(lines.map((line) => (RULE_LINE.test(line) ? null : line))) : null;
  const out: string[] = [];
  lines.forEach((raw, i) => {
    const at = table?.[i] ?? null;
    if (at?.kind === "separator") return;
    const line = settled(at ? rowAsLine(raw, at.cells) : raw);
    if (line !== null) out.push(line);
  });
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * A table row as one line, its cells joined by a middle dot. Which lines are
 * days does not change here either: a row that would read as a day heading
 * only once its bars are off, or stop reading as one, is not printed as a row.
 * It goes on as the line it came as, and is cleaned the way it was before a
 * table was read here.
 */
function rowAsLine(raw: string, cells: readonly string[]): string {
  const text = rowText(cells, (cell) => plainLine(cell, false));
  return isPlanDayHeading(text) === isPlanDayHeading(raw) ? text : raw;
}

/** How many times a line is cleaned at most; see `settled`. */
const MAX_PASSES = 8;

/**
 * One line cleaned until cleaning it again changes nothing, or null for a line
 * that is dropped.
 *
 * One pass is not the end of it: `**a **nested** b**` loses its inner pair on
 * the first and its outer pair on the second, and `- # Title` its bullet and
 * then its heading mark. A plan is cleaned by the route and again every time
 * the stored copy is read (lib/study-plan-store.ts), so a line that needed two
 * passes showed its stars on the first view and lost them after a reload. The
 * answer has to be the one a second call leaves alone.
 */
function settled(raw: string): string | null {
  let line = raw;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    // A rule, or what is left of a table's line of dashes once its stars are off.
    if (RULE_LINE.test(line) || tableRow(line)?.length === 0) return null;
    const next = cleaned(line);
    if (next === line) break;
    line = next;
  }
  return line;
}

/**
 * One pass over one line.
 *
 * Its em dashes are read last (`proseEmDashes` in lib/prose-dashes.ts, the
 * rule the tutor is read by: an en dash in a task is as often a range, `Mon –
 * Wed: review cards`, and `--` an option, and both stay), after the dash a day
 * label ends on has become its colon: `Day 1 — Glycolysis — the ten steps`
 * reads `Day 1: Glycolysis, the ten steps`, and is still a day. A task read
 * `Recall the cycle — out loud — twice` on a plan the student opens every day.
 * Which lines are days does not change here either: where the comma would
 * make a day of a task or a task of a day, the line keeps its dash.
 *
 * A plan has no code block to spare: the fences round one were always taken
 * off here with every other backtick, and the stored copy is cleaned again on
 * each read, when nothing says which lines they stood round. So every line is
 * read, the first time and each time after, and the answer does not move:
 * which is one reason `--` is never read, since a second reading could not
 * tell `git checkout -- file.txt` from an aside once its backticks were gone.
 */
function cleaned(raw: string): string {
  const wasDay = isPlanDayHeading(raw);
  let line = plainLine(raw, false);
  if (wasDay) {
    line = colonAfterLabel(line);
    if (!isPlanDayHeading(line)) line = raw.trim();
  } else if (isPlanDayHeading(line)) {
    line = plainLine(raw, true);
  }
  const read = proseEmDashes(line);
  return read === line || isPlanDayHeading(read) !== isPlanDayHeading(line) ? line : read;
}
