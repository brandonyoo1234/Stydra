/**
 * A picked .txt is read as what it says, whatever it was saved in.
 *
 * /upload read a notes file with the browser's `.text()`, which is UTF-8 and
 * nothing else. A file out of Korean Notepad (CP949), Hangul's "save as text",
 * a Shift-JIS or GBK editor or an old windows-1252 program filled the notes box
 * with U+FFFD — 312 of 456 characters for the Korean fixture in the browser —
 * with no error and Generate enabled.
 *
 * The bytes below are written out rather than encoded here, because node has no
 * encoder for any of these: each array is the sentence beside it as the named
 * encoding stores it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeNotesBytes, type DecodedNotes } from "../lib/notes-file-decode";
import { LOCALES } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const KO = "미토콘드리아는 세포의 발전소이다. 산화적 인산화로 ATP를 만든다.";
const KO_EUCKR = [0xb9, 0xcc, 0xc5, 0xe4, 0xc4, 0xdc, 0xb5, 0xe5, 0xb8, 0xae, 0xbe, 0xc6, 0xb4, 0xc2, 0x20, 0xbc, 0xbc, 0xc6, 0xf7, 0xc0, 0xc7, 0x20, 0xb9, 0xdf, 0xc0, 0xfc, 0xbc, 0xd2, 0xc0, 0xcc, 0xb4, 0xd9, 0x2e, 0x20, 0xbb, 0xea, 0xc8, 0xad, 0xc0, 0xfb, 0x20, 0xc0, 0xce, 0xbb, 0xea, 0xc8, 0xad, 0xb7, 0xce, 0x20, 0x41, 0x54, 0x50, 0xb8, 0xa6, 0x20, 0xb8, 0xb8, 0xb5, 0xe7, 0xb4, 0xd9, 0x2e];

const JA = "ミトコンドリアは細胞の発電所である。酸化的リン酸化でATPを作る。";
const JA_SJIS = [0x83, 0x7e, 0x83, 0x67, 0x83, 0x52, 0x83, 0x93, 0x83, 0x68, 0x83, 0x8a, 0x83, 0x41, 0x82, 0xcd, 0x8d, 0xd7, 0x96, 0x45, 0x82, 0xcc, 0x94, 0xad, 0x93, 0x64, 0x8f, 0x8a, 0x82, 0xc5, 0x82, 0xa0, 0x82, 0xe9, 0x81, 0x42, 0x8e, 0x5f, 0x89, 0xbb, 0x93, 0x49, 0x83, 0x8a, 0x83, 0x93, 0x8e, 0x5f, 0x89, 0xbb, 0x82, 0xc5, 0x41, 0x54, 0x50, 0x82, 0xf0, 0x8d, 0xec, 0x82, 0xe9, 0x81, 0x42];

const ZH = "线粒体是细胞的发电站，它通过氧化磷酸化产生ATP。";
const ZH_GBK = [0xcf, 0xdf, 0xc1, 0xa3, 0xcc, 0xe5, 0xca, 0xc7, 0xcf, 0xb8, 0xb0, 0xfb, 0xb5, 0xc4, 0xb7, 0xa2, 0xb5, 0xe7, 0xd5, 0xbe, 0xa3, 0xac, 0xcb, 0xfc, 0xcd, 0xa8, 0xb9, 0xfd, 0xd1, 0xf5, 0xbb, 0xaf, 0xc1, 0xd7, 0xcb, 0xe1, 0xbb, 0xaf, 0xb2, 0xfa, 0xc9, 0xfa, 0x41, 0x54, 0x50, 0xa1, 0xa3];

const FR = "café résumé";
const FR_1252 = [0x63, 0x61, 0x66, 0xe9, 0x20, 0x72, 0xe9, 0x73, 0x75, 0x6d, 0xe9];

// Every accented letter here is followed by another letter, which makes each
// pair a valid GBK character and most of them valid Shift-JIS: the text an
// East Asian decoder takes for its own without one error.
const DE = "Für Mädchen über größere Öfen: die Zelle atmet. Übung macht den Meister, sagt Jürgen.";
const DE_1252 = [0x46, 0xfc, 0x72, 0x20, 0x4d, 0xe4, 0x64, 0x63, 0x68, 0x65, 0x6e, 0x20, 0xfc, 0x62, 0x65, 0x72, 0x20, 0x67, 0x72, 0xf6, 0xdf, 0x65, 0x72, 0x65, 0x20, 0xd6, 0x66, 0x65, 0x6e, 0x3a, 0x20, 0x64, 0x69, 0x65, 0x20, 0x5a, 0x65, 0x6c, 0x6c, 0x65, 0x20, 0x61, 0x74, 0x6d, 0x65, 0x74, 0x2e, 0x20, 0xdc, 0x62, 0x75, 0x6e, 0x67, 0x20, 0x6d, 0x61, 0x63, 0x68, 0x74, 0x20, 0x64, 0x65, 0x6e, 0x20, 0x4d, 0x65, 0x69, 0x73, 0x74, 0x65, 0x72, 0x2c, 0x20, 0x73, 0x61, 0x67, 0x74, 0x20, 0x4a, 0xfc, 0x72, 0x67, 0x65, 0x6e, 0x2e];

// Word's curly quotes and dash: the bytes 0x91–0x97, which are punctuation in
// windows-1252 and control characters in Latin-1.
const QUOTED = "She said “the cell’s powerhouse” — naïve, but fine.";
const QUOTED_1252 = [0x53, 0x68, 0x65, 0x20, 0x73, 0x61, 0x69, 0x64, 0x20, 0x93, 0x74, 0x68, 0x65, 0x20, 0x63, 0x65, 0x6c, 0x6c, 0x92, 0x73, 0x20, 0x70, 0x6f, 0x77, 0x65, 0x72, 0x68, 0x6f, 0x75, 0x73, 0x65, 0x94, 0x20, 0x97, 0x20, 0x6e, 0x61, 0xef, 0x76, 0x65, 0x2c, 0x20, 0x62, 0x75, 0x74, 0x20, 0x66, 0x69, 0x6e, 0x65, 0x2e];

// English notes with the Korean term in brackets: mostly ASCII, still EUC-KR.
const KO_EN = "Cell biology notes. The mitochondrion (미토콘드리아) makes ATP by oxidative phosphorylation (산화적 인산화).";
const KO_EN_EUCKR = [0x43, 0x65, 0x6c, 0x6c, 0x20, 0x62, 0x69, 0x6f, 0x6c, 0x6f, 0x67, 0x79, 0x20, 0x6e, 0x6f, 0x74, 0x65, 0x73, 0x2e, 0x20, 0x54, 0x68, 0x65, 0x20, 0x6d, 0x69, 0x74, 0x6f, 0x63, 0x68, 0x6f, 0x6e, 0x64, 0x72, 0x69, 0x6f, 0x6e, 0x20, 0x28, 0xb9, 0xcc, 0xc5, 0xe4, 0xc4, 0xdc, 0xb5, 0xe5, 0xb8, 0xae, 0xbe, 0xc6, 0x29, 0x20, 0x6d, 0x61, 0x6b, 0x65, 0x73, 0x20, 0x41, 0x54, 0x50, 0x20, 0x62, 0x79, 0x20, 0x6f, 0x78, 0x69, 0x64, 0x61, 0x74, 0x69, 0x76, 0x65, 0x20, 0x70, 0x68, 0x6f, 0x73, 0x70, 0x68, 0x6f, 0x72, 0x79, 0x6c, 0x61, 0x74, 0x69, 0x6f, 0x6e, 0x20, 0x28, 0xbb, 0xea, 0xc8, 0xad, 0xc0, 0xfb, 0x20, 0xc0, 0xce, 0xbb, 0xea, 0xc8, 0xad, 0x29, 0x2e];

// "Митохондрия — электростанция клетки." in windows-1251, which is not one of
// the encodings read: every byte of it is a letter in windows-1252 too.
const RU_1251 = [0xcc, 0xe8, 0xf2, 0xee, 0xf5, 0xee, 0xed, 0xe4, 0xf0, 0xe8, 0xff, 0x20, 0x97, 0x20, 0xfd, 0xeb, 0xe5, 0xea, 0xf2, 0xf0, 0xee, 0xf1, 0xf2, 0xe0, 0xed, 0xf6, 0xe8, 0xff, 0x20, 0xea, 0xeb, 0xe5, 0xf2, 0xea, 0xe8, 0x2e];

const U16 = "세포 notes";
const U16_LE = [0xff, 0xfe, 0x38, 0xc1, 0xec, 0xd3, 0x20, 0x00, 0x6e, 0x00, 0x6f, 0x00, 0x74, 0x00, 0x65, 0x00, 0x73, 0x00];
const U16_BE = [0xfe, 0xff, 0xc1, 0x38, 0xd3, 0xec, 0x00, 0x20, 0x00, 0x6e, 0x00, 0x6f, 0x00, 0x74, 0x00, 0x65, 0x00, 0x73];

const U8 = "세포 생물학 노트";
const U8_BYTES = [0xec, 0x84, 0xb8, 0xed, 0x8f, 0xac, 0x20, 0xec, 0x83, 0x9d, 0xeb, 0xac, 0xbc, 0xed, 0x95, 0x99, 0x20, 0xeb, 0x85, 0xb8, 0xed, 0x8a, 0xb8];

const bytes = (a: readonly number[]) => new Uint8Array(a);

/** The text, having checked it was read and holds nothing unreadable. */
function read(got: DecodedNotes, what: string): string {
  assert.ok(got.ok, `${what} was refused`);
  assert.doesNotMatch(got.text, /�/, `${what} came back with U+FFFD in it`);
  return got.text;
}

test("a Korean file saved as EUC-KR is read as Korean", () => {
  assert.equal(read(decodeNotesBytes(bytes(KO_EUCKR), "ko"), "the EUC-KR file"), KO);
});

test("a Japanese file saved as Shift-JIS is read as Japanese", () => {
  assert.equal(read(decodeNotesBytes(bytes(JA_SJIS), "ja"), "the Shift-JIS file"), JA);
});

test("a Chinese file saved as GBK is read as Chinese", () => {
  assert.equal(read(decodeNotesBytes(bytes(ZH_GBK), "zh"), "the GBK file"), ZH);
});

test("a windows-1252 file is read with its accents, by every reader", () => {
  // Every reader, because the East Asian decoders are tried first for three
  // of them and each takes most pairs of bytes for a character of its own.
  for (const locale of LOCALES) {
    assert.equal(read(decodeNotesBytes(bytes(FR_1252), locale), `café résumé for ${locale}`), FR);
    assert.equal(read(decodeNotesBytes(bytes(DE_1252), locale), `the German file for ${locale}`), DE);
    assert.equal(read(decodeNotesBytes(bytes(QUOTED_1252), locale), `the curly-quoted file for ${locale}`), QUOTED);
  }
});

test("the encoding is read off the file, not off the reader's language", () => {
  // A Korean student whose interface is in English, and the other way round.
  for (const locale of ["en", "de", "ja", "si"] as const) {
    assert.equal(read(decodeNotesBytes(bytes(KO_EUCKR), locale), `the EUC-KR file for ${locale}`), KO);
    assert.equal(read(decodeNotesBytes(bytes(KO_EN_EUCKR), locale), `the mostly-English EUC-KR file for ${locale}`), KO_EN);
  }
  for (const locale of LOCALES) {
    assert.equal(read(decodeNotesBytes(bytes(KO_EUCKR), locale), `the EUC-KR file for ${locale}`), KO);
    assert.equal(read(decodeNotesBytes(bytes(JA_SJIS), locale), `the Shift-JIS file for ${locale}`), JA);
    assert.equal(read(decodeNotesBytes(bytes(ZH_GBK), locale), `the GBK file for ${locale}`), ZH);
  }
});

test("a byte-order mark is believed, and taken off", () => {
  assert.equal(read(decodeNotesBytes(bytes(U16_LE), "en"), "UTF-16LE"), U16);
  assert.equal(read(decodeNotesBytes(bytes(U16_BE), "en"), "UTF-16BE"), U16);
  assert.equal(read(decodeNotesBytes(bytes([0xef, 0xbb, 0xbf, ...U8_BYTES]), "en"), "UTF-8 with a mark"), U8);
  // A UTF-16 file the bounded read cut in the middle of a unit.
  assert.equal(read(decodeNotesBytes(bytes(U16_LE.slice(0, -1)), "en"), "UTF-16LE cut mid-unit"), "세포 note");
});

test("UTF-8 is read as it always was", () => {
  for (const locale of LOCALES) {
    assert.equal(read(decodeNotesBytes(bytes(U8_BYTES), locale), `UTF-8 for ${locale}`), U8);
    assert.equal(read(decodeNotesBytes(new TextEncoder().encode("plain ASCII notes\n"), locale), "ASCII"), "plain ASCII notes\n");
  }
  assert.deepEqual(decodeNotesBytes(new Uint8Array(0), "en"), { ok: true, text: "" });
  // Four-byte characters and a NUL are valid UTF-8 and stay what they were.
  assert.equal(read(decodeNotesBytes(new TextEncoder().encode("𝛼 decay 😀"), "en"), "astral UTF-8"), "𝛼 decay 😀");
});

test("a UTF-8 file cut mid-character by the bounded read loses that character, not the file", () => {
  // 트 is three bytes; the read stopped after one, then after two of them.
  for (const cut of [1, 2]) {
    const got = decodeNotesBytes(bytes(U8_BYTES.slice(0, -cut)), "ko");
    assert.equal(read(got, `UTF-8 cut ${cut} byte(s) short`), U8.slice(0, -1));
  }
  // A four-byte character cut after one, two and three bytes.
  const astral = [...new TextEncoder().encode("ab😀")];
  for (const cut of [1, 2, 3]) {
    assert.equal(read(decodeNotesBytes(bytes(astral.slice(0, -cut)), "en"), `an emoji cut ${cut} short`), "ab");
  }
  // Only the end is forgiven: the same damage in the middle is not UTF-8, and
  // nothing else either, so the file is refused rather than guessed at.
  const broken = [...U8_BYTES.slice(0, 4), ...U8_BYTES.slice(5)];
  assert.deepEqual(decodeNotesBytes(bytes(broken), "ko"), { ok: false });
});

test("a legacy file cut mid-character by the bounded read keeps everything before the cut", () => {
  assert.equal(read(decodeNotesBytes(bytes(KO_EUCKR.slice(0, 13)), "ko"), "EUC-KR cut mid-character"), KO.slice(0, 6));
});

test("what is not text in any encoding read here is refused, not guessed", () => {
  // 2 KB of bytes off a fixed generator, NULs among them: a binary named .txt.
  let seed = 0x2f6e2b1;
  const noise = new Uint8Array(2048);
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise[i] = seed >>> 24;
  }
  assert.ok(noise.includes(0), "the generator made no NUL");
  for (const locale of LOCALES) {
    assert.deepEqual(decodeNotesBytes(noise, locale), { ok: false }, `noise was read as text for ${locale}`);
    // The same noise with its NULs and control bytes gone is still not text.
    assert.deepEqual(decodeNotesBytes(noise.filter((b) => b >= 0x20), locale), { ok: false }, `NUL-free noise was read as text for ${locale}`);
    // Cyrillic in windows-1251 decodes as windows-1252 without one error —
    // into "Ìèòîõîíäðèÿ". Refused, since no decoder here is the right one.
    assert.deepEqual(decodeNotesBytes(bytes(RU_1251), locale), { ok: false }, `windows-1251 was read as something else for ${locale}`);
  }
  // UTF-16 without its mark.
  assert.deepEqual(decodeNotesBytes(bytes(U16_LE.slice(2)), "ko"), { ok: false });
});

test("/upload reads the notes file as bytes and leaves the box alone when they are not text", () => {
  const page = withoutComments(src("app/upload/page.tsx"));
  const from = page.indexOf("const notesFile = textNotesIn(picked);");
  const to = page.indexOf("sortPicked(picked, MAX_PHOTOS)", from);
  assert.ok(from >= 0 && to > from, "acceptFiles moved");
  const branch = page.slice(from, to);
  assert.doesNotMatch(branch, /\.text\(\)/, "the notes file is read with .text(), which is UTF-8 only");
  assert.match(
    branch,
    /decodeNotesBytes\(new Uint8Array\(await notesFile\.slice\(0, NOTES_FILE_READ_BYTES\)\.arrayBuffer\(\)\), locale\)/,
    "the notes file's bytes are not decoded, or not with a bound",
  );
  // Refused before anything is cleared or put in the box, and after the check
  // that a later pick has not replaced this one.
  const refusal = branch.search(/if \(!decoded\.ok\) \{\s*setError\(t\("uploads\.failed"\)\);\s*return false;\s*\}/);
  assert.ok(refusal >= 0, "a file that could not be decoded is not refused with the unreadable-file line");
  assert.ok(branch.indexOf("if (seq !== pickSeq.current) return false;") < refusal, "a superseded pick can still raise the error");
  assert.ok(refusal < branch.indexOf("clearForNewInput()"), "the screen is cleared for a file that was not read");
  assert.ok(refusal < branch.indexOf("setNotes("), "the box is filled before the refusal");
});
