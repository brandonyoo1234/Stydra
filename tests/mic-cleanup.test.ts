/**
 * The microphone that outlives the screen that opened it.
 *
 * Three surfaces in this app open a microphone: the shell tutor in
 * app/ai-tutor-chrome.tsx, /voice-tutor, and the lecture recorder in /notes.
 * All three hand a `SpeechRecognition` a set of callbacks and then keep it in a
 * ref, and all three have to let it go again — when the student stops it, when
 * they replace it, and when the screen goes away.
 *
 * `stop()` alone does none of that, and it was what all three used. It is a
 * request rather than an ending: the recogniser goes on to fire `onend`, and
 * can deliver a final result before it. So a recogniser that had been retired
 * kept driving state that now belonged to its replacement, or to nobody:
 *
 *   - The shell tutor had no unmount cleanup at all, because it isn't unmounted
 *     by navigating — the shell doesn't remount between routes. It is unmounted
 *     by signing out and by a subscription lapsing, and neither of those looks
 *     like leaving a page. Signing out on a shared computer left the mic open
 *     and the browser reading the last answer aloud to whoever sat down next.
 *   - Double-tapping its mic button started a second recogniser and then let
 *     the first one's `onend` switch the indicator off: a live microphone under
 *     a button offering to start listening.
 *   - /voice-tutor never retired the previous recogniser at all. Tapping the
 *     orb mid-answer went straight to `startListening`, and the orphan's
 *     `onend` restarts itself, so a second mic stayed open feeding `sendToAI`
 *     from a session with nothing on screen to stop it.
 *   - /notes' stall watchdog aborted the stuck session and built a fresh one —
 *     but the abort fires `onend`, which sees the student still recording and
 *     restarts the stuck one 250ms later. Two live recognisers appending to one
 *     transcript, which is a lecture with its sentences in it twice.
 *   - And /notes' unmount cleanup was `abort?.()` with no `stop()` behind it.
 *     Safari doesn't implement abort, so on Safari that line did nothing and
 *     leaving the page left the microphone on.
 *
 * `retireRecognition` is the one answer to all of it: detach, then stop, then
 * abort. The detaching is the part that matters and the part every caller had
 * left out; the `stop()` before the `abort()` is what covers Safari.
 *
 * And `freshRecognition` is what stops the next screen forgetting again. Behind
 * the two "orphaned on restart" failures above is one line —
 * `recognitionRef.current = createRecognition()` — written in three places, and
 * remembered to be retired first in only one of them. So `createRecognition`
 * isn't exported any more: there is one way to get a recogniser, it takes the
 * ref it is going into, and retiring what was there is its first act. A rule
 * the compiler keeps needs no test and no reviewer.
 *
 * There is no DOM here, so the wiring is checked by reading it — but the helper
 * itself is a plain function over a plain object, so its behaviour is checked
 * by running it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  freshRecognition,
  retireRecognition,
  speechRecognitionSupported,
  type RecognitionRef,
  type SpeechRecognitionLike,
} from "../lib/speech-recognition";
import { sources, src, blockEnd, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * A recogniser that records what was asked of it.
 *
 * `abort` is optional in the type for the reason it is optional in the browser,
 * so `fakeRec({ abort: undefined })` is a real configuration and not a way of
 * poking at the internals.
 */
function fakeRec(over: Partial<SpeechRecognitionLike> = {}) {
  const calls: string[] = [];
  const rec: SpeechRecognitionLike & { calls: string[] } = {
    lang: "",
    continuous: false,
    interimResults: false,
    maxAlternatives: 1,
    onstart: () => {},
    onend: () => {},
    onresult: () => {},
    onerror: () => {},
    start() {
      calls.push("start");
    },
    stop() {
      calls.push("stop");
    },
    abort() {
      calls.push("abort");
    },
    calls,
    ...over,
  };
  return rec;
}

test("a retired recogniser can no longer call back into the screen that made it", () => {
  const rec = fakeRec();
  retireRecognition(rec);
  assert.equal(rec.onstart, null);
  assert.equal(rec.onresult, null);
  assert.equal(rec.onend, null);
  assert.equal(rec.onerror, null);
});

test("the callbacks come off before the stop, not after", () => {
  // Chrome fires `onend` synchronously from inside `stop()` when the session
  // has nothing left to finalise. Detaching afterwards would be too late by
  // exactly one turn — which is the whole failure this function exists for.
  let ended = false;
  const rec = fakeRec();
  rec.stop = () => {
    rec.onend?.();
  };
  rec.onend = () => {
    ended = true;
  };
  retireRecognition(rec);
  assert.equal(ended, false, "onend fired from inside stop(), after retirement");
});

test("it stops first and aborts second", () => {
  const rec = fakeRec();
  retireRecognition(rec);
  assert.deepEqual(rec.calls, ["stop", "abort"]);
});

test("a browser with no abort still gets a stop", () => {
  // Safari. A cleanup written on `abort` alone is a cleanup that does nothing
  // there, which is how leaving /notes used to leave the microphone running.
  const rec = fakeRec({ abort: undefined });
  retireRecognition(rec);
  assert.deepEqual(rec.calls, ["stop"]);
});

test("a stop that throws still leaves the recogniser detached", () => {
  // start()/stop() on a recogniser in the wrong state throws, and this is
  // called from unmount cleanups and interval callbacks — places a rejection
  // has nowhere to go and would take the rest of the cleanup with it.
  const rec = fakeRec();
  rec.stop = () => {
    throw new Error("InvalidStateError");
  };
  assert.doesNotThrow(() => retireRecognition(rec));
  assert.equal(rec.onend, null);
});

test("an abort that throws doesn't escape either", () => {
  const rec = fakeRec();
  rec.abort = () => {
    throw new Error("InvalidStateError");
  };
  assert.doesNotThrow(() => retireRecognition(rec));
  assert.deepEqual(rec.calls, ["stop"]);
});

test("there is nothing to retire when there is no recogniser", () => {
  // Every caller holds a ref that starts null and is nulled again on the way
  // out, so this is the ordinary case, not the defensive one.
  assert.doesNotThrow(() => retireRecognition(null));
  assert.doesNotThrow(() => retireRecognition(undefined));
});

test("retiring twice is not an error", () => {
  const rec = fakeRec();
  retireRecognition(rec);
  assert.doesNotThrow(() => retireRecognition(rec));
});

/**
 * Stand in for a browser that has speech recognition, for the length of `fn`.
 *
 * `ctor()` reads `window` when it is called rather than when the module loads,
 * so this is enough — and it is the only way to see `freshRecognition` do its
 * second half, since in node it can only ever produce null.
 */
function withSpeechRecognition<T>(make: () => SpeechRecognitionLike, fn: () => T): T {
  const had = "window" in globalThis;
  const prev = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { SpeechRecognition: function () { return make(); } };
  try {
    return fn();
  } finally {
    if (had) (globalThis as { window?: unknown }).window = prev;
    else delete (globalThis as { window?: unknown }).window;
  }
}

test("a fresh recogniser retires the one it is replacing", () => {
  // The whole reason this function exists. Two of the three screens used to
  // write `recognitionRef.current = createRecognition()` over a session that
  // was still running, still holding the microphone, and still holding
  // callbacks pointed at the screen.
  const old = fakeRec();
  const ref: RecognitionRef = { current: old };
  withSpeechRecognition(() => fakeRec(), () => freshRecognition(ref));
  assert.deepEqual(old.calls, ["stop", "abort"]);
  assert.equal(old.onend, null);
});

test("the new recogniser is in the ref before the caller has it", () => {
  const made = fakeRec();
  const ref: RecognitionRef = { current: null };
  const got = withSpeechRecognition(() => made, () => freshRecognition(ref));
  assert.equal(got, made);
  assert.equal(ref.current, made);
});

test("a browser that can't transcribe leaves the ref empty rather than stale", () => {
  // Firefox, and every non-Safari browser on iOS. The old recogniser still has
  // to go — a ref left pointing at a retired session is how a screen ends up
  // calling stop() on something that stopped long ago.
  const old = fakeRec();
  const ref: RecognitionRef = { current: old };
  assert.equal(speechRecognitionSupported(), false, "node shouldn't have speech recognition");
  assert.equal(freshRecognition(ref), null);
  assert.equal(ref.current, null);
  assert.deepEqual(old.calls, ["stop", "abort"]);
});

/**
 * Screens that call `freshRecognition()` — found by looking, not by listing.
 * lib/speech-recognition.ts is where the call comes from rather than a screen
 * that makes one, so it is excluded by where it lives.
 */
function micScreens(): [string, string][] {
  return [...sources()].filter(
    ([file, code]) => !file.startsWith("lib/") && withoutComments(code).includes("freshRecognition("),
  );
}

test("there is one way to get a recogniser, and it takes the ref", () => {
  // `createRecognition` is module-private, which is what makes
  // `recognitionRef.current = createRecognition()` — the line behind two of the
  // five failures above — something tsc rejects rather than something a test
  // has to notice. Exporting it again would put that line back in reach.
  const lib = withoutComments(src("lib/speech-recognition.ts"));
  assert.match(lib, /\nfunction createRecognition\(/);
  assert.doesNotMatch(lib, /export function createRecognition\(/);
  for (const [file, code] of micScreens()) {
    assert.doesNotMatch(withoutComments(code), /createRecognition\(/, `${file}: builds its own`);
  }
});

test("there are still three screens that open a microphone", () => {
  // If a fourth appears, the rules below start applying to it — this is here so
  // that a rename or a move can't quietly empty the set they run over.
  assert.deepEqual(micScreens().map(([f]) => f).sort(), [
    "app/ai-tutor-chrome.tsx",
    "app/notes/page.tsx",
    "app/voice-tutor/page.tsx",
  ]);
});

test("every screen that opens a microphone closes it when it goes away", () => {
  for (const [file, code] of micScreens()) {
    const clean = withoutComments(code);
    assert.match(
      clean,
      /retireRecognition\(recognitionRef\.current\)/,
      `${file}: opens a recogniser and never retires one`,
    );
    // The cleanup, specifically: a retirement that only happens when the
    // student presses stop is not a cleanup, and the shell tutor's failure was
    // exactly that it had every path except this one.
    assert.match(
      clean,
      /(?:return|=>)\s*\(\)\s*=>\s*\{[\s\S]{0,600}?retireRecognition/,
      `${file}: nothing retires the recogniser on unmount`,
    );
  }
});

test("no screen retires a recogniser by hand", () => {
  // `abort?.()` is the idiom this replaced, and the one that reads as correct
  // while doing nothing at all in Safari. There is one implementation of
  // retirement and it lives in lib/speech-recognition.ts.
  for (const [file, code] of micScreens()) {
    const clean = withoutComments(code);
    assert.doesNotMatch(clean, /\.abort\?\.\(\)/, `${file}: abort?.() outside retireRecognition`);
  }
});

// The voice going out is the other half of this, and it used to be two tests
// here: the shell tutor not speaking a reply that arrived after it left, and
// its cleanup silencing what was already playing. Both checked a ref that one
// of the three screens that speak happened to have. The rule is now a contract
// in lib/speech.ts that all three keep by construction, so it is checked over
// all three in tests/speech-left.test.ts rather than over the one it was found
// on.

test("a screen that stops listening on purpose keeps what it already heard", () => {
  // /notes is a 50-minute lecture with no second take, so its stop button uses
  // `stop()` — which finalises the last utterance and delivers it — rather than
  // the retirement, which discards it. The other two are one question at a time
  // and discarding a half-asked one is what "stop listening" means.
  const notes = withoutComments(src("app/notes/page.tsx"));
  const stop = notes.indexOf("function stopRecording()");
  assert.ok(stop > -1, "stopRecording moved");
  const open = notes.indexOf("{", stop);
  const body = notes.slice(open, blockEnd(notes, open));
  assert.match(body, /recognitionRef\.current\?\.stop\?\.\(\)/);
  assert.doesNotMatch(body, /retireRecognition/);
  // And the intent flag comes down first, or `onend` starts it all again.
  assert.ok(
    body.indexOf("wantRecordingRef.current = false") < body.indexOf(".stop?.()"),
    "the restart flag has to be cleared before the stop",
  );
});

test("no screen offers a microphone to a browser that hasn't got one", () => {
  // `freshRecognition`'s own docblock says callers must handle the null, and
  // names the reason: "silently ignoring it looks like a broken feature". Two
  // of the three did. The shell tutor didn't — its `if (!rec) return` left the
  // mic button beside the text box doing nothing at all on Firefox and on every
  // non-Safari browser on iOS. Not even a colour change: `setListening(true)` is
  // below that return, so a tap, and then the second tap a student gives a
  // button that seems not to have worked, both came back with nothing to read.
  //
  // The rule is asked of the set rather than of the three, so a fourth screen
  // arrives already covered.
  for (const [file, code] of micScreens()) {
    assert.match(
      withoutComments(code),
      /\b(?:use)?[sS]peechRecognitionSupported\(\)/,
      `${file}: opens a mic without ever asking whether this browser has one`,
    );
  }
});

test("the shell tutor's mic button is disabled where there is no mic", () => {
  // Asking the question is not answering it, and the button is where the answer
  // has to land — it is the only control the shell tutor has for the mic, it is
  // drawn twice (the phone sheet and the desktop panel), and the second copy is
  // exactly the kind that gets fixed once. So this reads every button in the
  // file and looks at the ones that start listening, rather than at two known
  // line numbers.
  const shell = withoutComments(src("app/ai-tutor-chrome.tsx"));

  // Follow the value: whatever the hook was bound to is what the buttons have
  // to be gated on, so a second call nothing reads doesn't satisfy this.
  const bound = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*useSpeechRecognitionSupported\(\)/.exec(shell);
  assert.ok(bound, "the shell tutor never asks whether this browser can transcribe");
  const canHear = bound[1];

  let checked = 0;
  for (const m of shell.matchAll(/<button\b/g)) {
    const el = shell.slice(m.index, tagEnd(shell, m.index));
    if (!/\bstartListening\b/.test(el)) continue;
    checked++;
    assert.match(
      el,
      new RegExp(`disabled=\\{!\\s*${canHear}\\b`),
      "a button that starts listening isn't disabled when nothing can listen",
    );
    // And it has to say why. A greyed-out control with no name is a student
    // wondering what they did wrong, which is the bug with a different look.
    assert.match(el, new RegExp(`aria-label=\\{[^}]*${canHear}`), "the disabled mic button doesn't say why");
  }
  assert.equal(checked, 2, "the shell tutor draws its mic button twice — phone sheet and desktop panel");
});
