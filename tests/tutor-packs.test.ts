/**
 * The tutor that answered without the material it is sold on.
 *
 * `useAITutor` read the student's packs and dropped the error:
 *
 *   const { data } = await supabase.from("packs").select(...)
 *   setPacks(coerceStoredPacks(data));
 *
 * supabase-js reports a failed read in `error` rather than by throwing, so a
 * timeout, an expired token or a policy change left `packs` at `[]` — and the
 * tutor kept working. It answered fluently, from general knowledge, about
 * nothing the student had uploaded. The header underneath its name read "Ask
 * me anything", which is the exact string shown to somebody who genuinely has
 * no packs, so there was nothing on screen to tell the two apart.
 *
 * That is the difference between the product and a chatbot, and it is what the
 * Pro plan is for. It has to be visible when it's missing, and it has to be
 * retryable — the read happens once on mount and nothing else ever repeats it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";

const ROOT = join(import.meta.dirname, "..");
const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja };
const src = readFileSync(join(ROOT, "app/loading-wrapper.tsx"), "utf8");

/** The body of `loadPacks`, where the read and its error live. */
const loadPacks = (() => {
  const start = src.indexOf("async function loadPacks()");
  assert.ok(start > 0, "loadPacks was renamed — this whole file is about it");
  return src.slice(start, src.indexOf("loadPacks();", start));
})();

test("the packs read looks at its error", () => {
  // The defect in one line. Destructuring only `data` is how it went unnoticed:
  // nothing throws, nothing logs, and the screen renders its empty state.
  assert.match(loadPacks, /const \{ data, error \} = await supabase\s*\n?\s*\.?from\("packs"\)/);
  assert.match(loadPacks, /if \(error\)/, "the error must change what happens next");
});

test("a failed read is recorded rather than treated as an empty library", () => {
  const guard = loadPacks.slice(loadPacks.indexOf("if (error)"));
  assert.match(guard, /setPacksFailed\(true\)/);
  // And it must stop there — falling through would overwrite whatever packs a
  // previous successful read had loaded with an empty list.
  assert.match(guard.slice(0, guard.indexOf("}")), /return;/);
});

test("a later success clears the warning", () => {
  // Otherwise one flaky read leaves the header saying the material is
  // unreachable for as long as the tab stays open.
  assert.match(loadPacks, /setPacksFailed\(false\);\s*\n\s*setPacks\(/);
});

// ── the student can see it, and can do something about it ─────────────────
test("both layouts show the warning", () => {
  // The desktop sidebar and the mobile sheet are separate render trees over
  // one hook. The sheet had no subtitle at all, so on a phone — where most of
  // this app is used — there was nowhere for it to appear.
  const uses = src.match(/tutor\.packsUnavailable/g) ?? [];
  assert.equal(uses.length, 2, "the desktop sidebar and the mobile sheet");
});

test("the warning is a retry, not just a notice", () => {
  // The read runs once on mount. Without this the only cure is a full reload,
  // which a student has no reason to think would help.
  assert.match(src, /const retryPacks = useCallback\(\(\) => setPacksKey\(\(k\) => k \+ 1\), \[\]\)/);
  assert.match(src, /\}, \[packsKey\]\)/, "the effect must actually depend on the key");
  const buttons = src.match(/onClick=\{retryPacks\}/g) ?? [];
  assert.equal(buttons.length, 2, "both layouts");
});

test("the warning does not read like an empty library", () => {
  // The whole point: these two states looked identical, and one of them is
  // our fault.
  for (const [name, dict] of Object.entries(LOCALES)) {
    // `unknown` first: the namespace holds plural nodes as well as strings now,
    // and the three keys this test reads are all plain sentences.
    const tutor = dict.tutor as unknown as Record<string, string>;
    assert.equal(typeof tutor.packsUnavailable, "string", `${name} has no tutor.packsUnavailable`);
    assert.notEqual(tutor.packsUnavailable, tutor.askMeAnything, name);
    assert.doesNotMatch(tutor.packsUnavailable, /\{\w+\}/, `${name}: nothing supplies a variable here`);
  }
});
