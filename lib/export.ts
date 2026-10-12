/**
 * Letting a student leave with their work.
 *
 * Settings had a button that permanently deletes everything and no button that
 * gives you a copy of it, while /privacy told the reader they have "the right
 * to get a copy of your personal data" and pointed them at that same settings
 * page. So the only exit was the destructive one, and the promise on the legal
 * page had nothing behind it.
 *
 * It is also the thing a sceptical student asks before typing anything in: a
 * pack you can export to Anki or a spreadsheet is a pack that isn't hostage to
 * whether this app is still here next term. Quizlet is not on that list the way
 * Anki is: its import takes no file, only text pasted into a box on its website
 * (help.quizlet.com, 360029977151 — see lib/comparison.ts), so it reads these
 * rows only when a student copies them in, and the `#` header lines below would
 * go in as cards. What a rival does or doesn't export is claimed, with a date,
 * on the /vs page about that rival, not here.
 *
 * Everything here is a pure string function so it can be tested without a
 * browser; `downloadFile` is the one piece that touches the DOM.
 */

import { clipToUnits } from "./display-width";
import { isRemoved } from "./pack-edit";

/**
 * Excel and Sheets read a leading `=`, `+`, `-` or `@` as the start of a
 * formula, so a card whose answer begins with one is executed rather than
 * displayed — and packs get shared, so the author of the text and the person
 * opening the file are not always the same person. The standard fix is a
 * leading apostrophe.
 *
 * Numbers are exempt. `-273.15 °C` and `+44 7911` are not formulas, they are the
 * answers to real flashcards, and quoting them corrupts the card for the Anki
 * import that is the main reason this file exists.
 *
 * "Starts with a digit" is not enough on its own to earn that exemption, which
 * is what this used to ask. `-2+3+cmd|'/C calc'!A0` starts with a digit and is
 * the DDE payload the guard above exists for: Excel reads the whole cell, not
 * its first character, so a sign and a digit in front of an expression buy an
 * attacker the exemption and nothing else changes. What makes a cell inert is
 * that the rest of it holds no operator, no call and no reference — a run of
 * digits, separators, spaces and a unit cannot execute. So both have to hold.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const NUMBER_START = /^[+-]?\d/;
const FORMULA_SYNTAX = /[=+\-*/^&|!(){}[\]@]/;

function isPlainNumber(text: string): boolean {
  // `slice(1)` so the leading sign, which is the whole reason we are here, is
  // not read back as the operator that disqualifies it.
  return NUMBER_START.test(text) && !FORMULA_SYNTAX.test(text.slice(1));
}

export function csvCell(value: unknown): string {
  let text =
    value === null || value === undefined
      ? ""
      : typeof value === "string"
        ? value
        : String(value);

  if (FORMULA_START.test(text) && !isPlainNumber(text)) text = `'${text}`;

  // RFC 4180: a field containing a quote, a comma or a line break is quoted,
  // and quotes inside it are doubled. Anki and Excel both read this; Quizlet's
  // import splits pasted text on a comma, tab or dash, and is not what this
  // quoting was written for.
  if (/["\n\r,]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** RFC 4180 says CRLF, and it is the one both Excel and Anki are happiest with. */
export function toCsv(rows: readonly (readonly unknown[])[]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/**
 * Anki reads `#`-prefixed lines at the top of a file as instructions and does
 * not import them as a note, which is how the columns get names without the
 * first card of every export being a card that says "Question, Answer".
 *
 * A removed card is left out. Remove empties a card's slot and leaves the slot
 * where it is, so that no other card's ratings move (`isRemoved`,
 * lib/pack-edit.ts), and every slot used to be written here: the removed one
 * as the row `,`, which Anki imports as a note with nothing on either side.
 * The rule is `isRemoved` itself, so the file holds the cards the pack page
 * draws and counts. A card with one side typed is still a row.
 */
export function cardsToCsv(cards: readonly { question: string; answer: string }[]): string {
  const header = "#separator:comma\r\n#html:false\r\n#columns:Question,Answer\r\n";
  const rows = cards.filter((c) => !isRemoved(c)).map((c) => [c.question, c.answer]);
  // No rows, no line: a pack with every card removed is the three header
  // lines, not the header and an empty fourth line.
  return rows.length === 0 ? header : header + toCsv(rows) + "\r\n";
}

/**
 * Excel on Windows reads a file without a byte-order mark as the local
 * codepage, which turns every Sinhala, Hindi, Japanese and Chinese card into
 * mojibake — and this app is in ten languages. Anki ignores the mark.
 */
export const CSV_BOM = "\uFEFF";

/**
 * How much of a pack title a filename keeps.
 *
 * Code units rather than characters because the limit being stayed under is
 * the filesystem's, and no filesystem counts characters: NTFS allows 255
 * UTF-16 units, APFS and ext4 allow 255 UTF-8 bytes. Eighty units is 80 bytes
 * of Latin and 240 of Sinhala or Devanagari — the worst case in the scripts
 * this app ships in, and still short enough for the extension.
 */
const FILENAME_UNITS = 80;

/**
 * A filename built from a pack title the student chose.
 *
 * Path separators and the Windows reserved characters go, because a downloaded
 * file lands in a real directory. Leading dots go too: `.zshrc` is a hidden
 * file on macOS and Linux, and a download that vanishes is worse than one with
 * an ugly name. An empty result falls back rather than producing a file called
 * `.csv`.
 *
 * The cap is spent in code units and the cut is made between characters, which
 * `.slice(0, 80)` did not do. An emoji is the ordinary way a student names a
 * deck, and a title long enough to reach the cap with one at the boundary came
 * back ending in a lone surrogate — not a character at all, and not something
 * a name on disk can hold, so it is replaced or the name is dropped on the way
 * to the download. A Sinhala or Hindi title reached the cap two or three times
 * sooner in units than it looked like it should, landing in the middle of a
 * cluster, and the file arrived under a consonant with the vowel sign it was
 * written with sheared off — the one shape no reader of that script would ever
 * type. Both are the mistake `lib/i18n/format.ts` names on `graphemes`:
 * `slice` answers a question about storage, and it was being asked one about
 * writing.
 */
export function exportFilename(title: string, extension: string, fallback = "stydra"): string {
  const kept = clipToUnits(
    title
      .normalize("NFC")
      // A surrogate with no partner is the same half-character this function
      // takes care not to create, arriving already broken: the title is
      // whatever was stored, and a pack renamed through an editor that cut on
      // code units hands one over under the cap, where there is no cut to make
      // and nothing below would notice. Half a character cannot be encoded as
      // UTF-8, so the name reaches the browser unwritable however short it is.
      // Dropped rather than spaced: it is the remains of one character, not a
      // separator between two.
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
      .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\.+/, ""),
    FILENAME_UNITS,
  );
  // Trailing dots and spaces are silently dropped by Windows, which would
  // leave "notes ." and "notes" as the same file.
  const cleaned = kept.replace(/[. ]+$/, "");
  return `${cleaned || fallback}.${extension}`;
}

/**
 * Hand the browser a file. Split out so everything above stays testable.
 *
 * The object URL is revoked on a timer rather than immediately — Safari has
 * never reliably started a download from a URL revoked in the same tick — and
 * in a `finally`, so a browser that refuses the click doesn't leak the blob
 * for the life of the tab.
 */
export function downloadFile(contents: string, filename: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
