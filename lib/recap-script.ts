/**
 * A Podcast Recap script as plain spoken paragraphs.
 *
 * The recap is the one answer in the app that is read twice: aloud by the
 * browser's voice, and on screen underneath the player, where it is also the
 * whole product on a device with no voice for the language. lib/speech.ts
 * takes the markdown characters off before it speaks, so the ear was always
 * protected. The eye was not: the script was printed in one `<p>` exactly as
 * the model wrote it, so its paragraph breaks collapsed into a wall and a
 * student read `**[INTRO]** ## Part one Today we cover *photosynthesis*.` on
 * the screen a buyer judges Max by.
 *
 * One function for every place a script is taken in (the route that writes
 * it, the screen that shows it, the call that speaks it), so the three cannot
 * drift: what is shown is what is stored is what is read aloud. It is safe to
 * run twice, which is what lets a recap kept before this file existed be
 * cleaned when it is opened and a new one be cleaned at the route and again
 * on arrival without changing.
 *
 * `plainProse` (lib/model-json.ts) does the markdown. What is added here is
 * what only a script has: the stage furniture a model writes when it is asked
 * for a podcast.
 */

import { plainProse } from "./model-json";

/**
 * A line that is nothing but a stage direction: `[INTRO]`, `[Upbeat music]`,
 * `(pause)`, `[인트로]`, and the same inside emphasis the markdown pass leaves
 * alone, `_[music]_`.
 *
 * Whole lines only, and words only. A bracket inside a sentence stays, a line
 * that opens with a bracket and goes on to say something stays, and so does a
 * line with a digit or a sign in it, because in this app's material `[H+]` is
 * a concentration and `(a + b)` is the working.
 */
const STAGE_LINE = /^\s*[*_]{0,3}(?:\[[\p{L}\p{M}\s'’.,:!-]{1,48}\]|\(([\p{L}\p{M}\s'’.,:!-]{1,48})\))[*_]{0,3}\s*:?\s*$/u;

/**
 * What a parenthesised line ends in when it is a sentence the script says,
 * `(That is all you need.)`, and not a direction: `(pause)`, `(pause...)`.
 * A line ending in `?` or `。` never reads as a direction in the first place.
 */
const ENDS_A_SENTENCE = /(?<![.!])[.!]$/;

/** True for a line that is a stage direction and nothing else. */
function isStageLine(line: string): boolean {
  const m = STAGE_LINE.exec(line);
  if (!m) return false;
  return !(m[1] !== undefined && ENDS_A_SENTENCE.test(m[1].trim()));
}

/**
 * A line that is only a rule: `---`, `***`, `___`, `———`, `* * *`, or a pair
 * of emphasis markers left with nothing between them.
 */
const RULE_LINE = /^\s*(?:[-*_—–=~]\s*){2,}$/;

/**
 * The `> ` a quoted line opens with: the sign, a space, and then words. Or
 * the sign alone on a line, which is the blank line inside a quote.
 *
 * A `>` is also "greater than", and in this app's material a line can open
 * with one: `> 7.45 is alkalosis` under `pH:`, `>= 90 is an A`, `>5 mmol/L is
 * high`. So the sign stays when nothing separates it from what follows, and
 * when what follows is a number, an amount, or another comparison. A quoted
 * line that opens with a figure keeps its mark; that is the cheaper mistake.
 */
const QUOTE_MARK = /^\s*(?:>[ \t]+)*>(?:[ \t]*$|[ \t]+(?![-+−±~\u2248.]?[ \t]*[\p{N}$€£¥₩]|[<>=≤≥]))/u;

/**
 * The words a script puts in front of a turn, in the languages the app is in.
 *
 * A short list on purpose: the one or two words a model asked for a podcast
 * in that language writes for the person speaking. Every one of them can also
 * open a real sentence in a note ("Narrador: quien cuenta la historia"), which
 * is why being on the list is not enough to be taken off. See
 * `stripSpeakerLabels`.
 */
const SPEAKER_WORDS = [
  // en
  "host", "narrator", "speaker",
  // ko
  "진행자", "사회자", "호스트", "내레이터",
  // ja
  "ホスト", "司会", "ナレーター",
  // zh
  "主持人", "旁白",
  // es, pt
  "presentadora?", "narradora?", "apresentadora?",
  // fr
  "animateur", "animatrice", "narrateur", "narratrice",
  // de
  "moderator(?:in)?", "sprecher(?:in)?", "erzähler(?:in)?",
  // hi
  "होस्ट", "सूत्रधार",
  // si
  "සත්කාරක", "නිවේදක",
].join("|");

/** The space French puts before a colon, when there is one. */
const BEFORE_COLON = "[ \\u00A0\\u202F]?";

/**
 * One label, with what makes it a label and not a word: nothing between it
 * and its colon but a number (`Host 1:`), and a space or the end of the line
 * after an ASCII colon. `Speaker of the House:` is not one, nor is `A host:`.
 */
const ONE_LABEL = `(?:${SPEAKER_WORDS})(?:\\s*\\d{1,2})?${BEFORE_COLON}(?::(?:\\s+|$)|：\\s*)`;
const SPEAKER_LABEL = new RegExp(`^\\s*(?:${ONE_LABEL})+`, "iu");
const NUMBERED_LABEL = new RegExp(`^\\s*(?:${SPEAKER_WORDS})\\s*\\d{1,2}${BEFORE_COLON}(?::(?:\\s|$)|：)`, "iu");

/**
 * Speaker labels off the lines that carry one, when they are labels.
 *
 * There is one voice, so a label names nobody, and the speech engine reads it
 * out as a word. But `Host: the organism a parasite lives in.` is a
 * definition in a biology note and `Narrator: in The Great Gatsby, Nick tells
 * the story.` is one in a literature note, and taking the label off those
 * deletes the word being defined. So a label comes off only where the script
 * shows it is one:
 *
 *   - it is numbered (`Host 1:`, `Speaker 2:`): nobody defines "Host 1";
 *   - or the script is written as turns, two or more lines opening with one;
 *   - or it opens the script, where a recap welcomes the listener back.
 *
 * A single unnumbered one further down, followed by a sentence, stays whole.
 */
function stripSpeakerLabels(lines: string[]): string[] {
  const labelled = lines.filter((line) => SPEAKER_LABEL.test(line)).length;
  const first = lines.findIndex((line) => line.trim() !== "");
  return lines.map((line, i) =>
    labelled >= 2 || i === first || NUMBERED_LABEL.test(line) ? line.replace(SPEAKER_LABEL, "") : line,
  );
}

/**
 * `*word*` with a particle straight after it, as Korean and Japanese write it:
 * `*광합성*을`.
 *
 * `plainProse` takes the two-star form of this off and leaves the one-star
 * form, because a closing star against a letter is how `4*3 and 2*x` stays two
 * products. A recap is spoken prose and the engine never said the stars, so
 * here they come off as well, but only where the letter that follows is not a
 * Latin one: `2 *x*y` is still somebody's working.
 */
const EMPHASIS_BEFORE_A_PARTICLE = /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?=\p{L})(?![\x00-\x7F])/gu;

/**
 * A `**` the markdown pass left because it never found its partner: `This is
 * **very important and never closed`.
 *
 * It is emphasis, and not a power, when it leans on a word from one side
 * only. `2**3` and `2 ** 3` have the same thing on both sides and stay.
 */
const UNPAIRED_BOLD = /(?<![*\p{L}\p{N})\]])\*\*(?=[^\s*])|(?<=[^\s*])\*\*(?![*\p{L}\p{N}(\[]|[-+−.][\p{L}\p{N}(])/gu;

/**
 * Where `**` is neither: a power with a sign on it is covered above (`10**-3`,
 * `x**-1`), and this is the other one, the `**` that spreads a name inside
 * brackets, `f(*args, **kwargs)` and `{**a, **b}`. It opens the brackets or
 * follows a comma in them, and the name it leans on runs to the next comma,
 * `=` or closing bracket. Emphasis that was never closed goes on to a second
 * word instead.
 */
const SPREAD = /(?<=[({[,][ \t]*)\*\*(?=[\p{L}_][\p{L}\p{N}_.]*[ \t]*[)}\],=])/gu;

/** A spread is tried first at each `**`, and is put back as it was found. */
const SPREAD_OR_UNPAIRED_BOLD = new RegExp(`(${SPREAD.source})|${UNPAIRED_BOLD.source}`, "gu");

function stripUnpairedBold(line: string): string {
  return line.replace(SPREAD_OR_UNPAIRED_BOLD, (mark, spread?: string) => (spread ? mark : ""));
}

/**
 * A `__` on its own: two underscores, with no third beside them. `the ____ is
 * the powerhouse` is a blank to fill in and is not one of these.
 */
const UNDERLINE = /(?<!_)__(?!_)/g;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * The same for `__`, kept narrower: only against a letter or a digit, and
 * only where its partner really is missing.
 *
 * `plainProse` does nothing with `__`, so a pair is still on the line when it
 * gets here, and in this app's material a pair is a name: `__init__`,
 * `__name__ == "__main__"`. So each `__` that opens against a word is matched
 * with the next one that closes against a word, and a matched pair stays as
 * it was written. Only the one left over comes off. `a __ b` leans on nothing
 * and is a blank to fill in.
 */
function stripUnpairedUnderline(line: string): string {
  if (!line.includes("__")) return line;
  const drop = new Set<number>();
  let open = -1;
  for (const m of line.matchAll(UNDERLINE)) {
    const before = WORD_CHAR.test(line[m.index - 1] ?? "");
    const after = WORD_CHAR.test(line[m.index + 2] ?? "");
    if (after && !before) {
      // A second opener before any closer: the first one was never closed.
      if (open !== -1) drop.add(open);
      open = m.index;
    } else if (before && !after) {
      if (open === -1) drop.add(m.index);
      open = -1;
    }
  }
  if (open !== -1) drop.add(open);
  if (drop.size === 0) return line;
  let out = "";
  for (let i = 0; i < line.length; i++) {
    if (drop.has(i)) i++;
    else out += line[i];
  }
  return out;
}

/** One pass of the cleaner. `recapScript` runs it until nothing changes. */
function cleanOnce(text: string): string {
  const lines = plainProse(text)
    .split("\n")
    .map((line) => line.replace(QUOTE_MARK, ""))
    .filter((line) => !isStageLine(line) && !RULE_LINE.test(line));
  return stripSpeakerLabels(lines)
    .map((line) => stripUnpairedUnderline(stripUnpairedBold(line.replace(EMPHASIS_BEFORE_A_PARTICLE, "$1"))))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The script with its markdown and its stage furniture taken off.
 *
 * Taking one thing off can uncover another (`Host: [music]` is a stage line
 * once the label is gone, and the line under a dropped `[INTRO]` is now the
 * one that opens the script), so the pass is repeated until the text stops
 * changing. That is what makes a second cleaning change nothing: the route
 * cleans, the screen cleans again, and a stored recap is cleaned on every
 * opening. A pass that changes anything after the first only removes, so the
 * loop ends; the count is a ceiling, not the expected number.
 */
export function recapScript(text: string): string {
  let script = cleanOnce(text);
  for (let pass = 0; pass < 12; pass++) {
    const again = cleanOnce(script);
    if (again === script) break;
    script = again;
  }
  return script;
}

/**
 * The script as the paragraphs it was written in: split on blank lines.
 *
 * A single line break inside one is kept in the string, and the screen draws
 * it as a line break, so a title line the model put above its first sentence
 * stays above it.
 */
export function recapParagraphs(text: string): string[] {
  return recapScript(text)
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean);
}
