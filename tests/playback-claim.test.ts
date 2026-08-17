/**
 * Silence is not playback.
 *
 * `speechSynthesis.speak()` queues an utterance; it does not say that the
 * browser started it. Voice enumeration alone can put more than a second
 * between those events, and an unavailable voice or a broken engine can leave
 * the second event missing altogether. The podcast player used to raise its
 * `playing` flag before that wait. A student whose device produced no sound
 * was therefore shown "Now playing", followed by a "Paused" badge beside the
 * notice explaining that the recap could not be read aloud.
 *
 * A playback label may be raised only by something that knows audio exists:
 * the utterance's `start` event, or the synthesiser confirming that a paused
 * utterance is still there to resume. Queueing, returning `ok`, and merely
 * having a script are not that knowledge. When no started utterance exists,
 * neither "Now playing" nor "Paused" belongs on the screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { speak, stopSpeaking } from "../lib/speech";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Utterance = { onstart?: () => void };

/** A synthesiser that queues and never starts anything, which is what a device
 *  with no working voice engine looks like from the page's side. */
async function withStubbedSpeech(body: (queued: Utterance[]) => Promise<void> | void) {
  const queued: Utterance[] = [];
  const globals = globalThis as unknown as Record<string, unknown>;
  const oldWindow = globals.window;
  const oldUtterance = globals.SpeechSynthesisUtterance;
  globals.window = {
    speechSynthesis: {
      getVoices: () => [{
        name: "Samantha", lang: "en-US", localService: true,
        default: false, voiceURI: "Samantha",
      }],
      speak: (utterance: Utterance) => queued.push(utterance),
      cancel: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  };
  globals.SpeechSynthesisUtterance = class {};
  try {
    await body(queued);
  } finally {
    globals.window = oldWindow;
    globals.SpeechSynthesisUtterance = oldUtterance;
  }
}

test("queueing speech does not claim that the browser started it", async () => {
  await withStubbedSpeech(async (queued) => {
    let starts = 0;
    assert.equal(await speak("The recap is ready.", { onStart: () => { starts++; } }), "ok");
    assert.equal(starts, 0, "putting an utterance in the queue was reported as audible playback");
    assert.ok(queued.length > 0, "the control queued no speech, so it proved nothing");
    queued[0].onstart?.();
    assert.equal(starts, 1, "the browser's start event did not reach the playback owner");
  });
});

test("a stopped narration's start event never raises a playback claim", async () => {
  await withStubbedSpeech(async (queued) => {
    let starts = 0;
    assert.equal(await speak("The recap is ready.", { onStart: () => { starts++; } }), "ok");
    assert.ok(queued.length > 0, "the control queued no speech, so it proved nothing");
    // ⏹, or leaving the screen: the queue is emptied and this playback is over.
    // An engine that fires `start` on the way out is describing audio nobody
    // will hear, and a page that believes it draws Now playing over silence.
    stopSpeaking();
    queued[0].onstart?.();
    assert.equal(starts, 0, "a narration the student stopped still claimed it had started");
  });
});

const code = withoutComments(src("app/podcast/page.tsx"));

function functionBody(name: string): { body: string; offset: number } {
  const declaration = new RegExp(`\\b(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(code);
  assert.ok(declaration, `${name}() moved or was renamed; the playback rule now reads nothing`);
  const open = code.indexOf("{", declaration.index + declaration[0].length);
  assert.ok(open >= 0, `${name}() has no body`);
  return { body: block(code, open), offset: open };
}

function callbackBody(owner: { body: string; offset: number }, name: string): { body: string; from: number; to: number } {
  const declaration = new RegExp(`\\b${name}\\s*:\\s*\\(\\)\\s*=>\\s*\\{`).exec(owner.body);
  assert.ok(declaration, `${name} no longer owns a block; the engine event cannot own the claim`);
  const open = owner.body.indexOf("{", declaration.index);
  const body = block(owner.body, open);
  const from = owner.offset + open;
  return { body, from, to: from + body.length };
}

test("only an event that knows audio exists raises the audible-playback gate", () => {
  assert.match(
    code,
    /const\s*\[playbackStarted,\s*setPlaybackStarted\]\s*=\s*useState\(false\)/,
    "the player begins by claiming that audio has already started",
  );

  const speaker = functionBody("speak");
  const onStart = callbackBody(speaker, "onStart");
  assert.match(onStart.body, /setPlaybackStarted\(true\)/,
    "the browser's start event does not reveal the playback status");
  const raised = [...code.matchAll(/setPlaybackStarted\(true\)/g)];
  assert.equal(raised.length, 1, "an event other than speech start can raise the audible-playback gate");
  for (const claim of raised) {
    assert.ok(onStart.from <= claim.index && claim.index < onStart.to,
      "audible playback is claimed without the speech engine's start event");
  }
});

test("every path that leaves no audible narration clears the playback claim", () => {
  const speaker = functionBody("speak");
  const onEnd = callbackBody(speaker, "onEnd");
  const onError = callbackBody(speaker, "onError");

  assert.match(
    speaker.body,
    /setProgress\(0\);\s*setPlaybackStarted\(false\)[\s\S]{0,400}?await\s+speakText\(/,
    "a newly queued narration inherits the previous narration's playback claim",
  );
  assert.match(onEnd.body, /setPlaybackStarted\(false\)/,
    "a finished narration stays labelled as paused playback");
  assert.match(onError.body, /setPlaybackStarted\(false\)/,
    "a narration rejected by the engine stays labelled as paused playback");
  assert.match(
    speaker.body,
    /if\s*\(\s*outcome\s*!==\s*"ok"\s*\)\s*\{[\s\S]{0,400}?setPlaybackStarted\(false\)/,
    "an unavailable voice leaves a playback claim beside the no-audio notice",
  );
  assert.match(
    speaker.body,
    /catch\s*\([^)]*\)\s*\{[\s\S]{0,400}?setPlaybackStarted\(false\)/,
    "a speech failure leaves a playback claim beside the no-audio notice",
  );

  const stop = functionBody("stopScript");
  assert.match(stop.body, /setPlaybackStarted\(false\)/,
    "Stop silences the narration but leaves it labelled as paused playback");
  const generate = functionBody("runGenerateScript");
  assert.match(
    generate.body,
    /setPlaybackStarted\(false\)[\s\S]{0,400}?stopSpeaking\(\)/,
    "replacing the recap stops its voice but leaves the old playback claim",
  );

  assert.equal(
    [...code.matchAll(/setPlaybackStarted\(false\)/g)].length,
    7,
    "a playback-ending path was added without proving that it clears the audible claim",
  );
});

test("playing and paused labels are absent until an utterance has started", () => {
  assert.match(
    code,
    /playbackStarted\s*&&\s*\([\s\S]{0,400}?playing\s*\?\s*t\("podcast\.nowPlaying"\)\s*:\s*t\("podcast\.paused"\)/,
    "the player labels silence as playing or paused before the browser starts an utterance",
  );
  assert.match(
    code,
    /!playbackStarted\s*\|\|\s*!playing\s*\?[\s\S]{0,400}?aria-label=\{t\("podcast\.play"\)\}[\s\S]{0,400}?:[\s\S]{0,400}?aria-label=\{t\("podcast\.pause"\)\}/,
    "the player offers Pause before the browser has started any audio",
  );
});
