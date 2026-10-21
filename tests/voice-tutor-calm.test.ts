/**
 * The calm voice tutor (w68): one column with the whiteboard in the middle,
 * one line saying what the tutor is doing, one big button that does the next
 * thing and an End beside it while a session runs. The orb, its sound bars and
 * their keyframes, the glowing Start button and the tinted halos are gone, and
 * this file is what stops them creeping back one at a time.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { src, tag, blockEnd } from "./source-scan";

const PAGE = withoutComments(src("app/voice-tutor/page.tsx"));
const at = PAGE.indexOf('<main id="main" tabIndex={-1} className="min-h-screen flex flex-col"');
/** The working screen: from its `<main>` to the end of the component. */
const SCREEN = PAGE.slice(at, PAGE.indexOf("export default function VoiceTutorPage"));

test("the working screen is found", () => {
  assert.ok(at > -1);
});

test("one live region: the state indicator", () => {
  assert.equal(PAGE.split('role="status"').length - 1, 1, "more than one role=status, or none");
  assert.doesNotMatch(SCREEN, /aria-live="assertive"/);
});

test("no decoration: no orb, sound bars, keyframes, glow, gradient or shadow", () => {
  for (const banned of [/\bTutorOrb\b/, /\bSoundWave\b/, /@keyframes\s+soundBar/, /@keyframes\s+fadeUp/, /btn-glow/, /gradient/i, /boxShadow/, /▾/]) {
    assert.doesNotMatch(PAGE, banned, `${banned} is back on /voice-tutor`);
  }
});

test("the big button is the orb: its tap and its name come from the same table", () => {
  const marks = [...SCREEN.matchAll(/<button\b[^>]*?\bdata-orb\b/g)];
  assert.equal(marks.length, 1);
  const el = tag(SCREEN, marks[0].index);
  assert.match(el, /onClick=\{handleOrbClick\}/);
  assert.match(el, /aria-label=\{t\(orb\.labelKey\)\}/);
  assert.match(el, /disabled=\{!orb\.press\}/);
  assert.match(el, /\brounded-full\b/);
  assert.match(el, /\bh-\[72px\][^"]*\bw-\[72px\]|\bw-\[72px\][^"]*\bh-\[72px\]/, "the big button is 72px");
});

test("End is drawn only while a session runs, and is at least 48px", () => {
  const m = /\{\s*active\s*&&\s*\(\s*(<button\b)/.exec(SCREEN);
  assert.ok(m, "End is not gated on `active`");
  const start = m.index + m[0].length - "<button".length;
  const el = tag(SCREEN, start);
  assert.match(el, /onClick=\{toggleSession\}/);
  assert.match(el, /\bh-12\b/);
  const body = SCREEN.slice(start, SCREEN.indexOf("</button>", start));
  assert.match(body, /\{t\("voiceTutor\.endSession"\)\}/);
  assert.equal(SCREEN.split("onClick={toggleSession}").length - 1, 1, "a second session button");
});

test("the whiteboard is inside the stage", () => {
  const stage = SCREEN.indexOf("<section data-stage");
  assert.ok(stage > -1, "no stage");
  const end = SCREEN.indexOf("</section>", stage);
  const board = SCREEN.indexOf("<TutorBoard", stage);
  assert.ok(board > stage && board < end, "TutorBoard is outside the stage");
  assert.equal(SCREEN.split("<TutorBoard").length - 1, 1, "the board is drawn twice");
  assert.match(SCREEN.slice(stage, end), /t\("voiceTutor\.stageIdle"\)/, "an empty stage says what to do");
});

test("the conversation is folded away and holds the last four turns", () => {
  const open = SCREEN.indexOf("<details");
  assert.ok(open > -1, "no <details>");
  const close = SCREEN.indexOf("</details>", open);
  const inside = SCREEN.slice(open, close);
  assert.match(inside, /shownMessages\.slice\(-4\)\.map/);
  assert.match(inside, /t\("voiceTutor\.conversation"\)/);
  assert.match(inside, /<AiDownNote /);
  assert.equal(SCREEN.split("shownMessages.slice(-4)").length - 1, 1);
});

test("the indicator does not move for a reader who asked for no motion", () => {
  const dot = SCREEN.indexOf("data-phase-dot");
  assert.ok(dot > -1);
  const el = SCREEN.slice(SCREEN.lastIndexOf("<span", dot), blockEnd(SCREEN, SCREEN.indexOf("{", dot)));
  assert.match(el, /motion-safe:animate-pulse/);
  assert.doesNotMatch(SCREEN.replace(/motion-safe:animate-pulse/g, ""), /animate-|animation:/, "something else on the screen moves");
});

test("a board the voice will not carry keeps its reply in words on the stage", () => {
  // noVoice tells the student to read the reply above; with a board on the
  // stage and the conversation folded, that reply has to be under the board.
  const stage = SCREEN.indexOf("<section data-stage");
  const body = SCREEN.slice(stage, SCREEN.indexOf("</section>", stage));
  const board = body.indexOf("<TutorBoard");
  const prose = /\{\(noVoice \|\| latestBoard\.boardLocked\) && \(\s*<p data-stage-prose[^>]*>\{latestBoard\.content\}<\/p>/.exec(body);
  assert.ok(board > -1 && prose && prose.index > board, "no prose under a board that is silent or locked");
  assert.match(PAGE, /if \(outcome !== "superseded"\) setNoVoice\(outcome === "no-voice"\);/);
  assert.match(PAGE, /if \(outcome === "no-voice"\) setStatusText\(tRef\.current\("voiceTutor\.noVoice"\)\);/);
});
