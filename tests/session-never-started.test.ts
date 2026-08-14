/**
 * "End session", on a session that never started.
 *
 * There is one button under the orb on /voice-tutor and it is a claim about
 * state: "Start talking" when there is no session, "End session" when there is.
 * It is drawn off `active`, and `active` was raised by the tap itself —
 * `setActive(true)` and then `startListening()`, in that order, with nothing
 * in between that could disagree.
 *
 * Nothing could, because `startListening` had no way to say so. On a browser
 * with no speech recognition — Firefox, and the in-app browser that a link from
 * a chat app opens in — `freshRecognition` returns null, and the whole of what
 * happened next was a status line reading that voice input isn't supported.
 * Behind that line the button now said "End session", and the orb offered to
 * open the microphone again, and neither was true: no recogniser had been
 * built, no microphone had been asked for, and the tutor had not been sent a
 * word. The student was looking at a screen making two contradictory claims,
 * and the only honest one was the sentence the other two talked over. Ending
 * the session was also the only thing that worked, so the way out of a feature
 * that had never started was a button admitting nothing about why.
 *
 * The rule is the general one and not "check for Firefox": a control is a
 * claim, and the state a claim is drawn from may only be raised by something
 * that knows. Asking for a microphone is not the same event as having one. So
 * the function that opens it answers — on every path it can give up on, not
 * only the one that was noticed — and the caller that turns the session on
 * reads that answer first.
 *
 * Which is why nothing below is spelled `active`, `startListening` or
 * `toggleSession`. The button is found by the sentence a student reads on it,
 * the state by the ternary choosing that sentence, the opener by its being the
 * thing that builds a recogniser, and the handler by the button's own
 * `onClick`. A rename cannot take this file out of the way, and a second place
 * that raises the same flag beside the same unread call is caught by being
 * written at all rather than by being listed here.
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
function claim(): { raise: string; button: string } {
  const shown = [...code.matchAll(/\bt\("([\w.]*endSession)"\)/g)];
  assert.equal(shown.length, 1, "the offer to end a session is made in more than one place, or in none");
  const key = shown[0][1].replace(/\./g, "\\.");
  const chosen = new RegExp(`([A-Za-z_$][\\w$]*)\\s*\\?\\s*t\\("${key}"\\)`).exec(code);
  assert.ok(chosen, "the offer to end a session is made without asking whether there is one to end");
  const flag = chosen[1];
  const setter = new RegExp(`\\[\\s*${flag}\\s*,\\s*([A-Za-z_$][\\w$]*)\\s*\\]\\s*=\\s*useState`).exec(code);
  assert.ok(setter, `${flag} isn't state, so nothing here can find where the claim is raised`);

  const start = code.lastIndexOf("<button", shown[0].index);
  assert.ok(start > -1, "the session label isn't on a button any more");
  return { raise: `${setter[1]}(true)`, button: tag(code, start) };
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

/** The body of the innermost function containing `at`. */
function enclosing(at: number): string {
  const open: number[] = [];
  for (let i = 0; i < at; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "{") { open.push(i); continue; }
    if (c === "}") open.pop();
  }
  for (const brace of open.reverse()) {
    if (code.slice(0, brace).trimEnd().endsWith("=>")) return block(code, brace);
  }
  assert.fail("the session is claimed outside any function");
}

test("the session is claimed by a microphone opening, not by the tap that asked for one", () => {
  const { raise, button } = claim();
  const mic = opener();
  const handler = /onClick=\{([\w$]+)\}/.exec(button);
  assert.ok(handler, "the session button has no handler");
  const body = bodyOf(handler[1]);

  const raised = body.indexOf(raise);
  assert.ok(raised > -1, `${handler[1]} never starts a session`);
  const asked = [...body.matchAll(new RegExp(`\\b${mic}\\s*\\(`, "g"))];
  assert.equal(asked.length, 1, `${handler[1]} asks for a microphone ${asked.length} times`);
  assert.ok(
    asked[0].index < raised,
    `${handler[1]} claims a session and asks for a microphone afterwards, so the claim is made without knowing`,
  );
  assert.match(
    body.slice(0, asked[0].index),
    /if\s*\(\s*!\s*$/,
    `${handler[1]} calls ${mic} without reading what it answers`,
  );
  assert.match(
    body.slice(asked[0].index, raised),
    /^[\w$]+\(\)\)\s*(?:\{\s*)?return[^;]*;/,
    `${handler[1]} doesn't stop for a microphone that never opened — "End session" is drawn over a session that isn't there`,
  );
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
});

test("nowhere on this screen turns the session on beside a microphone it only asked for", () => {
  // The general form. The flag is raised in two places today — the tap, and a
  // lecture whose cards have arrived — and the lecture is honest because
  // nothing about it is conditional on a microphone. A third place that raises
  // it next to an unread call is this defect again, wherever it is written.
  const { raise } = claim();
  const mic = opener();
  const raises = [...code.matchAll(new RegExp(raise.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))];
  assert.ok(raises.length > 0, "nothing starts a session on this screen");
  for (const found of raises) {
    const scope = enclosing(found.index);
    for (const asked of scope.matchAll(new RegExp(`\\b${mic}\\s*\\(`, "g"))) {
      assert.match(
        scope.slice(0, asked.index),
        /if\s*\(\s*!\s*$/,
        `a session is claimed beside a ${mic}() nobody read — asking for a microphone is not the same event as having one`,
      );
    }
  }
});
