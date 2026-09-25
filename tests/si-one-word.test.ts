/**
 * Sinhala says "upgrade", "tutor" and "pack" one way each.
 *
 * The Sinhala dictionary grew in pieces, and three words the money screens
 * lean on came out two ways. The same checkout button read "Pro වෙත උත්ශ්‍රේණි
 * කරන්න" in one place and "Pro වෙත උසස් කරන්න" in another; the AI tutor was
 * "ගුරුවරයා" on the landing page and "උපදේශකයා" inside the app; and the thing
 * a student makes was "පැකේජ" in most places and "පැක්" on the pricing card and
 * the share page. A reader meeting two words has to wonder whether they name
 * two things, and a price attached to one of them reads as a different offer.
 *
 * w23 settled each on the form the dictionary already used most (17 to 7,
 * 18 to 12, 221 to 32), reusing inflections that were already in it rather than
 * coining new ones. This keeps it that way: the other spelling of each stem is
 * nowhere in the Sinhala strings.
 *
 * "උපදේශනය" (tutoring, as an activity) is a different noun and is not checked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import si from "../lib/i18n/dictionaries/si";

/** Every string in a dictionary, with the dotted key it sits at. */
function strings(node: unknown, at = ""): [string, string][] {
  if (typeof node === "string") return [[at, node]];
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
  }
  return [];
}

// A Sinhala letter or sign, so a stem is matched as a word and not inside one.
const SI = "\\u0D80-\\u0DFF\\u200D";

/** For each word: the form kept, and the form that must not come back. */
const WORDS = [
  { word: "upgrade", kept: /උසස් කර/, other: /උත්ශ්‍රේණි/ },
  { word: "tutor", kept: /ගුරුවර/, other: /උපදේශක/ },
  { word: "pack", kept: /පැකේජ/, other: new RegExp(`(?<![${SI}])පැක්(?![${SI}])`) },
];

test("the Sinhala dictionary still uses the kept form of each word", () => {
  // Without this, deleting every use of a word would pass the test below.
  const all = strings(si);
  for (const { word, kept } of WORDS) {
    assert.ok(all.some(([, s]) => kept.test(s)), `si no longer says "${word}" the way this test expects — has the word itself changed?`);
  }
});

test("each of those words has one spelling in Sinhala", () => {
  const mixed: string[] = [];
  for (const [key, s] of strings(si)) {
    for (const { word, other } of WORDS) {
      if (other.test(s)) mixed.push(`si ${key} spells "${word}" the other way: ${s}`);
    }
  }
  assert.deepEqual(mixed, []);
});
