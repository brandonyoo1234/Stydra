import type { Locale } from "@/lib/i18n/config";

/**
 * The bytes of a picked .txt or .md, as the text the student wrote.
 *
 * /upload used to ask the browser for `file.text()`, and that reads UTF-8 and
 * nothing else. A file saved by Korean Notepad as "ANSI" (CP949), by Hangul's
 * "save as text", by a Japanese editor as Shift-JIS, by a Chinese one as GBK or
 * by an old Windows program in windows-1252 came back as a box full of U+FFFD
 * with no error and Generate enabled: one press spent a pack on nothing.
 *
 * Nothing in a text file says what it is encoded in, so this works it out, in
 * the order of how sure each answer can be:
 *
 *  1. A byte-order mark is the file saying so itself.
 *  2. Bytes that are valid UTF-8 are UTF-8. Text in any older encoding is
 *     almost never also valid UTF-8, which is why this is tried strictly and
 *     first. The read is a bounded slice of the file (NOTES_FILE_READ_BYTES),
 *     so the last character may have been cut in half: an unfinished sequence
 *     at the very end is dropped rather than counted against the whole file.
 *  3. Western text is ASCII with single accented letters scattered through it.
 *     That shape is checked on the bytes before any East Asian decoder is
 *     asked, because those decoders accept nearly any pair of bytes — "für" is
 *     a valid GBK character followed by an r.
 *  4. Then the double-byte encodings, each held to what its language looks like
 *     once decoded: Korean is Hangul, Japanese has kana, Chinese is Han
 *     characters. Decoding without errors is not the test; Korean bytes decode
 *     without a single error as Chinese, which is why GBK is asked last.
 *
 * When nothing fits — a binary renamed .txt, an encoding not listed here —
 * the answer is `{ ok: false }` and the page says it could not read the file,
 * which is true, instead of filling the notes box with what it guessed.
 */
export type DecodedNotes = { ok: true; text: string } | { ok: false };

/** The double-byte encodings tried, strictest test first. */
const EAST_ASIAN = ["euc-kr", "shift_jis", "gbk"] as const;
type EastAsian = (typeof EAST_ASIAN)[number];

/** The encoding a reader's own files are most likely to be in. */
const OWN: Partial<Record<Locale, EastAsian>> = { ko: "euc-kr", ja: "shift_jis", zh: "gbk" };

/** Above this share of unreadable characters the text is not what was written. */
const MAX_BAD = 0.05;
/** An East Asian decoder is only believed when it left next to nothing unread. */
const MAX_BAD_GUESSED = 0.01;

function decode(label: string, bytes: Uint8Array, fatal = false): string | null {
  try {
    return new TextDecoder(label, { fatal }).decode(bytes);
  } catch {
    // Invalid bytes under `fatal`, or a runtime without this decoder.
    return null;
  }
}

/**
 * The bytes without a UTF-8 character the read cut in half at the end.
 *
 * A sequence is a lead byte and up to three continuation bytes (10xxxxxx), so
 * the last lead byte is at most four from the end; if it promises more bytes
 * than are left, it and what follows it go. Anything else is returned whole —
 * including bytes that are simply not UTF-8, which the strict decode refuses.
 */
function withoutCutUtf8Tail(bytes: Uint8Array): Uint8Array {
  for (let back = 1; back <= 4 && back <= bytes.length; back++) {
    const b = bytes[bytes.length - back];
    if ((b & 0xc0) === 0x80) continue;
    const needs = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    return needs > back ? bytes.subarray(0, bytes.length - back) : bytes;
  }
  return bytes;
}

type Shape = {
  total: number;
  /** U+FFFD, private-use and control characters: bytes the decoder had no letter for. */
  bad: number;
  /** Characters past ASCII that are letters of some script, punctuation set aside. */
  letters: number;
  hangul: number;
  kana: number;
  han: number;
};

function shapeOf(text: string): Shape {
  const s: Shape = { total: 0, bad: 0, letters: 0, hangul: 0, kana: 0, han: 0 };
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    s.total++;
    if (c < 0x80) {
      if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x0c) s.bad++;
      continue;
    }
    if (c === 0xfffd || c <= 0x9f || (c >= 0xe000 && c <= 0xf8ff)) {
      s.bad++;
      continue;
    }
    // Punctuation and full-width forms are in every East Asian text alike and
    // say nothing about which one this is.
    if ((c >= 0x2000 && c <= 0x206f) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xff60) || c === 0xb7) continue;
    s.letters++;
    if (c >= 0xac00 && c <= 0xd7a3) s.hangul++;
    else if (c >= 0x3040 && c <= 0x30ff) s.kana++;
    else if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf)) s.han++;
  }
  return s;
}

/** Whether text decoded as `label` reads as the language that encoding is for. */
function reads(label: EastAsian, s: Shape): boolean {
  if (s.letters === 0 || s.bad > s.total * MAX_BAD_GUESSED) return false;
  // Chinese bytes read as EUC-KR come out a little over half Hangul and the
  // rest hanja; Korean notes are Hangul with the odd hanja in brackets.
  if (label === "euc-kr") return s.hangul >= s.letters * 0.8;
  // Kana is what no other encoding's bytes produce here, and no Japanese
  // sentence goes without it.
  if (label === "shift_jis") return s.kana >= s.letters * 0.15 && s.kana + s.han >= s.letters * 0.8;
  return s.han >= s.letters * 0.9;
}

/**
 * Whether the bytes have the shape of Western single-byte text: mostly ASCII,
 * and the bytes that are not stand alone between ASCII ones (an é in a word).
 * Double-byte text has them in pairs and runs; so does Cyrillic or Greek in a
 * single-byte code page, which is not windows-1252 either.
 */
function looksWestern(bytes: Uint8Array): boolean {
  let high = 0;
  let alone = 0;
  let inked = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b > 0x20) inked++;
    if (b < 0x80) continue;
    high++;
    if ((i === 0 || bytes[i - 1] < 0x80) && (i === bytes.length - 1 || bytes[i + 1] < 0x80)) alone++;
  }
  return high > 0 && alone >= high * 0.5 && high <= inked * 0.5;
}

function accept(text: string | null): DecodedNotes {
  if (text === null) return { ok: false };
  const s = shapeOf(text);
  return s.bad > s.total * MAX_BAD ? { ok: false } : { ok: true, text };
}

export function decodeNotesBytes(bytes: Uint8Array, locale: Locale): DecodedNotes {
  if (bytes.length === 0) return { ok: true, text: "" };

  // 1. The file says so itself. TextDecoder takes the mark off.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return accept(utf16("utf-16le", bytes));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return accept(utf16("utf-16be", bytes));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return accept(decode("utf-8", withoutCutUtf8Tail(bytes)));

  // 2. Strictly UTF-8, or not UTF-8 at all.
  const utf8 = decode("utf-8", withoutCutUtf8Tail(bytes), true);
  if (utf8 !== null) return { ok: true, text: utf8 };

  // No text encoding below has a zero byte in it: this is a binary, or UTF-16
  // without its mark.
  if (bytes.includes(0)) return { ok: false };

  // 3. Western, before a double-byte decoder can mistake it for its own.
  if (looksWestern(bytes)) return accept(decode("windows-1252", bytes));

  // 4. The reader's own encoding first, then the others — except GBK, which is
  //    last for everyone. Its test is the one the others' text passes: Japanese
  //    and Korean bytes both decode as GBK into nothing but Han characters, so
  //    a Chinese reader's Japanese file would come back as rare hanzi. Hangul
  //    and kana are what only the right decoder produces.
  const own = OWN[locale];
  const order = [...(own && own !== "gbk" ? [own] : []), ...EAST_ASIAN.filter((l) => l !== own && l !== "gbk"), "gbk" as const];
  for (const label of order) {
    // A double-byte character cut by the bounded read is one U+FFFD at the end.
    const text = decode(label, bytes)?.replace(/�$/, "");
    if (text !== undefined && reads(label, shapeOf(text))) return { ok: true, text };
  }
  return { ok: false };
}

/** UTF-16 with its mark; a unit or a surrogate pair cut by the read is dropped. */
function utf16(label: "utf-16le" | "utf-16be", bytes: Uint8Array): string | null {
  const whole = bytes.length % 2 === 0 ? bytes : bytes.subarray(0, bytes.length - 1);
  return decode(label, whole)?.replace(/�$/, "") ?? null;
}
