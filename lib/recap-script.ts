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
 * `(pause)`, `[인트로]`.
 *
 * Whole lines only, and words only. A bracket inside a sentence stays, and so
 * does a line with a digit or a sign in it, because in this app's material
 * `[H+]` is a concentration and `(a + b)` is the working.
 */
const STAGE_LINE = /^\s*(?:\[[\p{L}\p{M}\s'’.,:!-]{1,48}\]|\([\p{L}\p{M}\s'’.,:!-]{1,48}\))\s*:?\s*$/u;

/**
 * A speaker label at the start of a line: `Host:`, `Narrator:`, `Speaker 1:`.
 *
 * There is one voice, so the label names nobody, and the speech engine reads
 * it out as a word. English only on purpose: these are the labels the English
 * prompt's "podcast host" produced, and a guess at the word in nine other
 * languages would take a real first word off somebody's sentence.
 */
const SPEAKER_LABEL = /^\s*(?:(?:host|narrator|speaker(?:\s*\d)?)\s*:\s+)+/i;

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

/** The script with its markdown and its stage furniture taken off. */
export function recapScript(text: string): string {
  return plainProse(text)
    .split("\n")
    .filter((line) => !STAGE_LINE.test(line))
    .map((line) => line.replace(SPEAKER_LABEL, "").replace(EMPHASIS_BEFORE_A_PARTICLE, "$1"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
