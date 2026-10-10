/**
 * A crash screen reports on the crash, not on the student's data.
 *
 * app/error.tsx and app/global-error.tsx go up because something threw. That
 * is the whole of what put them there: no row was read, no write was watched
 * to its end, and neither boundary is handed anything but an `Error` and a
 * digest. So the sentence they print may state what a throw proves and nothing
 * past it.
 *
 * `errors.body` used to run past it in every language — "your packs and
 * progress are saved on the server — nothing was lost". A student closes a
 * review session whose card ratings the database refused (ReviewSession raises
 * `writeFailed` and says so), the next render throws, this screen replaces the
 * warning with a promise that the ratings landed, and the ratings are gone. The
 * screen that knew was thrown away; the screen that knew nothing was the one
 * making the claim.
 *
 * The rule is the one tests/offline-claim.test.ts already applies to the other
 * generic failure surface: failure chrome states only what its trigger knows,
 * which here is the conditional — work that *finished* saving is still on the
 * server. So this file does not spell that sentence out. It reads it off
 * app/offline/page.tsx, the surface that knows exactly as little, and requires
 * the crash copy to end where that one ends.
 *
 * All three places the sentence lives are checked, because it lives in three:
 * the ten dictionaries, the verbatim copy inside app/global-error.tsx (which
 * may not import them), and the two boundaries that render it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const ROUTE = withoutComments(src("app/error.tsx"));
const GLOBAL = withoutComments(src("app/global-error.tsx"));

/**
 * The claim the offline fallback settled on, taken from that file rather than
 * restated here.
 *
 * Restated, the two surfaces could drift apart without anything noticing, and
 * drift is the only direction that matters: one of them going back to a promise
 * is exactly the defect. `&rsquo;` and the JSX line wrapping are undone first,
 * because prose in a .tsx file is wrapped wherever the column ran out.
 */
function offlineConditional(): string {
  const flat = withoutComments(src("app/offline/page.tsx"))
    .replace(/&rsquo;/g, "’")
    .replace(/\s+/g, " ");
  const para = flat.match(/<p className="mt-3[^>]*>(.*?)<\/p>/);
  assert.ok(para, "app/offline/page.tsx no longer has one paragraph of body copy");
  const sentences = para[1].trim().split(/(?<=\.)\s+/);
  const last = sentences[sentences.length - 1];
  assert.ok(
    last.length > 20 && /server/i.test(last),
    `read "${last}" as the offline page's claim about stored work — that parse is wrong`,
  );
  return last;
}

const CONDITIONAL = offlineConditional();

/**
 * Per language, the two things a throw cannot establish.
 *
 * Ten languages is ten vocabularies for one rule, not ten rules: on the left,
 * the student's own packs and progress named as things this screen has seen;
 * on the right, loss denied outright. A crash boundary read no row, so it may
 * not name what is in one; it watched no write, so it may not rule out the one
 * that failed. Both are wider than the sentences that were actually there, so
 * rewriting the promise in different words does not get past them.
 */
const UNKNOWABLE: Record<Locale, [RegExp, RegExp]> = {
  en: [/\byour (?:packs|progress)\b/i, /\bnothing (?:was|is|has been) (?:lost|deleted)\b/i],
  es: [/\btus? (?:packs|paquetes|progreso)\b/i, /no se ha perdido nada|nada se ha perdido|nada se perdió/i],
  fr: [/\bt(?:es|a) (?:packs|paquets|progression)\b/i, /rien n['’](?:a été|est) perdu/i],
  pt: [/\b(?:teus|seus) pacotes|\b(?:teu|seu) progresso/i, /nada foi perdido|nada se perdeu/i],
  de: [/\bdeine[nr]? (?:pakete|fortschritt)\b/i, /nichts (?:ist )?verloren/i],
  hi: [/आपके पैक|आपकी प्रगति/, /कुछ (?:भी )?नहीं खोया/],
  zh: [/你的学习包|你的进度/, /没有(?:任何)?(?:内容)?丢失|未丢失/],
  ja: [/あなたのパック|パックと進捗/, /失われ(?:た|る)?ものはありません|失われていません/],
  ko: [/학습 팩과 진행 상황|당신의 팩/, /손실된 내용은 없습니다|잃은 것은 없습니다/],
  si: [/ඔබේ පැක්|ඔබේ ප්‍රගතිය/, /කිසිවක් නැති වී නැත/],
};

/** Where a sentence ends, in the scripts this dictionary is written in. */
const sentenceCount = (s: string) => (s.match(/[.。।]/g) ?? []).length;

/**
 * `TEXT` out of app/global-error.tsx, which may not export it and may not
 * import the dictionary either. Same parse tests/global-error.test.ts uses.
 */
function crashCopy(): Record<string, Record<string, string>> {
  const open = GLOBAL.indexOf("const TEXT = {");
  const close = GLOBAL.indexOf("} as const;", open);
  assert.ok(open !== -1 && close !== -1, "app/global-error.tsx no longer declares TEXT");
  return JSON.parse(
    GLOBAL.slice(open + "const TEXT = ".length, close + 1)
      .replace(/^(\s*)([A-Za-z_]\w*):/gm, '$1"$2":')
      .replace(/,(\s*[}\]])/g, "$1"),
  );
}

const TEXT = crashCopy();

// ── what the sentence is allowed to be ─────────────────────────────────────

test("the crash screen's claim about stored work is the offline page's claim", () => {
  // Two surfaces, one state of knowledge: something failed, and nothing about
  // any particular write was observed. They may not promise different amounts.
  assert.ok(
    en.errors.body.endsWith(CONDITIONAL),
    `errors.body ends "${en.errors.body.slice(-60)}" where app/offline/page.tsx says "${CONDITIONAL}"`,
  );
});

test("the Spanish and French patterns know both nouns a pack has had", () => {
  // Both languages call it "pack" now and called it "paquete" / "paquet"
  // before. A pattern that knows only the old noun passes a crash screen that
  // says "tus packs están a salvo": the promise, in the word the app uses.
  const [es] = UNKNOWABLE.es;
  const [fr] = UNKNOWABLE.fr;
  for (const s of ["Tus packs están a salvo.", "Tus paquetes están a salvo.", "Tu progreso está guardado."]) {
    assert.match(s, es, `es lets through: ${s}`);
  }
  for (const s of ["Tes packs sont en sécurité.", "Tes paquets sont en sécurité.", "Ta progression est enregistrée."]) {
    assert.match(s, fr, `fr lets through: ${s}`);
  }
  // And not a sentence that names no pack of the student's.
  assert.doesNotMatch("Los packs se guardan en el servidor.", es);
  assert.doesNotMatch("Les packs sont enregistrés sur le serveur.", fr);
});

test("no crash copy states what a throw cannot establish, in any language", async () => {
  const overreach: string[] = [];
  for (const locale of LOCALES) {
    const dict = locale === "en"
      ? en
      : ((await import(`../lib/i18n/dictionaries/${locale}`)).default as typeof en);
    const [owns, denies] = UNKNOWABLE[locale];
    // The dictionary and the copy inside the crash screen are two files that
    // both have to hold the line; the copy is the one no i18n test can reach.
    for (const [where, body] of [["dictionary", dict.errors.body], ["global-error", TEXT[locale].body]] as const) {
      if (owns.test(body)) overreach.push(`${locale} ${where}: names data it never read — ${body}`);
      if (denies.test(body)) overreach.push(`${locale} ${where}: rules out a loss it never checked — ${body}`);
    }
  }
  assert.deepEqual(overreach, []);
});

test("the crash copy is that one fact and that one conditional, and no third claim", async () => {
  // A promise withdrawn from the sentence and appended after it is the same
  // promise. Two sentences in, two sentences out, in every script.
  const wrong: string[] = [];
  for (const locale of LOCALES) {
    const dict = locale === "en"
      ? en
      : ((await import(`../lib/i18n/dictionaries/${locale}`)).default as typeof en);
    for (const [where, body] of [["dictionary", dict.errors.body], ["global-error", TEXT[locale].body]] as const) {
      const n = sentenceCount(body);
      if (n !== 2) wrong.push(`${locale} ${where}: ${n} sentences — ${body}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("the crash screen carries the dictionary's sentence, not one of its own", async () => {
  // app/global-error.tsx replaces the root layout and so cannot import the
  // dictionary. Its copy of `body` is therefore the one string in the app that
  // can go back to the promise on its own.
  const drift: string[] = [];
  for (const locale of LOCALES) {
    const dict = locale === "en"
      ? en
      : ((await import(`../lib/i18n/dictionaries/${locale}`)).default as typeof en);
    if (TEXT[locale].body !== dict.errors.body) {
      drift.push(`${locale}: ${JSON.stringify(TEXT[locale].body)} ≠ ${JSON.stringify(dict.errors.body)}`);
    }
  }
  assert.deepEqual(drift, []);
});

// ── and that it is what reaches the screen ─────────────────────────────────

test("both boundaries actually print it", () => {
  // A sentence nothing renders is a sentence that cannot be wrong, and also
  // cannot be right: the screen falls back to its heading and says nothing at
  // all about the student's work.
  assert.ok(ROUTE.includes('{t("errors.body")}'), "app/error.tsx no longer prints errors.body");
  assert.ok(GLOBAL.includes("{t.body}"), "app/global-error.tsx no longer prints its body string");
});

test("neither boundary reintroduces the promise beside the sentence", () => {
  // Clearing the dictionary is not the whole of it. Either file can grow a
  // literal of its own — a second paragraph, a fallback for when `translate()`
  // returns the key, a reassuring line under the buttons — and a promise
  // printed next to the conditional is the promise back on the screen, with
  // the dictionary still reading clean. So the rule is enforced against the
  // rendered files themselves, in all ten vocabularies at once: neither
  // boundary may contain the words for data it never read or for a loss it
  // never checked, wherever in the file they appear. Comments are gone by the
  // time this runs, which is what lets the files explain the old copy.
  const offences: string[] = [];
  for (const [where, source] of [
    ["app/error.tsx", ROUTE],
    ["app/global-error.tsx", GLOBAL],
  ] as const) {
    for (const locale of LOCALES) {
      const [owns, denies] = UNKNOWABLE[locale];
      const named = source.match(owns);
      const denied = source.match(denies);
      if (named) offences.push(`${where}: names data it never read (${locale}) — ${named[0]}`);
      if (denied) offences.push(`${where}: rules out a loss it never checked (${locale}) — ${denied[0]}`);
    }
  }
  assert.deepEqual(offences, []);
});
