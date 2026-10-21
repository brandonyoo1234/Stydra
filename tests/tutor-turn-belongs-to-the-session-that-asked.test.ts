/**
 * "End session", and the tutor answers anyway.
 *
 * The companion file to tests/session-ends-when-it-says-it-did.test.ts. That
 * one is about the microphone: what the recogniser says after the tap must not
 * reach the screen. This one is about the other channel into the same screen,
 * the one End session could not reach at all — the turn that is already with
 * the model.
 *
 * A voice turn is asked for in one moment and answered a long time later: a
 * pack read, an auth round trip, then a generation on mobile data. That whole
 * wait is what the orb's "Thinking…" covers, and it is exactly when a student
 * gives up and presses End session. `toggleSession` retires the recogniser and
 * calls `stopSpeaking()` — but `stopSpeaking` can only stop what is already
 * being said, and this reply has not arrived yet. When it does:
 *
 *     setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
 *     speak(reply);
 *
 * so the tutor starts talking, out loud, to a student who ended the session and
 * put the phone down. `speak` sets the phase to "speaking", and nothing resumes
 * a session that is over, so the orb then stays there — pulsing, mid-reply —
 * under a button that reads "Start talking". Two claims on one screen that
 * cannot both be true. The catch arm is worse: its failure sentence is *spoken*
 * too, so a turn that fell over says "something went wrong" into an empty room.
 *
 * And `activeRef` cannot decide this on its own. End then Start is one tap
 * each; it leaves the flag true with the abandoned turn still in flight, so the
 * answer to a question from the previous session arrives in the middle of the
 * new one and is read out over the top of it.
 *
 * The rule: **a turn belongs to the session that asked for it. Once that
 * session is over, the turn may not be spoken, may not be put on the
 * transcript, may not move the orb — and if it has not been sent yet, it is not
 * sent at all, because nobody is waiting for the answer this account would be
 * billed for.**
 *
 * So this file lifts `sendToAI` and the End arm out of the screen's own source
 * and *runs* them, against the real `readApi`, `apiTextOr`, `apiErrorMessage`,
 * `userMessage`, `recentHistory`, `turnQuery`, `cardsFor`, `mayAnswerGenerally`
 * and `retireRecognition`, over a corpus of 336 runs. Every await in `sendToAI`
 * is a gate the harness holds open, so End session can be pressed between any
 * two of them: while the pack is being read, while the auth header is being
 * minted, while the model is generating, while the response body is being
 * parsed. The corpus proves itself — the runs where nothing is pressed must
 * speak the reply and put it on the transcript.
 *
 * No model is called and no browser is opened. /voice-tutor bills real money
 * per turn; the point of lifting the code is that this costs nothing to run.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";

import { retireRecognition } from "../lib/speech-recognition";
import { readApi, apiTextOr, apiErrorMessage } from "../lib/api-response";
import { recentHistory } from "../lib/tutor-history";
import { turnQuery, cardsFor, TUTOR_CARDS_PER_PACK } from "../lib/card-context";
import { mayAnswerGenerally } from "../lib/tutor-subject";
import { userMessage, UserFacingError } from "../lib/user-error";
import { spendOne } from "../lib/usage-month";
import { PLAN_CHAT_QUOTA } from "../lib/plan";
import { replyBoard } from "../lib/reply-board";
import { AI_REQUEST_DEADLINE_MS } from "../lib/fetch-deadline";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = "app/voice-tutor/page.tsx";
const SRC = withoutComments(src(PAGE));

/* --------------------------------------------------------- lifting the code */

/** The `{…}` of the arrow function declared at `marker`. */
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

/**
 * The three TypeScript-only spellings inside `sendToAI`, taken out so the body
 * can be compiled and run as JavaScript.
 *
 * Counted, not just replaced. A silent no-op here is how a lift stops lifting
 * the thing it was written for: the `new Function` below would still throw, but
 * only until someone deleted the last annotation, and then this file would be
 * running a body it no longer resembles. The guard test below checks that
 * nothing that looks like an annotation survived either.
 */
function asJavaScript(body: string): string {
  const strip = (text: string, pattern: RegExp, to: string, atLeast: number): string => {
    const found = text.match(pattern)?.length ?? 0;
    assert.ok(found >= atLeast, `${PAGE}: expected ${atLeast}× ${pattern}, found ${found}`);
    return text.replace(pattern, to);
  };
  let out = strip(body, /: Flashcard\[\] =/g, " =", 1);
  out = strip(out, /readApi<[^>]+>/g, "readApi", 1);
  out = strip(out, / as const/g, "", 2);
  return out;
}

const ARROW = "const sendToAI = useCallback";
const SEND_BODY = asJavaScript(arrowBody(ARROW));
const END_BODY = endArmBody();

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

type Compiled = (...args: unknown[]) => void;
type CompiledAsync = (...args: unknown[]) => Promise<void>;

const compile = (body: string, names: string[]): Compiled =>
  new Function(...names, body.slice(1, -1)) as Compiled;
const compileAsync = (body: string, names: string[]): CompiledAsync =>
  new AsyncFunction(...names, body.slice(1, -1)) as CompiledAsync;

/* ------------------------------------------------------------- the harness */

type Phase = "idle" | "listening" | "thinking" | "speaking";
type Ref<T> = { current: T };
type Msg = { role: string; content: string; hidden?: true; truncated?: true; failed?: true };

/** What the model was asked, and whether the session that asked was still live. */
type Turn = { text: string; afterEnd: boolean };

type World = {
  activeRef: Ref<boolean>;
  sessionRef: Ref<number>;
  phaseRef: Ref<Phase>;
  state: { active: boolean; phase: Phase; statusText: string; transcript: string };
  messages: Msg[];
  /** Sentences read out loud, and whether the session was over when they were. */
  spoken: Turn[];
  /** `/api/chat` calls. Each one is a generation this account pays for. */
  sent: Turn[];
  /** Transcript rows added by the tutor, and whether the student was still there. */
  appended: Turn[];
  /** Awaits `sendToAI` is sitting on, in the order it reached them. */
  gates: (() => void)[];
  /** True once End session has been pressed in this run. */
  ended: boolean;
};

function makeWorld(): World {
  return {
    activeRef: { current: true },
    sessionRef: { current: 0 },
    phaseRef: { current: "listening" },
    state: { active: true, phase: "listening", statusText: "voiceTutor.listening", transcript: "" },
    messages: [],
    spoken: [],
    sent: [],
    appended: [],
    gates: [],
    ended: false,
  };
}

/** A promise the harness decides when to settle, and with what. */
function gated<T>(w: World, value: () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    w.gates.push(() => {
      try {
        resolve(value());
      } catch (err) {
        reject(err);
      }
    });
  });
}

const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
};

/* -------------------------------------------------------------- the corpus */

/** What the route did with the turn. */
type Outcome = "reply" | "blank" | "apiError" | "throw";

type Case = {
  /** Whether a pack was chosen — one more await, and cards on the request. */
  chosen: boolean;
  outcome: Outcome;
  /** How many awaits resolve before End session is pressed; null = never. */
  endAt: number | null;
  /** The student ended the session and immediately started another one. */
  restart: boolean;
  /** A lecture's opening turn, which the student did not say. */
  hidden: boolean;
  /** The model ran out of room mid-answer. */
  truncated: boolean;
  userText: string;
  packTitle: string;
};

const WORDS = ["mitochondria", "the Krebs cycle", "ionic bonds", "the second derivative", "Ohm's law"];

/**
 * How many awaits this run reaches, which is how many places End session has to
 * be able to land in it.
 *
 * A chosen pack is read before the turn is built; a request that never comes
 * back has no body to parse. Generating `endAt` from this rather than from a
 * fixed 0..3 is what keeps every non-null case a case where the tap really
 * lands — a corpus with unreachable rows in it is a corpus that reports a
 * bigger number than it tests.
 */
function awaits(chosen: boolean, outcome: Outcome): number {
  // Pack read (only when one is chosen), auth headers, the month's allowance,
  // the model call, and the body parse (which a thrown request never reaches).
  // The allowance read is the newest of them: the tutor became metered on
  // 2026-09-07, and a screen that counts the month before it sends is a screen
  // with one more place for End session to land.
  return (chosen ? 1 : 0) + 1 + 1 + 1 + (outcome === "throw" ? 0 : 1);
}

function corpus(): Case[] {
  const rand = seeded(20260820);
  const out: Case[] = [];
  for (const chosen of [true, false]) {
    for (const outcome of ["reply", "blank", "apiError", "throw"] as Outcome[]) {
      const points: (number | null)[] = [null];
      for (let i = 0; i < awaits(chosen, outcome); i += 1) points.push(i);
      for (const endAt of points) {
        for (const restart of [true, false]) {
          for (const hidden of [true, false]) {
            for (const truncated of [true, false]) {
              const word = WORDS[Math.floor(rand() * WORDS.length)];
              out.push({
                chosen, outcome, endAt, restart, hidden, truncated,
                userText: `explain ${word}`,
                packTitle: `Pack ${Math.floor(rand() * 90) + 10}`,
              });
            }
          }
        }
      }
    }
  }
  return out;
}

const CASES = corpus();

/* ---------------------------------------------------------------- the runs */

const flush = () => new Promise<void>((resolve) => { setImmediate(resolve); });

function bind(w: World, c: Case) {
  const t = (key: string) => key;
  const tRef = { current: t };
  const setPhase = (p: Phase) => { w.state.phase = p; w.phaseRef.current = p; };
  const setStatusText = (s: string) => { w.state.statusText = s; };
  const setTranscript = (s: string) => { w.state.transcript = s; };
  const setActive = (a: boolean) => { w.state.active = a; };
  const setMessages = (next: (prev: Msg[]) => Msg[]) => {
    const before = w.messages;
    w.messages = next(before);
    for (const m of w.messages.slice(before.length)) {
      if (m.role === "assistant") w.appended.push({ text: m.content, afterEnd: w.ended });
    }
  };

  const body = c.outcome === "apiError"
    ? { error: "Too many requests", code: "rate_burst" }
    : { reply: c.outcome === "blank" ? "" : `Here is ${c.userText}.`, truncated: c.truncated };
  const response = {
    ok: c.outcome !== "apiError",
    status: c.outcome === "apiError" ? 429 : 200,
    json: () => gated(w, () => body),
  };

  // `activeRef` is in scope here and deliberately unused by the body: it is the
  // flag the near-miss version of this fix would have consulted, and the run
  // that ends a session and starts another leaves it true with the old turn
  // still in flight. In scope, so that a body which reaches for it is judged on
  // what it then does rather than dying on a ReferenceError.
  const send = compileAsync(SEND_BODY, [
    "userText", "hidden", "sessionRef", "activeRef", "setPhase", "setStatusText", "tRef",
    "recentHistory", "messagesRef", "turnQuery", "subjectRef", "setMessages",
    "mayAnswerGenerally", "UserFacingError", "packCards", "getAuthHeaders",
    "userIdRef", "supabase", "readAllowance", "PLAN_CHAT_QUOTA", "setUsage", "spendOne",
    "fetchWithDeadline", "leaveSignal", "cardsFor", "TUTOR_CARDS_PER_PACK",
    "AI_REQUEST_DEADLINE_MS", "lectureModeRef", "localeRef", "readApi",
    "apiTextOr", "apiErrorMessage", "speak", "userMessage", "console",
    "replyBoard", "speakSteps",
  ]);
  const end = compile(END_BODY, [
    "activeRef", "sessionRef", "recognitionRef", "retireRecognition", "stopSpeaking",
    "micLiveRef", "spokenTextRef", "bargeInBrokenRef", "setActive", "setPhase",
    "setStatusText", "setTranscript", "tRef",
  ]);

  return {
    sendToAI: () => send(
      c.userText,
      c.hidden ? true : undefined,
      w.sessionRef,
      w.activeRef,
      setPhase,
      setStatusText,
      tRef,
      recentHistory,
      { get current() { return w.messages; } },
      turnQuery,
      { current: c.chosen ? { state: "chosen", pack: { id: 7, title: c.packTitle } } : { state: "general" } },
      setMessages,
      mayAnswerGenerally,
      UserFacingError,
      () => gated(w, () => ({ content: [{ question: c.userText, answer: "42" }], error: null })),
      () => gated(w, () => ({ Authorization: "Bearer test" })),
      // Signed in, because that is the only account this screen exists for and
      // because the branch worth driving is the one with the extra await in it.
      { current: "user-1" },
      // The client the read is made as. Never touched: `readAllowance` below is
      // the stub, and it is what decides when the read comes back.
      null,
      () => gated(w, () => ({ allowance: { used: 2, quota: PLAN_CHAT_QUOTA.free }, error: null })),
      PLAN_CHAT_QUOTA,
      // The meter's own state. What it holds is tests/quota-visible.test.ts's
      // subject; here it is bound so that a body which moves it is judged on
      // where it moves it rather than dying on a ReferenceError.
      () => {},
      spendOne,
      () => {
        w.sent.push({ text: c.userText, afterEnd: w.ended });
        return gated(w, () => {
          if (c.outcome === "throw") throw new Error("network");
          return response;
        });
      },
      () => new AbortController().signal,
      cardsFor,
      TUTOR_CARDS_PER_PACK,
      AI_REQUEST_DEADLINE_MS,
      { current: c.hidden },
      { current: "en" },
      readApi,
      apiTextOr,
      apiErrorMessage,
      (text: string) => {
        w.spoken.push({ text, afterEnd: w.ended });
        // What the real `speak` does first, and the half that strands the orb.
        setPhase("speaking");
      },
      userMessage,
      { error: () => {}, warn: () => {}, log: () => {} },
      // w67: the reply's whiteboard. These replies carry none, so the real
      // reader returns nothing and the stepped speech is never reached.
      replyBoard,
      () => { throw new Error("a reply without a board was read a step at a time"); },
    ),
    end: () => {
      w.ended = true;
      end(
        w.activeRef, w.sessionRef, { current: null }, retireRecognition, () => {},
        { current: false }, { current: "" }, { current: false }, setActive, setPhase,
        setStatusText, setTranscript, tRef,
      );
    },
    /** A second session, started by tapping the button again. */
    start: () => {
      w.activeRef.current = true;
      setActive(true);
      setPhase("listening");
      setStatusText("voiceTutor.listening");
    },
  };
}

async function run(c: Case): Promise<World> {
  const w = makeWorld();
  const wire = bind(w, c);
  let settled = false;
  const done = wire.sendToAI().then(() => { settled = true; }, () => { settled = true; });

  for (let step = 0; step < 10 && !settled; step += 1) {
    await flush();
    if (settled) break;
    const gate = w.gates.shift();
    if (c.endAt === step) {
      wire.end();
      if (c.restart) wire.start();
    }
    if (!gate) break;
    gate();
  }
  await done;
  await flush();
  return w;
}

async function runAll(): Promise<{ c: Case; w: World }[]> {
  const out: { c: Case; w: World }[] = [];
  for (const c of CASES) out.push({ c, w: await run(c) });
  return out;
}

/**
 * Every run in the corpus, driven once.
 *
 * In a `before` rather than at the top level because this file is compiled to
 * CommonJS, where top-level await does not exist — and because each assertion
 * below is a different reading of the same 336 runs, which are worth driving
 * once.
 */
let RUNS: { c: Case; w: World }[] = [];
before(async () => { RUNS = await runAll(); });

/* ------------------------------------------------------------------ guards */

test("the corpus is the one this file was written against", () => {
  assert.equal(CASES.length, 336);
  assert.equal(new Set(CASES.map((c) => JSON.stringify(c))).size, 336);
  // Every case with an `endAt` is a case where the tap really landed, and the
  // 64 without one are the control. Pinned, because a change that quietly stops
  // the tap arriving would otherwise pass every assertion below by never
  // testing anything.
  assert.equal(RUNS.filter((r) => r.w.ended).length, 272);
  assert.equal(RUNS.filter((r) => !r.w.ended).length, 64);
  for (const { c, w } of RUNS) assert.equal(w.ended, c.endAt !== null, JSON.stringify(c));
});

test("sendToAI and the End arm were really lifted, not approximated", () => {
  assert.ok(SEND_BODY.length > 1200, "sendToAI body is too short to be the real one");
  assert.ok(END_BODY.length > 300, "the End arm body is too short to be the real one");
  for (const landmark of ["/api/chat", "speak(reply)", "voiceTutor.thinking", "catch (err)"]) {
    assert.ok(SEND_BODY.includes(landmark), `sendToAI no longer contains ${landmark}`);
  }
  for (const landmark of ["retireRecognition", "setActive(false)"]) {
    assert.ok(END_BODY.includes(landmark), `the End arm no longer contains ${landmark}`);
  }
  // Nothing that looks like a type annotation survived `asJavaScript` — the
  // compile below would throw, but only for as long as one is left.
  assert.ok(!/ as const|: Flashcard|readApi</.test(SEND_BODY), "a type annotation survived the lift");
  assert.ok(!/\bawait\b/.test(END_BODY), "the End arm is not supposed to wait for anything");
});

/* ------------------------------------------------------------ the rule */

test("a turn is never spoken into a session the student ended", () => {
  for (const { c, w } of RUNS) {
    const late = w.spoken.filter((s) => s.afterEnd);
    assert.deepEqual(late, [], `spoken after End session: ${JSON.stringify(c)}`);
  }
});

test("a tutor turn never reaches the transcript of a session the student left", () => {
  for (const { c, w } of RUNS) {
    const late = w.appended.filter((a) => a.afterEnd);
    assert.deepEqual(late, [], `appended after End session: ${JSON.stringify(c)}`);
  }
});

test("no generation is paid for after the student has ended the session", () => {
  for (const { c, w } of RUNS) {
    const late = w.sent.filter((s) => s.afterEnd);
    assert.deepEqual(late, [], `billed after End session: ${JSON.stringify(c)}`);
  }
});

test("the orb is not dragged back to speaking by a turn nobody is waiting for", () => {
  for (const { c, w } of RUNS) {
    if (!w.ended) continue;
    // Ended and left ended: the idle screen the End arm drew. Ended and started
    // again: the new session's own phase, untouched by the old session's reply.
    const expected = c.restart ? "listening" : "idle";
    assert.equal(w.state.phase, expected, `phase after End session: ${JSON.stringify(c)}`);
    assert.equal(w.phaseRef.current, expected, `phaseRef after End session: ${JSON.stringify(c)}`);
  }
});

test("the status line still says what the tap said, not what the dead turn found", () => {
  for (const { c, w } of RUNS) {
    if (!w.ended) continue;
    const expected = c.restart ? "voiceTutor.listening" : "voiceTutor.tapToStart";
    assert.equal(w.state.statusText, expected, `status after End session: ${JSON.stringify(c)}`);
  }
});

test("the student's own turn stays on the transcript, ended or not", () => {
  for (const { c, w } of RUNS) {
    const mine = w.messages.filter((m) => m.role === "user");
    assert.equal(mine.length, 1, `the question the student asked: ${JSON.stringify(c)}`);
    assert.equal(mine[0].content, c.userText);
    assert.equal(mine[0].hidden, c.hidden ? true : undefined);
  }
});

test("ending and starting again does not hand the new session the old one's answer", () => {
  const restarted = RUNS.filter((r) => r.w.ended && r.c.restart);
  assert.ok(restarted.length > 0, "no run ended and restarted — the dimension is dead");
  for (const { c, w } of restarted) {
    // The flag `activeRef` alone would consult is back to true, and it is not
    // what decides this: the session counter moved, and the stale turn's own
    // copy of it did not.
    assert.equal(w.activeRef.current, true);
    assert.equal(w.sessionRef.current, 1);
    assert.deepEqual(w.spoken, [], `spoken into the next session: ${JSON.stringify(c)}`);
    assert.deepEqual(w.appended, [], `appended into the next session: ${JSON.stringify(c)}`);
  }
});

/* ------------------------------------------------- the harness is not dead */

test("with nothing pressed, the same runs answer the student out loud", () => {
  const kept = RUNS.filter((r) => !r.w.ended);
  assert.equal(kept.length, 64);
  for (const { c, w } of kept) {
    assert.equal(w.spoken.length, 1, `nothing was spoken: ${JSON.stringify(c)}`);
    assert.equal(w.sent.length, 1, `nothing was sent: ${JSON.stringify(c)}`);
    if (c.outcome === "throw") {
      // The catch arm, which speaks the failure and says nothing on the
      // transcript. There is no reply to append.
      assert.equal(w.appended.length, 0);
      continue;
    }
    assert.equal(w.appended.length, 1, `the reply never landed: ${JSON.stringify(c)}`);
    assert.equal(w.state.phase, "speaking");
  }
});

test("with nothing pressed, a real reply is the one that is read out", () => {
  for (const { c, w } of RUNS) {
    if (w.ended || c.outcome !== "reply") continue;
    assert.equal(w.spoken[0].text, `Here is ${c.userText}.`);
    assert.equal(w.messages.at(-1)?.content, `Here is ${c.userText}.`);
    assert.equal(w.messages.at(-1)?.truncated, c.truncated ? true : undefined);
  }
});
