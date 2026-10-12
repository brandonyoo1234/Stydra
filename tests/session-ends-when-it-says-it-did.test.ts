/**
 * "End session", and the microphone stays open.
 *
 * /voice-tutor's End button used to stop the recogniser like this:
 *
 *     recognitionRef.current?.stop();
 *     stopSpeaking();
 *     …
 *     setActive(false);
 *
 * Two things are wrong with those two lines, and they compound.
 *
 * `stop()` is a request, not an ending — lib/speech-recognition.ts says so at
 * length, which is why `retireRecognition` exists. The recogniser goes on to
 * deliver the utterance it was half-way through and *then* fires `onend`, and
 * both of those handlers are still pointed at the screen. A final result
 * arriving after the tap runs into `onresult`, which ends in `sendToAI` — the
 * question is sent, the answer is paid for, and the tutor speaks it aloud to a
 * student who ended the session.
 *
 * And `setActive(false)` is not `activeRef.current = false`. The ref is what
 * `rec.onend` reads to decide whether to reopen the mic, and the effect that
 * copies state into it runs in a later task — as does the `end` event. Which
 * one lands first is a race. Lose it and `onend` finds a session still marked
 * live, in a phase still marked "listening", and starts a fresh recogniser,
 * whose `onstart` sets `active` back to true. End session ended nothing, the
 * button flipped straight back to "End session", and the microphone stayed
 * open on the one screen in this app the student holds against their ear.
 *
 * The rule is not "call retireRecognition". It is: **once a screen has said a
 * microphone session is over, nothing the recogniser says afterwards may reach
 * that screen — in any order the browser delivers it.** Both halves of the fix
 * are needed for that, and neither is sufficient, so the rule is asserted over
 * orderings rather than over the lines that implement it.
 *
 * Which is what this file does. The five handlers — the End arm, `rec.onstart`,
 * `rec.onend`, `rec.onresult`, `rec.onerror` — are lifted out of the screen's
 * own source and *run*, against the real `retireRecognition` and the real
 * `classifyBargeIn`, over a corpus of 1,536 generated interleavings: the phase
 * the student was in, whether a final result was still in the recogniser, what
 * the browser reported on the way down, whether that browser has `abort()` at
 * all (Safari does not), whether it fires `end` synchronously from inside
 * `stop()` (Chrome does), and — the one that matters — where React's
 * ref-syncing effect lands among the events. A screen that stops telling the
 * two apart fails here in whichever way it stopped.
 *
 * Detaching is not the whole of it: the microphone is modelled as hardware the
 * recogniser holds, so a screen that silences its handlers without closing it
 * fails separately, and fails on the browser where `abort()` does not exist.
 *
 * The corpus proves itself: the same lifted handlers, driven the same way with
 * no tap, must restart the mic and must send the turn. If they don't, the
 * assertions above are passing on a dead harness.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { retireRecognition, type SpeechRecognitionLike } from "../lib/speech-recognition";
import { classifyBargeIn } from "../lib/barge-in";
import { micRefused } from "../lib/mic-refusal";
import { src, block, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = "app/voice-tutor/page.tsx";
const SRC = withoutComments(src(PAGE));

/* --------------------------------------------------------- lifting the code */

/** The `{…}` an arrow function opens after `marker`, braces balanced. */
function arrowBody(marker: string): string {
  const at = SRC.indexOf(marker);
  assert.ok(at > -1, `${PAGE}: ${marker} moved`);
  const arrow = SRC.indexOf("=>", at);
  assert.ok(arrow > -1, `${PAGE}: ${marker} is no longer an arrow function`);
  return block(SRC, SRC.indexOf("{", arrow));
}

/** The `if (active) { … }` arm of `toggleSession` — what End session runs. */
function endArmBody(): string {
  const fn = SRC.indexOf("const toggleSession = useCallback");
  assert.ok(fn > -1, `${PAGE}: toggleSession moved`);
  const arm = SRC.indexOf("if (active) {", fn);
  assert.ok(arm > -1, `${PAGE}: toggleSession no longer branches on the session being live`);
  return block(SRC, SRC.indexOf("{", arm));
}

const BODIES = {
  end: endArmBody(),
  onstart: arrowBody("rec.onstart ="),
  onend: arrowBody("rec.onend ="),
  onresult: arrowBody("rec.onresult ="),
  onerror: arrowBody("rec.onerror ="),
};

/** `new Function` over the lifted body, with the screen's own names injected. */
function compile(body: string, names: string[]): (...args: unknown[]) => void {
  return new Function(...names, body.slice(1, -1)) as (...args: unknown[]) => void;
}

/* ------------------------------------------------------------- the harness */

type Phase = "idle" | "listening" | "thinking" | "speaking";
type Ref<T> = { current: T };

/** An effect the screen raised, and which channel raised it. */
type Effect = { what: string; from: "tap" | "browser" };

type World = {
  activeRef: Ref<boolean>;
  /** Which session is live — bumped by the End arm. See tests/tutor-turn-belongs-to-the-session-that-asked.test.ts. */
  sessionRef: Ref<number>;
  phaseRef: Ref<Phase>;
  micLiveRef: Ref<boolean>;
  spokenTextRef: Ref<string>;
  bargeInBrokenRef: Ref<boolean>;
  recognitionRef: Ref<SpeechRecognitionLike | null>;
  /** React's own copy — what the button reads to decide what it says. */
  state: { active: boolean; phase: Phase };
  effects: Effect[];
  /** Recognisers this run asked the browser to start, in order. */
  started: SpeechRecognitionLike[];
  /** Turns handed to the model. Each one is a paid-for answer, spoken aloud. */
  sent: string[];
  /** Deliveries the browser still owes us, in the order it owes them. */
  pending: (() => void)[];
  /** Recognisers still holding the microphone. The hardware, not the screen. */
  openMics: Set<SpeechRecognitionLike>;
  channel: "tap" | "browser";
};

function resultEvent(text: string, isFinal: boolean, confidence: number) {
  const alt = { transcript: text, confidence };
  const one = { isFinal, length: 1, 0: alt };
  return { resultIndex: 0, results: { length: 1, 0: one } };
}

type RecOptions = {
  /** The recogniser was still holding an utterance when it was told to stop. */
  finalResult: string | null;
  /** Chrome fires `end` from inside `stop()`; others fire it in a later task. */
  syncEnd: boolean;
  /**
   * What the browser reports on the way down, if anything. `aborted` is what
   * Chrome raises for the `abort()` inside `retireRecognition` itself, and
   * `no-speech` is the one the screen's `onerror` restarts the microphone on —
   * which makes it the error a session that is over must never receive.
   */
  errorCode: string | null;
  /** Safari, where `abort()` does not exist. See lib/speech-recognition.ts. */
  safari: boolean;
  confidence: number;
};

/**
 * A recogniser that behaves the way the spec says a stopped one behaves.
 *
 * `stop()` finalises: it can deliver one last result and then `end`. `abort()`
 * is modelled as a no-op on the queue rather than as a discard, because the
 * only caller that reaches it is `retireRecognition`, which has already
 * detached the handlers by then — so letting the events fly is the assumption
 * that can *fail* the test rather than the one that lets it pass.
 */
function fakeRec(world: World, opts: RecOptions): SpeechRecognitionLike {
  let stopped = false;
  /**
   * A delivery is the browser talking, whenever it happens to run.
   *
   * The tagging is here rather than at the call site because a synchronous
   * `end` runs from *inside* the End arm: tagging by "which loop are we in"
   * would file Chrome's `onend` under the tap and hide the one ordering this
   * file exists to catch.
   */
  const deliver = (fire: () => void) => () => {
    const outer = world.channel;
    world.channel = "browser";
    try { fire(); } finally { world.channel = outer; }
  };
  const rec: SpeechRecognitionLike = {
    lang: "", continuous: false, interimResults: true, maxAlternatives: 1,
    onstart: null, onend: null, onresult: null, onerror: null,
    start() { world.started.push(rec); world.openMics.add(rec); },
    stop() {
      // Closing the microphone is `stop()`'s other half, and the half no
      // handler can stand in for: a recogniser that was only detached still
      // holds the hardware, and on a phone that is the recording indicator
      // the student can see.
      world.openMics.delete(rec);
      if (stopped) return;
      stopped = true;
      const deliveries: (() => void)[] = [];
      if (opts.finalResult !== null) {
        const ev = resultEvent(opts.finalResult, true, opts.confidence);
        deliveries.push(deliver(() => rec.onresult?.(ev)));
      }
      if (opts.errorCode !== null) {
        const ev = { error: opts.errorCode };
        deliveries.push(deliver(() => rec.onerror?.(ev)));
      }
      deliveries.push(deliver(() => rec.onend?.()));
      if (opts.syncEnd) for (const d of deliveries) d();
      else world.pending.push(...deliveries);
    },
    // Absent on Safari. A cleanup written on `abort` alone therefore leaves
    // the microphone open there, which is why `retireRecognition` calls both.
    ...(opts.safari ? {} : { abort() { world.openMics.delete(rec); } }),
  };
  return rec;
}

/** Every name the four lifted bodies read, bound to this world. */
function bind(world: World, rec: SpeechRecognitionLike) {
  const log = (what: string) => world.effects.push({ what, from: world.channel });
  const setActive = (v: boolean) => { world.state.active = v; log(`setActive(${v})`); };
  const setPhase = (p: Phase) => { world.state.phase = p; log(`setPhase(${p})`); };
  const setStatusText = (s: string) => log(`setStatusText(${s})`);
  const setTranscript = (s: string) => log(`setTranscript(${JSON.stringify(s)})`);
  // The microphone-blocked flag (w58) draws a sentence and an offer under the
  // orb, so a recogniser that set it after End would be reaching the screen
  // like any other: it is logged with the rest.
  const setMicBlocked = (v: boolean) => log(`setMicBlocked(${v})`);
  const stopSpeaking = () => log("stopSpeaking()");
  const stopReply = () => log("stopReply()");
  const sendToAI = (text: string) => { world.sent.push(text); log(`sendToAI(${JSON.stringify(text)})`); };
  const tRef = { current: (k: string) => k };
  // What `startListening()` amounts to for this rule: a fresh recogniser, asked
  // to start, whose `onstart` — the screen's own, lifted — then claims the
  // session. That claim is the harm, so it is run rather than asserted about.
  const startListeningRef = {
    current: () => {
      log("startListening()");
      const next = fakeRec(world, {
        finalResult: null, syncEnd: false, errorCode: null, safari: false, confidence: 0.9,
      });
      const wire = bind(world, next);
      next.onstart = () => wire.onstart();
      next.onend = () => wire.onend();
      world.recognitionRef.current = next;
      next.start();
      next.onstart?.();
    },
  };

  const end = compile(BODIES.end, [
    "activeRef", "sessionRef", "recognitionRef", "retireRecognition", "stopSpeaking",
    "micLiveRef", "spokenTextRef", "bargeInBrokenRef", "setActive", "setPhase",
    "setStatusText", "setTranscript", "tRef",
  ]);
  const onstart = compile(BODIES.onstart, [
    "micLiveRef", "activeRef", "setActive", "phaseRef", "setPhase", "setStatusText",
    "setTranscript", "tRef", "setMicBlocked",
  ]);
  const onend = compile(BODIES.onend, [
    "micLiveRef", "activeRef", "phaseRef", "startListeningRef", "bargeInBrokenRef",
  ]);
  const onresult = compile(BODIES.onresult, [
    "e", "phaseRef", "classifyBargeIn", "spokenTextRef", "stopReply", "setTranscript",
    "rec", "sendToAI",
  ]);
  const onerror = compile(BODIES.onerror, [
    "e", "micLiveRef", "activeRef", "startListeningRef", "phaseRef", "bargeInBrokenRef",
    "setStatusText", "setPhase", "tRef", "setMicBlocked", "micRefused",
  ]);

  return {
    end: () => end(
      world.activeRef, world.sessionRef, world.recognitionRef, retireRecognition,
      stopSpeaking, world.micLiveRef, world.spokenTextRef, world.bargeInBrokenRef,
      setActive, setPhase, setStatusText, setTranscript, tRef,
    ),
    onstart: () => onstart(
      world.micLiveRef, world.activeRef, setActive, world.phaseRef, setPhase,
      setStatusText, setTranscript, tRef, setMicBlocked,
    ),
    onend: () => onend(
      world.micLiveRef, world.activeRef, world.phaseRef, startListeningRef,
      world.bargeInBrokenRef,
    ),
    onresult: (ev: unknown) => onresult(
      ev, world.phaseRef, classifyBargeIn, world.spokenTextRef, stopReply,
      setTranscript, rec, sendToAI,
    ),
    onerror: (ev: unknown) => onerror(
      ev, world.micLiveRef, world.activeRef, startListeningRef, world.phaseRef,
      world.bargeInBrokenRef, setStatusText, setPhase, tRef, setMicBlocked, micRefused,
    ),
  };
}

/* -------------------------------------------------------------- the corpus */

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

const PHASES: Phase[] = ["idle", "listening", "thinking", "speaking"];

const HEARD = [
  "wait go back to the second one",
  "can you explain that again",
  "what about the exception",
  "okay next",
];
const SPOKEN = [
  "The nucleophile attacks from the opposite face, which inverts the centre.",
  "A tertiary halide favours the first-order path because the cation is stabilised.",
];

/** Nothing, the error `abort()` itself raises, and the one that restarts. */
const ERRORS: (string | null)[] = [null, "aborted", "no-speech"];

type Case = {
  label: string;
  phase: Phase;
  finalResult: string | null;
  syncEnd: boolean;
  errorCode: string | null;
  safari: boolean;
  micLive: boolean;
  bargeInBroken: boolean;
  spoken: string;
  confidence: number;
  /** Where React's ref-syncing effect lands among the browser's deliveries. */
  flushAt: number;
};

function corpus(): Case[] {
  const rand = rng(20260819);
  const out: Case[] = [];
  for (const phase of PHASES) {
    for (const withFinal of [false, true]) {
      for (const syncEnd of [false, true]) {
        for (const errorCode of ERRORS) {
          for (const safari of [false, true]) {
            for (const micLive of [false, true]) {
              for (const bargeInBroken of [false, true]) {
                for (let flushAt = 0; flushAt <= 3; flushAt++) {
                  const heard = HEARD[Math.floor(rand() * HEARD.length)];
                  out.push({
                    label: `${phase}${withFinal ? " +final" : ""}${syncEnd ? " sync-end" : ""}` +
                      `${errorCode ? ` ${errorCode}` : ""}${safari ? " safari" : ""}` +
                      `${micLive ? " mic-live" : ""}${bargeInBroken ? " barge-broken" : ""}` +
                      ` flush@${flushAt}`,
                    phase,
                    finalResult: withFinal ? heard : null,
                    syncEnd,
                    errorCode,
                    safari,
                    micLive,
                    bargeInBroken,
                    spoken: SPOKEN[Math.floor(rand() * SPOKEN.length)],
                    confidence: 0.6 + rand() * 0.4,
                    flushAt,
                  });
                }
              }
            }
          }
        }
      }
    }
  }
  return out;
}

const CASES = corpus();

/** A live session in `c.phase`, with a recogniser the screen is holding. */
function liveSession(c: Case): { world: World; rec: SpeechRecognitionLike; wire: ReturnType<typeof bind> } {
  const world: World = {
    activeRef: { current: true },
    sessionRef: { current: 0 },
    phaseRef: { current: c.phase },
    micLiveRef: { current: c.micLive },
    spokenTextRef: { current: c.phase === "speaking" ? c.spoken : "" },
    bargeInBrokenRef: { current: c.bargeInBroken },
    recognitionRef: { current: null },
    state: { active: true, phase: c.phase },
    effects: [],
    started: [],
    sent: [],
    pending: [],
    openMics: new Set(),
    channel: "tap",
  };
  const rec = fakeRec(world, {
    finalResult: c.finalResult, syncEnd: c.syncEnd, errorCode: c.errorCode,
    safari: c.safari, confidence: c.confidence,
  });
  const wire = bind(world, rec);
  rec.onstart = () => wire.onstart();
  rec.onend = () => wire.onend();
  rec.onresult = (ev) => wire.onresult(ev);
  rec.onerror = (ev) => wire.onerror(ev);
  // A live session is a microphone the browser has already opened.
  world.openMics.add(rec);
  world.recognitionRef.current = rec;
  return { world, rec, wire };
}

/** React catching the refs up with the state the tap already wrote. */
function flush(world: World) {
  world.activeRef.current = world.state.active;
  world.phaseRef.current = world.state.phase;
}

/**
 * Run one case: the student taps End, then the browser delivers what it owes,
 * with React's effect landing at `flushAt` among those deliveries.
 */
function runEnded(c: Case) {
  const { world, rec } = liveSession(c);
  runTap(world, rec);
  // Everything the recogniser still owes, plus the effect, interleaved. Each
  // delivery tags its own effects, so the loop's channel only covers what the
  // harness itself does.
  const steps = world.pending.splice(0);
  steps.splice(Math.min(c.flushAt, steps.length), 0, () => flush(world));
  world.channel = "browser";
  for (const step of steps) step();
  drain(world);
  return { world, rec };
}

/** Deliveries a restart queued, to a fixed point. */
function drain(world: World) {
  for (let i = 0; i < 8 && world.pending.length; i++) {
    for (const step of world.pending.splice(0)) step();
  }
}

/**
 * The student's tap on End session.
 *
 * The channel is "tap" for the duration, so the End arm's own `setActive` and
 * `setPhase` are not counted as the recogniser reaching the screen. A
 * synchronous `end` fired from inside `stop()` retags itself to "browser" for
 * as long as it runs — see `deliver` — so Chrome's ordering is still visible
 * here as the browser talking after the session ended.
 */
function runTap(world: World, rec: SpeechRecognitionLike) {
  world.channel = "tap";
  bind(world, rec).end();
}

/** Effects raised by the recogniser after the student ended the session. */
function fromBrowser(world: World): Effect[] {
  return world.effects.filter((e) => e.from === "browser");
}

/* --------------------------------------------------------------- the rule */

test("the corpus covers the orderings the browser can actually produce", () => {
  assert.equal(CASES.length, 1536, `the corpus is ${CASES.length} cases`);
  for (const p of PHASES) {
    assert.ok(CASES.some((c) => c.phase === p), `no case in phase ${p}`);
  }
  for (const e of ERRORS) {
    assert.ok(CASES.some((c) => c.errorCode === e), `no case reports ${e ?? "no error"}`);
  }
  assert.ok(CASES.filter((c) => c.finalResult !== null).length >= 64, "too few unfinished utterances");
  assert.ok(CASES.filter((c) => c.syncEnd).length >= 64, "no case fires end from inside stop()");
  // Safari has no `abort()`, so it is the browser where a cleanup written on
  // `abort` alone leaves the microphone open — the case that tells "detached"
  // and "closed" apart.
  assert.ok(CASES.filter((c) => c.safari).length >= 64, "no case is a browser without abort()");
  assert.ok(
    CASES.filter((c) => c.errorCode === "no-speech").length >= 64,
    "no case reports the one error the screen restarts the microphone on",
  );
  // The race itself: the effect landing after everything the browser delivered
  // is the ordering in which a stale `activeRef` is read, and it is the whole
  // reason this rule is about orderings.
  assert.ok(
    CASES.filter((c) => c.finalResult !== null && !c.syncEnd && c.flushAt >= 2).length >= 16,
    "no case lets the browser finish before React catches the refs up",
  );
  assert.ok(CASES.filter((c) => c.flushAt === 0).length >= 32, "no case has the effect land first");
});

test("the handlers lifted out of the screen are the screen's, and they run", () => {
  for (const [name, body] of Object.entries(BODIES)) {
    assert.ok(body.length > 40, `${name}: lifted ${body.length} chars — the walk found nothing`);
    assert.ok(body.length < 3000, `${name}: lifted ${body.length} chars — the walk overran`);
    assert.equal(blockEnd(body, 0), body.length, `${name}: not a balanced block`);
    // A type annotation surviving the lift would compile to something that
    // always throws, and a body that always throws proves nothing.
    assert.doesNotMatch(body, /:\s*(?:string|number|boolean|Phase|SpeechRecognition\w*)\b/, `${name}`);
  }
  // The landmarks the rule is about, so a rewrite that removes them fails here
  // rather than quietly emptying the run below.
  assert.match(BODIES.onend, /activeRef\.current/, "onend no longer reads the session flag");
  assert.match(BODIES.onresult, /sendToAI\(/, "onresult no longer sends the turn");
  assert.match(BODIES.onstart, /setActive\(/, "onstart no longer claims the session");
  assert.match(BODIES.onerror, /startListeningRef\.current\(\)/, "onerror no longer reopens the mic");
});

test("a running session's recogniser does reach the screen — the harness is live", () => {
  // The control. Without the tap, in the phase the mic is normally open in, an
  // `end` restarts it and a final result is sent to the model. If this stops
  // being true, every assertion below is passing on a dead harness.
  let restarted = 0;
  let sent = 0;
  let erroredAndRestarted = 0;
  for (const c of CASES.filter((x) => x.phase === "listening")) {
    const { world, rec } = liveSession(c);
    world.channel = "browser";
    rec.stop();
    for (const step of world.pending.splice(0)) step();
    if (world.started.length > 0) restarted++;
    sent += world.sent.length;
    if (c.errorCode === "no-speech" && world.started.length > 0) erroredAndRestarted++;
    assert.ok(fromBrowser(world).length > 0, `${c.label}: a live recogniser reached nothing`);
  }
  assert.ok(restarted >= 32, `only ${restarted} live sessions reopened the microphone`);
  assert.ok(sent >= 16, `only ${sent} live sessions sent the turn they heard`);
  // The error channel specifically: without this, a lifted `onerror` that never
  // runs would let "no error reaches the screen after End" pass for free.
  assert.ok(erroredAndRestarted >= 16, `only ${erroredAndRestarted} live sessions restarted on no-speech`);
});

test("nothing the recogniser says after End session reaches the screen", () => {
  for (const c of CASES) {
    const { world } = runEnded(c);
    assert.deepEqual(
      fromBrowser(world).map((e) => e.what), [],
      `${c.label}: the recogniser went on driving the screen after the session ended`,
    );
  }
});

test("End session never reopens the microphone", () => {
  for (const c of CASES) {
    const { world } = runEnded(c);
    assert.deepEqual(
      world.started, [],
      `${c.label}: ${world.started.length} microphone(s) opened after the student ended the session`,
    );
  }
});

test("End session never sends a turn the student did not stay for", () => {
  for (const c of CASES) {
    const { world } = runEnded(c);
    assert.deepEqual(
      world.sent, [],
      `${c.label}: a question was sent — and an answer paid for and spoken — after the session ended`,
    );
  }
});

test("the session stays ended, in the ref and in what the button reads", () => {
  for (const c of CASES) {
    const { world } = runEnded(c);
    assert.equal(world.state.active, false, `${c.label}: the End button went back to saying End session`);
    assert.equal(world.activeRef.current, false, `${c.label}: the callbacks still think a session is live`);
    assert.equal(world.state.phase, "idle", `${c.label}: the orb is still in ${world.state.phase}`);
    assert.equal(world.micLiveRef.current, false, `${c.label}: the screen still believes a mic is open`);
  }
});

test("the ending is true when the tap returns, not when React catches up", () => {
  // The other half of the fix, on its own. `setActive(false)` schedules a
  // render; `activeRef` is what the recogniser's own callbacks read, and
  // nothing copies state into it until an effect runs in a later task. So a
  // screen that only calls `setActive(false)` has, for the whole of that gap,
  // said one thing to the student and the opposite to its callbacks — and the
  // gap is not bounded by anything the screen controls. The rule is that the
  // ref agrees the moment the arm returns, and this is the only ordering in
  // which that is observable.
  for (const c of CASES) {
    const { world, rec } = liveSession(c);
    runTap(world, rec);
    assert.equal(
      world.activeRef.current, false,
      `${c.label}: after End session the callbacks were still told a session was live`,
    );
    assert.equal(
      world.state.active, false,
      `${c.label}: after End session the button still said End session`,
    );
    // And with the effect never arriving at all, which is the limit of that
    // gap: everything the recogniser still owed must still reach nothing.
    world.channel = "browser";
    for (const step of world.pending.splice(0)) step();
    drain(world);
    assert.deepEqual(
      fromBrowser(world).map((e) => e.what), [],
      `${c.label}: the recogniser drove the screen in the gap before React caught up`,
    );
    assert.deepEqual(
      world.started, [],
      `${c.label}: a microphone reopened in the gap before React caught up`,
    );
    assert.deepEqual(world.sent, [], `${c.label}: a turn was sent in the gap before React caught up`);
  }
});

test("the recogniser is detached, not merely asked to stop", () => {
  for (const c of CASES) {
    const { rec } = runEnded(c);
    for (const handler of ["onstart", "onend", "onresult", "onerror"] as const) {
      assert.equal(
        rec[handler], null,
        `${c.label}: ${handler} is still pointed at the screen after End session`,
      );
    }
  }
});

test("the microphone is closed too, on a browser with abort() and on one without", () => {
  // Detaching and closing are two separate obligations and neither implies the
  // other. A recogniser that was only detached reaches nothing, and every
  // assertion above it passes — while the phone goes on showing the recording
  // indicator for a session the student ended. Half the corpus is a browser
  // with no `abort()`, so an ending written on `abort` alone fails here.
  for (const c of CASES) {
    const { world } = runEnded(c);
    assert.equal(
      world.openMics.size, 0,
      `${c.label}: ${world.openMics.size} microphone(s) still open after End session`,
    );
  }
});
