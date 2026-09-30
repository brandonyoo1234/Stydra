/**
 * The request a notes pack sends the model, held to the byte.
 *
 * Every paying pack but a topic one is a notes pack, and the notes prompt is
 * the one that has been checked against the real model the most. The topic
 * path shares its builder, its system block and most of its guidance with
 * notes, so an edit meant for topics is one misplaced line away from changing
 * what every notes pack is asked for — and nothing in the suite said so. In
 * w18 a mutant that appended a sentence to the shared `TEACHING_GUIDANCE`
 * passed every test; the only check was a byte compare run by hand against a
 * fixture in a scratch folder.
 *
 * This is that compare, committed. The grid is the fixture's grid, and the
 * hash is the fixture's hash: the 780 bodies main sent before w18's topic
 * edits, which main still sends byte for byte after w20's. It covers every
 * notes input the builder reads: the text (plain, awkward to escape, and
 * non-Latin), each language plus a missing, a non-string and an unknown one,
 * each plan plus a null and an unknown one, the first-pack size, and stream
 * or not.
 *
 * Only notes. The topic path is deliberately outside the hash, so a change to
 * the topic prompt leaves it alone; a change that moves it has changed a notes
 * pack. If that was the point, regenerate the hash from the new bodies on
 * purpose and say so in the commit — never to make this file pass.
 *
 * The lists are written out rather than read from `LOCALES` or `PLAN_CARDS`,
 * because a new locale should not move the hash of the ten that exist.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { buildGenerateRequest } from "../app/api/generate/route";

const NOTES = [
  "Photosynthesis turns light into sugar in the chloroplast.",
  "Photosynthesis ".repeat(30) + "é中文 \"quoted\" ${x} `tick` \\ backslash\n\nnew para",
  "광합성은 엽록체에서 일어난다. 명반응과 암반응(캘빈 회로)으로 나뉜다.",
];
const LANGS: unknown[] = ["en", "es", "fr", "pt", "de", "hi", "zh", "ja", "ko", "si", undefined, 42, "xx"];
const PLANS: (string | null)[] = ["free", "pro", "max", null, "weird"];

// Regenerated on purpose in w33: the one-question line in TEACHING_GUIDANCE
// and the stream contract's cards-before-concepts order are the only
// difference (undoing those three lines on all 780 bodies gives back the
// previous hash, 7dc942b6…cf05).
const NOTES_BODIES_SHA256 = "9e03f2da3bb448ed680667ecf094e65cdcdda1a84a8561c220f24accae4614b3";

function notesBodies(): { key: string; body: string }[] {
  const cases: { key: string; body: string }[] = [];
  for (const [ni, notes] of NOTES.entries())
    for (const language of LANGS)
      for (const plan of PLANS)
        for (const firstPack of [true, false])
          for (const stream of [true, false]) {
            const key = `notes#${ni}|lang=${String(language)}|plan=${plan}|first=${firstPack}|stream=${stream}`;
            cases.push({ key, body: buildGenerateRequest({ notes, plan, firstPack, language, stream }) });
          }
  return cases;
}

test("every notes body is the one main sent before the topic edits", () => {
  const cases = notesBodies();
  assert.equal(cases.length, 780, "the grid changed size, so the hash below no longer describes it");
  const got = createHash("sha256").update(JSON.stringify(cases)).digest("hex");
  assert.equal(got, NOTES_BODIES_SHA256, "a notes pack is now asked for something different");
});

test("the grid is notes, not topics", () => {
  // A hash over topic bodies would have to move whenever the topic prompt
  // did, which is the change this file is meant to leave alone.
  for (const { key, body } of notesBodies()) {
    const turn = (JSON.parse(body) as { messages: { content: string }[] }).messages[0].content;
    assert.ok(turn.includes("\n\nSOURCE MATERIAL:\n"), `${key} is not a notes turn`);
    assert.ok(!turn.includes("TOPIC:"), `${key} carries a topic`);
  }
});
