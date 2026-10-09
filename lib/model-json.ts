/**
 * Reading what a language model sent back.
 *
 * Every AI route in this app asks for a precise shape and almost always gets
 * it. The routes were written against that "almost", and each one that took a
 * field straight from `JSON.parse` and handed it to the client was one odd
 * generation away from putting a non-string where React expects text — which
 * is not a bad render, it's a thrown error that takes the screen down.
 *
 * These are the primitives that decision needs, plus the two facts about a
 * Messages response that no route can work out for itself: where the text is,
 * and whether there was more of it than there was room. Nothing here throws but
 * `parseModelJson`, which stands in for `JSON.parse` and throws where it would;
 * every other function answers "what, if anything, of this is usable".
 */

import { bulletLength, holdsAList } from "./list-marker";
import { fenceParts, stripEmphasis, type FencePart } from "./markdown-inline";
import { mathToPlain } from "./math-plain";
import { rowText, tableLines } from "./table-row";

/**
 * A non-empty string safe to render, or null.
 *
 * Numbers survive because a model answering `1859` is answering correctly.
 * Objects, arrays, booleans and null don't: there is no rendering of them that
 * helps anybody, and `String({})` would put "[object Object]" in front of a
 * student, which is worse than the field being absent.
 */
export function displayText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** The value's own properties, or null when it isn't a plain object. */
export function objectFields(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** The value as an array — an empty one when it isn't a list at all. */
export function arrayItems(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Did the model stop because it ran out of room rather than out of answer?
 *
 * The failure this exists to catch is the quietest one the API has. Nothing
 * about the response says it is unfinished — the status is 200, `content` is
 * there, and what's in it reads like a whole answer right up to the word it
 * stops on. Only `stop_reason` distinguishes "the model finished" from "the
 * model was cut off", and a route that doesn't read it hands a student half a
 * transcription, half an article, or half a pack, and charges them for it.
 *
 * Takes the whole response body or a streamed `message_delta`'s `delta`, since
 * the field sits at the top of both.
 */
export function hitCeiling(value: unknown): boolean {
  return objectFields(value)?.stop_reason === "max_tokens";
}

/**
 * The text of a Messages response: every text block, joined.
 *
 * `data.content[0].text` is what each reader of this API wrote independently,
 * and it is right until it isn't. The API answers with a *list* of blocks, and
 * the first one is only reliably the prose while nothing else is switched on.
 * Turn on extended thinking, or a server tool, and the answer moves down the
 * list — the route reads a thinking block, finds no `.text` on it, and reports
 * an empty reply for a call that came back complete and was billed for.
 *
 * The type is what makes a block part of the answer, not the presence of a
 * `text` field. That is the stricter of the two rules and the right one: a
 * block the API adds later — a citation, a tool result, the model's own
 * working — would otherwise be spliced into the middle of a student's notes.
 *
 * Blocks whose text isn't renderable drop out rather than joining as
 * "undefined" or "[object Object]", because `displayText` decides that here
 * exactly as it does for every other field.
 */
export function proseText(value: unknown): string {
  return arrayItems(objectFields(value)?.content)
    .map((b) => (objectFields(b)?.type === "text" ? displayText(objectFields(b)?.text) : null))
    .filter((t): t is string => t !== null)
    .join("\n")
    .trim();
}

/**
 * JSON a model wrote, read the way `JSON.parse` reads it — and, only when that
 * refuses, read once more with a quotation mark inside a string taken as text.
 *
 * In Chinese the model quotes a term with a straight `"` and doesn't escape it:
 * `"content":"经济学的一切问题都源于"稀缺性"：…"`. That closes the string in
 * the middle of the sentence, and the strict parse throws the whole object
 * away. Measured on production's prompts with claude-sonnet-4-6, a Chinese pack
 * the model wrote with 8 steps, 11 terms and 26 cards reached the student's
 * screen as 1, 9 and 17; the signed-out demo wrote 6 cards and showed 1, and on
 * the next run 0, and the server voided it as a generation that produced
 * nothing. The source notes quote with “ ” and the model writes `"` anyway, and
 * a prompt rule asking for “ ” didn't stop it on the quiz. Japanese quotes with
 * 「」, and Korean and Sinhala escaped theirs, in every reply measured.
 *
 * Nothing that parses is read any differently: the second reading runs only on
 * text `JSON.parse` has already refused. In it, a quote followed by a comma, a
 * colon or a closing bracket, whitespace aside, closes its string, as it would
 * in valid JSON; any other quote inside a string is a character of the text.
 * The quote marks stay where the model put them, as the words the student
 * reads. A quoted term that is itself followed by one of those four characters
 * is misread as the end of its string, which leaves the text as unparseable as
 * it was — the refusal stands, and the caller loses that one item, as it did
 * before this existed. Fullwidth `，` and `：` are text, and they are what
 * Chinese writes.
 *
 * Throws what `JSON.parse` threw when neither reading works, so a caller's
 * `catch` still means "not JSON" and nothing else.
 *
 * @param opts.cutOff the model ran out of room before it finished — pass
 *   `hitCeiling` of the response. That text is only ever read strictly. The
 *   second reading moves where strings end, and in text that stops in the
 *   middle of one it can find an early end that the model never wrote: an
 *   article cut after `写成 {"a"}` reads as a closed envelope whose content is
 *   `写成 {"a`. Half an answer passed off as a whole one is the failure every
 *   reader of `stop_reason` in this file exists to prevent, so a cut reply
 *   stays exactly as unreadable as it was and is reported as cut.
 */
export function parseModelJson(text: string, opts: { cutOff?: boolean } = {}): unknown {
  try {
    return JSON.parse(text);
  } catch (refused) {
    if (opts.cutOff) throw refused;
    const repaired = escapeStrayQuotes(text);
    // No quote to reread, so there is no second reading — the refusal stands.
    if (repaired === text) throw refused;
    try {
      return JSON.parse(repaired);
    } catch {
      throw refused;
    }
  }
}

/** Every quote inside a string that doesn't end it, escaped. See `parseModelJson`. */
function escapeStrayQuotes(json: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (inString && c === "\\") {
      // An escape the model did write, kept whole so its quote isn't read again.
      out += c + (json[i + 1] ?? "");
      i++;
    } else if (c !== '"') {
      out += c;
    } else if (!inString) {
      inString = true;
      out += c;
    } else {
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j++;
      if (/[,:\]}]/.test(json[j] ?? "")) {
        inString = false;
        out += c;
      } else {
        out += '\\"';
      }
    }
  }
  return out;
}

/** A model's prose, and whether there was more of it than there was room. */
export type Prose = { text: string; truncated: boolean };

/**
 * Both halves of a prose answer, read independently.
 *
 * Independently because they are independent: a reply can be empty and
 * truncated (the ceiling fell before the first word), or full and truncated
 * (the usual case), and a caller that infers one from the other gets the wrong
 * answer in both. Every route that asks a model for prose wants exactly this
 * pair — the words to show, and whether to say they stop early.
 */
export function readProse(value: unknown): Prose {
  return { text: proseText(value), truncated: hitCeiling(value) };
}

/**
 * A model's prose with the markdown taken off, for a screen that draws it as
 * plain text.
 *
 * `/api/quiz-explain` asks for plain sentences and mostly gets them. When it
 * does not, the quiz page has no renderer to hide that: the student read
 * `**consistent use**—just like retinol` with the four asterisks on screen and
 * a dash joining two thoughts. The prompt is the first line of defence and
 * this is the second, because a prompt is a request.
 *
 * What it takes off is only what cannot be content in a sentence: emphasis
 * markers around something (`stripEmphasis`, so `3 * 4` keeps its operator),
 * backticks, and a heading or bullet marker at the start of a line. A dash
 * between words becomes a comma, which is what it was standing in for
 * (`proseDashes`, which also says which dashes are content and stay).
 *
 * The line markers have two exceptions, both because the marker is also a
 * character a sentence can open with. `- ` is a minus as often as a bullet,
 * so it comes off only by the rule in lib/list-marker.ts, the one a pack's
 * stored fields and the replies on /solve and in the tutor are read by: the
 * text holds a list (two lines or more open with a marker), and the hyphen is
 * not in front of a bare number or a line of working. `- 5 is the answer` on
 * its own keeps its sign. A single `#` before a lowercase letter
 * is the sign being talked about (`# is the hash symbol`), so it stays; a
 * heading opens on a capital, a digit or a script without case, and a run of
 * two to six is a heading whatever follows.
 *
 * And one pair `stripEmphasis` leaves on purpose. It will not close a run on a
 * marker with a letter straight after it, which is what keeps `2**3 and 4**5`
 * two powers. But Korean and Japanese put the particle straight after the
 * word, so a bolded term there is always `**전자전달계**를` and never came off.
 * In a sentence of prose (this is never run over a line of working) a pair
 * that opens clear of a letter or digit and closes against a letter is bold.
 *
 * A fenced block is not prose and none of this is run over it. Read a line at
 * a time with no fences, a block came out with its language word as a line of
 * its own (`python`) and every indent gone, which in Python is another
 * program. The fence lines go, and what is between two of them is kept as it
 * was written, indent and all (`fenceParts`, the reading /solve and the tutor
 * use; a fence that only wraps prose still leaves prose). A block that is
 * never closed is not kept that way: a reply cut at its ceiling ends inside
 * one, but so does a reply whose model opened a fence and went on talking, and
 * leaving that markdown on screen is the worse of the two.
 */
const BOLD_BEFORE_A_PARTICLE = /(?<![\p{L}\p{N}*])\*\*(?=[^\s*])([^*]*?[^\s*])\*\*(?=\p{L})/gu;

/**
 * A dash that joins two thoughts becomes a comma; a dash that is part of what
 * is being said stays exactly as written.
 *
 * The first version looked only for a dash with something either side, so
 * `1914—1918` came out `1914, 1918`, `ΔG = ΔH – TΔS` came out `ΔG = ΔH, TΔS`
 * and `fell to — 40 °C` lost its minus: a false statement in the one place the
 * student is being told what is true. So a dash (an em dash, or an en dash or
 * `--` with a space on both sides) is prose only when all of this holds:
 *
 *   - the character before it is a letter or closes a bracket or quote, and
 *     the one after is a letter or opens a bracket or quote. A digit after it
 *     makes it a range or a minus (`7.35 – 7.45`, `— 40`), always;
 *   - or the character before it ends a quantity (a digit, a percent or
 *     degree sign, the charge on an ion) and what follows is a word of two or
 *     more letters with no digit in it: `CO2 — carbon dioxide — is a gas`,
 *     `In 1914 — the year the war began — Europe changed`. Without this the
 *     opening dash of such a pair stayed while the closing one, which has a
 *     letter either side, became a comma. A single letter after a number is
 *     still a variable (`5 — x`), and `CH3 — OH` is still a bond, because
 *     both sides read as chemical symbols;
 *   - its clause, the text of the line between sentence punctuation, holds no
 *     operator sign, so the minus in `ΔH – TΔS` survives beside its `=`;
 *   - it is not an unspaced em dash in a run that holds a bond (`C—H`,
 *     `CH3—CH2—OH`): a run is the dashes of one unbroken word, and a bond is
 *     a dash with a string of capital-led one or two letter symbols on each
 *     side. The run is judged whole, so `DNA—RNA—protein` keeps both dashes
 *     and is not left with one of each.
 *
 * Two more readings come before all of that, because the three cases the
 * rules above still rewrote were each a false statement: `ΔH – TΔS` came out
 * `ΔH, TΔS`, `the C — H bond` came out `the C, H bond`, and `a 10—fold
 * increase` came out `a 10, fold increase`.
 *
 *   - a dash with a symbol on BOTH sides is a minus or a bond and stays,
 *     spaced or not, whichever dash it is (`betweenSymbols`). A symbol is the
 *     whole word next to the dash, and one of: a short word holding a Greek
 *     letter (`ΔH`, `TΔS`, `λ`); one Latin letter other than the article `a`
 *     (`x`, `E`); letters with a digit, subscript or charge (`T2`, `x₁`); a
 *     string of real element symbols (`C`, `OH`, `CH3`, `PV`); a short word
 *     with a capital inside it (`nRT`, `kT`, `pH`); a function of something
 *     (`f(x)`). One side is never enough, so `The cell – the unit of life –
 *     divides`, `Paris – the capital – is` and `Vitamin A — a vitamin` are
 *     still asides. The elements are a list and not a shape because `It` has
 *     the shape and `ATP — It is` is prose; and the ones that are also an
 *     English word (`He`, `In`, `As`, `No`) are not symbols after the dash
 *     when a lowercase word follows, so `Type O — No antigens` and `I — He
 *     said` are asides too;
 *   - a plain number, an unspaced em dash and a word that a number makes a
 *     compound with (`COMPOUND_HEAD`: fold, year, step, carbon) is that
 *     compound, and is given the hyphen it should have had: `a 10-fold
 *     increase`. Only unspaced and only after a bare number, so `CO2—carbon
 *     dioxide—is a gas` and `10 — fold` keep the reading they had; and not
 *     when the word goes on as the subject of a clause (`6—carbon is
 *     tetravalent`, `1914—year one`), which is an aside. Left wrong,
 *     knowingly: an aside that opens on a listed word and then a plain noun
 *     (`Day 2—day trips are optional`) is hyphenated.
 *
 * An unspaced en dash and a lone hyphen are never touched, as before. What
 * this still gets wrong, knowingly. A dash is left standing where a comma was
 * meant when prose puts two things that read as symbols either side of it:
 * `A — B`, `the answer is x — I think so`, `Vitamin C — B is different`. A
 * comma is still written where a minus was meant when an operand is a
 * lowercase word and no operator sign is in the clause (`F – ma`, `rate –
 * loss`), and a compound whose second word is not on the list (`3—phospho…`,
 * `two—fold`) is still read as an aside.
 */
const DASH = /(?<=(\S))(\s*)(—+|–|--)(\s*)(?=(\S))/gu;
/** `\u0022` and `\u0027` are the straight quotes, which open and close alike. */
const BEFORE_A_PROSE_DASH = /[\p{L}\p{M}\p{Pe}\p{Pf}\u0022\u0027]/u;
const AFTER_A_PROSE_DASH = /[\p{L}\p{M}\p{Ps}\p{Pi}\u0022\u0027¿¡]/u;
/**
 * What a quantity ends on: a digit (subscripts and superscripts are numbers
 * too), percent, per mille, degree, prime and double prime, and the raised or
 * lowered plus and minus of a charge.
 */
const ENDS_A_QUANTITY = /[\p{N}%\u2030\u00B0\u2032\u2033\u207A\u207B\u208A\u208B]/u;
/** The word a dash is followed by, past any bracket or quote that opens on it. */
const WORD_AFTER = /^[\p{Ps}\p{Pi}\u0022\u0027¿¡]*([\p{L}\p{M}\p{N}]+)/u;
/**
 * A sign that makes its clause a line of working. Written as escapes because
 * the emoji scan (tests/decorative-emoji.test.ts) reads this file as markup:
 * less than and greater than, times, divided by, plus-or-minus, about equal,
 * not equal, at most, at least, proportional to, root, then the arrows of a
 * reaction or an implication (the four plain ones, both ways, equilibrium,
 * implies).
 */
const OPERATOR = /[=+^*\u003C\u003E\u00D7\u00F7\u00B1\u2248\u2260\u2264\u2265\u221D\u221A\u2190-\u2194\u21CC\u21D2]/u;
const CLAUSE_END = /[.!?;:](?=\s|$)|[。！？；：]/gu;
/** A run of element-shaped symbols, the whole of it: `CH3`, `NaCl`, `H`. */
const SYMBOLS = /^(?:[A-Z][a-z]?\d*)+$/;
const SYMBOLS_AFTER = /^(?:[A-Z][a-z]?\d*)+(?![A-Za-z0-9])/;

/*
 * Reading a long line in linear time.
 *
 * A reply cut at its ceiling can be one line of tens of thousands of
 * characters, and a language written without spaces makes that line one
 * token. Every rule below is asked once per dash, so none of them may read
 * the whole line, or the whole text before the dash, each time it is asked: a
 * regex that ends in `$` and is not anchored at its start does exactly that,
 * because it is tried from every position. The helpers here read only as far
 * back or forward as the answer can depend on, which is never past the dash
 * before, and what is the same for every dash of a clause or a token is
 * worked out once (`LineMemo`). They change no answer: each is the rule it
 * replaces, asked of less text.
 */

const SPACE = /\s/;
/** `\s`, asked of one UTF-16 unit. Every space `\s` knows is one unit. */
function isSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13) || (code > 127 && SPACE.test(String.fromCharCode(code)));
}
/** An em or en dash: what ends the word beside a dash, as a space does. */
function isDash(code: number): boolean {
  return code === 0x2014 || code === 0x2013;
}
function isAsciiAlnum(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

/**
 * Whether `text` ends on element-shaped symbols that no letter or digit runs
 * into: `the CH3`, `(NaCl`, and not `aCH3`. Only the letters and digits `text`
 * ends on can decide it, so only they are read.
 */
function endsOnSymbols(text: string): boolean {
  let start = text.length;
  while (start > 0 && isAsciiAlnum(text.charCodeAt(start - 1))) start--;
  return start < text.length && SYMBOLS.test(text.slice(start));
}

/** What one line's dashes share, worked out the first time a dash asks. */
type LineMemo = {
  /** Where each clause of the line ends, in order; null until asked for. */
  ends: number[] | null;
  /** Whether a clause holds an operator, by its place in `ends`. */
  operator: Map<number, boolean>;
  /** The last whitespace-bounded token read for a bond, and what it held. */
  run: { from: number; to: number; bond: boolean };
};

/** Whether the clause of `line` that the character at `at` sits in holds an operator sign. */
function clauseHasAnOperator(line: string, at: number, memo: LineMemo): boolean {
  const ends = (memo.ends ??= Array.from(line.matchAll(CLAUSE_END), (end) => end.index));
  // The first clause end at or after `at` closes the clause; the one before it opens it.
  let lo = 0;
  let hi = ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ends[mid] < at) lo = mid + 1;
    else hi = mid;
  }
  let has = memo.operator.get(lo);
  if (has === undefined) {
    has = OPERATOR.test(line.slice(lo > 0 ? ends[lo - 1] + 1 : 0, lo < ends.length ? ends[lo] : line.length));
    memo.operator.set(lo, has);
  }
  return has;
}

/** Whether the unspaced em dash at `at` sits in a run of them that holds a bond. */
function inABondRun(line: string, at: number, memo: LineMemo): boolean {
  const run = memo.run;
  if (at >= run.from && at < run.to) return run.bond;
  let from = at;
  while (from > 0 && !isSpace(line.charCodeAt(from - 1))) from--;
  let to = at;
  while (to < line.length && !isSpace(line.charCodeAt(to))) to++;
  const parts = line.slice(from, to).split("—");
  run.from = from;
  run.to = to;
  run.bond = parts.some((part, i) => i > 0 && endsOnSymbols(parts[i - 1]) && SYMBOLS_AFTER.test(part));
  return run.bond;
}

/**
 * The chemical elements, two-letter symbols first so `Cl` is not read as `C`
 * and a stray `l`.
 */
const ELEMENT =
  "(?:A[cglmrstu]|B[aehikr]|C[adeflmnorsu]|D[bsy]|E[rsu]|F[elmr]|G[ade]|H[efgos]|I[nr]|Kr|L[airuv]|M[cdgnot]|N[abdehiop]|O[gs]|P[abdmortu]|R[abefghnu]|S[bcegimnr]|T[abcehilms]|Xe|Yb|Z[nr]|[BCFHIKNOPSUVWY])";
const ELEMENT_SYMBOLS = new RegExp(`^(?:${ELEMENT}\\d*)+$`);
/** Element symbols that are also a word a sentence can go on with. */
const ELEMENT_AND_A_WORD = /^(?:He|In|As|At|No|Be|Am)$/;
/** Delta, mu, the partial and nabla signs and h-bar are Greek for this purpose. */
const GREEK = /[\p{Script=Greek}\u2206\u00B5\u2202\u2207\u210F]/u;
const GREEK_ALL = /[\p{Script=Greek}\u2206\u00B5\u2202\u2207\u210F]/gu;
/** What a symbol may be written with: letters, numbers, degree, primes, double dagger, charges. */
const SYMBOL_CHARS = /^[\p{L}\p{M}\p{N}\u00B0\u2032\u2033\u2021\u207A\u207B\u208A\u208B]+$/u;
const LETTERS_AND_A_NUMBER = /^[A-Za-z]{1,3}[\p{N}\u207A\u207B\u208A\u208B]+[A-Za-z]{0,2}[\p{N}\u207A\u207B\u208A\u208B]*$/u;
const CAPITAL_INSIDE = /^[a-z]{1,2}[A-Z][A-Za-z]{0,2}$/;
const FUNCTION_OF = /^[A-Za-z]{1,2}[\u0027\u2032]?\([^()\s]{1,6}\)$/;

/**
 * Whether `word`, the whole word beside a dash, is a symbol in a formula or a
 * molecule. `goesOn` is what the line holds after it, asked only of the word
 * after the dash.
 */
function isASymbol(word: string, goesOn: string | null): boolean {
  // More than sixteen UTF-16 units is more than eight characters, without counting them.
  if (word.length > 16) return false;
  const length = [...word].length;
  if (length === 0 || length > 8) return false;
  if (FUNCTION_OF.test(word)) return true;
  if (!SYMBOL_CHARS.test(word)) return false;
  if (GREEK.test(word)) {
    // `ΔH`, `TΔS`, `λ`, `μ₀`: one or two letters, or Greek mixed with Latin
    // or a number. Three Greek letters and nothing else is a Greek word.
    const letters = word.match(/\p{L}/gu)?.length ?? 0;
    const greek = word.match(GREEK_ALL)?.length ?? 0;
    return length <= 6 && (letters <= 2 || greek < length);
  }
  if (/^[A-Za-z]$/.test(word)) return word !== "a";
  if (ELEMENT_SYMBOLS.test(word)) {
    return !(goesOn !== null && ELEMENT_AND_A_WORD.test(word) && /^\s+\p{Ll}/u.test(goesOn));
  }
  return LETTERS_AND_A_NUMBER.test(word) || CAPITAL_INSIDE.test(word);
}

/** A dash with a symbol on both sides: the minus in `ΔH – TΔS`, the bond in `C — H`. */
function betweenSymbols(before: string, after: string): boolean {
  // The word before: back to a space or the dash before, and no further.
  let start = before.length;
  while (start > 0) {
    const code = before.charCodeAt(start - 1);
    if (isDash(code) || isSpace(code)) break;
    start--;
  }
  let left = before.slice(start);
  if (!left.includes(")")) left = left.replace(/^[\p{Ps}\p{Pi}\u0022\u0027¿¡]+/u, "");
  if (!isASymbol(left, null)) return false;
  // The word after, without the punctuation that closes on it.
  let end = 0;
  while (end < after.length) {
    const code = after.charCodeAt(end);
    if (isDash(code) || isSpace(code)) break;
    end++;
  }
  while (end > 0 && CLOSES_A_WORD.test(after[end - 1])) end--;
  let right = after.slice(0, end);
  if (!right.includes("(")) {
    while (end > 0 && after[end - 1] === ")") end--;
    right = after.slice(0, end);
  }
  return isASymbol(right, after.slice(right.length));
}
/** One character of the punctuation that can close on the word after a dash. */
const CLOSES_A_WORD = /[.,;:!?\u2026\u3002\u3001\uFF0C\u0022\u0027\p{Pf}]/u;

/**
 * The second word of a compound a number opens: `10-fold`, `5-year`,
 * `6-carbon`, `4-step`. A short list on purpose. An unspaced em dash after a
 * number is also how an aside is written, and an aside can open on any noun
 * (`46—cell division doubled it`, `2—bond order falls`, `7—level with
 * water`), so the list holds only words a number is far more often joined to
 * than followed by, and no bare thing a lesson talks about: no cell, bond,
 * base, unit, level, point, electron, atom.
 */
const COMPOUND_HEAD =
  /^(?:fold|year|month|week|day|hour|minute|step|carbon|membered|sided|dimensional|stranded|legged|digit)(?![\p{L}\p{M}\p{N}])/u;
/**
 * What shows a listed word is the subject of a new clause and not the tail
 * of a compound: a verb (`6—carbon is tetravalent`), a count (`1914—year
 * one`, `3—step two was wrong`), or the middle of a set phrase (`year after
 * year`, `step by step`). The dash is then an aside and gets its comma.
 */
const HEAD_OPENS_A_CLAUSE =
  /^\p{L}+\s+(?:is|are|was|were|has|have|had|can|could|will|would|does|do|did|may|might|must|should|after|by|of|one|two|three|four|five|six|seven|eight|nine|ten|\d)(?![\p{L}\p{M}])/u;
/** A number standing on its own: `10`, `1.5`, `10,000`, and not the `2` of `CO2`. */
const A_BARE_NUMBER = /(?<![\p{L}\p{M}\p{N}.,])\d+(?:[.,]\d+)*$/u;
/**
 * `A_BARE_NUMBER`, asked of the end of `before` only: the digits, points and
 * commas it ends on, and the one character before them (two units, in case it
 * is a surrogate pair), which is all the rule can read.
 */
function endsOnABareNumber(before: string): boolean {
  let start = before.length;
  while (start > 0) {
    const code = before.charCodeAt(start - 1);
    if (!(code >= 48 && code <= 57) && code !== 44 && code !== 46) break;
    start--;
  }
  return start < before.length && A_BARE_NUMBER.test(before.slice(Math.max(0, start - 2)));
}

/** A number, then a word: `CO2 — carbon dioxide`, and not `5 — x` or `CH3 — OH`. */
function asideAfterAQuantity(before: string, after: string): boolean {
  const word = WORD_AFTER.exec(after)?.[1] ?? "";
  if ([...word].length < 2 || /\p{N}/u.test(word)) return false;
  return !(endsOnSymbols(before) && SYMBOLS_AFTER.test(after));
}

/** What every dash this rule reads is written with: an em dash, an en dash, or two hyphens. */
const ANY_DASH = /[\u2014\u2013]|--/;

function proseDashes(line: string): string {
  if (!ANY_DASH.test(line)) return line;
  const memo: LineMemo = { ends: null, operator: new Map(), run: { from: -1, to: -1, bond: false } };
  return line.replace(
    DASH,
    (whole: string, left: string, gapBefore: string, dash: string, gapAfter: string, right: string, at: number) => {
      const em = dash.startsWith("—");
      if (!em && !(gapBefore && gapAfter)) return whole;
      const before = line.slice(0, at);
      const after = line.slice(at + whole.length);
      if (!AFTER_A_PROSE_DASH.test(right)) return whole;
      if (betweenSymbols(before, after)) return whole;
      if (dash === "—" && !gapBefore && !gapAfter && endsOnABareNumber(before) && COMPOUND_HEAD.test(after) && !HEAD_OPENS_A_CLAUSE.test(after)) {
        return "-";
      }
      if (!BEFORE_A_PROSE_DASH.test(left) && !(ENDS_A_QUANTITY.test(left) && asideAfterAQuantity(before, after))) {
        return whole;
      }
      if (clauseHasAnOperator(line, at, memo)) return whole;
      if (dash === "—" && !gapBefore && !gapAfter && inABondRun(line, at, memo)) return whole;
      return ", ";
    },
  );
}

/**
 * A heading or a `*` or `•` bullet marker opening a line; see `plainProse` for
 * the `#` it leaves. A hyphen is not here: whether it is a marker depends on
 * the lines around it, and `plainProse` hands `plainLine` its length.
 */
const LINE_MARKER = /^\s*(?:#{2,6}\s+|#\s+(?![\s\p{Ll}])|[•*]\s+)/u;

/** Three backticks or tildes anywhere: the only text `fenceParts` is asked about. */
const MAY_HOLD_A_FENCE = /`{3}|~{3}/;

/**
 * One line of prose, cleaned. LaTeX is written out before a star or an
 * underscore is read as emphasis, the order `proseLine` in
 * lib/markdown-inline.ts uses: `\( x^2 \)` is `x²`, and no screen or voice
 * this feeds draws a backslash as anything but a backslash.
 */
function plainLine(line: string, marker = 0): string {
  return proseDashes(
    stripEmphasis(mathToPlain(marker > 0 ? line.slice(marker) : line.replace(LINE_MARKER, "")))
      .replace(BOLD_BEFORE_A_PARTICLE, "$1")
      .replace(/`+/g, ""),
  )
    .replace(/\s*—\s*$/, "")
    .replace(/ {2,}/g, " ")
    .replace(/ ,/g, ",")
    .trim();
}

export function plainProse(text: string): string {
  const lines = text.split("\n");
  let parts: FencePart[] | null = null;
  if (MAY_HOLD_A_FENCE.test(text)) {
    parts = fenceParts(lines);
    // The block the reply ends inside was never closed: prose, as it always was.
    for (let i = lines.length - 1; i >= 0 && parts[i] === "code"; i--) parts[i] = "prose";
  }
  // A table is a header, the line of dashes under it and the rows below; a
  // line of code is never one of the three, and neither is a line with bars
  // in it and no line of dashes beside it (`| a + b | ≤ | a | + | b |`).
  const held = parts;
  const table = text.includes("|")
    ? tableLines(held ? lines.map((line, i) => (held[i] === "prose" ? line : null)) : lines)
    : null;
  // A hyphen is a list marker only where the text holds a list: the rule in
  // lib/list-marker.ts, asked of the lines that are neither code nor a row.
  const markers = text.includes("-") || text.includes("*")
    ? lines.map((line, i) => ((held && held[i] !== "prose") || table?.[i] ? 0 : bulletLength(line)))
    : null;
  const isList = markers !== null && holdsAList(markers);
  const kept: string[] = [];
  lines.forEach((line, i) => {
    if (held && held[i] !== "prose") {
      if (held[i] === "code") kept.push(line.trimEnd());
      return;
    }
    const at = table?.[i] ?? null;
    if (at === null) kept.push(plainLine(line, isList && markers ? markers[i] : 0));
    else if (at.kind === "row") {
      const row = rowText(at.cells, (cell) => plainLine(cell));
      if (row) kept.push(row);
    }
  });
  // Not `trim` where there is code: the first line may be a line of it, and its indent is the code.
  return held ? joined(kept).replace(/^\n+/, "").trimEnd() : joined(kept).trim();
}

function joined(lines: string[]): string {
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}
