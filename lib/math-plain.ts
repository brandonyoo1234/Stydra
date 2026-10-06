/**
 * LaTeX a model wrote, as characters a student can read.
 *
 * Nothing in this app draws LaTeX. The prompts ask for plain maths and the
 * model mostly obliges, but when it does not, a card face reads
 * `$\frac{-b \pm \sqrt{b^2-4ac}}{2a}$` on a phone, character for character.
 * This file turns the small part of LaTeX that has a plain spelling into that
 * spelling, and leaves everything else exactly as it arrived:
 *
 *     \( x^2 - 5x + 6 = 0 \)                   x² - 5x + 6 = 0
 *     $x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}$   x = (-b ± √(b²-4ac))/(2a)
 *     \[ \Delta H = -285.8\ \text{kJ/mol} \]   ΔH = -285.8 kJ/mol
 *
 * The rule throughout is that an unsure reading is no reading:
 *
 * - A delimited piece (`\( \)`, `\[ \]`, `$$ $$`, `$ $`) is unwrapped only
 *   when every command inside it is one this file knows and its braces
 *   balance. Otherwise the whole piece stays, delimiters and all. A half
 *   converted formula is a different formula.
 * - `$…$` is maths only when it cannot be money: nothing but the formula
 *   between the dollars (no space inside either one) and something in it that
 *   money does not have, which is a command, `^`, `_`, `=` or a lone letter.
 *   An English letter or a digit touching a dollar from outside is a price or
 *   a shell variable (`US$5`, `$HOME/bin:$PATH`), unless the inside is one
 *   piece that starts with `^`, `_` or a command, which is how `CO$_2$`,
 *   `10$^{-3}$` and `5$\mu$m` are written. A letter of any other script
 *   touching it is a particle: Korean and Japanese write `$x^2$` and the
 *   particle with no space between. "Cost is $5 and $10 total." comes back
 *   byte for byte.
 * - What is written out must not read as a different formula. A raised or
 *   lowered letter that has no small character keeps its `^` or `_`, and gets
 *   brackets when the next thing would run into it: `e^{x}y` is `e^(x)y`, not
 *   `e^xy`. A root or a fraction is bracketed the same way when something
 *   follows it or is raised on it, and `\sin` after a letter gets a space.
 * - Outside delimiters only a known command is read (`\Delta H`, a `\frac`
 *   with its two groups), never `^` or `_`: `10^-3`, `snake_case` and `a_b`
 *   are the student's text. That is what lets a display block the screens
 *   draw one line at a time still be read, since its middle line has no
 *   delimiter on it. A command with a Latin letter straight before it, or
 *   inside a word that starts like a file path, is not a command:
 *   `C:\Users\name\theta`.
 * - Inline code and fenced blocks are copied through untouched.
 *
 * A line that is only `$$`, `\[` or `\]` and has no partner says nothing and is
 * dropped, the way a code fence line is.
 *
 * No hyphen is turned into a minus sign and no `*` into a times sign: the
 * screens that call this draw working, and other code decides those.
 *
 * Idempotent, because a card passes through here on the stream and again on
 * the save. Linear in the length of the text: braces are matched once and
 * their nesting measured then, so a nest past `MAX_DEPTH` is left as it is
 * without being walked; each closing delimiter that is missing is looked for
 * once; and whether a word starts like a file path is asked once per word.
 *
 * Every symbol below is written as an escape, so no test that scans source for
 * decorative characters has to learn this file.
 */

/** Commands that are one character, or a few. */
const SYMBOL: Record<string, string> = {
  // Operators and relations.
  pm: "\u00b1", mp: "\u2213", times: "\u00d7", div: "\u00f7", cdot: "\u00b7", ast: "*",
  leq: "\u2264", le: "\u2264", geq: "\u2265", ge: "\u2265", neq: "\u2260", ne: "\u2260",
  ll: "\u226a", gg: "\u226b", approx: "\u2248", sim: "\u223c", simeq: "\u2243",
  cong: "\u2245", equiv: "\u2261", propto: "\u221d", mid: "|", vert: "|",
  // Arrows. U+2194 is drawn as an emoji on phones, so the two-way arrow is the long one.
  to: "\u2192", rightarrow: "\u2192", longrightarrow: "\u2192", leftarrow: "\u2190", gets: "\u2190",
  Rightarrow: "\u21d2", implies: "\u21d2", Leftarrow: "\u21d0", Leftrightarrow: "\u21d4",
  iff: "\u21d4", leftrightarrow: "\u27f7", mapsto: "\u21a6", uparrow: "\u2191",
  downarrow: "\u2193", rightleftharpoons: "\u21cc",
  // The rest of what a school formula uses.
  infty: "\u221e", partial: "\u2202", nabla: "\u2207", degree: "\u00b0", circ: "\u2218",
  prime: "\u2032", angle: "\u2220", perp: "\u22a5", parallel: "\u2225", therefore: "\u2234",
  because: "\u2235", sum: "\u2211", prod: "\u220f", int: "\u222b", oint: "\u222e",
  in: "\u2208", notin: "\u2209", subset: "\u2282", subseteq: "\u2286", cup: "\u222a",
  cap: "\u2229", emptyset: "\u2205", forall: "\u2200", exists: "\u2203", neg: "\u00ac",
  land: "\u2227", lor: "\u2228", ldots: "\u2026", dots: "\u2026", cdots: "\u22ef",
  langle: "\u27e8", rangle: "\u27e9", lfloor: "\u230a", rfloor: "\u230b", lceil: "\u2308",
  rceil: "\u2309", hbar: "\u210f", ell: "\u2113", lbrace: "{", rbrace: "}",
};

/** Greek, kept apart because `\Delta H` is one name: the space after it goes. */
const GREEK: Record<string, string> = {
  alpha: "\u03b1", beta: "\u03b2", gamma: "\u03b3", delta: "\u03b4", epsilon: "\u03b5",
  varepsilon: "\u03b5", zeta: "\u03b6", eta: "\u03b7", theta: "\u03b8", vartheta: "\u03b8",
  iota: "\u03b9", kappa: "\u03ba", lambda: "\u03bb", mu: "\u03bc", nu: "\u03bd", xi: "\u03be",
  pi: "\u03c0", rho: "\u03c1", sigma: "\u03c3", tau: "\u03c4", upsilon: "\u03c5",
  phi: "\u03c6", varphi: "\u03c6", chi: "\u03c7", psi: "\u03c8", omega: "\u03c9",
  Gamma: "\u0393", Delta: "\u0394", Theta: "\u0398", Lambda: "\u039b", Xi: "\u039e",
  Pi: "\u03a0", Sigma: "\u03a3", Upsilon: "\u03a5", Phi: "\u03a6", Psi: "\u03a8",
  Omega: "\u03a9",
};

/** Commands that are their own name: `\sin x` is "sin x". */
const NAMED = new Set([
  "sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh",
  "tanh", "log", "ln", "lg", "exp", "lim", "max", "min", "det", "gcd", "mod", "deg",
]);

/** Commands that only size or place what follows them. */
const SILENT = new Set([
  "left", "right", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr",
  "displaystyle", "textstyle", "limits", "nolimits",
]);

/** Commands whose one group is read as it is written. */
const TEXT = new Set(["text", "mathrm", "textrm", "textbf", "textit", "operatorname", "mbox", "ce"]);

/** Commands whose one group is maths, drawn without the styling. */
const STYLE = new Set(["mathbf", "mathit", "mathsf", "boldsymbol", "bm", "boxed"]);

/** Commands that put a mark over one letter. */
const ACCENT: Record<string, string> = { vec: "\u20d7", hat: "\u0302", bar: "\u0304" };

const SPACE = new Set(["quad", "qquad", "enspace", "thinspace"]);

/** `\mathbb{R}`. */
const BLACKBOARD: Record<string, string> = {
  R: "\u211d", N: "\u2115", Z: "\u2124", Q: "\u211a", C: "\u2102",
};

const SUPERSCRIPT: Record<string, string> = {
  "0": "\u2070", "1": "\u00b9", "2": "\u00b2", "3": "\u00b3", "4": "\u2074", "5": "\u2075",
  "6": "\u2076", "7": "\u2077", "8": "\u2078", "9": "\u2079", "+": "\u207a", "-": "\u207b",
  "\u2212": "\u207b", "=": "\u207c", "(": "\u207d", ")": "\u207e", n: "\u207f", i: "\u2071",
};

const SUBSCRIPT: Record<string, string> = {
  "0": "\u2080", "1": "\u2081", "2": "\u2082", "3": "\u2083", "4": "\u2084", "5": "\u2085",
  "6": "\u2086", "7": "\u2087", "8": "\u2088", "9": "\u2089", "+": "\u208a", "-": "\u208b",
  "\u2212": "\u208b", "=": "\u208c", "(": "\u208d", ")": "\u208e",
  a: "\u2090", e: "\u2091", o: "\u2092", x: "\u2093", h: "\u2095", k: "\u2096", l: "\u2097",
  m: "\u2098", n: "\u2099", p: "\u209a", s: "\u209b", t: "\u209c", i: "\u1d62", j: "\u2c7c",
  r: "\u1d63", u: "\u1d64", v: "\u1d65",
};

/** Roots that have a character of their own. */
const ROOT: Record<string, string> = { "2": "\u221a", "3": "\u221b", "4": "\u221c" };
const SQRT = "\u221a";

/** Nesting deeper than this is not a formula a student reads; it is left as it is. */
const MAX_DEPTH = 16;

const BACKSLASH = 92;
const DOLLAR = 36;
const BACKTICK = 96;
const NEWLINE = 10;

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isDigit = (c: number) => c >= 48 && c <= 57;
const isBlank = (c: number) => c === 32 || c === 9;

/** One number, or one letter: what a fraction or a root can hold without brackets. */
const ONE_TERM = /^(?:\d+(?:\.\d+)?|[\p{L}\p{N}])$/u;
const WORD_CHAR = /[\p{L}\p{N}_]/u;
/** What a price or a shell variable has beside its dollar: `US$5`, `$HOME`. */
const ASCII_WORD = /[A-Za-z0-9_]/;
/** A formula that hangs on the word beside it: `CO$_2$`, `10$^{-3}$`, `5$\mu$m`. */
const HANGS = /^[\\^_]\S*$/;
/** How long the index of a root may be, brackets and all: `\sqrt[3]{x}`. */
const MAX_ROOT_INDEX = 8;
const ONE_LETTER = /^\p{L}$/u;
/** What a file path starts with: `C:\`, `\\server`, `.\`, `~/`. Quotes and brackets may open it. */
const PATH_START = /["'([{<]*(?:[A-Za-z]:[\\/]|\\\\|[.~]{1,2}[\\/])/y;

/** Every character of `s` as a superscript or a subscript, or null when one has none. */
function raised(s: string, table: Record<string, string>): string | null {
  let out = "";
  for (const ch of s) {
    const to = table[ch];
    if (to === undefined) return null;
    out += to;
  }
  return out;
}

class Reader {
  /**
   * `close[i]` is the index of the `}` that closes the `{` at `i`, or -1 when
   * nothing closes it or when the braces inside it nest past `MAX_DEPTH`.
   * Reading such a group would stop at that depth anyway; knowing it here is
   * what keeps ten thousand nested groups from each being walked sixteen deep.
   */
  private readonly close: Int32Array;

  constructor(private readonly text: string) {
    const close = new Int32Array(text.length).fill(-1);
    const open: number[] = [];
    /** `tall[d]` is how deep the braces nest inside the group open at depth `d`. */
    const tall: number[] = [0];
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === BACKSLASH) i++;
      else if (c === 123) {
        open.push(i);
        tall.push(0);
      } else if (c === 125 && open.length) {
        const height = (tall.pop() as number) + 1;
        const at = open.pop() as number;
        if (height <= MAX_DEPTH) close[at] = i;
        if (height > tall[tall.length - 1]) tall[tall.length - 1] = height;
      }
    }
    this.close = close;
  }

  /** The end of the braced groups that start at `i`: `{a}{b}` after a command's name. */
  groupsEnd(i: number): number {
    while (this.text.charCodeAt(i) === 123 && this.close[i] > i) i = this.close[i] + 1;
    return i;
  }

  /** The end of the run of letters that starts at `i`. */
  private nameEnd(i: number, end: number): number {
    while (i < end && isLetter(this.text.charCodeAt(i))) i++;
    return i;
  }

  /**
   * Whether what stands at `i` would run into the plain text written just
   * before it: a letter, a digit, an opening bracket, a group, or a command
   * that is written as a letter. `e^{x}y` must not come out as `e^xy`.
   */
  private runsOn(i: number, end: number): boolean {
    if (i >= end) return false;
    const t = this.text;
    const c = t.charCodeAt(i);
    if (c === 40 || c === 123) return true;
    if (c !== BACKSLASH) return WORD_CHAR.test(String.fromCodePoint(t.codePointAt(i) as number));
    if (i + 1 >= end || !isLetter(t.charCodeAt(i + 1))) return false;
    const name = t.slice(i + 1, this.nameEnd(i + 1, end));
    // A space, or a function name that brings its own space, keeps them apart.
    if (SPACE.has(name) || NAMED.has(name)) return false;
    const symbol = Object.hasOwn(SYMBOL, name) ? SYMBOL[name] : undefined;
    return symbol === undefined || symbol === "{" || WORD_CHAR.test(symbol);
  }

  /** Whether something is raised or lowered on what ends just before `i`. */
  private raisedAt(i: number, end: number): boolean {
    return i < end && (this.text.charCodeAt(i) === 94 || this.text.charCodeAt(i) === 95);
  }

  /**
   * What a command takes: a braced group, or the one letter or digit after it.
   * `from`/`to` bound its inside and `next` is where reading goes on.
   */
  private argument(i: number, end: number): { from: number; to: number; next: number } | null {
    const t = this.text;
    while (i < end && isBlank(t.charCodeAt(i))) i++;
    if (i >= end) return null;
    const c = t.charCodeAt(i);
    if (c === 123) {
      const m = this.close[i];
      return m > i && m < end ? { from: i + 1, to: m, next: m + 1 } : null;
    }
    return isLetter(c) || isDigit(c) ? { from: i, to: i + 1, next: i + 1 } : null;
  }

  /**
   * The command whose name starts at `i` (the character after its backslash),
   * as plain text, with where reading goes on; null when it has no plain
   * spelling. `before` is the character already written before it, `inMath`
   * whether the command sits inside delimiters.
   */
  command(
    i: number, end: number, depth: number, before: string, inMath: boolean,
  ): { text: string; next: number; space?: boolean } | null {
    const t = this.text;
    const j = this.nameEnd(i, end);
    const name = t.slice(i, j);

    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const a = this.argument(j, end);
      const b = a && this.argument(a.next, end);
      if (!a || !b) return null;
      const top = this.math(a.from, a.to, depth + 1);
      const bottom = top === null ? null : this.math(b.from, b.to, depth + 1);
      if (top === null || bottom === null || !top.trim() || !bottom.trim()) return null;
      const n = ONE_TERM.test(top.trim()) ? top.trim() : `(${top.trim()})`;
      const d = ONE_TERM.test(bottom.trim()) ? bottom.trim() : `(${bottom.trim()})`;
      // `3\frac{1}{2}`, `\frac{1}{2}mv^2`, `\frac{a}{b+c}d` and `\frac{a}{b}^2`
      // must not read as 31/2, 1/2mv, a/((b+c)d) and a/(b squared).
      const joinsBefore = n[0] !== "(" && (WORD_CHAR.test(before) || before === ")");
      const joinsAfter = this.runsOn(b.next, end) || this.raisedAt(b.next, end);
      const text = joinsBefore || joinsAfter ? `(${n}/${d})` : `${n}/${d}`;
      return { text, next: b.next };
    }

    if (name === "sqrt") {
      let k = j;
      let sign = SQRT;
      if (k < end && t.charCodeAt(k) === 91) {
        // Looked for only as far as an index can reach, not to the end of the text.
        let m = k + 1;
        while (m < end && m - k <= MAX_ROOT_INDEX && t.charCodeAt(m) !== 93) m++;
        if (m >= end || t.charCodeAt(m) !== 93) return null;
        const index = t.slice(k + 1, m).trim();
        const up = ROOT[index] ?? (raised(index, SUPERSCRIPT) ? `${raised(index, SUPERSCRIPT)}${SQRT}` : null);
        if (!index || up === null) return null;
        sign = up;
        k = m + 1;
      }
      const a = this.argument(k, end);
      const inside = a && this.math(a.from, a.to, depth + 1);
      if (!a || inside === null || !inside.trim()) return null;
      const x = inside.trim();
      // `\sqrt{2}x` is not the root of 2x, and `\sqrt{x}^2` is not the root of x squared.
      const bare = ONE_TERM.test(x) && !this.runsOn(a.next, end);
      const root = bare ? `${sign}${x}` : `${sign}(${x})`;
      return { text: this.raisedAt(a.next, end) ? `(${root})` : root, next: a.next };
    }

    if (TEXT.has(name) || STYLE.has(name) || name in ACCENT || name === "mathbb") {
      // A group, not a bare letter: `\text x` is not something a model writes.
      if (t.charCodeAt(j) !== 123) return null;
      const a = this.argument(j, end);
      if (!a) return null;
      if (TEXT.has(name)) {
        const raw = t.slice(a.from, a.to);
        return /[\\$`{}]/.test(raw) ? null : { text: raw, next: a.next };
      }
      const inside = this.math(a.from, a.to, depth + 1);
      if (inside === null) return null;
      if (STYLE.has(name)) return { text: inside, next: a.next };
      if (name === "mathbb") {
        const to = BLACKBOARD[inside];
        return to ? { text: to, next: a.next } : null;
      }
      return ONE_LETTER.test(inside) ? { text: inside + ACCENT[name], next: a.next } : null;
    }

    if (SPACE.has(name)) return { text: "", next: j, space: true };
    if (SILENT.has(name)) return { text: "", next: j };
    // `x\sin x` is "x sin x": a function's name does not run on from a letter.
    if (NAMED.has(name)) return { text: WORD_CHAR.test(before) || before === ")" ? ` ${name}` : name, next: j };

    const greek = Object.hasOwn(GREEK, name) ? GREEK[name] : undefined;
    if (greek !== undefined) {
      // `\Delta H` and `\pi r^2` are one name each; `\theta is` is two words.
      let next = j;
      if (
        inMath && t.charCodeAt(j) === 32 && j + 1 < end &&
        (isLetter(t.charCodeAt(j + 1)) || isDigit(t.charCodeAt(j + 1))) &&
        (j + 2 >= end || !isLetter(t.charCodeAt(j + 2)))
      ) next = j + 1;
      return { text: greek, next };
    }
    const symbol = Object.hasOwn(SYMBOL, name) ? SYMBOL[name] : undefined;
    return symbol === undefined ? null : { text: symbol, next: j };
  }

  /**
   * `text[from, to)` read as maths: plain text, or null when anything in it
   * has no plain spelling, so the caller can leave the whole piece alone.
   */
  math(from: number, to: number, depth: number): string | null {
    if (depth > MAX_DEPTH) return null;
    const t = this.text;
    let out = "";
    let last = "";
    const put = (s: string) => {
      if (s) {
        out += s;
        last = s[s.length - 1];
      }
    };
    /** One space, and none of the spaces typed after the command that asked for it. */
    const space = (i: number): number => {
      if (last !== " ") put(" ");
      while (i < to && isBlank(t.charCodeAt(i))) i++;
      return i;
    };

    let i = from;
    while (i < to) {
      const c = t.charCodeAt(i);
      if (c === BACKSLASH) {
        const n = i + 1 < to ? t.charCodeAt(i + 1) : -1;
        if (isLetter(n)) {
          const got = this.command(i + 1, to, depth, last, true);
          if (!got) return null;
          put(got.text);
          i = got.space ? space(got.next) : got.next;
        } else if (n === 32 || n === 44 || n === 59 || n === 58) i = space(i + 2); // `\ ` `\,` `\;` `\:`
        else if (n === 33) i += 2; // `\!`
        else if (n === 37 || n === 123 || n === 125 || n === 95 || n === 38 || n === 35) {
          put(t[i + 1]); // `\%` `\{` `\}` `\_` `\&` `\#`
          i += 2;
        } else return null;
      } else if (c === 94 || c === 95) {
        const sup = c === 94;
        const n = i + 1 < to ? t.charCodeAt(i + 1) : -1;
        let inside: string | null;
        let next: number;
        if (n === 123) {
          const m = this.close[i + 1];
          if (!(m > i && m < to)) return null;
          inside = this.math(i + 2, m, depth + 1);
          next = m + 1;
        } else if (n === BACKSLASH && i + 2 < to && isLetter(t.charCodeAt(i + 2))) {
          const got = this.command(i + 2, this.nameEnd(i + 2, to), depth + 1, "", true);
          inside = got ? got.text : null;
          next = this.nameEnd(i + 2, to);
        } else if (n === -1 || n === 32 || n === 9 || n === NEWLINE || n === 125 || n === DOLLAR || n === BACKTICK) {
          // A caret or an underscore with nothing to raise: it is itself.
          put(t[i]);
          i++;
          continue;
        } else {
          const cp = t.codePointAt(i + 1) as number;
          inside = String.fromCodePoint(cp);
          next = i + 1 + inside.length;
        }
        if (inside === null) return null;
        inside = inside.trim();
        if (sup && (inside === SYMBOL.circ || inside === SYMBOL.degree)) put(SYMBOL.degree);
        else if (sup && inside === SYMBOL.prime) put(SYMBOL.prime);
        else if (inside) {
          // A word under a letter stays a word: `v_max`, not seven tiny letters.
          const aWord = !sup && inside.length > 1 && /^[A-Za-z]+$/.test(inside);
          const up = aWord ? null : raised(inside, sup ? SUPERSCRIPT : SUBSCRIPT);
          const one = [...inside].length === 1;
          // `e^{x}y` and `v_{max}t` keep their brackets, or they read `e^xy` and `v_maxt`.
          const bare = (one || aWord) && !this.runsOn(next, to);
          put(up ?? (bare ? `${t[i]}${inside}` : `${t[i]}(${inside})`));
        }
        i = next;
      } else if (c === 123) {
        const m = this.close[i];
        if (!(m > i && m < to)) return null;
        const inside = this.math(i + 1, m, depth + 1);
        if (inside === null) return null;
        put(inside);
        i = m + 1;
      } else if (c === 125 || c === DOLLAR || c === BACKTICK) return null;
      else {
        // The run of ordinary characters up to the next one that means something.
        let j = i + 1;
        while (j < to) {
          const d = t.charCodeAt(j);
          if (d === BACKSLASH || d === 94 || d === 95 || d === 123 || d === 125 || d === DOLLAR || d === BACKTICK) break;
          j++;
        }
        put(t.slice(i, j));
        i = j;
      }
    }
    return out;
  }
}

/**
 * Whether `$inside$` is a formula and not two prices: see the file comment.
 * `before` and `after` are the characters outside the two dollars.
 */
function isDollarMath(inside: string, before: string, after: string): boolean {
  if (!inside || /^\s|\s$/.test(inside)) return false;
  const hangs = HANGS.test(inside);
  if (ASCII_WORD.test(before) && !hangs) return false;
  if (ASCII_WORD.test(after) && !hangs && !ONE_LETTER.test(inside)) return false;
  return /[\\^_=]/.test(inside) || ONE_LETTER.test(inside);
}

/**
 * How many times the text is read at most. Unwrapping one formula can put two
 * pieces side by side that only then read as a formula (`\sqrt` left bare
 * before `\[5\]`), and a card is repaired on the stream and again on the save,
 * so the answer has to be one a second call leaves alone. One more reading
 * settles nearly every text and the rest stop here.
 */
const MAX_PASSES = 6;

/** The text with the LaTeX in it written as plain characters. See the file comment. */
export function mathToPlain(text: string): string {
  let current = text;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = onePass(current);
    if (next === current) return current;
    current = next;
  }
  return current;
}

function onePass(text: string): string {
  if (!text.includes("\\") && !text.includes("$")) return text;

  const t = text;
  const n = t.length;
  const reader = new Reader(t);
  const parts: string[] = [];
  /** `parts.length` where the line being written began, and whether it is blank so far. */
  let lineStart = 0;
  let lineBlank = true;
  let last = "";
  /** Where the word being read began, for `PATH_START`. */
  let wordStart = 0;
  /** The word `PATH_START` was last asked about, and its answer: once per word. */
  let pathAsked = -1;
  let pathAnswer = false;
  const inPath = (): boolean => {
    if (pathAsked !== wordStart) {
      pathAsked = wordStart;
      PATH_START.lastIndex = wordStart;
      pathAnswer = PATH_START.test(t);
    }
    return pathAnswer;
  };
  /** A closing delimiter that was looked for and is not there is not looked for again. */
  const missing = { paren: false, bracket: false, display: false };

  const emit = (s: string) => {
    if (!s) return;
    const nl = s.lastIndexOf("\n");
    if (nl >= 0) {
      parts.push(s.slice(0, nl + 1));
      lineStart = parts.length;
      const rest = s.slice(nl + 1);
      if (rest) parts.push(rest);
      lineBlank = !/[^ \t]/.test(rest);
    } else {
      parts.push(s);
      if (lineBlank && /[^ \t]/.test(s)) lineBlank = false;
    }
    last = s[s.length - 1];
  };

  /** The index of the `\` of the next `\)` or `\]` at or after `i`, or -1. */
  const closer = (i: number, mark: number): number => {
    for (; i < n - 1; i++) {
      if (t.charCodeAt(i) !== BACKSLASH) continue;
      if (t.charCodeAt(i + 1) === mark) return i;
      i++;
    }
    return -1;
  };

  /**
   * A delimiter with no partner, `width` characters at `i`. Alone on its line
   * it is dropped with the line; otherwise it is written as it is.
   */
  const unpaired = (i: number, width: number): number => {
    if (lineBlank) {
      let j = i + width;
      while (j < n && isBlank(t.charCodeAt(j))) j++;
      if (j < n && t.charCodeAt(j) === 13) j++;
      if (j >= n || t.charCodeAt(j) === NEWLINE) {
        parts.length = lineStart;
        last = lineStart ? "\n" : "";
        wordStart = Math.min(j + 1, n);
        return wordStart;
      }
    }
    emit(t.slice(i, i + width));
    return i + width;
  };

  /** `t[from, to)` between delimiters that end at `next`: read, or left whole from `i`. */
  const delimited = (i: number, from: number, to: number, next: number): number => {
    const plain = reader.math(from, to, 0);
    emit(plain !== null && plain.trim() ? plain.trim() : t.slice(i, next));
    return next;
  };

  let i = 0;
  while (i < n) {
    const c = t.charCodeAt(i);

    if (c === BACKTICK) {
      let run = i;
      while (run < n && t.charCodeAt(run) === BACKTICK) run++;
      let end: number;
      if (run - i >= 3) {
        // A fenced block, to the end of its closing fence or of the text.
        const shut = t.indexOf("```", run);
        end = shut < 0 ? n : shut + 3;
        while (end < n && t.charCodeAt(end) === BACKTICK) end++;
      } else {
        // Inline code, when it closes on this line.
        let shut = run;
        while (shut < n && t.charCodeAt(shut) !== BACKTICK && t.charCodeAt(shut) !== NEWLINE) shut++;
        end = shut < n && t.charCodeAt(shut) === BACKTICK ? shut : run;
        while (end < n && t.charCodeAt(end) === BACKTICK) end++;
      }
      emit(t.slice(i, end));
      i = end;
      continue;
    }

    if (c === DOLLAR) {
      if (t.charCodeAt(i + 1) === DOLLAR) {
        const shut = missing.display ? -1 : t.indexOf("$$", i + 2);
        if (shut < 0) {
          missing.display = true;
          i = unpaired(i, 2);
        } else i = delimited(i, i + 2, shut, shut + 2);
        continue;
      }
      let shut = i + 1;
      while (shut < n) {
        const d = t.charCodeAt(shut);
        if (d === DOLLAR || d === NEWLINE) break;
        shut += d === BACKSLASH ? 2 : 1;
      }
      if (shut < n && t.charCodeAt(shut) === DOLLAR) {
        const inside = t.slice(i + 1, shut);
        if (isDollarMath(inside, last, shut + 1 < n ? t[shut + 1] : "")) {
          const plain = reader.math(i + 1, shut, 0);
          if (plain !== null) {
            emit(plain);
            i = shut + 1;
            continue;
          }
        }
      }
      emit("$");
      i++;
      continue;
    }

    if (c === BACKSLASH) {
      const next = i + 1 < n ? t.charCodeAt(i + 1) : -1;
      if (next === 40 || next === 91) {
        const key = next === 40 ? "paren" : "bracket";
        const shut = missing[key] ? -1 : closer(i + 2, next === 40 ? 41 : 93);
        if (shut < 0) {
          missing[key] = true;
          i = next === 91 ? unpaired(i, 2) : (emit(t.slice(i, i + 2)), i + 2);
        } else i = delimited(i, i + 2, shut, shut + 2);
        continue;
      }
      if (next === 93) {
        i = unpaired(i, 2);
        continue;
      }
      if (isLetter(next)) {
        let j = i + 1;
        while (j < n && isLetter(t.charCodeAt(j))) j++;
        const got = isLetter(last.charCodeAt(0)) || inPath()
          ? null
          : reader.command(i + 1, n, 0, last, false);
        if (got && got.text) {
          if (got.text === SYMBOL.circ && last === "^") {
            // `90^\circ`, written without dollars.
            const tail = parts[parts.length - 1];
            parts[parts.length - 1] = tail.slice(0, -1);
            emit(SYMBOL.degree);
          } else emit(got.text);
          i = got.next;
        } else {
          // Left as it is, with its groups: nothing inside them is tried again,
          // which is also what keeps a deep nest of them from being walked twice.
          const end = reader.groupsEnd(j);
          emit(t.slice(i, end));
          i = end;
        }
        continue;
      }
      if (next === 32 || next === 44) {
        // `-285.8\ \text{kJ/mol}`: a LaTeX space is a space when a unit follows it.
        let j = i + 2;
        while (j < n && isBlank(t.charCodeAt(j))) j++;
        if (t.startsWith("\\text{", j) || t.startsWith("\\mathrm{", j)) {
          if (last !== " ") emit(" ");
          i = j;
          wordStart = j;
          continue;
        }
      }
      if (next === 37 && isDigit(last.charCodeAt(0))) {
        emit("%"); // `50\%`
        i += 2;
        continue;
      }
      emit(t.slice(i, i + 2));
      i += 2;
      continue;
    }

    // Ordinary text, up to the next character that can start something.
    let j = i;
    while (j < n) {
      const d = t.charCodeAt(j);
      if (d === BACKSLASH || d === DOLLAR || d === BACKTICK) break;
      if (d === 32 || d === 9 || d === NEWLINE || d === 13) wordStart = j + 1;
      j++;
    }
    emit(t.slice(i, j));
    i = j;
  }

  return parts.join("");
}

/**
 * A quiz question with its LaTeX written out, on the question and on each of
 * its options.
 *
 * The right answer is found again by its text after the shuffle, and a
 * question with two options that read the same cannot be marked, so the
 * options are converted together or not at all: when writing them out would
 * leave one empty or make two of them the same string, they all stay as the
 * model wrote them. The same question object comes back when nothing changed.
 */
export function plainQuizQuestion<Q extends { question: string; options: string[] }>(q: Q): Q {
  const asked = mathToPlain(q.question);
  const question = asked.trim() ? asked : q.question;
  const plain = q.options.map((o) => mathToPlain(o));
  const seen = new Set(plain.map((o) => o.trim().toLowerCase()));
  const options = seen.size === plain.length && !seen.has("") ? plain : q.options;
  const same = question === q.question && options.every((o, i) => o === q.options[i]);
  return same ? q : { ...q, question, options };
}
