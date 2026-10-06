/**
 * The sample notes are recognised however they arrive, and nothing else is.
 *
 * Most new packs were the sample pack, and each one pasted anywhere but /try's
 * own button — re-spaced by a phone, copied from another locale's page, pasted
 * into /upload — was a full model run of paragraphs we wrote. lib/sample-match
 * is what the pages and /api/try now ask instead. Two ways it can go wrong,
 * and both are pinned here: missing a sample (the tokens are spent again,
 * silently), and claiming a student's own notes (their pack is replaced by our
 * biology). The second is the worse one, so a single word changed must be a
 * miss in every language.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { EN_SAMPLE_NOTES, sampleNotes } from "../lib/demo-packs/sample-notes";
import { LEGACY_SAMPLE_NOTES } from "../lib/demo-packs/sample-notes-legacy";
import {
  LEGACY_SAMPLE_FINGERPRINTS,
  SAMPLE_FINGERPRINTS,
  matchSampleNotes,
  normaliseNotes,
  notesFingerprint,
  sampleNotesLocale,
  samplePackLocale,
} from "../lib/sample-match";

async function sampleText(locale: Locale): Promise<string> {
  if (locale === "en") return EN_SAMPLE_NOTES;
  const text = await sampleNotes(locale);
  assert.ok(text, `${locale} has no sample notes to match`);
  return text;
}

/** The ways a clipboard, a phone or a word processor re-type a text without changing a word. */
function variants(text: string): Record<string, string> {
  return {
    crlf: text.replace(/\n/g, "\r\n"),
    "extra spaces": text.replace(/ /g, "  "),
    "blank lines squeezed": text.replace(/\n\s*\n/g, "\n"),
    "surrounding whitespace": `\n\n  ${text}  \n\t`,
    "no-break spaces": text.replace(/ /g, " "),
    "curly quotes": text.replace(/'/g, "’").replace(/"([^"]*)"/g, "“$1”"),
    "straight quotes": text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"'),
    decomposed: text.normalize("NFD"),
  };
}

/** One word of the text changed: the first run of letters swapped for "banana". */
function oneWordChanged(text: string): string {
  const out = text.replace(/\p{L}{3,}/u, "banana");
  assert.notEqual(out, text);
  return out;
}

test("the fingerprint table is the texts' own fingerprints, one per locale", async () => {
  const recomputed: Record<string, Locale> = {};
  for (const locale of LOCALES) recomputed[notesFingerprint(await sampleText(locale))] = locale;
  assert.deepEqual(
    recomputed,
    { ...SAMPLE_FINGERPRINTS },
    "a sample was edited and SAMPLE_FINGERPRINTS in lib/sample-match.ts was not updated — that locale's sample would go to the model again",
  );
  assert.equal(Object.keys(SAMPLE_FINGERPRINTS).length, LOCALES.length, "two locales share a fingerprint, or one is missing");
});

test("every locale's sample is recognised as itself, on the page and on the server", async () => {
  for (const locale of LOCALES) {
    const text = await sampleText(locale);
    assert.equal(sampleNotesLocale(text), locale, `${locale}: the page does not recognise its sample`);
    assert.equal(await matchSampleNotes(text), locale, `${locale}: the server does not recognise its sample`);
  }
});

test("the sample is still the sample however it was re-typed", async () => {
  for (const locale of LOCALES) {
    const text = await sampleText(locale);
    for (const [name, variant] of Object.entries(variants(text))) {
      assert.equal(sampleNotesLocale(variant), locale, `${locale}, ${name}: the page misses it`);
      assert.equal(await matchSampleNotes(variant), locale, `${locale}, ${name}: the server misses it`);
    }
  }
});

test("one word changed is the student's own notes, in every language", async () => {
  for (const locale of LOCALES) {
    const text = await sampleText(locale);
    const edited = oneWordChanged(text);
    assert.equal(sampleNotesLocale(edited), null, `${locale}: an edited sample is claimed by the page`);
    assert.equal(await matchSampleNotes(edited), null, `${locale}: an edited sample is claimed by the server`);
    // Half of it, or the sample with a line of the student's own added.
    const half = text.slice(0, Math.ceil(text.length / 2));
    assert.equal(await matchSampleNotes(half), null, `${locale}: half the sample is claimed`);
    assert.equal(await matchSampleNotes(`${text}\nMy own note.`), null, `${locale}: the sample plus a line is claimed`);
    // Case is a character somebody typed.
    if (text.toUpperCase() !== text) {
      assert.equal(await matchSampleNotes(text.toUpperCase()), null, `${locale}: the sample in capitals is claimed`);
    }
  }
});

// The sample's wording was fixed in w45 (its em dashes taken out), and the old
// paragraphs are still in open tabs, on cached pages and in clipboards. A
// paste of them is still our text: it must cost nothing, on the page and on
// the server, exactly as it did the day before.
const BEFORE_W45: Record<string, Locale> = {
  "743f46710db6a": "en",
  "85a88c1f27342": "fr",
  "d3ff2347acc11": "pt",
  "11da983dc69bca": "de",
  "cecb21984d9d8": "hi",
  "112b837afd012f": "zh",
  "1a52a859fc0686": "si",
};

function legacyTexts(): [Locale, string][] {
  const out: [Locale, string][] = [];
  for (const locale of LOCALES) for (const text of LEGACY_SAMPLE_NOTES[locale] ?? []) out.push([locale, text]);
  return out;
}

test("the legacy table is the earlier texts' own fingerprints, and still holds every one from before w45", () => {
  const recomputed: Record<string, Locale> = {};
  for (const [locale, text] of legacyTexts()) recomputed[notesFingerprint(text)] = locale;
  assert.deepEqual(
    recomputed,
    { ...LEGACY_SAMPLE_FINGERPRINTS },
    "LEGACY_SAMPLE_FINGERPRINTS and lib/demo-packs/sample-notes-legacy.ts disagree: one has a text the other cannot confirm",
  );
  for (const [fp, locale] of Object.entries(BEFORE_W45)) {
    assert.equal(LEGACY_SAMPLE_FINGERPRINTS[fp], locale, `${locale}: the sample as it read before w45 was dropped and would go to the model`);
  }
  for (const fp of Object.keys(LEGACY_SAMPLE_FINGERPRINTS)) {
    assert.ok(!(fp in SAMPLE_FINGERPRINTS), `${fp} is both today's sample and an earlier one`);
  }
});

test("a sample copied before its wording changed is still the sample, however it was re-typed", async () => {
  const texts = legacyTexts();
  assert.ok(texts.length >= Object.keys(BEFORE_W45).length, "an earlier sample text is missing");
  for (const [locale, text] of texts) {
    assert.notEqual(normaliseNotes(text), normaliseNotes(await sampleText(locale)), `${locale}: the earlier text is today's text`);
    assert.equal(sampleNotesLocale(text), locale, `${locale}: the page misses the earlier sample`);
    assert.equal(await matchSampleNotes(text), locale, `${locale}: the server misses the earlier sample`);
    for (const [name, variant] of Object.entries(variants(text))) {
      assert.equal(sampleNotesLocale(variant), locale, `${locale}, earlier, ${name}: the page misses it`);
      assert.equal(await matchSampleNotes(variant), locale, `${locale}, earlier, ${name}: the server misses it`);
    }
  }
});

test("an earlier sample with one word changed is the student's own notes", async () => {
  for (const [locale, text] of legacyTexts()) {
    const edited = oneWordChanged(text);
    assert.equal(sampleNotesLocale(edited), null, `${locale}: an edited earlier sample is claimed by the page`);
    assert.equal(await matchSampleNotes(edited), null, `${locale}: an edited earlier sample is claimed by the server`);
    assert.equal(await matchSampleNotes(`${text}\nMy own note.`), null, `${locale}: the earlier sample plus a line is claimed`);
  }
});

test("the server does not trust a legacy fingerprint alone either", async () => {
  const stranger = "My own notes about the causes of the First World War, pasted into the box. ".repeat(8);
  const table = LEGACY_SAMPLE_FINGERPRINTS as Record<string, Locale>;
  const fp = notesFingerprint(stranger);
  // Once for a locale with earlier texts to compare against, once for one with none.
  for (const locale of ["en", "ko"] as const) {
    table[fp] = locale;
    try {
      assert.equal(sampleNotesLocale(stranger), locale, "the forged entry did not take");
      assert.equal(await matchSampleNotes(stranger), null, `${locale}: a stranger's notes became the sample on a legacy fingerprint alone`);
    } finally {
      delete table[fp];
    }
  }
});

test("nothing ordinary is claimed", async () => {
  for (const text of ["", "   ", "Photosynthesis", "x".repeat(1190), "Mitosis has four phases. ".repeat(60)]) {
    assert.equal(sampleNotesLocale(text), null);
    assert.equal(await matchSampleNotes(text), null);
  }
});

test("the server does not trust the fingerprint alone", async () => {
  // A paste whose fingerprint is in the table but whose text is not the
  // sample: the table is forged here, since a real collision cannot be found,
  // and the server must still say no.
  const stranger = "My own notes about the French Revolution, pasted into the box. ".repeat(8);
  const table = SAMPLE_FINGERPRINTS as Record<string, Locale>;
  const fp = notesFingerprint(stranger);
  table[fp] = "en";
  try {
    assert.equal(sampleNotesLocale(stranger), "en", "the forged entry did not take");
    assert.equal(await matchSampleNotes(stranger), null, "the server turned a stranger's notes into the sample on the fingerprint alone");
  } finally {
    delete table[fp];
  }
});

test("normalisation takes out spacing, line endings, quote shapes and composition, and nothing else", () => {
  assert.equal(normaliseNotes("  a\r\n\r\nb\t c d  "), "a b c d");
  assert.equal(normaliseNotes("‘x’ “y”"), `'x' "y"`);
  assert.equal(normaliseNotes("é"), "é");
  assert.equal(normaliseNotes("A-b, c."), "A-b, c.");
  assert.notEqual(normaliseNotes("Abc"), normaliseNotes("abc"));
});

test("the sample's pack is in the language the model would have written", () => {
  // An English page names no language, so the model follows the notes.
  assert.equal(samplePackLocale("es", "en"), "es");
  assert.equal(samplePackLocale("en", "en"), "en");
  // Any other page names its own, whatever was pasted.
  assert.equal(samplePackLocale("en", "hi"), "hi");
  assert.equal(samplePackLocale("ko", "si"), "si");
  assert.equal(samplePackLocale("de", "de"), "de");
});
