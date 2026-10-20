/**
 * Live Notes inside Instagram's browser has a way out.
 *
 * "Live notes" is the third tile on every signed-in home and it is free, and
 * most of this app's bought traffic is looking at that home through an app's
 * built-in browser. Android's webview has no speech recogniser, so /notes drew
 * its red "Browser not supported — open Stydra in Chrome" box over a
 * switched-off Start recording button; an iPhone's webview has the recogniser
 * and refuses it the microphone, so the press answered "allow it from the icon
 * in your browser's address bar". Neither browser has an address bar. The page
 * named a way out and offered none: no link, no button, nothing to press.
 *
 * /voice-tutor met the same wall and answers it with the open-in-browser strip
 * (components/BrowserHint.tsx). /notes never imported it. Nothing failed,
 * because a missing strip is not an error — so this file is the thing that
 * fails. The rules:
 *
 *  - /notes reads `useInAppBrowser()` and draws `<BrowserHint>`;
 *  - every strip on the page is under the in-app check AND one of the two
 *    reasons the recorder cannot work (no recogniser, microphone refused), so
 *    a desktop Firefox and an iPhone's Safari see exactly what they saw;
 *  - both reasons have a strip;
 *  - the microphone's refusal is a state set where the recogniser reports it,
 *    not a comparison against the translated sentence;
 *  - the strip is the `return` one, the only variant with the one-press
 *    signed-in handoff, and it is given no `next`, so the handoff lands back
 *    on /notes rather than on the dashboard.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardsAt, src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = withoutComments(src("app/notes/page.tsx"));
const HINT = withoutComments(src("components/BrowserHint.tsx"));

/** Where each `<BrowserHint` on /notes opens. */
const STRIPS = [...NOTES.matchAll(/<BrowserHint\b/g)].map((m) => m.index);
/** The conditions each one is drawn under, whitespace flattened. */
const guards = (at: number) => guardsAt(NOTES, at).map((g) => g.replace(/\s+/g, " ").trim());
const under = (at: number, name: RegExp) => guards(at).some((g) => name.test(g));

const IN_APP = /(^|[^!\w])inAppBrowser\b/;
const UNSUPPORTED = /!\s*supported\b/;
const MIC = /(^|[^!\w])micBlocked\b/;

test("/notes imports the strip and the in-app check, and reads the check", () => {
  assert.match(NOTES, /import\s*\{\s*BrowserHint\s*\}\s*from\s*"@\/components\/BrowserHint"/);
  assert.match(NOTES, /import\s*\{\s*useInAppBrowser\s*\}\s*from\s*"@\/lib\/use-in-app-browser"/);
  assert.match(NOTES, /const\s+inAppBrowser\s*=\s*useInAppBrowser\(\)/);
});

test("every strip on /notes is under the in-app check and a reason the recorder cannot work", () => {
  assert.ok(STRIPS.length > 0, "no <BrowserHint> on /notes");
  for (const at of STRIPS) {
    assert.ok(under(at, IN_APP), `a strip is drawn outside the in-app check: ${JSON.stringify(guards(at))}`);
    assert.ok(
      under(at, UNSUPPORTED) || under(at, MIC),
      `a strip is drawn where the recorder works: ${JSON.stringify(guards(at))}`,
    );
  }
});

test("an unsupported browser gets the strip above the sentence that asks for another browser", () => {
  const strip = STRIPS.find((at) => under(at, UNSUPPORTED));
  assert.ok(strip !== undefined, "no strip under !supported");
  const sentence = NOTES.indexOf('t("notes.notSupportedSub")');
  assert.ok(sentence > 0, "the not-supported sentence moved; re-point this test");
  assert.ok(strip < sentence, "the strip is drawn after the box it answers");
});

test("a refused microphone gets the strip beside its sentence", () => {
  const strip = STRIPS.find((at) => under(at, MIC));
  assert.ok(strip !== undefined, "no strip under micBlocked");
  // Straight under the red box the sentence lands in, on the recorder's
  // screen — not on the results view, where there is no recorder to fix.
  const box = NOTES.indexOf('<p role="alert" className="text-sm" style={{ color: "#F87171" }}>{error}</p>');
  assert.ok(box > 0, "the error box moved; re-point this test");
  assert.ok(strip > box, "the mic strip is drawn before the sentence it answers");
  // The one line allowed between them is the outage note, which is drawn only
  // while the box holds a refused generation's sentence (`error ===
  // failure?.message`), so never while it holds the microphone's.
  assert.match(NOTES.slice(box, strip), /\{error\}<\/p>\s*<\/div>\s*\)\}\s*(?:\{\s*\}\s*)?(?:\{aiDown && <AiDownNote className="mb-4" text=\{t\("errors\.aiDownShort"\)\} \/>\}\s*)?(?:\{\s*\}\s*)?\{micBlocked && inAppBrowser && $/,
    "something now sits between the microphone's sentence and its way out");
  assert.match(NOTES, /const aiDown = useAiDown\(isAiOutageCode\(failure\?\.code\) && error !== null && !quota && error === failure\?\.message\);/);
  assert.ok(under(strip, /!\s*hasResults\b/), `the mic strip left the recorder's screen: ${JSON.stringify(guards(strip))}`);
});

test("the refusal is recorded where the recogniser reports it, not read off the sentence", () => {
  const sets = [...NOTES.matchAll(/setMicBlocked\(\s*true\s*\)/g)];
  assert.equal(sets.length, 1, "setMicBlocked(true) should have exactly one caller");
  const before = NOTES.slice(Math.max(0, sets[0].index - 400), sets[0].index);
  assert.match(before, /code === "not-allowed" \|\| code === "service-not-allowed"/);
  assert.match(before, /say\(t\("live\.micDenied"\)\)/);
  // No audio-capture (no microphone at all) in between: that one is true in
  // any browser and another browser does not fix it.
  assert.doesNotMatch(before.slice(before.indexOf("service-not-allowed")), /audio-capture/);

  // The next press of Start recording asks the recogniser again, so the mark
  // comes down there and nowhere else — a strip that stayed after the
  // microphone was allowed would be the page contradicting itself.
  const clears = [...NOTES.matchAll(/setMicBlocked\(\s*false\s*\)/g)];
  assert.equal(clears.length, 1, "setMicBlocked(false) should have exactly one caller");
  const start = NOTES.indexOf("function startRecording()");
  const open = NOTES.indexOf("openRecognition();", start);
  assert.ok(start > 0 && clears[0].index > start && clears[0].index < open,
    "the mark is not taken down by startRecording before it opens the recogniser");

  // And nothing decides on the words.
  assert.doesNotMatch(NOTES, /error\s*={2,3}\s*t\(/);
  assert.doesNotMatch(NOTES, /error\??\.(includes|startsWith|match)\(/);
});

test("the strip is the one with the press, and it lands back on /notes", () => {
  // Every strip has a press on a phone now, but only the `return` variant's
  // carries the account across; a signed-out strip's opens the bare address,
  // which would land a student on /notes signed out. If that stops being so
  // in BrowserHint, this file's choice of variant wants another look.
  assert.match(HINT, /const returning = variant === "return"/);
  assert.match(HINT, /const handsOff = kind !== null/);
  assert.match(HINT, /const press = returning \? \(\) => void handOff\(\) : openOutside;/);
  assert.match(HINT, /next: next \?\? `\$\{window\.location\.pathname\}\$\{window\.location\.search\}`/);
  assert.ok(STRIPS.length > 0, "no <BrowserHint> on /notes");
  for (const at of STRIPS) {
    const tag =NOTES.slice(at, tagEnd(NOTES, at));
    assert.match(tag, /variant="return"/, `not the handoff strip: ${tag}`);
    assert.doesNotMatch(tag, /\bnext=/, `sends the student somewhere other than this page: ${tag}`);
    // Whole, not the one-sentence form: here it is the answer, not an aside.
    assert.doesNotMatch(tag, /\b(compact|embedded)\b/, tag);
  }
});
