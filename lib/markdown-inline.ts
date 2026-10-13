/**
 * Emphasis markers taken off a model's prose, without taking the maths with
 * them.
 *
 * Three screens draw a model's answer by hand rather than pull a markdown
 * parser into the browser bundle for a few line shapes: the photo solver's
 * worked solution (app/solve/page.tsx), the tutor's replies
 * (app/loading-wrapper.tsx), and pack study plans (app/pack/[id]/page.tsx). The
 * first two stripped every `[*][*]`, then every `[*]`; the third stripped runs
 * of them without asking what they meant. That is not "remove the emphasis
 * markers". It is "remove asterisks", and on these screens an asterisk is often
 * an operator.
 *
 * So a solution that the model wrote as
 *
 *     Step 2: multiply both sides by 3: 3 * (x + 2) = 15
 *     Area = 1/2 * b * h
 *     The mass is 5 * 10^3 kg
 *
 * reached the student as `3  (x + 2) = 15`, `Area = 1/2  b  h` and
 * `5  10^3 kg`. Every operator gone, nothing on screen saying anything had
 * been changed, and an equation in front of the student that is not the one
 * the model wrote — which is worse than an error, because it reads like an
 * answer and gets copied into homework. `2 ** 3` lost both of its stars to the
 * first pass and became `2  3`, an equally plausible and equally wrong sum.
 *
 * The rule here is the one the old code did not have: **an asterisk is a
 * delimiter only when it delimits something.** An opening marker is
 * immediately followed by a non-space character and a closing marker is
 * immediately preceded by one. This renderer is deliberately more
 * conservative than CommonMark as well: a marker beside a letter or number on
 * its outside is content. That is what stops the two operators in
 * `4*3 and 2*x` being mistaken for one long emphasis run. An asterisk that is
 * not half of a matched pair is the student's text and survives, including an
 * unclosed one: a reply cut off at its token ceiling (see
 * components/PartialAnswer.tsx) regularly ends part-way through a marker, and
 * showing a stray star is honest where deleting a multiplication sign is not.
 *
 * Underscores are deliberately left alone. `x_1`, `v_max` and `E_k` are
 * ordinary in this app's material and `_emphasis_` is rare in a model's prose,
 * so trading the first for the second is the wrong way round. This file is
 * about asterisks because that is what was being deleted.
 */
import { mathToPlain } from "./math-plain";
import { proseEmDashes } from "./prose-dashes";

/**
 * `**strong**`, and it runs first so that the two-star form is claimed before
 * the one-star form can read the pair as an empty emphasis.
 *
 * The content may itself contain a lone asterisk — `\*(?!\*)` — because
 * `**multiply 3 * 4**` is a bolded line of arithmetic and the operator inside
 * it belongs to the student. It is lazy so that two runs on one line stay two
 * runs rather than one that swallows the words between them.
 */
const STRONG = /(?<![\p{L}\p{N}])\*\*(?=\S)((?:[^*]|\*(?!\*))*?\S)\*\*(?![\p{L}\p{N}])/gu;

/**
 * `*emphasis*`.
 *
 * The opener may not touch a space or another asterisk on its inside, and the
 * content may not end with either. Those conditions are what a space-flanked
 * asterisk fails on both counts: it can never open a run (a space follows it)
 * and never close one (a space precedes it), so `3 * 4` comes out of here
 * exactly as it went in. The outside-boundary assertions protect the equally
 * ordinary unspaced form: neither star in `4*3 and 2*x` can open or close an
 * emphasis run through the prose between the two calculations. They also keep
 * this one-star pass from taking one star from each `**` in two exponentiations.
 * Unicode letter and number classes make that protection hold in every
 * supported language.
 */
const EM = /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*]*?[^\s*])\*(?![\p{L}\p{N}*])/gu;

/**
 * The line as the student should read it: emphasis unwrapped, everything else
 * — every character, in the order it arrived — left where it was.
 */
export function stripEmphasis(text: string): string {
  return text.replace(STRONG, "$1").replace(EM, "$1");
}

/**
 * The bold `stripEmphasis` leaves on purpose, taken off where the line is
 * prose.
 *
 * `stripEmphasis` will not close a run on a marker with a letter straight
 * after it, which is what keeps `2**3 and 4**5` two powers. Korean and
 * Japanese put the particle straight after the word, so a bolded term there is
 * always `**정답**은` and never came off: the student read the asterisks on
 * every bolded word of every reply. lib/model-json.ts has the same pair for
 * the quiz explanation; this is this file's own copy, because the screens that
 * draw through here also draw working, and it is stricter for that in two
 * places. The opener may not follow a closing bracket: `(a+b)**2 + (c)**d` is
 * two powers whose second happens to be raised to a letter. And the letter
 * after the close may not be one a variable is written in: `2 **3 and 4**x`
 * closes against an exponent, not a particle, and a particle is never Latin
 * or Greek.
 */
const BOLD_BEFORE_A_PARTICLE =
  /(?<![\p{L}\p{N}*)\]}])\*\*(?=[^\s*])([^*]*?[^\s*])\*\*(?=\p{L})(?![\p{Script=Latin}\p{Script=Greek}])/gu;

/**
 * The same bold, in a sentence with no spaces in it.
 *
 * Japanese does not put a space before the word either, so the opener sits
 * against a letter too: `これは**重要**です`.
 *
 * A power can sit there as well. `반지름**2 + 높이**2 = 25` is two of them
 * with the bases named in words, and read as one bold run it reached the
 * student as `반지름2 + 높이2 = 25`. What tells the two apart is what the
 * closing pair is against: an exponent is a number, a variable, a bracket, a
 * sign or a root, and what follows a bolded word in a sentence is none of
 * those. So the close may not be followed by one, and `답은**5**입니다` still
 * loses its marks because what follows that close is a particle.
 */
const BOLD_INSIDE_A_SENTENCE =
  /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])\*\*(?=[^\s*])([^*]*?[^\s*])\*\*(?![\p{N}\p{Script=Latin}\p{Script=Greek}(\[{+\-−√.])/gu;

/** A `**` with an exponent's first character after it: one that may be a power. */
const MAYBE_A_POWER = /\*\*[ \t]*[+\-−]?[\p{N}(]/u;

/**
 * `BOLD_INSIDE_A_SENTENCE`, on a line where it can tell which pairs are pairs.
 *
 * An odd number of `**` means one of them is not half of a pair. When one of
 * them may also be a power (`반지름**2는 중요하고**답**은 5`), pairing from the
 * left takes the power's operator as an opener, so that line is left as it
 * arrived. A reply cut off part-way through a marker has an odd count too and
 * no power in it, and its finished bold still comes off.
 */
function boldInsideASentence(line: string): string {
  const marks = line.split("**").length - 1;
  if (marks < 2 || (marks % 2 === 1 && MAYBE_A_POWER.test(line))) return line;
  return line.replace(BOLD_INSIDE_A_SENTENCE, "$1");
}

/**
 * What a quoted line starts with, when it is a quoted line.
 *
 * A model breaks a line of working before its relation, and that line starts
 * `> ` too: `> 5`, `> x - 4`, `> (x+1)`, `> √2`. Read off as a quote mark, the
 * inequality reached the student as `x - 4` with nothing saying a sign had
 * gone. So the mark is a quote only in front of what a sentence or a block
 * starts with, and anything else keeps it. A quote left with its `>` is a
 * stray mark; an inequality without one is a different statement.
 *
 * - a heading, a bullet whose item is not a number, an emphasis opener, a
 *   backtick, or nothing at all;
 * - a numbered step whose item opens with a word: `> 1. Divide both sides`.
 *   `> 1. 5` and `> 2) x` keep their mark, because a number and a full stop
 *   with more working after them can be the end of an inequality;
 * - a word: two or more letters, then no operator, bracket or digit before
 *   the space, and no operator opening what comes next. `Note: check`, `x를
 *   한쪽으로` and `これは重要です。` are words; `x - 4`, `xy - 4`, `ab = 3`
 *   and `sin(x)` are not. One or two Latin letters with nothing after them
 *   (`> ab`) are a product, not a sentence;
 * - one letter and then a word (`A common slip`, `x is positive`).
 */
const OPERATOR = String.raw`=+\-−*/^<>≤≥≠×÷`;
const QUOTED_START = new RegExp(
  "(?:" +
    [
      String.raw`$`,
      String.raw`#{1,6}[ \t]`,
      String.raw`[-*+•][ \t]+(?![+\-−.]?\p{N})\S`,
      String.raw`\p{Nd}{1,3}[.)][ \t]+\*{0,2}[\p{L}\p{M}]{2,}`,
      String.raw`\*{1,2}[^\s*]`,
      "`",
      String.raw`(?!\p{Script=Latin}{1,2}[ \t]*$)(?:\p{L}[ \t]+)?[\p{L}\p{M}]{2,}[^\s\p{N}()\[\]{}√${OPERATOR}]*(?:[ \t]*$|[ \t]+(?![${OPERATOR}]))`,
    ].join("|") +
    ")",
  "u",
);

/**
 * A blockquote marker at the start of a line: `> Note`, and `> > Note`.
 *
 * The space is required, and what follows has to be how a quoted line starts
 * (`QUOTED_START`): a relation a model broke the line before keeps its `>`.
 */
const QUOTE_MARK = new RegExp(String.raw`^[ \t]*(?:>[ \t]+)+(?=` + QUOTED_START.source + ")", "u");

/** The line without the `> ` a model quoted it with. Nothing else is touched. */
export function withoutQuoteMark(line: string): string {
  return line.replace(QUOTE_MARK, "");
}

/**
 * Bold closed against a digit: `**H**2O`, `**CO**₂`, `**x**²`.
 *
 * `stripEmphasis` will not close a run on a marker with a number after it, and
 * `BOLD_BEFORE_A_PARTICLE` only looks for a letter there, so the commonest
 * formula there is reached the student with four asterisks in it. What tells
 * this from a power is the opener. A power's `**` has its base against it
 * (`2**3`, `x**2`, `반지름**2`, `(a+b)**2`), or a number and a space
 * (`2 **x**5` is a tower with its spaces in the wrong place); this pair opens
 * after neither, holds letters and nothing else, and closes against the digit.
 * `\p{N}` is the subscripts and superscripts as well as 0 to 9.
 */
const BOLD_BEFORE_A_DIGIT =
  /(?<![\p{L}\p{N}*)\]}])(?<![\p{N})\]}][ \t]+)\*\*([\p{L}\p{M}]+)\*\*(?=\p{N})/gu;

/**
 * A line that is only a code fence, with or without the language word models
 * put after it: three or more backticks or tildes, `python`, `c++`, `f#`.
 * It is the wrapper and carries no sentence. One spelling, read by every
 * screen that draws a reply (lib/article-blocks.ts had its own).
 */
const FENCE = /^[ \t]*(?:`{3,}|~{3,})[ \t]*([\p{L}\p{N}_+#-]*)[ \t]*$/u;

/**
 * The language word of a fence line, lower-cased: `""` for a bare fence, and
 * null for a line that is not a fence. A quoted fence is still a fence.
 */
export function fenceWord(line: string): string | null {
  const m = FENCE.exec(withoutQuoteMark(line));
  return m ? m[1].toLowerCase() : null;
}

/** This line is only a code fence, with or without a language word. */
export function isFenceLine(line: string): boolean {
  return fenceWord(line) !== null;
}

/** A fence that says what is inside it is prose: its lines are read as usual. */
const PROSE_FENCE = new Set(["markdown", "md", "text", "txt", "plaintext", "plain"]);

/** What a line of a reply is, once its fences are read. */
export type FencePart = "fence" | "code" | "prose";

/**
 * Each line of a reply as a fence, a line of code between two fences, or
 * prose.
 *
 * A line between fences is code, and code is not markdown: `# comment` is not
 * a heading, `- 1` not a bullet, `***` not a rule. An opening fence carries a
 * language word or none; only a bare fence closes, so a fence with a word
 * inside a block is a line of that block. A fence that is never closed runs to
 * the end of the reply, which is what a reply cut off at its ceiling is.
 *
 * Two fences are wrappers and what they hold is still prose:
 *
 * - one that names prose (`markdown`, `text`), up to its bare close;
 * - a bare fence on the first line that closes on the last line, or is never
 *   closed. That is a model fencing its whole answer (lib/deepdive-answer.ts
 *   keeps such fences), and reading it as code would draw an article as one
 *   block of raw markdown. With fences between them, the outer pair is a
 *   wrapper only when the next fence opens a block of its own by naming a
 *   language; two bare fences and then more is a block and then more.
 */
export function fenceParts(lines: readonly string[]): FencePart[] {
  const words = lines.map(fenceWord);
  const fences: number[] = [];
  words.forEach((w, i) => { if (w !== null) fences.push(i); });
  const parts: FencePart[] = lines.map((_, i) => (words[i] === null ? "prose" : "fence"));
  if (!fences.length) return parts;

  const wrapper = new Set<number>();
  const first = lines.findIndex((l) => l.trim() !== "");
  if (fences[0] === first && words[first] === "") {
    let last = lines.length - 1;
    while (last > first && lines[last].trim() === "") last--;
    const closer = fences[fences.length - 1];
    if (fences.length === 1) wrapper.add(first);
    else if (
      fences.length % 2 === 0 && closer === last && words[closer] === "" &&
      (fences.length === 2 || words[fences[1]] !== "")
    ) {
      wrapper.add(first);
      wrapper.add(closer);
    }
  }

  const open: ("code" | "prose")[] = [];
  for (let i = 0; i < lines.length; i++) {
    const top = open[open.length - 1];
    const word = words[i];
    if (word === null || wrapper.has(i)) {
      if (word === null && top === "code") parts[i] = "code";
      continue;
    }
    if (top === "code") {
      if (word === "") open.pop();
      else parts[i] = "code";
    } else if (top === "prose" && word === "") open.pop();
    else open.push(PROSE_FENCE.has(word) ? "prose" : "code");
  }
  return parts;
}

/**
 * One line of a model's prose as the student should read it.
 *
 * `stripEmphasis`, then what that leaves and a sentence cannot mean: the bold
 * before a particle or against a digit, backticks, and a leading `> `. A
 * backtick is never an operator, so every one goes and what it wrapped stays:
 * `` `x = 2` `` is `x = 2`. A line that is only a code fence says nothing, and
 * its language word is not a sentence: it comes back empty.
 *
 * LaTeX is written out first (`mathToPlain`: `\( x^2 \)` is `x²`), before any
 * star or underscore is read as emphasis, because nothing on these screens
 * draws it and a student would read the backslashes. A caller never passes a
 * line of code inside a fence, so a program keeps its `$` and its `\n`.
 *
 * Last, an em dash that joins two thoughts becomes the comma it stood in for
 * (`proseEmDashes` in lib/prose-dashes.ts, the rule the quiz's explanation
 * was already read by, without its en dash and its `--`). The tutor, /solve,
 * a deep dive and a card all come through here and drew `the cell — it adds a
 * phosphate — so` with both dashes while the quiz beside them had none. These
 * screens draw working and code too, so an en dash is never read here: it is
 * what a minus and a range are typed with, and `sin A – sin B` is not `sin A,
 * sin B`. Nor is `--`: the backticks are already off when the dashes are
 * read, and `git checkout -- file.txt` is not `git checkout, file.txt`. A
 * lone hyphen is never read either (`x - 3 = 7`), and a minus or a bond
 * written with an em dash stays (`ΔH — TΔS`, `C—H`). A line with no em dash
 * in it comes back byte for byte.
 */
export function proseLine(line: string): string {
  return dashesAsProse(marksOff(line));
}

/**
 * `proseLine` for a line between two code fences on a screen that draws only
 * words (a card face, a pack's summary): the marks come off as they always
 * did there, and its dashes are left as typed: an em dash in a program is
 * part of a string or a comment, never an aside.
 */
export function codeLineAsProse(line: string): string {
  if (isRuleLine(line)) return "";
  return marksOff(headingOf(line)?.text ?? line);
}

/**
 * The dash rule, and the dash a line is left ending on. A reply drawn while
 * it streams ends on `the cell —` for a moment, and so does a line the model
 * broke after its dash: an em dash after a word with nothing behind it joins
 * nothing, and goes. Read from the end by hand, so a long run of spaces is
 * walked once.
 */
function dashesAsProse(line: string): string {
  if (!line.includes("\u2014")) return line;
  const out = proseEmDashes(line);
  let end = out.length;
  while (end > 0 && isBlank(out.charCodeAt(end - 1))) end--;
  if (end < 2 || out.charCodeAt(end - 1) !== 0x2014) return out;
  let word = end - 1;
  while (word > 0 && isBlank(out.charCodeAt(word - 1))) word--;
  return word > 0 && ENDS_A_WORD.test(out[word - 1]) ? out.slice(0, word) : out;
}

function isBlank(code: number): boolean {
  return code === 32 || code === 9 || code === 13 || code === 0xa0;
}

/** A letter, a mark on one, or what closes a bracket or a quote. */
const ENDS_A_WORD = /[\p{L}\p{M}\p{Pe}\p{Pf}]/u;

/** `proseLine` before its dashes are read. */
function marksOff(line: string): string {
  if (isFenceLine(line)) return "";
  const unwrapped = stripEmphasis(mathToPlain(withoutQuoteMark(line)))
    .replace(BOLD_BEFORE_A_PARTICLE, "$1")
    .replace(BOLD_BEFORE_A_DIGIT, "$1");
  return boldInsideASentence(unwrapped).replace(/`+/g, "");
}

/**
 * A thematic break: `---`, `***`, `___`, three or more of one mark with or
 * without spaces between them, and nothing else on the line. It separates two
 * sections and says nothing, so a renderer draws nothing for it.
 */
export function isRuleLine(line: string): boolean {
  return /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
}

const STARTS_LOWER_CASE = /^\p{Ll}/u;

/**
 * `# Title` to `###### Title`, or null.
 *
 * The space is required: `#3 is prime` is a sentence. `text` is what the
 * marker was in front of, with the closing `##` some models add taken off and
 * nothing else: it is still a line of the reply, and the caller cleans it with
 * `proseLine` like any other. A marker with nothing after it is not a heading.
 *
 * One `#` in front of a lower-case word is the number sign: `# of protons in
 * carbon` is a card face, and as a heading it read "of protons in carbon".
 * A title opens with a capital, a numeral or a script that has no case, and
 * `##` and deeper are never a count.
 */
export function headingOf(line: string): { level: number; text: string } | null {
  const m = /^[ \t]*(#{1,6})[ \t]+(\S.*)$/.exec(withoutQuoteMark(line));
  if (!m) return null;
  if (m[1].length === 1 && STARTS_LOWER_CASE.test(m[2])) return null;
  const text = m[2].replace(/[ \t]+#+[ \t]*$/, "").trim();
  return text ? { level: m[1].length, text } : null;
}

/**
 * A line of a reply where only its words are drawn, as on /solve's hint: a
 * heading is its text, a rule is nothing, anything else is `proseLine`. One
 * line in, one line out, so a field keeps the line breaks it arrived with.
 */
export function lineAsProse(line: string): string {
  if (isRuleLine(line)) return "";
  return proseLine(headingOf(line)?.text ?? line);
}
