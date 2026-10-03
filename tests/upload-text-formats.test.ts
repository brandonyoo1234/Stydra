/**
 * /upload's copy names the text notes the file tab takes.
 *
 * w40 taught the file tab to read a .txt or .md file into the notes box
 * (`TEXT_EXTS` in lib/upload-file-kind.ts, offered by `UPLOAD_ACCEPT`), but the
 * three sentences around it still listed only PDFs, slides, Word and photos: the
 * drop zone's heading, the browse hint under it, and the error a wrong pick
 * gets. A student whose notes are an Obsidian or Notion Markdown export never
 * learned they could drop the file, and after picking the wrong one was told a
 * list of formats that left theirs out.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { TEXT_EXTS } from "../lib/upload-file-kind";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

// "markdown" is the long spelling of ".md"; the copy names the short ones.
const NAMED = TEXT_EXTS.filter((e) => e !== "markdown").map((e) => `.${e}`);

// Each locale's own word for text notes, which the drop zone's heading uses
// instead of listing extensions. Where a locale says only "text" (pt, ja) it
// is because the longer "text file" cost the zone a second extra line at
// 320 px, measured against main's heading in the same DOM.
const TEXT_WORD: Record<Locale, string> = {
  en: "text file",
  es: "archivo de texto",
  fr: "fichier texte",
  pt: "texto",
  de: "Textdatei",
  hi: "टेक्स्ट फ़ाइल",
  zh: "文本文件",
  ja: "テキスト",
  ko: "텍스트 파일",
  si: "පෙළ ගොනු",
};

test("the extensions the copy names are ones the file tab reads", () => {
  assert.deepEqual(NAMED, [".txt", ".md"]);
});

for (const locale of LOCALES) {
  // The locale's own sentence, not en's fallback: a locale that left one of
  // these out would show English, so it reads as empty here and fails.
  const own = DICTS[locale].uploads;
  const u = {
    dropFile: own?.dropFile ?? "",
    browseHint: own?.browseHint ?? "",
    unsupported: own?.unsupported ?? "",
  };

  test(`${locale}: the browse hint names .txt and .md`, () => {
    for (const ext of NAMED) assert.ok(u.browseHint.includes(ext), `${locale} uploads.browseHint lacks ${ext}: ${u.browseHint}`);
  });

  test(`${locale}: the unsupported-file error names .txt and .md and keeps {formats}`, () => {
    for (const ext of NAMED) assert.ok(u.unsupported.includes(ext), `${locale} uploads.unsupported lacks ${ext}: ${u.unsupported}`);
    assert.ok(u.unsupported.includes("{formats}"), `${locale} uploads.unsupported lost {formats}`);
    // The text extensions sit beside the document ones, before the photo
    // formats' parenthesis — they are not image formats.
    assert.ok(u.unsupported.indexOf(".md") < u.unsupported.indexOf("{formats}"));
    assert.ok(u.unsupported.indexOf(".docx") < u.unsupported.indexOf(".txt"));
  });

  test(`${locale}: the drop zone's heading offers a text file`, () => {
    assert.ok(u.dropFile.includes(TEXT_WORD[locale]), `${locale} uploads.dropFile lacks "${TEXT_WORD[locale]}": ${u.dropFile}`);
    // Still a heading, not the hint: the extensions live in the line below.
    assert.ok(!u.dropFile.includes(".txt"), `${locale} uploads.dropFile should leave extensions to browseHint`);
  });
}
