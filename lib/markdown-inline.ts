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
 * One line of a model's prose as the student should read it.
 *
 * `stripEmphasis`, then what that leaves and a sentence cannot mean: the bold
 * before a particle, backticks, and a leading `> `. A backtick is never an
 * operator, so every one goes and what it wrapped stays: `` `x = 2` `` is
 * `x = 2`.
 *
 * No dash is turned into anything here and `$…$` is not read. These screens
 * draw working, where `x - 3 = 7` has a minus in it, and a line that needed
 * nothing comes back byte for byte.
 */
export function proseLine(line: string): string {
  return boldInsideASentence(stripEmphasis(withoutQuoteMark(line)).replace(BOLD_BEFORE_A_PARTICLE, "$1")).replace(/`+/g, "");
}

/**
 * A thematic break: `---`, `***`, `___`, three or more of one mark with or
 * without spaces between them, and nothing else on the line. It separates two
 * sections and says nothing, so a renderer draws nothing for it.
 */
export function isRuleLine(line: string): boolean {
  return /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
}

/**
 * `# Title` to `###### Title`, or null.
 *
 * The space is required: `#3 is prime` is a sentence. `text` is what the
 * marker was in front of, with the closing `##` some models add taken off and
 * nothing else: it is still a line of the reply, and the caller cleans it with
 * `proseLine` like any other. A marker with nothing after it is not a heading.
 */
export function headingOf(line: string): { level: number; text: string } | null {
  const m = /^[ \t]*(#{1,6})[ \t]+(\S.*)$/.exec(withoutQuoteMark(line));
  if (!m) return null;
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
