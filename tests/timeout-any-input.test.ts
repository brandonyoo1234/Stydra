/**
 * The timeout sentence is for whatever was sent, not only a file.
 *
 * `errors.timeout` is what `ai_timeout` and every 408/504 read as, from every
 * route that calls the model: a topic typed into /upload, a paste into /try, a
 * recorded lecture, a question to the tutor. It used to say "Try a smaller
 * file", to students who had sent no file at all, as the one thing to change.
 *
 * Now it asks for another go first and puts the only fix a student can make —
 * sending less at once — behind "if it was a lot", so a four-word topic isn't
 * told to shrink.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiErrorMessage, readApi } from "../lib/api-response";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICT = { en, de, es, fr, hi, ja, ko, pt, si, zh };

/** Each locale's word for the file the old sentence assumed. */
const FILE: Record<keyof typeof DICT, RegExp> = {
  en: /\bfile\b/i,
  de: /Datei/i,
  es: /archivo/i,
  fr: /fichier/i,
  hi: /फ़ाइल/,
  ja: /ファイル/,
  ko: /파일/,
  pt: /arquivo/i,
  si: /ගොනු/,
  zh: /文件/,
};

test("no locale's timeout tells the student to send a smaller file", () => {
  for (const [loc, d] of Object.entries(DICT) as [keyof typeof DICT, (typeof DICT)[keyof typeof DICT]][]) {
    assert.doesNotMatch(d.errors.timeout, FILE[loc], `${loc}'s timeout still assumes a file was sent`);
    assert.ok(d.errors.timeout.trim().length > 0, `${loc} has no timeout sentence`);
  }
});

test("the timeout still asks for another go, and still is what a timeout reads as", async () => {
  assert.match(en.errors.timeout, /try again/i);
  const t = (key: string) => (key === "errors.timeout" ? en.errors.timeout : key);
  const r = await readApi(
    new Response(JSON.stringify({ error: "The model took too long", code: "ai_timeout" }), { status: 504 })
  );
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(apiErrorMessage(r, t, "errors.failed"), en.errors.timeout);
});
