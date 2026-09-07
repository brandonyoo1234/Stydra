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

/**
 * The same job for a stylesheet, which is a different language.
 *
 * `withoutComments` is the wrong walker for CSS, even though on globals.css as it
 * stands the two agree to the byte — the sheet's one `http://` is inside quotes,
 * which that walker respects. What it is, is one edit away from wrong in two
 * ways. CSS has no `//` comments, so a line-comment pass is a pass that can only
 * do damage: an unquoted `url(http://…)` loses the rest of its line. And a bare
 * `/` is division-or-regex in JavaScript but a separator in `font: 12px/1.5` and
 * `border-radius: 50% / 20%`, where the `%` before it is exactly the character
 * that makes that walker start reading a regex — and it would then swallow the
 * sheet to the next slash.
 *
 * Which is why the tests for this are written on fixtures and not on the file:
 * the question is which walker is correct for the language, not which one
 * today's stylesheet happens to survive.
 *
 * So: block comments only, strings respected, which is the whole of CSS comment
 * syntax. It lives here rather than inline in the one test that reads the sheet,
 * because "strip the comments" having two spellings in two files is how the
 * twenty copies of the wrong one got written.
 */
export function withoutCssComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === "/" && source[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      // Newlines kept, so a line number counted here is the line in the sheet.
      out += " " + "\n".repeat((source.slice(start, i).match(/\n/g) ?? []).length);
      continue;
    }
    if (c === '"' || c === "'") {
      out += c;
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
    out += c;
    i++;
  }
  return out;
}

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

/**
 * The same job for SQL, where the only comment form that matters is a `--` line.
 *
 * An arrow rather than a `function`, deliberately: the guard in
 * strip-comments.test.ts finds a local stripper by looking for
 * `function …Comments…(`, it reports the first one it finds in a file, and this
 * module is exempt on the understanding that the name it reports stays
 * `withoutCssComments`. A second `function` here would rename that answer and
 * make the sweep's own proof-of-life assertion fail.
 *
 * Two files strip SQL — the `fbclid` scrub's shape and its call site — and both
 * used to carry their own copy. Neither is wrong, but a copy is where a
 * difference goes: `--` inside a string literal is not a comment, and the day
 * one of them learns that and the other does not is the day two guards disagree
 * about what the same file says. This does not know it either, and now there is
 * one place to teach.
 */
export const withoutSqlComments = (sql: string): string => sql.replace(/^\s*--.*$/gm, "");
