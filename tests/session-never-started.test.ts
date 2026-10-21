/**
 * "End session", on a session that never started.
 *
 * There is one button under the orb on /voice-tutor and it is a claim about
 * state: "Start talking" when there is no session, "End session" when there is.
 * It is drawn from one state flag, so raising that flag says the session exists.
 *
 * The first fix made the function that asks for a recogniser return false when
 * the browser has no SpeechRecognition API. It still returned true immediately
 * after `rec.start()`, though, and the tap used that answer to raise the flag.
 * `start()` only opens the permission prompt. A student who pressed Deny then
 * saw the microphone-error sentence under an "End session" button, with the
 * orb offering to reopen a microphone that had never opened. The async error
 * had answered, but the screen had already claimed success.
 *
 * The rule is not "handle not-allowed": a promise made before an async result
 * settles is a claim made without knowledge. The start event is the first event
 * that knows a microphone opened, so it owns the transition. The tap may ask;
 * an error may explain; neither may turn the session on. A synchronous throw is
 * still an immediate refusal and has to answer false to its caller.
 *
 * The names remain derived below: the button is found by the sentence the
 * student reads, its state by the ternary choosing that sentence, the opener by
 * `freshRecognition`, and the tap by the button's own handler. The event is
 * found as the recogniser's start callback. A rename cannot move the claim away
 * from the event that has knowledge.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, block, skipString, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const SCREEN = "app/voice-tutor/page.tsx";
const code = withoutComments(src(SCREEN));

/** The body of a same-file `const NAME = …` whose value is a function. */
function bodyOf(name: string): string {
  const decl = new RegExp(`\\b(?:const|let)\\s+${name}\\s*=\\s*`).exec(code);
  assert.ok(decl, `${name} isn't declared in this file`);
  const open = code.indexOf("{", decl.index + decl[0].length);
  assert.ok(open > -1, `${name} has no body`);
  return block(code, open);
}

/**
 * The state the session button is drawn from, and the call that raises it.
 *
 * Found through the sentence rather than the identifier: "end session" is what
 * the student is promised, so it is the claim this file is about.
 */
function claim(): { flag: string; raise: string; button: string } {
  const shown = [...code.matchAll(/\bt\("([\w.]*endSession)"\)/g)];
  assert.equal(shown.length, 1, "the offer to end a session is made in more than one place, or in none");
  const key = shown[0][1].replace(/\./g, "\\.");
  // Since w68 End is a button of its own, drawn only while there is a session:
  // `{flag && (<button …>{t("…endSession")}</button>)}`, the gate and the
  // offer on the same button.
  const chosen = new RegExp(`\\{\\s*([A-Za-z_$][\\w$]*)\\s*&&\\s*\\(\\s*<button\\b(?:(?!</button>)[^])*?\\bt\\("${key}"\\)`).exec(code);
  assert.ok(chosen, "the offer to end a session is made without asking whether there is one to end");
  const flag = chosen[1];
  const setter = new RegExp(`\\[\\s*${flag}\\s*,\\s*([A-Za-z_$][\\w$]*)\\s*\\]\\s*=\\s*useState`).exec(code);
  assert.ok(setter, `${flag} isn't state, so nothing here can find where the claim is raised`);

  const start = code.lastIndexOf("<button", shown[0].index);
  assert.ok(start > -1, "the session label isn't on a button any more");
  return { flag, raise: `${setter[1]}(true)`, button: tag(code, start) };
}

/**
 * The function that opens a microphone: the one that builds the recogniser.
 *
 * `freshRecognition` is the only way to get one — see lib/speech-recognition.ts
 * — so whatever calls it is the thing a session's existence depends on.
 */
function opener(): string {
  const at = code.indexOf("freshRecognition(");
  assert.ok(at > -1, "this screen no longer builds a recogniser");
  const decl = [...code.slice(0, at).matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*useCallback\s*\(/g)].pop();
  assert.ok(decl, "the microphone is opened from somewhere this file can't find");
  return decl[1];
}

/**
 * The ref the recogniser's own callbacks read to know a session is still on.
 *
 * Found by the line that mirrors the state into it, so it is derived from the
 * flag rather than named. `onend` and `onerror` fire outside React's rendering
 * and read this, not the state, so an event that raises one without the other
 * leaves the two disagreeing for as long as the commit takes.
 */
function mirror(flag: string): string {
  const held = new RegExp(`([A-Za-z_$][\\w$]*)\\.current\\s*=\\s*${flag}\\s*;`).exec(code);
  assert.ok(held, `nothing mirrors ${flag} into a ref, so the recogniser's callbacks can't read it`);
  return held[1];
}

/** A recogniser event callback installed inside the microphone opener. */
function eventBody(body: string, event: "onstart" | "onerror"): string {
  const assigned = new RegExp(`\\.${event}\\s*=\\s*\\([^)]*\\)\\s*=>\\s*\\{`).exec(body);
  assert.ok(assigned, `the recogniser has no ${event} callback`);
  const open = body.indexOf("{", assigned.index);
  return block(body, open);
}

/**
 * What a function itself returns, skipping the callbacks it installs.
 *
 * A plain block — `if (…) { … }` — is the function's own; an arrow body is
 * not, and the bare `return` in a recogniser's `onend` says nothing about
 * whether a microphone opened. Counting those as answers would read a function
 * that reports nothing as a function that reports everywhere.
 */
function ownReturns(body: string): string[] {
  const out: string[] = [];
  const stack: boolean[] = [];
  let fnDepth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(body, i); continue; }
    if (c === "{") {
      const before = body.slice(0, i).trimEnd();
      const isFn = before.endsWith("=>") || /\bfunction\s*(?:[A-Za-z_$][\w$]*)?\s*\([^()]*\)$/.test(before);
      stack.push(isFn);
      if (isFn) fnDepth++;
      continue;
    }
    if (c === "}") { if (stack.pop()) fnDepth--; continue; }
    if (fnDepth > 0 || /[\w$.]/.test(body[i - 1] ?? " ")) continue;
    const m = /^return\b([^;]*);/.exec(body.slice(i));
    if (m) { out.push(m[1].trim()); i += m[0].length - 1; }
  }
  return out;
}

test("asking for microphone permission does not claim that a session opened", () => {
  const { raise, button } = claim();
  const mic = opener();
  const handler = /onClick=\{([\w$]+)\}/.exec(button);
  assert.ok(handler, "the session button has no handler");
  const body = bodyOf(handler[1]);

  const asked = [...body.matchAll(new RegExp(`\\b${mic}\\s*\\(`, "g"))];
  assert.equal(asked.length, 1, `${handler[1]} asks for a microphone ${asked.length} times`);
  assert.doesNotMatch(body, new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    `${handler[1]} turns the session on from the permission request, before its async answer`);
});

test("the recogniser's start event owns the session claim", () => {
  const { flag, raise } = claim();
  const body = bodyOf(opener());
  const started = eventBody(body, "onstart");

  assert.match(started, new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    "a microphone opened and the screen still does not know the session started");
  // Both halves, from the one event that knows. The screen reads the state and
  // the recogniser's own callbacks read the ref, so raising only the state
  // leaves `onend` — which can fire before the render commits — looking at a
  // session it believes was never started, and letting the microphone lapse.
  assert.match(
    started,
    new RegExp(`${mirror(flag)}\\.current\\s*=\\s*true\\s*;[\\s\\S]{0,400}?${raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
    "the live microphone and the visible session are not raised by the same event",
  );

  // One other transition starts Lecture Mode after its pack arrives; it does
  // not ask for a microphone and is a spoken session without one. Inside the
  // opener, however, only `onstart` may make this claim. An insertion into the
  // permission request, error callback or catch is the original defect again.
  const inOpener = [...body.matchAll(new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))];
  assert.equal(inOpener.length, 1, `the microphone opener raises the session in ${inOpener.length} places`);
  assert.equal([...started.matchAll(new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].length, 1);
});

test("permission rejection explains the failure without inventing a session", () => {
  const { raise } = claim();
  const failed = eventBody(bodyOf(opener()), "onerror");
  assert.doesNotMatch(failed, new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    "the error that says the microphone failed also claims it opened");
  assert.match(failed, /set[A-Z][\w$]*\(tRef\.current\("voiceTutor\.micError"\)\)/,
    "permission refusal no longer tells the student the microphone failed");
  assert.match(failed, /set[A-Z][\w$]*\("idle"\)/,
    "permission refusal leaves the orb claiming it is listening");
});

test("the microphone answers on every path it can give up on", () => {
  const mic = opener();
  const body = bodyOf(mic);
  const answers = ownReturns(body);
  assert.ok(
    answers.length >= 2,
    `${mic} has ${answers.length} exits of its own, so it cannot be reporting both outcomes`,
  );
  for (const a of answers) {
    assert.match(a, /^(true|false)$/, `${mic} leaves by an exit answering \`${a || "nothing"}\`, which a caller cannot read`);
  }
  assert.ok(answers.includes("false"), `${mic} never reports a microphone it could not open`);
  assert.equal(answers.at(-1), "true", `${mic} runs to the end and still reports no microphone`);

  // The path the defect was found on, tied to the sentence it puts on screen:
  // the branch that tells the student this browser cannot listen is a branch
  // that has to report it too, not one that falls quietly out of the function.
  const cannot = /\(\s*"([\w.]+)"\s*\)[^;]*;\s*return\s+([a-z]+)\s*;/.exec(body);
  assert.ok(cannot, `${mic} no longer says why there is no microphone`);
  assert.equal(cannot[2], "false", "the browser that cannot transcribe is reported to the student and not to the caller");

  // And that sentence reaches the student in their own language. It goes
  // through a ref, so the literal `t("…")` scan in tests/i18n.test.ts cannot
  // see it, and a key that resolves nowhere is rendered as itself.
  for (const [name, dict] of Object.entries(LOCALES)) {
    const value: unknown = cannot[1].split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], dict);
    assert.equal(typeof value, "string", `${name}: ${cannot[1]} does not resolve`);
    assert.notEqual((value as string).trim(), "", `${name}: ${cannot[1]} is empty`);
  }

  // `start()` can throw before an event exists to report the refusal. That
  // branch is still before knowledge, so it reports the mic failure and tells
  // the caller not to proceed; swallowing it turns the button into a quiet no-op.
  const attempt = body.indexOf("rec.start()");
  assert.ok(attempt > -1, `${mic} no longer asks the recogniser to start`);
  const caught = body.indexOf("catch", attempt);
  assert.ok(caught > attempt, "a synchronous microphone refusal is not caught");
  const refused = block(body, body.indexOf("{", caught));
  assert.match(refused, /tRef\.current\("voiceTutor\.micError"\)/,
    "a synchronous refusal gives the student no reason");
  assert.match(refused, /return\s+false\s*;/,
    "a synchronous refusal is reported as an accepted microphone request");
});

test("the session begins false and has only two knowledgeable ways up", () => {
  const { flag, raise } = claim();
  const initial = new RegExp(`\\[\\s*${flag}\\s*,[^\\]]+\\]\\s*=\\s*useState\\(false\\)`).exec(code);
  assert.ok(initial, "the screen arrives claiming a session before anything opened");

  // The start callback above, and Lecture Mode after its pack has loaded. A
  // third raise is not harmless duplication: anywhere in the microphone opener
  // it is necessarily before start or after error, because the callback already
  // owns the one event that knows.
  const raises = [...code.matchAll(new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))];
  assert.equal(raises.length, 2, `the screen has ${raises.length} ways to claim a session instead of the two that know`);
});

test("both idle controls read the same fact about whether a session exists", () => {
  const { flag } = claim();
  const tableAt = code.indexOf("const inPhase:");
  assert.ok(tableAt > -1, "the orb no longer has an exhaustive phase table");
  const table = block(code, code.indexOf("{", tableAt));
  assert.match(table, new RegExp(`idle\\s*:\\s*${flag}\\s*\\?`),
    "the button says there is no session while the idle orb offers to reopen one");
});
