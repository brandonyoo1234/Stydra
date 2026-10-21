/**
 * The whiteboard in the tutor's reply, client half (w67, SPEC67 sections 4, 6-8).
 *
 * - lib/board-speech.ts reads a board aloud a step at a time: in order, each
 *   step stretched to its sentence, the board's buttons never leaving two
 *   voices running, the first sentence that cannot be said handing the reply
 *   back to the old whole-reply path, and a watchdog for a voice that never ends.
 * - components/TutorBoard.tsx reads the reply's `board` as untrusted: a full
 *   board is laid out, a locked one is its first step plus a link to /upgrade,
 *   anything else draws nothing and throws nothing.
 * - The three screens ask for a board, load the renderer only when a reply has
 *   one, and never send it back up the wire or save it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { speakBoard, stepDurationMs, watchdogMs, type BoardSpeechDeps, type SpeakOutcome, type StepSpeakOptions } from "../lib/board-speech";
import { replyBoard } from "../lib/reply-board";
import { recentHistory, type TutorMessage } from "../lib/tutor-history";
import TutorBoard, { readBoard } from "../components/TutorBoard";
import { loadDictionary, translate } from "../lib/i18n";
import { block, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, "fixtures", "tutor-board", `${name}.json`), "utf8")) as Record<string, unknown>;

/* ── the sequencer ─────────────────────────────────────────────────── */

type Call = { text: string; opts: StepSpeakOptions };

function harness(outcomes: SpeakOutcome[] = []) {
  const calls: Call[] = [];
  const drives: { step: number; durationMs?: number; fraction?: number; playing: boolean; run: number }[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let nextTimer = 1;
  let stops = 0;
  let done = 0;
  const fallbacks: SpeakOutcome[] = [];
  let superseded = 0;
  const deps: BoardSpeechDeps = {
    speak: (text, opts) => {
      calls.push({ text, opts });
      return Promise.resolve(outcomes.shift() ?? "ok");
    },
    stopSpeaking: () => { stops++; },
    onDrive: (d, run) => { drives.push({ ...d, run }); },
    onDone: () => { done++; },
    onFallback: (o) => { fallbacks.push(o); },
    onSuperseded: () => { superseded++; },
    setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (h) => { timers.delete(h as number); },
  };
  return {
    deps, calls, drives, timers,
    get stops() { return stops; },
    get done() { return done; },
    fallbacks,
    get superseded() { return superseded; },
    /** Let the last speak's promise settle. */
    flush: () => new Promise<void>((r) => setImmediate(r)),
    /** Fire every pending timer (the watchdog). */
    fireTimers() { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } },
  };
}

const STEPS = [{ say: "First, take five." }, { say: "Then divide by three." }, { say: "So x is five." }];

test("the steps are said in order, each driven for its sentence, and done only after the last one ends", async () => {
  const h = harness();
  speakBoard(STEPS, h.deps);
  await h.flush();
  assert.deepEqual(h.calls.map((c) => c.text), ["First, take five."]);
  assert.equal(h.drives.at(-1)?.step, 1);
  assert.equal(h.drives.at(-1)?.durationMs, "First, take five.".length * 65);
  assert.equal(stepDurationMs("abcd"), 260);

  h.calls[0].opts.onProgress(0.5);
  assert.equal(h.drives.at(-1)?.fraction, 0.5);
  h.calls[0].opts.onEnd();
  await h.flush();
  assert.deepEqual(h.calls.map((c) => c.text), ["First, take five.", "Then divide by three."]);
  assert.equal(h.done, 0);
  h.calls[1].opts.onEnd();
  await h.flush();
  assert.equal(h.done, 0, "done before the last step was said");
  h.calls[2].opts.onEnd();
  assert.equal(h.done, 1);
  assert.equal(h.calls.length, 3);
  assert.equal(h.drives.at(-1)?.playing, false);
});

test("pause stops the voice and holds the step; play says that step again from its start", async () => {
  const h = harness();
  const seq = speakBoard(STEPS, h.deps);
  await h.flush();
  h.calls[0].opts.onEnd();
  await h.flush();
  seq.control("pause");
  assert.equal(h.stops, 1);
  assert.equal(seq.step, 2);
  assert.equal(seq.playing, false);
  // The paused sentence's late end moves nothing on.
  h.calls[1].opts.onEnd();
  h.fireTimers();
  await h.flush();
  assert.equal(h.calls.length, 2);
  assert.equal(seq.step, 2);
  const runBefore = h.drives.at(-1)!.run;
  seq.control("play");
  await h.flush();
  assert.equal(h.calls.at(-1)?.text, "Then divide by three.");
  assert.ok(h.drives.at(-1)!.run > runBefore, "a step said again is drawn again from its start");
});

test("next, previous and replay stop the voice, jump, and say that one step", async () => {
  const h = harness();
  const seq = speakBoard(STEPS, h.deps);
  await h.flush();
  seq.control("next");
  assert.equal(seq.step, 2);
  assert.equal(h.calls.at(-1)?.text, "Then divide by three.");
  seq.control("next");
  seq.control("next");
  assert.equal(seq.step, 3, "next past the end stays on the last step");
  seq.control("previous");
  assert.equal(h.calls.at(-1)?.text, "Then divide by three.");
  seq.control("replay");
  assert.equal(seq.step, 1);
  assert.equal(h.calls.at(-1)?.text, "First, take five.");
  assert.equal(h.stops, 5, "every press stops the sentence before it, so two never overlap");
  // Only the newest sentence's end counts.
  h.calls[0].opts.onEnd();
  h.calls[1].opts.onEnd();
  await h.flush();
  assert.equal(seq.step, 1);
});

test("a first sentence that cannot be said falls back to the old path and says nothing more", async () => {
  for (const outcome of ["unsupported", "no-voice", "empty"] as const) {
    const h = harness([outcome]);
    const seq = speakBoard(STEPS, h.deps);
    await h.flush();
    assert.deepEqual(h.fallbacks, [outcome]);
    h.fireTimers();
    seq.control("next");
    await h.flush();
    assert.equal(h.calls.length, 1, `${outcome}: spoke again after falling back`);
    assert.equal(h.done, 0);
  }
});

test("a newer reply taking the speaker stops the board", async () => {
  const h = harness(["superseded"]);
  const seq = speakBoard(STEPS, h.deps);
  await h.flush();
  assert.equal(h.superseded, 1);
  assert.equal(h.fallbacks.length, 0);
  h.fireTimers();
  seq.control("play");
  assert.equal(h.calls.length, 1);
});

test("a voice that never ends is treated as ended after the watchdog", async () => {
  const h = harness();
  speakBoard(STEPS, h.deps);
  await h.flush();
  const [timer] = [...h.timers.values()];
  assert.equal(timer.ms, "First, take five.".length * 65 * 2.5 + 3000);
  assert.equal(watchdogMs("ab"), 130 * 2.5 + 3000);
  h.fireTimers();
  await h.flush();
  assert.equal(h.calls.at(-1)?.text, "Then divide by three.");
});

test("abort stops for good", async () => {
  const h = harness();
  const seq = speakBoard(STEPS, h.deps);
  await h.flush();
  seq.abort();
  assert.equal(h.stops, 1);
  h.calls[0].opts.onEnd();
  h.fireTimers();
  seq.control("next");
  await h.flush();
  assert.equal(h.calls.length, 1);
  assert.equal(h.done, 0);
});

/* ── reading the reply ─────────────────────────────────────────────── */

test("a full board is laid out step for step, its degraded step drawn as text", () => {
  const full = fixture("chat-full");
  const laid = readBoard(full.board);
  assert.ok(laid);
  assert.equal(laid.steps.length, 4);
  assert.equal(laid.steps[3].plain, true, "the server's degraded mark was lost on the way");
  assert.equal(laid.steps[0].plain, false);
  const kept = replyBoard(full);
  assert.ok(kept.boardId);
  assert.equal(kept.boardLocked, undefined);
});

test("a locked board is its first step and a count of the rest", () => {
  const locked = fixture("chat-locked");
  const laid = readBoard(locked.board);
  assert.equal(laid?.steps.length, 1);
  const kept = replyBoard(locked);
  assert.equal(kept.boardLocked, true);
  assert.equal(kept.boardMore, 3);
});

test("a corrupt board or none draws nothing and throws nothing", () => {
  assert.equal(readBoard(fixture("chat-corrupt").board), null);
  assert.deepEqual(replyBoard(fixture("chat-corrupt")), {});
  assert.deepEqual(replyBoard(fixture("chat-none")), {});
  for (const raw of [undefined, null, 3, "x", [], { v: 2, steps: [] }, { steps: [null] }]) {
    assert.doesNotThrow(() => readBoard(raw));
    assert.equal(readBoard(raw), null);
  }
});

test("the board never goes back up the wire in the history", () => {
  const full = fixture("chat-full");
  const messages: (TutorMessage & Record<string, unknown>)[] = [
    { role: "user", content: "solve 3x + 5 = 20" },
    { role: "assistant", content: String(full.reply), ...replyBoard(full) },
  ];
  const sent = JSON.stringify(recentHistory(messages));
  assert.ok(!/board/i.test(sent), `the history carries the board: ${sent.slice(0, 200)}`);
});

/* ── the three screens ─────────────────────────────────────────────── */

const SCREENS = ["app/ai-tutor-chrome.tsx", "app/voice-tutor/page.tsx", "app/solve/page.tsx"];

for (const rel of SCREENS) {
  test(`${rel} asks for a board, loads the renderer lazily and keeps the board off the wire`, () => {
    const code = withoutComments(src(rel));
    assert.match(code, /\bboard:\s*true\b/, "the request does not ask for a board");
    assert.match(code, /const TutorBoard = dynamic\(\(\) => import\("@\/components\/TutorBoard"\), \{ ssr: false \}\)/);
    assert.ok(!/import\s+TutorBoard\b|import\s*\{[^}]*\}\s*from\s*["']@\/components\/TutorBoard["']/.test(code),
      "a static import puts the renderer in the screen's first chunk");
    assert.ok(!/\bhistory\b[^;\n]*\bboard\b(?!:\s*true)/.test(code), "the board rides along with the history");
    assert.match(code, /<TutorBoard\b/);
  });
}

test("/solve never saves the board with the solution", () => {
  const code = withoutComments(src("app/solve/page.tsx"));
  const save = code.slice(code.indexOf("saveSolve("), code.indexOf(")", code.indexOf("saveSolve(")) + 200);
  assert.ok(!/\bboard\b/.test(save), "the board is persisted with the solution");
});

/* ── the voice tutor's microphone under a board ─────────────────────── */

/**
 * The voice tutor's `speak` runs its `onStart` for every step of a board, and
 * `startListening` retires the live recogniser to build a new one. Run once per
 * step, it threw away what the student was saying over the step before. Here
 * the handler itself is run, lifted out of the page, against stand-in refs.
 */
function voiceOnStart() {
  const code = withoutComments(src("app/voice-tutor/page.tsx"));
  const speakAt = code.indexOf("const speak = useCallback(");
  assert.ok(speakAt >= 0, "the voice tutor's speak was not found");
  const at = code.indexOf("onStart: () => {", speakAt);
  assert.ok(at >= 0, "speak has no onStart");
  const open = code.indexOf("{", at);
  const body = block(code, open).slice(1, -1);
  const names = ["setPhase", "speechRecognitionSupported", "setStatusText", "tRef", "lectureModeRef",
    "bargeInBrokenRef", "micLiveRef", "activeRef", "startListeningRef", "step"];
  return { run: new Function(...names, body), names };
}

test("the voice tutor brings the mic up once for a board, not once per step", () => {
  const { run } = voiceOnStart();
  const world = () => {
    const w = {
      starts: 0,
      micLiveRef: { current: false },
      bargeInBrokenRef: { current: false },
      activeRef: { current: true },
    };
    return {
      w,
      call: (step: { onStart: () => void } | undefined) => run(
        () => {}, () => true, () => {}, { current: (k: string) => k }, { current: false },
        w.bargeInBrokenRef, w.micLiveRef, w.activeRef,
        { current: () => { w.starts++; w.micLiveRef.current = true; } }, step,
      ),
    };
  };
  const step = { onStart: () => {} };

  const board = world();
  for (let i = 0; i < 4; i++) board.call(step);
  assert.equal(board.w.starts, 1, "the mic was rebuilt at a later step, dropping what the student was saying");

  const refused = world();
  refused.w.bargeInBrokenRef.current = true;
  refused.call(step);
  assert.equal(refused.w.starts, 0, "a mic that refused during this board was asked again at the next step");

  const whole = world();
  whole.w.micLiveRef.current = true;
  whole.w.bargeInBrokenRef.current = true;
  whole.call(undefined);
  assert.equal(whole.w.starts, 1, "a whole reply no longer brings the mic up with its voice");
  assert.equal(whole.w.bargeInBrokenRef.current, false);
});

test("the voice tutor clears a refused mic once per board, before its first step", () => {
  const code = withoutComments(src("app/voice-tutor/page.tsx"));
  const at = code.indexOf("const speakSteps = useCallback(");
  assert.ok(at >= 0);
  const head = code.slice(at, code.indexOf("startBoard(", at));
  assert.match(head, /bargeInBrokenRef\.current = false;/, "a board inherits the last reply's refused mic");
});

/* ── the lock ──────────────────────────────────────────────────────── */

const render = (props: Parameters<typeof TutorBoard>[0]) => renderToStaticMarkup(createElement(TutorBoard, props));

test("a locked board offers Pro with no price; an unlocked one does not", () => {
  const locked = fixture("chat-locked");
  const kept = replyBoard(locked);
  const html = render({ raw: kept.board, locked: true, more: kept.boardMore, newest: true, speech: null });
  assert.match(html, /href="\/upgrade"/);
  // Outside a LanguageProvider `t` answers with the key itself.
  assert.match(html, /whiteboard\.moreSteps/);
  assert.match(html, /whiteboard\.unlockPro/);
  assert.match(html, /min-height:44px/);
  assert.ok(!/[$€£]\s?\d/.test(html), "a price on the unlock row");
  assert.ok(html.includes("<svg"), "the first step is not drawn");

  const open = render({ raw: fixture("chat-full").board, newest: true, speech: null });
  assert.ok(!open.includes("/upgrade"));
  assert.ok(!open.includes("whiteboard.unlockPro") && !open.includes("whiteboard.moreSteps"));
  assert.equal(render({ raw: fixture("chat-corrupt").board, locked: true, more: 2, newest: true, speech: null }), "");
});

test("the unlock row says how many steps are behind Pro, with no price", async () => {
  await loadDictionary("en");
  assert.equal(translate("en", "whiteboard.moreSteps", { count: 3 }), "3 more steps on the whiteboard");
  assert.equal(translate("en", "whiteboard.unlockPro"), "Unlock the full whiteboard with Pro");
});

/**
 * SPEC67 section 6: a locked board is never driven, and the reply it came with
 * is spoken whole, exactly as a reply without a board is.
 */
for (const rel of ["app/ai-tutor-chrome.tsx", "app/voice-tutor/page.tsx"]) {
  test(`${rel} speaks a locked board's reply whole and never steps it`, () => {
    const code = withoutComments(src(rel));
    const calls = [...code.matchAll(/(?<!const )\bspeakSteps\(/g)].map((m) => m.index);
    assert.equal(calls.length, 1, "expected one place the reply is read by steps");
    const at = calls[0];
    const ifAt = code.lastIndexOf("if (", at);
    const cond = code.slice(ifAt + 3, closeParen(code, ifAt + 3));
    assert.ok(closeParen(code, ifAt + 3) <= at, "speakSteps is not under an if");
    assert.match(cond, /!\s*\w+\.boardLocked\b/, `a locked board is read by steps: if ${cond}`);
    assert.match(code.slice(at, at + 200), /\bspeak\(reply\)/, "the reply is not spoken whole when there are no steps");
  });
}

test("a locked board is drawn still even when a speech drive is handed to it", () => {
  const raw = replyBoard(fixture("chat-locked")).board;
  const speech = { drive: { step: 1, playing: true, fraction: 0.5, durationMs: 1000 }, run: 1, control: () => {} };
  const still = render({ raw, locked: true, more: 3, newest: true, speech: null });
  assert.equal(render({ raw, locked: true, more: 3, newest: true, speech }), still, "a locked board was driven by the voice");
  // The comparison can tell a driven board from a still one.
  const full = fixture("chat-full").board;
  assert.notEqual(render({ raw: full, newest: true, speech }), render({ raw: full, newest: true, speech: null }));
});
