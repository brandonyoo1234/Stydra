/**
 * Source with its comments taken out, for the tests that read the tree as text.
 *
 * Several guards here work by searching the codebase for a shape that must not
 * appear — a `select("*")`, a bare `fetch(`. All of them have to skip comments,
 * because the comment explaining why a rule exists names the thing the rule
 * forbids, and a guard that flags its own documentation is a guard people
 * delete.
 *
 * The obvious version of this — one regex for block comments, then one for line
 * comments — is wrong, and quietly. `app/settings/page.tsx` has a line comment
 * containing `accept="image/[star]"`. The block-comment pass sees a comment
 * opening there, finds the next closing delimiter a hundred and fifty lines
 * down, and deletes everything in between — including a request
 * one of these guards exists to check. Nothing fails; the file just stops being
 * searched. That is the worst failure mode a guard can have, so this walks the
 * source once instead, tracking whether it is inside a string, a template, a
 * regex or a comment, and only comments come out.
 *
 * Comments are replaced with a space rather than nothing, so that two tokens
 * either side of one don't become a single token.
 */

/** After one of these, a `/` starts a regex literal. After anything else — an
 *  identifier, a `)`, a digit — it is division. The usual heuristic; it misses
 *  `return /re/`, which nothing in this codebase writes. */
const REGEX_MAY_FOLLOW = new Set("(,=:[!&|?{};+-*%<>~^".split(""));

export function withoutComments(source: string): string {
  let out = "";
  let prev = ""; // last significant character kept, for the regex heuristic
  let i = 0;

  const keep = (c: string) => {
    out += c;
    if (!/\s/.test(c)) prev = c;
  };

  while (i < source.length) {
    const c = source[i];
    const d = source[i + 1];

    if (c === "/" && d === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      out += " ";
      continue;
    }

    if (c === "/" && d === "*") {
      const start = i;
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      // The newlines the comment spanned are kept, so a line number counted in
      // this text is the line number in the file. Guards report the position of
      // what they found, and a doc comment above it used to shift that report
      // by however many lines the comment ran — sending whoever reads the
      // failure to the wrong place, in a file where the right place is a
      // single attribute.
      out += " " + "\n".repeat((source.slice(start, i).match(/\n/g) ?? []).length);
      continue;
    }

    // A string or a template. Everything inside is content, including the `//`
    // in every URL this app talks to and the `/*` above.
    if (c === '"' || c === "'" || c === "`") {
      keep(c);
      i++;
      while (i < source.length) {
        if (source[i] === "\\") {
          out += source[i] + (source[i + 1] ?? "");
          i += 2;
          continue;
        }
        const ch = source[i];
        out += ch;
        i++;
        if (ch === c) break;
      }
      continue;
    }

    if (c === "/" && REGEX_MAY_FOLLOW.has(prev)) {
      keep(c);
      i++;
      let inClass = false;
      while (i < source.length) {
        if (source[i] === "\\") {
          out += source[i] + (source[i + 1] ?? "");
          i += 2;
          continue;
        }
        const ch = source[i];
        out += ch;
        i++;
        if (ch === "[") inClass = true;
        else if (ch === "]") inClass = false;
        // A `/` inside a character class is literal — /[^/]+/ is one regex,
        // not two.
        else if (ch === "/" && !inClass) break;
        else if (ch === "\n") break; // unterminated; it wasn't a regex
      }
      continue;
    }

    keep(c);
    i++;
  }

  return out;
}
