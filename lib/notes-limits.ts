/**
 * How much material a study pack needs, and how much of it will be read.
 *
 * The paste box on /upload had two rules and told the truth about neither.
 *
 * Under the sentence "Minimum ~200 characters for best results" sat a button
 * that unlocked at 50 — a number written nowhere but the JSX, so the figure the
 * screen showed was not the figure that governed. Nine translated sentences
 * said 200 and the app meant 50.
 *
 * The ceiling was worse, because it was never mentioned at all. /api/generate
 * refuses anything over MAX_NOTES_CHARS with a 413, and the only way to find
 * that out was to press Generate and wait for the whole body to go up. On a
 * phone that is a long wait to be told no.
 *
 * And the common way to be over it is not a paste. Both extraction paths on
 * that screen — files and YouTube — call `setNotes()` with whatever came back
 * and switch to this tab, and lib/input-limits.ts lets them hand over five
 * times this many characters on purpose: "someone with a 90k-character deck
 * should get the chance to trim it into a pack". The chance was real and the
 * screen never said how much to trim, so the app filled the box past its own
 * limit and then blamed the student for it.
 *
 * Its own file rather than lib/input-limits.ts, where the rest of the caps
 * live, because that module imports `next/server` and /upload is a client
 * component — the same reason lib/demo-limits.ts is its own file. That module
 * imports MAX_NOTES_CHARS from here rather than the other way round, so there
 * is one number and the browser can read it without pulling a server runtime
 * into the bundle.
 */
import { charsToGo, materialChars } from "./i18n/format";

/**
 * The floor, and now the only floor.
 *
 * 200 rather than the 50 the button used, because 200 is what the screen has
 * always promised and 50 is three lines of text. The prompt asks for 15-24
 * cards either way, so under this the model doesn't summarise, it pads — and a
 * padded pack costs a free account one of the three it gets each month. Better
 * to say so before the press.
 *
 * There is no matching minimum on the server. /api/generate rejects an empty
 * body and nothing else, which is the right call for a route curl can reach:
 * refusing a short-but-dense paste at the API is a rule nobody asked for. This
 * is guidance about quality, so it belongs where the person is.
 *
 * Two hundred units of material, not two hundred code units. It is a claim
 * about how much there is to make cards out of, and `String.length` only
 * measures that in alphabetic script — see `materialChars`. Two hundred is
 * still exactly two hundred characters of English, Hindi or Sinhala, which is
 * every number this screen has ever printed; it is about fifty-three of
 * Chinese, which is the same lecture.
 */
export const NOTES_MIN_CHARS = 200;

/**
 * The ceiling /api/generate actually enforces.
 *
 * Defined here and re-exported by lib/input-limits.ts, which is where it used
 * to live. Moving it rather than copying it is the point: the browser now
 * disables Generate on the same number the route answers 413 on, and a copy
 * would be two numbers that have to agree forever.
 *
 * ~20k tokens, or roughly 40 pages of dense text. Beyond this the pack doesn't
 * get better — the prompt asks for a fixed number of cards set by the plan, not
 * by how much was pasted, and the answer is capped either way — it only gets
 * more expensive.
 */
export const MAX_NOTES_CHARS = 80_000;

/**
 * Ceiling on the text an extraction hands back to the browser.
 *
 * Deliberately several times MAX_NOTES_CHARS rather than equal to it: extracted
 * text lands in an editable textarea, and someone with a 90k-character deck
 * should get the chance to trim it into a pack rather than be refused at upload
 * time. Past this the textarea itself stops being usable and splitting the file
 * is the only real answer, so say so here rather than after another round trip.
 *
 * Defined here and re-exported by lib/input-limits.ts for the same reason as
 * the ceiling above: /upload reads a PDF too big to send in the browser itself
 * (lib/pdf-in-browser.ts), and that read must hand the box no more than a
 * route would — without pulling `next/server` in to find out how much that is.
 */
export const MAX_EXTRACTED_CHARS = MAX_NOTES_CHARS * 5;

/**
 * What to tell someone about what is in the box, or null when it is fine.
 *
 * Both variants carry a distance rather than a position, because a distance is
 * an instruction: "add 143 more characters" and "12,043 over" are things to do,
 * while "57 characters" and "92,043 characters" are facts the reader has to do
 * the arithmetic on. Empty is null, not `short` — a hint under an untouched
 * textarea is telling somebody off for not having started.
 */
export type NotesHint =
  | { kind: "short"; needed: number }
  | { kind: "long"; over: number }
  | null;

export function notesHint(notes: string): NotesHint {
  // Trimmed for the floor, because the button's own gate is trimmed and
  // whitespace that doesn't count towards passing must not count towards the
  // number that says how far off you are.
  const typed = notes.trim();
  if (typed.length === 0) return null;
  // Material, not code units. This is the same defect a141353 fixed in the
  // three extraction routes and 5f1179f fixed on /try, on the two screens
  // people have paid to use: a Chinese paste or a Japanese transcript with
  // plenty to build a pack from sat under a disabled button being told to
  // write more.
  //
  // And the count is in the student's own characters rather than in the units
  // the floor is kept in, because "add {count} more characters" is an
  // instruction to type that many — see `charsToGo`. Forty Han characters is
  // 152 units; the old sentence asked for 160 more where 13 would do.
  if (materialChars(typed) < NOTES_MIN_CHARS) {
    return { kind: "short", needed: charsToGo(typed, NOTES_MIN_CHARS) };
  }
  // Raw for the ceiling, because `checkText` on the server measures the string
  // it was sent and the browser sends this one untrimmed. Measuring the trimmed
  // length here would clear a paste the route then refuses.
  if (notes.length > MAX_NOTES_CHARS) return { kind: "long", over: notes.length - MAX_NOTES_CHARS };
  return null;
}

/**
 * Whether Generate should take the press.
 *
 * Derived from the same hint the sentence is drawn from rather than checked
 * again beside it, so the button and the sentence cannot disagree — which is
 * exactly what "minimum 200" over a button that unlocked at 50 was.
 */
/**
 * How much room to leave before the ceiling when the text is arriving by
 * itself.
 *
 * ~8,000 characters is about ten minutes of speech. That is the whole point
 * of the number: it has to be long enough to notice the warning, finish the
 * sentence and press stop.
 */
export const NOTES_HEADROOM_CHARS = 8_000;

/**
 * Whether to say "stop soon" — for a transcript, not for a paste.
 *
 * `notesHint` answers about text that is already there and can be edited on
 * the spot. A recording is not that. It is being written by the microphone
 * while the student listens to a lecture, and by the time it crosses
 * MAX_NOTES_CHARS there is no version of the last two hours that fits — the
 * only exits are trimming a transcript of something that happened once, or
 * Clear. So the warning has to arrive with room left to act on it.
 *
 * Deliberately false once over, so this and `notesHint`'s `long` are mutually
 * exclusive: "you're nearly out of room" and "you are out of room, trim this
 * much" are different instructions and only one of them is true at a time.
 */
export function nearingNotesLimit(notes: string): boolean {
  return (
    notes.length > MAX_NOTES_CHARS - NOTES_HEADROOM_CHARS &&
    notes.length <= MAX_NOTES_CHARS
  );
}

export function canGenerate(notes: string): boolean {
  return notesHint(notes) === null && notes.trim().length > 0;
}

/**
 * Whether there is too little here to make a pack out of.
 *
 * Not the same question as `notesHint`, and the difference is the empty box.
 * A hint under an untouched textarea is telling somebody off for not having
 * started, so `notesHint("")` is null on purpose — but a box that is empty
 * *because an extraction just wrote into it* is the loudest version of the
 * problem this answers, and the one the four extract routes make possible: all
 * of them let forty characters through, and the transcript route has no floor
 * on its text at all.
 *
 * Deliberately not `!canGenerate`, which is also true for a paste that is over
 * the ceiling. "There is too much of this" and "there is too little" are
 * different sentences and this one only claims the second.
 */
export function tooLittleMaterial(notes: string): boolean {
  return notes.trim().length === 0 || notesHint(notes)?.kind === "short";
}

/**
 * The other thing /api/generate builds a pack from: a topic, for the student
 * who has no notes on them.
 *
 * Two is the shortest thing that names a subject rather than a stray key, and
 * two hundred is a long course title with room to say which exam, and far
 * short of notes pasted into the wrong box. Both are read off the trimmed
 * text, because a topic of three spaces is not a topic.
 *
 * The floor was three, which is right in English and wrong in three of the
 * languages /upload speaks: "化学" is chemistry, "物理" and "물리" are physics,
 * "数学" is maths, and each was answered `topic_length` — a whole school
 * subject refused as too short, in the scripts where a subject is most often
 * two characters. "AI" and "UK" went the same way. One character is still
 * refused: "化" is a character, not a subject.
 *
 * Counted as `String.length` counts, in UTF-16 code units, the same as the
 * ceiling and the `maxLength` on /upload's field, so the three can't disagree
 * about what a character is. Kana, Hangul and every Han character a school
 * subject is written in are one unit each. What counts as two is a character
 * outside the Basic Multilingual Plane — an emoji, a rare Han character — so
 * a lone emoji clears the floor. Nobody names a subject that way, and counting
 * code points instead would be a second definition of a character to keep in
 * step with the field's `maxLength`.
 *
 * Unlike NOTES_MIN_CHARS this floor is enforced by the route, not only shown
 * by the browser. That one is advice about how good a pack will be; this one is
 * whether there is anything to build a pack about at all, and the answer to
 * "a pack on `x`" is the model inventing a subject and charging a free account
 * one of its three packs for it.
 *
 * Here rather than in lib/input-limits.ts for the reason MAX_NOTES_CHARS is:
 * /upload disables its button on the same function the route refuses on, and
 * that module imports `next/server`.
 */
export const TOPIC_MIN_CHARS = 2;
export const TOPIC_MAX_CHARS = 200;

/** Whether the route will take this topic. The browser's gate and the route's check. */
export function topicFits(topic: string): boolean {
  const typed = topic.trim();
  return typed.length >= TOPIC_MIN_CHARS && typed.length <= TOPIC_MAX_CHARS;
}

/**
 * The longest thing that still reads as the name of a subject rather than a
 * sentence about one. "the causes of the french revolution" is six; a course
 * title with its exam board is ten or eleven. Past a dozen it is a line of
 * notes, and offering to build a topic pack out of it would answer a question
 * nobody asked.
 */
export const TOPIC_MAX_WORDS = 12;

/** Han and Kana: scripts written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Words in `text`, counting a run of Chinese or Japanese sensibly.
 *
 * Split on whitespace, which is right for every alphabetic script the app
 * ships and for Korean, which spaces its words. Chinese and Japanese don't, so
 * a whole sentence in either is one whitespace "word" and would pass any word
 * limit. Those characters are counted at two to a word instead — the usual
 * length of a Chinese word, and close enough for Japanese — so "光合作用" is two
 * words and a twenty-four-character sentence is twelve.
 */
function wordCount(text: string): number {
  let words = 0;
  for (const token of text.split(/\s+/)) {
    if (!token) continue;
    let unspaced = 0;
    let rest = "";
    for (const ch of token) {
      if (UNSPACED.test(ch)) unspaced++;
      else rest += ch;
    }
    words += Math.ceil(unspaced / 2) + (/[\p{L}\p{N}]/u.test(rest) || unspaced === 0 ? 1 : 0);
  }
  return words;
}

/**
 * A web address anywhere in the text: a scheme ("https://", "http://"), a
 * bare "www.", or a host with a path after it ("youtu.be/dQw4w9WgXcQ",
 * "drive.google.com/file/d/…").
 *
 * A pasted link is one line of one "word" under the notes floor, so without
 * this it passes every other test in `looksLikeTopic` — and the offer it gets
 * is a pack on the URL string. The model cannot open a link; the student
 * spends a pack (on /try, their only one) on cards about a string of letters.
 * Links have their own way in on /upload (the YouTube tab), and the
 * "add N more characters" line is the right answer to one in the notes box.
 *
 * Errs towards calling things links: "Node.js/Express" is refused too. That
 * costs the student nothing but the shortcut — the topic field is a tap away
 * and takes it — where the other mistake costs a pack.
 */
const LINK = /[a-z][a-z\d+.-]*:\/\/|(?:^|[\s(<"'])www\.\S|(?:^|[\s(<"'])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[a-z]{2,}\/\S/iu;

/**
 * Whether what is in the notes box is the name of a subject, typed into the
 * wrong box.
 *
 * /upload's paste box and /try's both answer "cell respiration" with "add 184
 * more characters" under a locked button. That sentence is true and useless to
 * the student who typed it: they have no notes, they named what they want to
 * study, and both screens can already build a pack from exactly that — behind a
 * link they did not look for. So the screens offer it, and this is the rule for
 * when.
 *
 * All of it has to hold, and each part is a reason the offer would be wrong
 * otherwise:
 *  - one line — a paste with line breaks in it is the start of notes;
 *  - `topicFits` — the route would refuse the topic, so offering it is a
 *    button that fails;
 *  - under the notes floor — over it, Generate already takes the press and
 *    the text is notes by the screen's own rule;
 *  - at most TOPIC_MAX_WORDS words — a sentence under the floor is a short
 *    note, not a subject;
 *  - no link in it — see `LINK`.
 */
export function looksLikeTopic(text: string): boolean {
  const typed = text.trim();
  if (!typed || /[\r\n]/.test(typed)) return false;
  if (!topicFits(typed)) return false;
  if (LINK.test(typed)) return false;
  if (materialChars(typed) >= NOTES_MIN_CHARS) return false;
  return wordCount(typed) <= TOPIC_MAX_WORDS;
}

/**
 * The longest start of `text` that is at most `max` characters and ends where
 * the text itself breaks.
 *
 * For the box that is over the ceiling — usually because an extraction filled
 * it with a whole deck. "That's 70,041 characters too many" is an instruction
 * to delete seventy thousand characters by hand in a textarea on a phone; the
 * first 80,000 is a pack, and the button that takes it has to cut somewhere a
 * reader would. So, in order of preference: the last paragraph break, the last
 * sentence end, the last space. Each is only taken if it keeps at least half
 * of what fits, so one early blank line cannot cut a deck down to its title
 * page. Only a text with none of those (one 100k-character word) is cut at
 * `max` itself, and never through the middle of a surrogate pair.
 *
 * The result is trimmed at the end, so what it ends on is the last word before
 * the break rather than the break.
 */
export function cutAtBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  const floor = Math.floor(max / 2);
  const lastMatch = (re: RegExp): number => {
    let at = -1;
    for (const m of head.matchAll(re)) {
      const end = (m.index ?? 0) + m[1].length;
      if (end <= max) at = end;
    }
    return at;
  };
  const cuts = [
    lastMatch(/(\S)\s*\n\s*\n/g),
    lastMatch(/([.!?。！？](?:["'”’)\]]*))(?=\s)/gu),
    lastMatch(/(\S)(?=\s)/g),
  ];
  for (const at of cuts) {
    if (at >= floor) return text.slice(0, at).trimEnd();
  }
  let end = max;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}
