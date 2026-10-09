/**
 * A quiz that could not be taken from the keyboard, and lost the focus twice a
 * question for anyone who tried.
 *
 * Measured in Chrome before this file existed: "2" on a question marked
 * nothing, Enter after an answer went nowhere, and the two presses every
 * question takes each dropped the focus on `<body>`. The press on an option
 * disables it, and the hand-off to Next never fired (that half is
 * tests/quiz-options-stop-being-controls.test.ts). The press on Next removes
 * Next, and nothing took the focus at all. So a quiz of ten questions was
 * twenty trips back from the top of the page.
 *
 * What is guarded here is the page's own key listener and its own heading
 * focus, lifted out of app/quiz/[id]/page.tsx and run, not described:
 *
 *   - 1 to 4 and A to D pick an option only while the question is unanswered,
 *     only once per press, and never from a text box, with a modifier down or
 *     mid-composition;
 *   - Enter, Space and the right arrow move on only once it is answered, and
 *     Enter or Space on a button or a link is left to that button or link;
 *   - both go through `handleAnswer` and `handleNext`, the two a click goes
 *     through, and leave the key's time with `press` first, which is what the
 *     400 ms guard on Next reads (lib/next-press.ts);
 *   - the new question's heading takes the focus when a press brought it up
 *     and nobody is standing on the focus, and never on a run picked back up.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { src, block, blockEnd, tag, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { isShortcutBlocked, pressesAButton, quizAdvanceKey, quizOptionKey } from "../lib/keyboard";
import { proseLinesOf } from "../lib/model-prose";
import { ExplainPanel } from "../components/study-fx/ExplainPanel";
import { heldKey, nextPressTaken, pressStamp, NEXT_PRESS_GUARD_MS } from "../lib/next-press";

const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));

// ── Lifting the listener ───────────────────────────────────────────────────

const KEY_AT = QUIZ.indexOf("function handleKey(e: KeyboardEvent)");

/** The effect the listener lives in: from its `useEffect(` to the matching close. */
const KEY_EFFECT = (() => {
  assert.notEqual(KEY_AT, -1, "the quiz no longer listens for keys");
  const at = QUIZ.lastIndexOf("useEffect(() => {", KEY_AT);
  assert.notEqual(at, -1);
  const open = QUIZ.indexOf("{", at);
  const end = blockEnd(QUIZ, open);
  return { body: QUIZ.slice(open, end), after: QUIZ.slice(end, end + 12) };
})();

const HANDLE_KEY = (() => {
  const raw = QUIZ.slice(KEY_AT, blockEnd(QUIZ, QUIZ.indexOf("{", KEY_AT)));
  const js = raw.replace("(e: KeyboardEvent)", "(e)");
  assert.doesNotMatch(js, /\be\s*:/, "the parameter kept its type");
  assert.doesNotMatch(js, /\bas [A-Z]|<[A-Z]\w*>/, `a type survived the lift: ${js}`);
  return js;
})();

/** Everything the listener may read. A name outside this list is a ReferenceError, on purpose. */
const SCOPE = [
  "selected", "questions", "current", "press", "handleAnswer", "handleNext",
  "isShortcutBlocked", "quizOptionKey", "quizAdvanceKey", "pressesAButton", "heldKey", "Element",
] as const;

/** A stand-in for the DOM's Element, so `instanceof` and `closest` are the real questions. */
class FakeElement {
  tagName: string;
  isContentEditable = false;
  inside: string[];
  constructor(tagName: string, inside: string[] = []) {
    this.tagName = tagName;
    this.inside = inside;
  }
  getAttribute(): string | null {
    return null;
  }
  /** Truthy when this element is, or sits inside, one of the listed tags. */
  closest(selector: string): FakeElement | null {
    const asked = selector.split(",").map((s) => s.trim().toUpperCase());
    return [this.tagName, ...this.inside].some((t) => asked.includes(t)) ? this : null;
  }
}

type Key = { key: string; code?: string; repeat?: boolean; target?: FakeElement | null; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; isComposing?: boolean; timeStamp?: number };

function screen(state: { selected: number | null; options?: number }) {
  const log: string[] = [];
  const noted: unknown[] = [];
  const press = { current: { note: (e: unknown) => { noted.push(e); log.push("note"); } } };
  const questions = [{ options: Array.from({ length: state.options ?? 4 }, (_, k) => `option ${k}`) }];
  const make = new Function(...SCOPE, `${HANDLE_KEY}\nreturn handleKey;`);
  const handleKey = make(
    state.selected, questions, 0, press,
    (i: number) => { log.push(`answer ${i}`); },
    () => { log.push("next"); },
    isShortcutBlocked, quizOptionKey, quizAdvanceKey, pressesAButton, heldKey, FakeElement,
  ) as (e: unknown) => void;
  return {
    log,
    noted,
    /** Send one key; says whether the page kept the browser from acting on it. */
    send(k: Key): boolean {
      let prevented = false;
      const e = {
        code: "", repeat: false, metaKey: false, ctrlKey: false, altKey: false, isComposing: false, timeStamp: 1000,
        target: new FakeElement("BODY"),
        ...k,
        preventDefault() { prevented = true; },
      };
      handleKey(e);
      return prevented;
    },
  };
}

const BODY = () => new FakeElement("BODY");

test("the listener was lifted whole, and names nothing it was not given", () => {
  for (const name of ["isShortcutBlocked", "quizOptionKey", "quizAdvanceKey", "heldKey", "handleAnswer", "handleNext", "press.current.note"]) {
    assert.ok(HANDLE_KEY.includes(name), `the key listener no longer asks ${name}`);
  }
  // Runs at all: an unknown name in the body would throw here.
  assert.doesNotThrow(() => screen({ selected: null }).send({ key: "x" }));
});

test("1 to 4 and A to D pick the option with that letter on it, once", () => {
  for (const [key, code, index] of [
    ["1", "Digit1", 0], ["2", "Digit2", 1], ["3", "Digit3", 2], ["4", "Digit4", 3],
    ["a", "KeyA", 0], ["b", "KeyB", 1], ["C", "KeyC", 2], ["d", "KeyD", 3], ["2", "Numpad2", 1],
  ] as [string, string, number][]) {
    const s = screen({ selected: null });
    const prevented = s.send({ key, code });
    assert.deepEqual(s.log, ["note", `answer ${index}`], `${key} (${code})`);
    assert.equal(prevented, true, `${key} was left for the browser as well`);
  }
});

test("the key leaves its own time with the press before the answer is taken", () => {
  // `runHandleAnswer` takes the note as the moment Next appeared. A key that
  // answered without leaving one would hand it whatever a click left earlier.
  const s = screen({ selected: null });
  s.send({ key: "2", code: "Digit2", timeStamp: 4321 });
  assert.deepEqual(s.log, ["note", "answer 1"]);
  assert.equal((s.noted[0] as { timeStamp: number }).timeStamp, 4321);
});

test("a key that is not an answer picks nothing", () => {
  const cases: [string, Key][] = [
    ["a fifth option", { key: "5", code: "Digit5" }],
    ["a letter past D", { key: "e", code: "KeyE" }],
    ["Enter before any answer", { key: "Enter", code: "Enter" }],
    ["Space before any answer", { key: " ", code: "Space" }],
    ["the right arrow before any answer", { key: "ArrowRight", code: "ArrowRight" }],
    ["a digit held down", { key: "1", code: "Digit1", repeat: true }],
    ["Cmd+1, a browser tab", { key: "1", code: "Digit1", metaKey: true }],
    ["Ctrl+C, a copy", { key: "c", code: "KeyC", ctrlKey: true }],
    ["Alt+2", { key: "2", code: "Digit2", altKey: true }],
    ["a digit typed into the tutor's box", { key: "1", code: "Digit1", target: new FakeElement("INPUT") }],
    ["a letter typed into a textarea", { key: "a", code: "KeyA", target: new FakeElement("TEXTAREA") }],
    ["a key an input method is composing with", { key: "a", code: "KeyA", isComposing: true }],
  ];
  for (const [what, key] of cases) {
    const s = screen({ selected: null });
    const prevented = s.send(key);
    assert.deepEqual(s.log, [], what);
    assert.equal(prevented, false, `${what} was taken from the browser`);
  }
  // And an option the question does not have.
  const three = screen({ selected: null, options: 3 });
  three.send({ key: "4", code: "Digit4" });
  three.send({ key: "d", code: "KeyD" });
  assert.deepEqual(three.log, []);
  three.send({ key: "3", code: "Digit3" });
  assert.deepEqual(three.log, ["note", "answer 2"]);
});

test("once it is answered, Enter, Space and the right arrow move on, and nothing answers again", () => {
  for (const [key, code] of [["Enter", "Enter"], [" ", "Space"], ["ArrowRight", "ArrowRight"]]) {
    const s = screen({ selected: 1 });
    const prevented = s.send({ key, code, target: BODY() });
    assert.deepEqual(s.log, ["note", "next"], code);
    assert.equal(prevented, true, `${code} also scrolled the page`);
  }
  const s = screen({ selected: 1 });
  for (const [key, code] of [["1", "Digit1"], ["b", "KeyB"], ["4", "Numpad4"], ["x", "KeyX"]]) s.send({ key, code });
  assert.deepEqual(s.log, [], "a second answer was taken for a question already marked");
});

test("a key still held from before the answer is not a press on Next", () => {
  // The Enter that answered (focus on an option) is still down; its repeats
  // arrive with the question answered. So does a held arrow, which would run
  // through the quiz at the keyboard's repeat rate.
  for (const [key, code] of [["Enter", "Enter"], [" ", "Space"], ["ArrowRight", "ArrowRight"]]) {
    const s = screen({ selected: 2 });
    for (let k = 0; k < 12; k++) s.send({ key, code, repeat: true, target: BODY() });
    assert.deepEqual(s.log, [], `a held ${code} moved on`);
  }
});

test("Enter or Space on a button or a link is that button's, and the arrow is not", () => {
  const targets: [string, FakeElement][] = [
    ["Next itself", new FakeElement("BUTTON")],
    ["a link", new FakeElement("A")],
    ["the text inside a link", new FakeElement("SPAN", ["A"])],
    ["an icon inside a button", new FakeElement("SVG", ["BUTTON"])],
  ];
  for (const [what, target] of targets) {
    for (const [key, code] of [["Enter", "Enter"], [" ", "Space"]]) {
      const s = screen({ selected: 0 });
      const prevented = s.send({ key, code, target });
      assert.deepEqual(s.log, [], `${code} on ${what} was also a press on Next`);
      assert.equal(prevented, false, `${code} on ${what} never reached it`);
    }
    const arrow = screen({ selected: 0 });
    arrow.send({ key: "ArrowRight", code: "ArrowRight", target });
    assert.deepEqual(arrow.log, ["note", "next"], `the arrow on ${what}`);
  }
  // A text box keeps all three.
  const box = screen({ selected: 0 });
  for (const [key, code] of [["Enter", "Enter"], [" ", "Space"], ["ArrowRight", "ArrowRight"]]) {
    box.send({ key, code, target: new FakeElement("INPUT") });
  }
  assert.deepEqual(box.log, []);
});

test("a key answers and moves on through the handlers a click uses, guards and all", () => {
  // The listener sets no state of its own: no second way to mark an answer,
  // and no way past the 400 ms a press on Next has to wait.
  assert.doesNotMatch(HANDLE_KEY, /\bset[A-Z]\w*\(/, "the key listener writes state itself");
  assert.doesNotMatch(HANDLE_KEY, /runHandleAnswer|nextShownAt/, "the key listener goes round the single flight or the Next guard");
  assert.match(QUIZ, /const handleAnswer = useSingleFlight\(runHandleAnswer\);/);
  const next = block(QUIZ, QUIZ.indexOf("{", QUIZ.indexOf("function handleNext(")));
  assert.match(next, /^\{\s*if \(!nextPressTaken\(nextShownAt\.current, press\.current\.take\(\)\)\) return;/, "Next takes a press without asking when it was shown");
  const answer = block(QUIZ, QUIZ.indexOf("{", QUIZ.indexOf("async function runHandleAnswer(")));
  assert.match(answer, /^\{\s*if \(selected !== null\) return;\s*nextShownAt\.current = press\.current\.take\(\);/);

  // Which, with the note the key leaves, is this: an Enter 60 ms after the
  // "2" that answered is turned away, and one after the guard is taken.
  const stamp = pressStamp(() => 99_999);
  stamp.note({ timeStamp: 1000 });
  const shownAt = stamp.take();
  stamp.note({ timeStamp: 1060 });
  assert.equal(nextPressTaken(shownAt, stamp.take()), false, "the Enter right behind the answering key skipped the question");
  stamp.note({ timeStamp: 1000 + NEXT_PRESS_GUARD_MS + 50 });
  assert.equal(nextPressTaken(shownAt, stamp.take()), true);
});

test("the listener is on only while a question is, and sees this render's answer", () => {
  assert.match(KEY_EFFECT.body, /^\{\s*if \(!asking\) return;/, "keys are heard on the start screen or the results");
  assert.match(KEY_EFFECT.body, /window\.addEventListener\("keydown", handleKey\);\s*return \(\) => window\.removeEventListener\("keydown", handleKey\);/);
  // No dependency list: the handlers it calls are this render's, and a
  // listener kept from an older render would answer a question that has gone.
  assert.match(KEY_EFFECT.body, /\}$/);
  assert.match(KEY_EFFECT.after, /^\);/,`the key listener is kept across renders: ${KEY_EFFECT.after}`);
  // One listener, not one per feature.
  assert.equal(QUIZ.split('addEventListener("keydown"').length - 1, 1);
});

// ── The heading that takes the focus ───────────────────────────────────────

test("the new question's heading takes the focus a press on Next or Start destroys", () => {
  const at = QUIZ.indexOf("<h2 ref={questionRef}");
  assert.notEqual(at, -1, "the question is no longer a heading the page can focus");
  const h2 = tag(QUIZ, at);
  assert.match(h2, /tabIndex=\{-1\}/, "a heading with no tabindex refuses focus in silence");
  assert.ok(guardsAt(QUIZ, at).some((g) => g.trimStart().startsWith("asking &&")), "the heading is drawn outside the question block");

  // Focused only when nobody is standing on the focus, and without scrolling.
  const m = /useEffect\(\(\) => \{\s*if \(!asking \|\| !questionDue\.current\) return;\s*questionDue\.current = false;\s*if \(focusIsFree\(\)\) questionRef\.current\?\.focus\(\{ preventScroll: true \}\);\s*\}, \[asking, current\]\);/.exec(QUIZ);
  assert.ok(m, "the heading is focused without asking who holds the focus, or scrolls the page to do it");

  // Due only where a press on this visit brought the question up: the press on
  // Next and the reply to Start. A run restored on load is not one.
  const body = (head: string) => block(QUIZ, QUIZ.indexOf("{", QUIZ.indexOf(head) + head.length));
  assert.equal(QUIZ.split("questionDue.current = true").length - 1, 2, "something else claims a press brought a question up");
  assert.ok(body("function handleNext(").includes("questionDue.current = true"));
  assert.ok(!body("async function loadPack(").includes("questionDue"), "a run picked back up moves the focus on load");
  const start = QUIZ.indexOf("setQuestions(r.data.questions)");
  assert.ok(start > 0 && QUIZ.lastIndexOf("questionDue.current = true", start) > start - 80, "the first question after Start is left on <body>");
});

test("an answer given from the heading hands the focus back, so Next can take it", () => {
  // "2" pressed with the focus where this screen put it leaves it there, and
  // so does a click in a browser that does not focus the button it clicks.
  // The rescue reads a focused heading as somebody standing on it, so the
  // answer lets go of it first, before the render that draws Next.
  const answer = block(QUIZ, QUIZ.indexOf("{", QUIZ.indexOf("async function runHandleAnswer(")));
  const lets = answer.indexOf("if (questionRef.current && document.activeElement === questionRef.current) questionRef.current.blur();");
  assert.notEqual(lets, -1, "a key pressed on the heading answers and leaves Next without the focus");
  assert.ok(lets > answer.indexOf("if (selected !== null) return;"), "a press on an answered question takes the focus off the heading");
  assert.ok(lets < answer.indexOf("setSelected(optionIndex)"), "the focus is let go after Next was already drawn");
});

test("the model's own marks are not printed on the question, the options or the results", () => {
  assert.match(QUIZ, /import \{ ModelProse \} from "@\/components\/ModelProse";/);
  assert.match(QUIZ, /<ModelProse text=\{questions\[current\]\.question\} \/>/);
  assert.match(QUIZ, /<ModelProse text=\{option\} \/>/);
  assert.match(QUIZ, /<ModelProse text=\{q\.question\} \/>/);
  for (const raw of [/>\s*\{questions\[current\]\.question\}\s*</, />\{option\}</, />\{q\.question\}</]) {
    assert.doesNotMatch(QUIZ, raw, "a question or an option is still drawn as the model typed it");
  }
  // And where an option is put inside a dictionary sentence ("Your answer: …",
  // "Correct: …", read out and listed on the results), it is the words alone.
  assert.match(QUIZ, /function plainAnswer\(option: unknown\): string \{\s*return proseLinesOf\(option\)\.join\(" "\);\s*\}/);
  assert.equal(proseLinesOf("**Two**, since \\( 2^2 = 4 \\)").join(" "), "Two, since 2² = 4");
  const inSentence = [...QUIZ.matchAll(/t\("quiz\.(?:yourAnswer|correctLabel)", \{ answer: ([^}]*?) \}\)/g)].map((m) => m[1]);
  assert.equal(inSentence.length, 3, "a sentence that carries an option was added or lost");
  for (const answer of inSentence) {
    assert.doesNotMatch(answer.replace(/plainAnswer\((?:[^()]|\[[^\]]*\])*\)/g, ""), /options\[/, `an option goes into a sentence as the model typed it: ${answer}`);
  }
  // The explanation panel prints the string it is handed under "The answer",
  // so the page hands it the words too. Drawn here from the page's own
  // expression: a wrong answer on a marked question is the only way to see it.
  const handed = [...QUIZ.matchAll(/<ExplainPanel answer=\{((?:[^{}]|\{[^{}]*\})*)\} loading=/g)].map((m) => m[1]);
  assert.equal(handed.length, 1, "the explanation panel is drawn once, with an answer");
  const lifted = /function plainAnswer\(option: unknown\): string (\{[^}]*\})/.exec(QUIZ);
  assert.ok(lifted, "plainAnswer is where it was");
  const plainAnswer = new Function("proseLinesOf", `return function plainAnswer(option) ${lifted[1]};`)(proseLinesOf);
  const marked = [{ options: ["One", "**Two**, since \\( 2^2 = 4 \\)", "Three", "Four"], correct: 1 }];
  const answer = new Function("questions", "current", "plainAnswer", `return (${handed[0]});`)(marked, 0, plainAnswer) as string;
  const panel = renderToStaticMarkup(createElement(ExplainPanel, { answer, loading: false, explanation: "Because." }));
  assert.match(panel, /Two, since 2² = 4/);
  assert.doesNotMatch(panel, /\*\*|\\\(|\\\)|\^/, "the panel's answer line still carries the model's marks");
});
