/**
 * The sample deck reads like a person wrote it, in every language.
 *
 * The photosynthesis pack in lib/demo-packs is the first deck a signup studies
 * and the one /try shows a visitor who presses "Use sample notes": most new
 * packs are this pack. No model writes it, so whatever is in these files is on
 * screen every time. It carried the em dash as punctuation in all ten
 * languages ("Stage 1 — the light-dependent reactions", "Water — the O₂
 * comes from..."), which is the mark a reader takes for machine text, on the
 * deck that is there to show the cards are good.
 *
 * So every string a student reads is walked here: the title, each step's
 * heading and content, each concept's term and definition, each card's
 * question and answer, and the sample notes the deck is written from. None
 * may hold an em dash, an en dash or a double hyphen standing between words,
 * or the markdown a model leaves behind (`**`, a leading `#`, a backtick).
 * A hyphen inside a word (light-dependent, forma-se), a minus and an en dash
 * between digits are not punctuation and pass.
 *
 * Comments in those files are not strings and are not read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import type { StudyPack } from "../lib/pack-shape";
import { EN_SAMPLE_NOTES, sampleNotes } from "../lib/demo-packs/sample-notes";

/** Every piece of text in the sample a student can read, with where it is. */
async function sampleStrings(locale: Locale): Promise<[where: string, text: string][]> {
  // The file itself, not lib/demo-pack's loader: that one answers with the
  // English pack when a chunk fails, and nine locales would pass as English.
  const pack = ((await import(`../lib/demo-packs/${locale}`)) as { default: StudyPack }).default;
  const notes = locale === "en" ? EN_SAMPLE_NOTES : await sampleNotes(locale);
  assert.ok(notes, `${locale} has no sample notes`);
  const out: [string, string][] = [
    ["title", pack.title],
    ["sample notes", notes],
  ];
  pack.study_guide.forEach((s, i) => {
    out.push([`step ${i + 1} heading`, s.heading], [`step ${i + 1} content`, s.content]);
  });
  pack.key_concepts.forEach((c, i) => {
    out.push([`concept ${i + 1} term`, c.term], [`concept ${i + 1} definition`, c.definition]);
  });
  pack.flashcards.forEach((c, i) => {
    out.push([`card ${i + 1} question`, c.question], [`card ${i + 1} answer`, c.answer]);
  });
  return out;
}

/** What is wrong with a string's voice, or an empty list. */
export function voiceFaults(text: string): string[] {
  const faults: string[] = [];
  // U+2014 em dash and U+2015 horizontal bar, anywhere: neither has a use
  // inside a word or a formula. Chinese writes its dash as two of them.
  if (/[—―]/.test(text)) faults.push("an em dash");
  // U+2013 en dash, unless it joins two digits (a range: 400–700 nm).
  if (/–/.test(text.replace(/(?<=\d)–(?=\d)/g, ""))) faults.push("an en dash as punctuation");
  if (/--/.test(text)) faults.push("a double hyphen");
  // A spaced hyphen or minus sign between words is a dash by another key.
  // "6CO₂ - 2" would be arithmetic, so a digit on either side passes.
  if (/(?<![\d₀-₉])\s[-−]\s(?![\d₀-₉])/.test(text)) faults.push("a spaced hyphen used as a dash");
  if (text.includes("**")) faults.push("markdown bold (**)");
  if (/^\s*#/m.test(text)) faults.push("a markdown heading (#)");
  if (text.includes("`")) faults.push("a backtick");
  return faults;
}

test("the checker passes ordinary prose and formulas and catches each mark", () => {
  for (const fine of [
    "The light-dependent reactions occur in the thylakoid membranes.",
    "6CO₂ + 6H₂O + light energy → C₆H₁₂O₆ + 6O₂.",
    "Chlorophyll absorbs light at 400–700 nm.",
    "NADP+ is reduced to NADPH. Forma-se ATP.",
    "Stage 1: the light-dependent reactions",
  ]) {
    assert.deepEqual(voiceFaults(fine), [], fine);
  }
  for (const bad of [
    "Stage 1 — the light-dependent reactions",
    "第一阶段——光反应",
    "1단계 — 명반응",
    "Water – the O₂ comes from H₂O",
    "Water -- the O₂ comes from H₂O",
    "Water - the O₂ comes from H₂O",
    "**ATP** is made",
    "# Photosynthesis",
    "Notes\n## Stage 1",
    "the `stroma`",
  ]) {
    assert.notDeepEqual(voiceFaults(bad), [], bad);
  }
});

for (const locale of LOCALES) {
  test(`${locale}: no dash or markdown in anything the sample shows a student`, async () => {
    const strings = await sampleStrings(locale);
    // Sixteen cards, seven steps, ten concepts, a title and the notes: a walk
    // that found a handful of strings read the wrong thing and proved nothing.
    assert.ok(strings.length >= 60, `${locale}: only ${strings.length} strings were read`);
    const found: string[] = [];
    for (const [where, text] of strings) {
      assert.equal(typeof text, "string", `${locale} ${where} is not text`);
      assert.ok(text.trim(), `${locale} ${where} is empty`);
      for (const fault of voiceFaults(text)) found.push(`${where}: ${fault}: ${text.slice(0, 90)}`);
    }
    assert.deepEqual(found, [], `${locale} sample has ${found.length} string(s) that read as machine text`);
  });
}
