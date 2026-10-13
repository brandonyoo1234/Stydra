/**
 * The dash rule every prose cleaner shares: which dashes join two thoughts and
 * become a comma, and which are part of what is being said and stay.
 *
 * It lived in lib/model-json.ts, private to `plainProse`, so the quiz's
 * explanation read `the cell, it adds a phosphate, so` while the tutor bubble
 * beside it, a deep dive, a card and a study plan drew the same sentence with
 * both em dashes in it. lib/model-json.ts imports lib/markdown-inline.ts, so
 * the rule could not be borrowed from there without a cycle; it is here, and
 * both import it. Nothing in this file knows about markdown, a fence or a
 * list: a caller hands it one line of prose and never a line of code.
 */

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
 * And before any of it, a dash beside Chinese, Japanese or Korean text is
 * that language's own punctuation and stays (`besideCjk`, below).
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

/*
 * Chinese, Japanese and Korean keep every dash as typed.
 *
 * `——` is Chinese's own dash and `—` or `―` Japanese's, and neither language
 * writes a comma as `, `: its comma is `，` or `、`, a full character wide with
 * no space after it. So `光合作用——植物将光能转化为化学能的过程——发生在叶绿体中。`
 * came out `光合作用, 植物将…的过程, 发生在叶绿体中。`, half-width Latin
 * punctuation in the middle of a sentence that had been punctuated correctly.
 * Korean lost more than the mark: `과정 — 은` came out `과정, 은`, the
 * particle cut off the noun it belongs to. Writing `，` in its place would be
 * a guess at which of the two commas was meant, and at whether a pause was
 * meant at all, so the dash is left byte for byte.
 *
 * A dash is theirs when the character on EITHER side of it is: a Han
 * character, a kana, a Hangul syllable or jamo, or the punctuation and
 * full-width forms those languages are set with (`」——「`, `）——（`). One side
 * is enough, so `ATP — 合成酶` and `1914 — 전쟁이 시작된 해 — 유럽이` keep
 * theirs. The curly and straight quotes Chinese shares with English say
 * nothing by themselves, so past ONE of them the next character is asked:
 * `“选择”——“机会成本”` is kept, `“choice”—“cost”` is not.
 *
 * Kana is named by its two blocks and not by script, because the marks a
 * katakana word is spelled with belong to no script: the long-vowel mark `ー`
 * that ends `エネルギー` and `コンピューター` is shared by both kana, and so is
 * the `・` between two loanwords. Asked by script, `エネルギー — ATP — を使う`
 * came out `エネルギー, ATP — を使う`, one of each.
 *
 * Only the two characters either side are read, whatever the line's length.
 * Left wrong, knowingly: an aside in Latin letters set inside such a sentence
 * behind a bracket (`細胞 (cell) — the unit of life — は`) gets a comma for its
 * first dash, which has Latin on both sides, and keeps its second.
 */
const CJK = "\\p{Script=Han}\\p{Script=Hangul}\\u3000-\\u303F\\u3040-\\u30FF\\uFF00-\\uFFEF";
const IS_CJK = new RegExp(`[${CJK}]`, "u");
const CJK_THEN_A_QUOTE = new RegExp(`[${CJK}][\\p{Pe}\\p{Pf}\\p{Pi}\\u0022\\u0027]$`, "u");
const A_QUOTE_THEN_CJK = new RegExp(`^[\\p{Ps}\\p{Pi}\\p{Pf}\\u0022\\u0027][${CJK}]`, "u");

/**
 * Whether the dash between `left` and `right` sits in Chinese, Japanese or
 * Korean text. `at` is where the dash's match starts in `line` and `end`
 * where it stops, so `left` ends at `at` and `right` starts at `end`.
 */
function besideCjk(line: string, left: string, right: string, at: number, end: number): boolean {
  if (IS_CJK.test(left) || IS_CJK.test(right)) return true;
  // Three units back hold the quote and the character before it, a pair of
  // surrogates included; three forward, the same the other way.
  return CJK_THEN_A_QUOTE.test(line.slice(Math.max(0, at - 3), at)) || A_QUOTE_THEN_CJK.test(line.slice(end, end + 3));
}

/** What every dash this rule reads is written with: an em dash, an en dash, or two hyphens. */
const ANY_DASH = /[\u2014\u2013]|--/;

export function proseDashes(line: string): string {
  return ANY_DASH.test(line) ? read(line, false) : line;
}

/**
 * `proseDashes` for a screen that draws working and code as well as prose:
 * the tutor bubble, /solve and its hint, a deep dive, a card, a study plan.
 * Only an em dash is read by the rule above. Every en dash and every `--` is
 * left as typed.
 *
 * The en dash is the one a model also types for a minus and for a range, and
 * between two words nothing on the line says which it is: `sin A – sin B`,
 * `revenue – cost`, `the difference a – b is 3` and `Monday – Friday` have
 * the shape of `fast – really fast`. The rule above reads all of them as an
 * aside (it says so, under what it gets wrong, knowingly), and a quiz's
 * explanation can carry that. A solver's own working cannot: `sin A, sin B`
 * is a list where a difference was written.
 *
 * Two hyphens are what a command, a comment and a decrement are typed with,
 * and these screens draw those inside a sentence, where no fence marks them:
 * `git checkout -- file.txt` came out `git checkout, file.txt`, which is not
 * a command, `SELECT 1 -- one` lost its comment and `i -- each time` its
 * decrement. The backticks round such a span cannot be what spares it: they
 * are taken off as it is drawn, a plan is cleaned again each time it is read,
 * and the second reading would find the same two hyphens with nothing round
 * them. A model writes an aside with an em dash far more often than with two
 * hyphens, and a command with two hyphens far more often than an aside.
 *
 * So these screens give up both, which leaves a dash where a comma was meant,
 * to never write a comma where a minus or an option was. A line with no em
 * dash in it comes back byte for byte. Left wrong, knowingly: an em dash
 * typed inside a span of code is still read.
 */
export function proseEmDashes(line: string): string {
  return line.includes("\u2014") ? read(line, true) : line;
}

function read(line: string, emOnly: boolean): string {
  const memo: LineMemo = { ends: null, operator: new Map(), run: { from: -1, to: -1, bond: false } };
  return line.replace(
    DASH,
    (whole: string, left: string, gapBefore: string, dash: string, gapAfter: string, right: string, at: number) => {
      const em = dash.startsWith("—");
      if (!em && !(gapBefore && gapAfter)) return whole;
      if (emOnly && !em) return whole;
      if (besideCjk(line, left, right, at, at + whole.length)) return whole;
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
