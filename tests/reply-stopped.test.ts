/**
 * A stop that the screen never hears about.
 *
 * `stopSpeaking` bumps the generation counter in lib/speech.ts, and every
 * callback handed to `speak` is guarded on still owning that generation. That
 * is deliberate and it is right — `cancel()` fires `end` on whatever was
 * mid-sentence, so without it a silenced recap would report completion for
 * audio the student had just stopped.
 *
 * The consequence is the part that keeps being forgotten: **the caller who
 * stops the speech is the one caller whose `onEnd` will never run.** So
 * whatever `onEnd` was going to settle, that caller has to settle itself. It is
 * the easiest thing in this codebase to get wrong, because the wrong version
 * works — the audio really does stop — and the only evidence is a screen that
 * goes on describing a reply that isn't playing.
 *
 * On /voice-tutor it was two of the three places that end a reply. Tapping the
 * orb to interrupt, and leaving the tab mid-answer, both called `stopSpeaking`
 * and nothing else. What the student got:
 *
 *   - the orb still pulsing 🔊 and the sound wave still animating over silence,
 *     under a status still offering to let them interrupt;
 *   - `handleOrbClick` with no branch for a speaking phase, so the second tap —
 *     what anyone does when the first seems not to have worked — did nothing
 *     either, and on Firefox and every non-Safari browser on iOS, where the
 *     status names the orb as the *only* way to stop the tutor, End session was
 *     the only way out of a lecture;
 *   - and `spokenTextRef` still holding the whole reply, which is what
 *     `classifyBargeIn` measures against. Their next few sentences came back
 *     "echo" and were dropped without a word.
 *
 * The shell tutor in app/loading-wrapper.tsx had the shape right from the
 * start — its stop button calls `stopSpeakingFn()` and `setSpeaking(false)` on
 * the next line — so this is a rule with two screens keeping it, checked over
 * both by looking for them rather than by naming them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { speak, stopSpeaking } from "../lib/speech";
import { sources, src, block, skipString, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ── the premise ─────────────────────────────────────────────────── */

type Utt = { text: string; onstart?: () => void; onend?: () => void; onerror?: () => void };

/**
 * A `speechSynthesis` that keeps the utterances instead of speaking them, so
 * the browser's own `end` event can be delivered by hand. That event is the
 * whole subject here: `cancel()` really does fire it, and what these check is
 * which of them reaches the caller.
 */
function stubSynth() {
  const state = { spoken: [] as Utt[], cancels: 0 };
  const synth = {
    getVoices: () => [{ name: "Samantha", lang: "en-US", localService: true, default: false, voiceURI: "Samantha" }],
    speak: (u: Utt) => { state.spoken.push(u); },
    cancel: () => { state.cancels++; },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = { speechSynthesis: synth };
  g.SpeechSynthesisUtterance = class { constructor(public text: string) {} };
  return state;
}

/** Deliver the browser's `end` to every chunk that was queued. */
const finish = (spoken: Utt[]) => { for (const u of spoken) u.onend?.(); };

test("a reply that runs to the end says so", async () => {
  // The control for the two below. Without it they would pass on a `speak`
  // that had simply stopped calling anybody back.
  const seen = stubSynth();
  let ended = 0;
  assert.equal(await speak("a mitochondrion makes the cell's ATP", { onEnd: () => { ended++; } }), "ok");
  assert.ok(seen.spoken.length > 0, "nothing was queued");
  finish(seen.spoken);
  assert.equal(ended, 1);
});

test("a reply that was stopped never says it ended", async () => {
  const seen = stubSynth();
  let ended = 0;
  let errored = 0;
  assert.equal(
    await speak("a mitochondrion makes the cell's ATP", {
      onEnd: () => { ended++; },
      onError: () => { errored++; },
    }),
    "ok",
  );
  stopSpeaking();
  // What a real browser does on cancel(). The guard inside lib/speech.ts eats
  // it, on purpose — which is exactly why the caller that asked for the stop
  // has to do this work itself.
  finish(seen.spoken);
  for (const u of seen.spoken) u.onerror?.();
  assert.equal(ended, 0, "a stopped reply reported that it finished");
  assert.equal(errored, 0, "a stopped reply reported an error");
});

test("and the reply it was stopped for doesn't hear the old one either", async () => {
  const seen = stubSynth();
  let first = 0;
  await speak("the answer you asked for", { onEnd: () => { first++; } });
  const older = [...seen.spoken];
  await speak("the answer you interrupted it with", { onEnd: () => {} });
  finish(older);
  assert.equal(first, 0);
});

/* ── the wiring ──────────────────────────────────────────────────── */

/** Every `{…}` in `source`, paired open-to-close, quotes stepped over. */
function braces(source: string): [number, number][] {
  const pairs: [number, number][] = [];
  const open: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") open.push(i);
    else if (c === "}") {
      const at = open.pop();
      if (at !== undefined) pairs.push([at, i + 1]);
    }
  }
  return pairs;
}

/** Where a `{` sits that is a function's body rather than an `if`'s or a `try`'s. */
const IS_BODY = /(?:=>|\bfunction\s*[\w$]*\s*\([^()]*\))\s*$/;
/** …and where that function is the cleanup an effect returns. */
const IS_CLEANUP = /(?:return|=>)\s*\(\)\s*=>\s*$/;

/**
 * Is this stop the whole of a cleanup an effect returns?
 *
 * Both spellings, because both are in the tree: /voice-tutor returns a braced
 * cleanup and /podcast returns `() => stopSpeaking()` with no braces at all —
 * and the braceless one has no block of its own to recognise, so reading only
 * the enclosing block walks straight past it and out into the effect.
 */
function inCleanup(source: string, at: number, before: string): boolean {
  return IS_CLEANUP.test(before) || IS_CLEANUP.test(source.slice(Math.max(0, at - 120), at));
}

/**
 * The body of the function `at` is written inside, and the text just before it.
 *
 * Walking out through `if`s and `try`s rather than stopping at the first brace:
 * the unmount cleanups in both these screens wrap their stop in `try {…} catch`,
 * and the block a call is *lexically* inside is rarely the block that decides
 * what else has to happen.
 */
function enclosingFn(source: string, pairs: [number, number][], at: number): { body: string; before: string } {
  const chain = pairs.filter(([o, c]) => o < at && at < c).sort((a, b) => b[0] - a[0]);
  for (const [o, c] of chain) {
    const before = source.slice(Math.max(0, o - 120), o);
    if (IS_BODY.test(before)) return { body: source.slice(o, c), before };
  }
  const outer = chain[chain.length - 1];
  return { body: outer ? source.slice(outer[0], outer[1]) : source, before: "" };
}

/** The body of a same-file `const NAME = …` whose value is a function. */
function helperBody(source: string, name: string): string | null {
  const decl = new RegExp(`\\b(?:const|let)\\s+${name}\\s*=\\s*`).exec(source);
  if (!decl) return null;
  const open = source.indexOf("{", decl.index + decl[0].length);
  return open === -1 ? null : block(source, open);
}

/**
 * A block, plus the bodies of the same-file helpers it calls.
 *
 * One level, and one level is the point rather than a limit: a stop is allowed
 * to delegate — `stopReply` hands the phase to `resumeListening`, and the shell
 * tutor's stop button is itself the helper — but a stop that delegates to
 * something that delegates again has stopped being readable at the call site,
 * which is where the next author has to see it.
 */
function withHelpers(source: string, body: string): string {
  let out = body;
  for (const m of body.matchAll(/\b([a-z][\w$]*)\s*\(/g)) {
    const inner = helperBody(source, m[1]);
    if (inner) out += "\n" + inner;
  }
  return out;
}

/** The same-file helpers a block hands the job to, rather than doing it itself. */
function delegates(source: string, text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([a-z][\w$]*)\s*\(/g)) {
    const inner = helperBody(source, m[1]);
    if (inner && settles(inner).length) out.add(m[1]);
  }
  return [...out];
}

/** What a call settles: the state setters it runs and the refs it blanks. */
function settles(text: string): string[] {
  return [
    ...[...text.matchAll(/\b(set[A-Z][\w$]*)\s*\(/g)].map((m) => m[1]),
    ...[...text.matchAll(/\b([\w$]+)\.current\s*=\s*""/g)].map((m) => `${m[1]}.current`),
  ];
}

/** Screens that reach for `stopSpeaking`, under whatever name they gave it. */
function stoppers(): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const [rel, raw] of sources()) {
    if (rel === "lib/speech.ts") continue;
    const source = withoutComments(raw);
    const named = /import\s*\{([^}]*)\}\s*from\s*["']@?\/?(?:lib\/)?speech["']/.exec(source)?.[1];
    if (!named) continue;
    for (const spec of named.split(",")) {
      const [name, alias] = spec.split(/\s+as\s+/).map((s) => s.trim());
      if (name === "stopSpeaking") out.push([rel, source, alias || name]);
    }
  }
  return out;
}

test("every screen that stops the tutor settles what finishing would have settled", () => {
  const screens = stoppers();
  assert.ok(screens.length >= 2, `expected the screens that stop speech, found ${screens.length}`);

  let checked = 0;
  for (const [rel, source, stop] of screens) {
    // Read out of the file rather than listed here: whatever this screen does
    // when a reply ends by itself is, by definition, what it owes a reply that
    // was ended for it. A screen with nothing in `onEnd` owes nothing.
    const onEnd = /\bonEnd:\s*\(\)\s*=>\s*/.exec(source);
    if (!onEnd) continue;
    const at = onEnd.index + onEnd[0].length;
    const done = source[at] === "{" ? block(source, at) : source.slice(at, source.indexOf("\n", at));
    const owed = settles(withHelpers(source, done));
    if (!owed.length) continue;

    const pairs = braces(source);
    const call = new RegExp(`\\b${stop}\\s*\\(`, "g");
    for (let m = call.exec(source); m; m = call.exec(source)) {
      const { body, before } = enclosingFn(source, pairs, m.index);
      // A cleanup runs because the screen is going away, and there is no screen
      // left to tell. Every other stop happens in front of the student.
      if (inCleanup(source, m.index, before)) continue;
      checked++;
      const did = settles(withHelpers(source, body));
      for (const owe of owed) {
        assert.ok(
          did.includes(owe),
          `${rel}: this stops the voice and leaves \`${owe}\` saying the reply is ` +
          `still playing — nothing else will, because stopping it is what stops ` +
          `\`onEnd\` firing:\n${body.slice(0, 260)}`,
        );
      }
    }
  }
  assert.ok(checked > 0, "no screen stops speech in front of the student any more");
});

/* ── /voice-tutor: the three things that end a reply ──────────────── */

const TUTOR = withoutComments(src("app/voice-tutor/page.tsx"));

/**
 * The one function on this screen that means "the reply is no longer in the
 * air": it stops the voice, and it leaves the session running.
 *
 * Found rather than named, so the test is about there being one of them. Ending
 * the session stops a reply too, but it is a different event with a different
 * answer — the phase it settles on is idle, and the student meant to leave.
 */
const NAMED_FN = /\b(?:const|let)\s+([\w$]+)\s*=\s*(?:useCallback\(\s*)?(?:async\s*)?\([^()]*\)\s*=>\s*$/;

function replyStopper(): string {
  const pairs = braces(TUTOR);
  const names = new Set<string>();
  for (const m of TUTOR.matchAll(/\bstopSpeaking\s*\(/g)) {
    const { body, before } = enclosingFn(TUTOR, pairs, m.index);
    if (inCleanup(TUTOR, m.index, before)) continue;
    const named = NAMED_FN.exec(before);
    // An inline handler that stops the voice is the shape this file exists to
    // catch: it is a stop with nowhere for the rest of the job to live.
    assert.ok(named, `a stop written inline rather than as a named event:\n${before.slice(-140)}`);
    if (/\bsetActive\s*\(/.test(body)) continue;
    names.add(named[1]);
  }
  assert.equal(names.size, 1, `expected one way to stop a reply, found ${[...names].join(", ") || "none"}`);
  return [...names][0];
}

test("tapping the orb during a reply stops it, and the screen says so", () => {
  // The orb is found through the picture it draws, not by the handler's name:
  // the button is the claim, and a tap that silences the tutor while the orb
  // goes on pulsing 🔊 is the defect this whole file is about.
  // Since w68 the orb is the big talk / stop circle, marked `data-orb`.
  const marks = [...TUTOR.matchAll(/<button\b[^>]*?\bdata-orb\b/g)];
  assert.equal(marks.length, 1, "the orb moved, or there are two");
  const button = marks[0].index;
  const handler = /onClick=\{([\w$]+)\}/.exec(tag(TUTOR, button));
  assert.ok(handler, "the orb has no handler");

  const body = helperBody(TUTOR, handler[1]);
  assert.ok(body, `${handler[1]} isn't declared in this file`);
  assert.match(
    body,
    new RegExp(`\\b${replyStopper()}\\s*\\(`),
    "the orb tap silences the tutor without ending the reply the screen is describing",
  );
});

test("talking over the tutor and tapping it are the same event", () => {
  // They were not: the barge-in branch cleared the echo reference and relabelled
  // the orb, and the tap did neither. One name for the event is what stops the
  // two drifting apart again.
  const at = TUTOR.indexOf("classifyBargeIn(");
  assert.ok(at > -1, "the barge-in check moved");
  const { body } = enclosingFn(TUTOR, braces(TUTOR), at);
  assert.match(body, new RegExp(`\\b${replyStopper()}\\s*\\(`));
});

test("leaving the tab mid-reply ends it the way finishing it does", () => {
  // The reply is playing out loud into a room the student has walked away from,
  // so killing it is right. Killing only the audio is what left them coming
  // back to a tutor that looked mid-sentence and could no longer hear them:
  // `spokenTextRef` still held the whole reply, and `classifyBargeIn` reads
  // everything in there as the speaker rather than the room.
  const listener = /addEventListener\(\s*"visibilitychange"\s*,\s*([\w$]+)\s*\)/.exec(TUTOR);
  assert.ok(listener, "/voice-tutor no longer notices the tab being hidden");
  const decl = new RegExp(`\\b(?:const|let)\\s+${listener[1]}\\s*=`).exec(TUTOR);
  assert.ok(decl, `${listener[1]} isn't declared in this file`);
  const body = block(TUTOR, TUTOR.indexOf("{", decl.index + decl[0].length));
  assert.match(body, new RegExp(`\\b${replyStopper()}\\s*\\(`));
});

test("a browser that cannot transcribe is not left in a phase with no way out", () => {
  // Firefox, and every non-Safari browser on iOS. `startListening` returns at
  // `if (!rec)` after writing "Speech recognition not supported", which is the
  // right sentence and not a phase — so a screen that leaned on `rec.onstart`
  // to relabel the orb stayed on "speaking" for good. `handleOrbClick` has
  // branches for idle, listening and speaking-with-a-reply-in-the-air; there is
  // no branch for a tutor that has stopped talking, and End session was the
  // only way out of a lecture.
  const hand = helperBody(TUTOR, "resumeListening");
  assert.ok(hand, "resumeListening moved");
  assert.match(
    hand,
    /speechRecognitionSupported\(\)/,
    "the mic is handed back without asking whether this browser has one",
  );
  const setters = [...hand.matchAll(/\bsetPhase\(/g)];
  assert.ok(setters.length >= 2, "one of the two ways out of a reply doesn't name the phase it lands in");
});

test("a reply stopped while the session is still running hands the microphone back", () => {
  // The cross-screen rule above can be satisfied by the wrong branch: a stop
  // that settles everything on its *session is over* path and then simply ends
  // has all the same setters in its text, and leaves a student who is still in
  // the session watching the orb pulse 🔊 at silence. So this asks the narrower
  // question — whatever a reply that ends by itself hands the job to, a reply
  // that was ended for them has to hand it to as well.
  const at = /\bonEnd:\s*\(\)\s*=>\s*\{/.exec(TUTOR);
  assert.ok(at, "a reply on /voice-tutor no longer does anything when it ends");
  const handOff = delegates(TUTOR, block(TUTOR, at.index + at[0].length - 1));
  assert.ok(handOff.length, "a reply that ends by itself no longer hands anything on");

  const body = helperBody(TUTOR, replyStopper());
  assert.ok(body, "the reply stopper isn't declared in this file");
  for (const h of handOff) {
    assert.match(body, new RegExp(`\\b${h}\\s*\\(`), `a stopped reply never reaches \`${h}\``);
  }
});

test("the phase is named whether or not the microphone has to be opened", () => {
  // `rec.onstart` refuses to relabel the orb while the phase still reads
  // "speaking" — deliberately, since the mic now comes up *during* a reply and
  // a mic opening is no longer the same event as the tutor stopping. So the
  // phase has to be named here, on every path out.
  //
  // It wasn't. The old shape was `if (!micLiveRef.current) { startListening();
  // return; }` and only then the phase — which skipped it in exactly the case
  // that needed it, a mic that has to be opened, and left the orb pulsing 🔊
  // over a live microphone. Hence the test is about where the phase sits
  // relative to that check rather than relative to the call.
  const hand = helperBody(TUTOR, "resumeListening");
  assert.ok(hand, "resumeListening moved");
  const said = hand.indexOf('setPhase("listening")');
  const asked = hand.indexOf("micLiveRef");
  assert.ok(said > -1, "resumeListening no longer names the listening phase");
  assert.ok(asked > -1, "resumeListening no longer checks whether the mic is already open");
  assert.ok(said < asked, "the phase is named only when the microphone was already open");
});
