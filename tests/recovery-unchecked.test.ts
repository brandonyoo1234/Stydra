/**
 * What /reset-password says about a link it never managed to read.
 *
 * The page has two things to find out and four screens to choose between. One
 * of the two — is there a session? — comes back from `getSession()`, and that
 * call can also reject: a dropped connection on the walk from the inbox to the
 * app, or a browser in a privacy mode that refuses to be asked what it has
 * stored. The page used to answer a rejection the same way it answers "no
 * session", and print "that link has expired or has already been used" about a
 * link nothing had opened.
 *
 * That sentence is not a description of the failure, it is a verdict on the
 * student's link, and it comes with instructions: ask for a new one. So they
 * spend a single-use link that was probably still good, and the next one — read
 * by the same browser that would not answer the first time — is condemned
 * identically, and so is the one after that. Nothing on the screen ever names
 * the thing that is actually wrong.
 *
 * The rule these tests hold to is one line: a check that did not happen is not
 * a result. Whatever the screen shows when nobody found out has to be something
 * it cannot show when somebody did — so the tests below compare the two sets
 * rather than naming the sentence, and a fifth phase added tomorrow is measured
 * by the same rule without anybody rewriting them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { recoveryPhase, type RecoveryPhase } from "../lib/recovery-link";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = "app/reset-password/page.tsx";

/** Both things the page can find out, crossed with each other. */
const LINKS = [true, false];
const ANSWERS = [true, false];

// ── A non-answer is not an answer ──────────────────────────────────────────

test("a check that never finished shows something no finished check can show", () => {
  // The whole defect in one comparison. `null` means the lookup rejected and
  // nobody ever found out; `true`/`false` mean somebody did. If a phase can be
  // reached both ways, the student cannot tell which happened — and the page
  // is stating a fact it does not have.
  const answered = new Set<RecoveryPhase>();
  const unanswered = new Set<RecoveryPhase>();
  for (const link of LINKS) {
    unanswered.add(recoveryPhase(null, link));
    for (const session of ANSWERS) answered.add(recoveryPhase(session, link));
  }

  assert.ok(unanswered.size > 0, "a failed lookup has no screen of its own");
  for (const phase of unanswered) {
    assert.ok(
      !answered.has(phase),
      `a lookup that threw shows "${phase}", which is also what a real answer shows`,
    );
  }
});

test("the worst of those collapses is named on its own", () => {
  // Two of the four are specific harms rather than general confusion, and a
  // failure message that says which one it is beats one that says "the sets
  // overlap". `expired` blames a link nothing read; `ready` opens the
  // password form on no evidence at all, which is the bypass
  // lib/recovery-link.ts exists to close, reached through the error path.
  for (const link of LINKS) {
    const phase = recoveryPhase(null, link);
    assert.notEqual(phase, "expired", "a lookup that threw is reported as the student's link expiring");
    assert.notEqual(phase, "ready", "a lookup that threw opens the new-password form");
    assert.notEqual(phase, "signedIn", "a lookup that threw claims to know who is signed in");
  }
});

test("an answer is still reported as the answer it is", () => {
  // The other half. A page that answered "we couldn't check" to everything
  // would pass the test above and be just as useless — worse, because "no
  // session" really is the common arrival here: recovery links are single-use
  // and mail scanners open them first.
  assert.equal(recoveryPhase(false, true), "expired", "a link that really is dead isn't said to be");
  assert.equal(recoveryPhase(false, false), "expired", "a link that really is dead isn't said to be");
  assert.equal(recoveryPhase(true, true), "ready", "a session from a recovery link doesn't open the form");
  assert.equal(recoveryPhase(true, false), "signedIn", "a signed-in visitor gets the form anyway");
});

test("the decision is the same one for a given pair however often it is asked", () => {
  // The retry below runs the lookup again, so the phase has to be a function of
  // what came back and nothing else — no counter, no first-time-only branch.
  for (const link of LINKS) {
    for (const session of [...ANSWERS, null]) {
      assert.equal(recoveryPhase(session, link), recoveryPhase(session, link));
    }
  }
});

// ── The page hands it the non-answer ───────────────────────────────────────

/** The `.catch(…)` hung off the session lookup, parens balanced. */
function failurePath(): string {
  const code = withoutComments(src(PAGE));
  const lookup = code.indexOf("getSession()");
  assert.notEqual(lookup, -1, "the session lookup moved");
  const at = code.indexOf(".catch(", lookup);
  assert.notEqual(at, -1, "the session lookup has no failure path at all");
  return code.slice(at, closeParen(code, code.indexOf("(", at)));
}

test("the failure path tells the decision that nothing was found out", () => {
  const handler = failurePath();
  assert.match(
    handler,
    /recoveryPhase\(\s*null\s*,/,
    "a lookup that threw is passed off as a session it looked for and did not find",
  );
  assert.doesNotMatch(
    handler,
    /recoveryPhase\(\s*(?:true|false|!)/,
    "the failure path invents an answer to hand the decision",
  );
});

test("the failure path never writes a screen's name itself", () => {
  // It has no business choosing. Every phase the page can land on has to come
  // back from the one function that knows the rule, so a sentence can never be
  // put on this screen by a hand-written literal in an error handler again.
  const handler = failurePath();
  for (const phase of ["expired", "ready", "signedIn"]) {
    assert.doesNotMatch(
      handler,
      new RegExp(`"${phase}"`),
      `the error handler still names "${phase}" itself`,
    );
  }
});

test("the failure path shows the screen the rule picked, not some other one", () => {
  // Asking the rule and then ignoring the answer is the same page as never
  // asking: the student is left on "Checking your link…" for good, which is a
  // screen making a claim — that the check is still running — about a check
  // that has already failed. So the phase this path sets has to be the one
  // that came back, read as a relation rather than by naming the variable.
  const handler = failurePath();
  const at = handler.indexOf("setPhase(");
  assert.notEqual(at, -1, "the failure path never puts anything on the screen");
  const call = handler.slice(at, closeParen(handler, handler.indexOf("(", at)));

  const bound = handler.match(/(?:const|let|var)\s+(\w+)\s*=\s*recoveryPhase\(/);
  const named = bound && new RegExp(`\\b${bound[1]}\\b`).test(call);
  assert.ok(
    named || /recoveryPhase\(/.test(call),
    "the failure path works out which screen to show and then shows a different one",
  );
});

// ── The screen it lands on ─────────────────────────────────────────────────

/** The `{phase === "unchecked" && (…)}` branch, braces balanced. */
function uncheckedScreen(): string {
  const code = withoutComments(src(PAGE));
  const at = code.indexOf('{phase === "unchecked"');
  assert.notEqual(at, -1, "there is no screen for a check that didn't happen");
  return code.slice(at, blockEnd(code, at));
}

test("the screen for a check that didn't happen says only that", () => {
  const screen = uncheckedScreen();
  assert.match(screen, /t\("reset\.unchecked"\)/, "the screen has no heading of its own");
  assert.match(screen, /t\("reset\.uncheckedBody"\)/, "the screen never explains itself");
  // The expiry sentence and the control that goes with it are the two things
  // this screen exists instead of. Either one on it is the original defect
  // wearing a different phase name.
  assert.doesNotMatch(screen, /t\("reset\.expired"\)/, "it still blames a link nothing read");
  assert.doesNotMatch(screen, /t\("reset\.askAgain"\)/, "it still tells them to burn the link in their inbox");
  assert.doesNotMatch(screen, /loginPath\(\)/, "it still sends them off to request another link");
});

test("its button checks again, and something makes the check run again", () => {
  // A retry that only repaints "Checking your link…" is a button that lies:
  // the effect it needs to re-run is keyed, so putting the phase back is not
  // on its own enough. Read as a relation — whatever state the click changes
  // has to be state the lookup depends on — rather than by naming the counter.
  const code = withoutComments(src(PAGE));
  const screen = uncheckedScreen();

  const at = screen.indexOf("onClick=");
  assert.notEqual(at, -1, "the screen offers no way to try again");
  const onClick = screen.slice(at, blockEnd(screen, screen.indexOf("{", at)));
  assert.match(onClick, /setPhase\("checking"\)/, "the retry never returns the page to checking");

  const state = [...onClick.matchAll(/\bset([A-Z]\w*)\(/g)]
    .map((m) => m[1][0].toLowerCase() + m[1].slice(1))
    .filter((name) => name !== "phase");
  assert.ok(state.length > 0, "the retry changes nothing except the screen it is standing on");

  const lookup = code.indexOf("getSession()");
  const depsAt = code.indexOf("}, [", lookup);
  assert.notEqual(depsAt, -1, "the lookup effect lost its dependency list");
  const deps = code.slice(depsAt + 3, code.indexOf("]", depsAt) + 1);
  assert.ok(
    state.some((name) => new RegExp(`\\b${name}\\b`).test(deps)),
    `the retry sets ${state.join(", ")}, none of which the lookup ${deps} re-runs for`,
  );
});

// ── In every language ──────────────────────────────────────────────────────

test("no locale answers a failed check with the expiry sentence", () => {
  // Nine of the ten sentences are written by hand from the English, and the
  // easiest mistake to make there is reaching for the expiry copy that was
  // already translated. A student reading Sinhala would be told the same false
  // thing the English screen used to tell everybody.
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const locale of LOCALES) {
      const expired = translate(locale, "reset.expired");
      for (const key of ["reset.unchecked", "reset.uncheckedBody"] as const) {
        const text = translate(locale, key);
        assert.ok(text.trim().length > 0, `${locale} ${key} is blank`);
        assert.notEqual(text, expired, `${locale} ${key} is the expiry verdict`);
      }
    }
  });
});
