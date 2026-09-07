/**
 * The demo answers in the language the notes are written in.
 *
 * The campaign lands on /try?lang=en for everyone, and the page sends its own
 * locale as the language hint — which, for English, is no instruction at all
 * (`languageInstruction("en")` is ""). Before the pin in DEMO_SYSTEM, that
 * left the model to its default: a Spanish paste came back as six English
 * cards, and a student who had just been told "your notes, your language"
 * saw the opposite in the first thing the product made for them. The pin
 * says: match the source material, unless a requirement follows below.
 *
 * "Follows below" is the second half of the contract. A student who chose
 * Sinhala in the UI has said what they want, and the route appends that
 * instruction after the system prompt so the later, explicit sentence wins.
 * This file reads both out of the route's source; DEMO_SYSTEM is not
 * exported, and a string assertion is enough — the prompt's wording is the
 * feature.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { languageInstruction } from "../lib/i18n/content-language";
import { src } from "./source-scan";

function demoSystem(): string {
  const route = src("app/api/try/route.ts");
  const match = route.match(/const DEMO_SYSTEM = `([\s\S]*?)`;/);
  assert.ok(match, "DEMO_SYSTEM is no longer a template literal in app/api/try/route.ts; update this test's reading of it");
  assert.ok(!match[1].includes("${"), "DEMO_SYSTEM interpolates something; this test reads it as a literal");
  return match[1];
}

test("the demo's system prompt pins the pack to the language of the notes", () => {
  const prompt = demoSystem();
  assert.ok(prompt.includes("in the language the source material is written in"), "the same-language instruction is gone");
  assert.ok(prompt.includes("do not switch to English"), "the prompt no longer forbids the silent switch to English");
  assert.ok(prompt.includes("unless a language requirement follows below"), "the prompt no longer yields to an explicit requirement");
});

test("an explicit language requirement is appended after the pin, so it wins", () => {
  // The order is the mechanism: a requirement placed before the pin would be
  // overruled by it. The route composes `${DEMO_SYSTEM}${langInstruction ...}`
  // and nothing else goes between them.
  const route = src("app/api/try/route.ts");
  assert.match(route, /\$\{DEMO_SYSTEM\}\$\{langInstruction \?/, "the language instruction no longer directly follows DEMO_SYSTEM");
  // English is the one locale with nothing to say, which is exactly why the
  // pin was needed; any other locale names its language and takes precedence.
  assert.equal(languageInstruction("en"), "");
  assert.notEqual(languageInstruction("si"), "");
});
