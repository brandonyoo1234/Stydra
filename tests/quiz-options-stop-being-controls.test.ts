/**
 * Four buttons that had stopped being buttons, and still asked to be pressed.
 *
 * The quiz answers a question the moment an option is clicked: the border goes
 * green or red, a ✓ lands on the right one, the live region says "Incorrect",
 * and — the part that matters here — `handleAnswer` returns on the spot for
 * every press after the first. From that moment none of the four options does
 * anything at all. Nothing said so. They kept their `onClick`, they kept their
 * place in the tab order, and a screen reader still offered four answers to a
 * question that was already scored, already explained, and already written into
 * the saved run. The only thing marking them as spent was `cursor: default`,
 * which is nothing to a keyboard and nothing to a screen reader.
 *
 * A control that cannot act is a claim that it can, and the student most likely
 * to believe it is the one with the least other evidence: someone tabbing
 * through, hearing "Paris, button", pressing it, and getting silence back.
 *
 * `disabled` is the tree's answer to that everywhere else — tests/stuck-button
 * is a whole file about the flags that drive it — but it cannot be the whole of
 * the fix here, because the button being switched off is the one the student
 * just pressed and is therefore the one holding focus. A disabled element
 * cannot hold focus; the browser drops it on `<body>`, and the next Tab starts
 * again at the skip link, a page above the "Next question" button that is now
 * the only live control on the screen. So the fix is both halves: switch the
 * options off, and hand focus to Next.
 *
 * Two things make that harder than it sounds, and both are what this file is
 * really guarding:
 *
 *   1. A resumed run restores an answer without anybody having pressed
 *      anything (lib/quiz-run-store.ts). Nothing took focus away there, so
 *      moving it is not a rescue — it is a jump on load, past the question the
 *      student came back to read. `answeredHere` is the difference.
 *   2. `.focus()` on a disabled button does nothing whatever, and a rescue
 *      that fires at one reports itself done from `<body>`. A wrong answer
 *      used to leave Next disabled for the length of the explanation request;
 *      it is never disabled now, and the rescue fires at the press, with the
 *      explanation still on its way.
 *   3. "The browser drops it on `<body>`" is true a frame late. Chrome goes on
 *      naming the option just switched off as `document.activeElement` while
 *      the effects of that render run, which is exactly when the rescue looks,
 *      and lets go of it afterwards. A rescue that asks only "is focus on the
 *      body?" sees somebody standing there and never fires: measured in Chrome,
 *      Next did not receive focus once. The screen modelled below lets go late,
 *      the way Chrome does, and at once, the way this file used to assume.
 *
 * Everything below is lifted out of the page and out of the hook and run:
 * the option button's `disabled`, the answer handler's own guard, the rescue
 * condition, the Next button's render guards (it has no `disabled`), and the body
 * of `useFocusRescue` itself, compiled and driven against a fake React. Nothing
 * here restates what any of them should say.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block, blockEnd, tag, guardsAt, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { coerceQuizQuestion } from "../lib/quiz-shape";

/**
 * How many options a question has, asked of the coercion every stored and
 * generated question goes through rather than typed in here. `lib/quiz-shape`
 * keeps the number to itself, and it is the same rule the screen renders from.
 */
const OPTION_COUNT = (() => {
  for (let n = 1; n <= 12; n++) {
    const q = coerceQuizQuestion({ question: "q", options: Array.from({ length: n }, (_, k) => `option ${k}`), correct: 0 });
    if (q) return n;
  }
  throw new Error("no number of options is acceptable to coerceQuizQuestion");
})();

const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));
const HOOKS = withoutComments(src("lib/focus-on-arrival.ts"));

// ── Lifting the page ───────────────────────────────────────────────────────

/** The expression a JSX prop is given, braces off. */
function propExpr(openTag: string, name: string): string {
  const at = openTag.indexOf(`${name}={`);
  assert.notEqual(at, -1, `no ${name}= on this tag: ${openTag.slice(0, 60)}`);
  const open = at + name.length + 1;
  return block(openTag, open).slice(1, -1).trim();
}

/**
 * A render guard as an expression.
 *
 * `guardsAt` hands back the whole head of each enclosing `{…}`, which for a
 * rendered branch is `<condition> && (` followed by the markup. The markup is
 * not part of the question being asked.
 */
function condition(head: string): string {
  const expr = head.replace(/&&\s*\([\s\S]*$/, "").trim();
  assert.notEqual(expr, "", "a guard with no condition in front of it");
  return expr;
}

const OPTION_AT = QUIZ.indexOf("<button key={i} onClick={() => handleAnswer(i)}");
const NEXT_AT = QUIZ.indexOf("<button ref={nextRef} onClick={handleNext}");

const OPTION_TAG = OPTION_AT < 0 ? "" : tag(QUIZ, OPTION_AT);
const NEXT_TAG = NEXT_AT < 0 ? "" : tag(QUIZ, NEXT_AT);

/** The body of a named function on the page, braces included. */
function body(head: string): string {
  const at = QUIZ.indexOf(head);
  assert.notEqual(at, -1, `${head} is no longer on this screen`);
  return block(QUIZ, QUIZ.indexOf("{", at + head.length));
}

const ANSWER_BODY = body("async function runHandleAnswer(");
const NEXT_BODY = body("function handleNext(");
const LOAD_BODY = body("async function loadPack(");

/** The rescue condition, out of the hook call the page makes. */
const RESCUE_SRC = (() => {
  const m = /const (\w+) = useFocusRescue<\w+>\(/.exec(QUIZ);
  assert.ok(m, "the quiz no longer rescues the focus it destroys");
  const open = m.index + m[0].length - 1;
  return { ref: m[1], expr: QUIZ.slice(open + 1, closeParen(QUIZ, open) - 1).trim() };
})();

/** The first thing the answer handler does with a press it will not honour. */
const ANSWER_GUARD = (() => {
  const m = /^\{\s*if \(([^\n]+?)\) return;/.exec(ANSWER_BODY);
  assert.ok(m, "the answer handler no longer turns a second press away");
  return m[1];
})();

// ── Compiling them ─────────────────────────────────────────────────────────

/** Everything any of the lifted expressions is allowed to read. */
const FREE = ["selected", "i", "loadingExplanation", "answeredHere", "finished", "generating", "questions", "asking"];

type State = {
  selected: number | null;
  loadingExplanation: boolean;
  answeredHere: boolean;
  finished: boolean;
  generating: boolean;
  questions: number[];
};

const fnOf = (expr: string) => new Function(...FREE, `return !!(${expr});`) as (...a: unknown[]) => boolean;

/**
 * Whether a question is on screen, taken from the page's own `asking`.
 *
 * The page names it once and both the markup and the rescue read it, which is
 * the point — so this reads the same definition rather than a copy of it.
 */
const ASKING_SRC = (() => {
  const m = /const asking = ([^;\n]+);/.exec(QUIZ);
  assert.ok(m, "the quiz no longer names the state its question block is drawn in");
  return m[1];
})();

const askingFn = fnOf(ASKING_SRC);
const isAsking = (s: State) =>
  askingFn(s.selected, 0, s.loadingExplanation, s.answeredHere, s.finished, s.generating, s.questions, false);

function compile(expr: string): (s: State, i: number) => boolean {
  const fn = fnOf(expr);
  return (s, i) =>
    fn(s.selected, i, s.loadingExplanation, s.answeredHere, s.finished, s.generating, s.questions, isAsking(s));
}

const optionDisabled = compile(propExpr(OPTION_TAG, "disabled"));
const answerRefuses = compile(ANSWER_GUARD);
const rescueFires = compile(RESCUE_SRC.expr);
const nextGuards = guardsAt(QUIZ, NEXT_AT).map(condition).map(compile);
const nextDrawn = (s: State, i: number) => nextGuards.every((g) => g(s, i));

// ── The corpus ─────────────────────────────────────────────────────────────

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const STATES: State[] = (() => {
  const r = rng(20260818);
  const out: State[] = [];
  for (let k = 0; k < 320; k++) {
    out.push({
      selected: r() < 0.45 ? null : Math.floor(r() * OPTION_COUNT),
      loadingExplanation: r() < 0.4,
      answeredHere: r() < 0.5,
      finished: r() < 0.25,
      generating: r() < 0.25,
      questions: new Array(r() < 0.15 ? 0 : 1 + Math.floor(r() * 6)).fill(0),
    });
  }
  return out;
})();

/** Every (state, option index) pair, which is what a student actually faces. */
function pairs(): [State, number][] {
  const out: [State, number][] = [];
  for (const s of STATES) for (let i = 0; i < OPTION_COUNT; i++) out.push([s, i]);
  return out;
}

const count = (p: (s: State) => boolean) => STATES.filter(p).length;

test("the corpus reaches every state this screen has to be right in", () => {
  // Without this the rules below are satisfiable by a screen that is never in
  // the interesting state at all — and three of the four rules are about a
  // state the student is only in for a second or two.
  const seen: [string, number][] = [
    ["nothing picked yet", count((s) => s.selected === null)],
    ["an answer showing", count((s) => s.selected !== null)],
    ["answered here, waiting on an explanation", count((s) => s.answeredHere && s.selected !== null && s.loadingExplanation)],
    ["answered here, nothing to wait for", count((s) => s.answeredHere && s.selected !== null && !s.loadingExplanation)],
    ["an answer restored, not pressed", count((s) => !s.answeredHere && s.selected !== null)],
    ["the question block gone", count((s) => !isAsking(s))],
    ["an answer showing with the question block gone", count((s) => s.selected !== null && !isAsking(s))],
  ];
  for (const [what, n] of seen) assert.ok(n >= 20, `only ${n} states with ${what}`);
  assert.equal(OPTION_COUNT, 4, "a quiz question stopped having four options");
  assert.equal(pairs().length, STATES.length * OPTION_COUNT);
});

// ── The rules ──────────────────────────────────────────────────────────────

test("the options and the button that takes over from them were lifted whole", () => {
  assert.notEqual(OPTION_AT, -1, "the quiz's options are no longer four buttons calling handleAnswer");
  assert.notEqual(NEXT_AT, -1, "nothing hands focus on to Next when the options go dead");
  assert.equal(RESCUE_SRC.ref, "nextRef", "the rescue is pointed at something other than Next");
  assert.match(NEXT_TAG, /ref=\{nextRef\}/);
  // Each of the four is a lift and not a literal this file typed out.
  for (const [what, expr] of [
    ["the option's disabled", propExpr(OPTION_TAG, "disabled")],
    ["the answer handler's guard", ANSWER_GUARD],
    ["the rescue condition", RESCUE_SRC.expr],
  ] as [string, string][]) {
    assert.ok(expr.length > 0 && QUIZ.includes(expr), `${what} did not come out of the page`);
  }
  assert.ok(nextGuards.length >= 2, "Next is drawn unconditionally, which it never was");
});

test("an option is offered exactly while pressing it would do something", () => {
  // The two halves of one fact, read off opposite ends of the screen: what the
  // markup says a student may press, and what the handler behind it will act
  // on. Neither is checked against a sentence in this file — they are checked
  // against each other, so they cannot drift apart in either direction.
  const offeredButDead: string[] = [];
  const deadButOffered: string[] = [];
  for (const [s, i] of pairs()) {
    const dead = answerRefuses(s, i);
    const off = optionDisabled(s, i);
    if (dead && !off) offeredButDead.push(`selected=${s.selected} i=${i}`);
    if (!dead && off) deadButOffered.push(`selected=${s.selected} i=${i}`);
  }
  assert.deepEqual(offeredButDead.slice(0, 5), [], "an option a press does nothing to is still being offered");
  assert.deepEqual(deadButOffered.slice(0, 5), [], "an option that would have worked is switched off");
});

test("every option goes dead, not only the one that was pressed", () => {
  // The three the student didn't pick are in exactly the same position as the
  // one they did: the handler turns them all away. A rule written per-option
  // would leave three live buttons beside a scored question.
  for (const s of STATES) {
    const each = Array.from({ length: OPTION_COUNT }, (_, i) => optionDisabled(s, i));
    assert.equal(new Set(each).size, 1, `the options disagree about being spent at selected=${s.selected}`);
    assert.equal(each[0], s.selected !== null);
  }
});

test("focus is never handed to a button that is not on screen", () => {
  // `.focus()` on a ref whose element was never rendered does nothing, and the
  // student stays on <body> with the rescue believing it ran.
  for (const [s, i] of pairs()) {
    if (!rescueFires(s, i)) continue;
    assert.ok(nextDrawn(s, i), `the rescue fires with Next unrendered: ${JSON.stringify(s)}`);
  }
});

test("focus is never handed to a button that cannot take it", () => {
  // A disabled button refuses focus in silence, and Next used to spend a
  // wrong answer's whole explanation request disabled. It carries no
  // `disabled` at all now, so there is no state in which it cannot take
  // focus, and the rescue does not wait for the explanation: it fires at the
  // press, loading or not. The corpus above guarantees the loading state is
  // in it.
  assert.doesNotMatch(NEXT_TAG, /\bdisabled\b/, "Next can be switched off again, and focus cannot go to it while it is");
  let loading = 0;
  for (const [s, i] of pairs()) {
    const pressedHere = s.answeredHere && s.selected !== null && isAsking(s);
    assert.equal(rescueFires(s, i), pressedHere, `the rescue and the press disagree: ${JSON.stringify(s)}`);
    if (pressedHere && s.loadingExplanation) loading++;
  }
  assert.ok(loading >= 40, `only ${loading} pairs had an explanation on its way, so the rule proved little`);
});

test("a restored answer is not a press, and gets no rescue", () => {
  // A run picked back up out of storage arrives with `selected` already set and
  // nothing having been pressed. Focus is wherever the browser put it on load,
  // which is the top of the document, and moving it to Next from there skips
  // the question the student came back for.
  let rescued = 0;
  for (const [s, i] of pairs()) {
    if (!s.answeredHere) assert.equal(rescueFires(s, i), false, `a restored answer moved focus: ${JSON.stringify(s)}`);
    if (rescueFires(s, i)) rescued++;
  }
  // Otherwise a condition of plain `false` passes the line above.
  assert.ok(rescued >= 40, `the rescue never fires at all (${rescued} pairs)`);

  // And the flag says what it says: down at mount, up only where a press is
  // being honoured, down again on the way to the next question. The resume
  // path is the one that must not touch it.
  assert.match(QUIZ, /const \[answeredHere, setAnsweredHere\] = useState\(false\);/);
  assert.equal(QUIZ.split("setAnsweredHere(true)").length - 1, 1, "more than one place claims a press");
  assert.ok(ANSWER_BODY.includes("setAnsweredHere(true)"), "the press that answers doesn't raise it");
  assert.ok(NEXT_BODY.includes("setAnsweredHere(false)"), "moving on doesn't lower it");
  assert.ok(LOAD_BODY.includes("setSelected(resumed"), "the resume path stopped restoring the answer");
  assert.ok(!LOAD_BODY.includes("setAnsweredHere"), "the resume path claims a press nobody made");
});

// ── The hook itself ────────────────────────────────────────────────────────

/** `useFocusRescue`, its types stripped, ready for `new Function`. */
const HOOK_SRC = (() => {
  const at = HOOKS.indexOf("export function useFocusRescue");
  assert.notEqual(at, -1, "useFocusRescue is gone");
  const raw = HOOKS.slice(at, blockEnd(HOOKS, HOOKS.indexOf("{", at)));
  const js = raw
    .replace("export ", "")
    .replace(/<T extends HTMLElement>/, "")
    .replace(/<T>/g, "")
    .replace(/arrived: boolean/, "arrived");
  // A surviving annotation is a syntax error at best and, where it isn't, a
  // lift that quietly stopped being the shipped code. Named rather than
  // `/[<>:]/`, because the body it is checking is full of `=>`, `!==` and `?.`.
  assert.doesNotMatch(js, /\barrived\s*:/, `the parameter kept its type: ${js}`);
  assert.doesNotMatch(js, /<[A-Za-z]/, `a type argument survived: ${js}`);
  assert.doesNotMatch(js, /:\s*(?:boolean|number|string|HTMLElement|T)\b/, `an annotation survived: ${js}`);
  // The question the hook asks of the focus, lifted with it: the rule is the
  // shipped one or it is nothing.
  const asks = /\b(\w+)\(\)\) return;\s*ref\.current\?\.focus\(\);/.exec(js);
  assert.ok(asks, `the rescue no longer asks who holds the focus before it moves it: ${js}`);
  const helperAt = HOOKS.indexOf(`export function ${asks[1]}(`);
  assert.notEqual(helperAt, -1, `${asks[1]} is not in lib/focus-on-arrival.ts`);
  const helper = HOOKS.slice(helperAt, blockEnd(HOOKS, HOOKS.indexOf("{", helperAt))).replace("export ", "");
  assert.doesNotMatch(helper, /\)\s*:\s*\w+\s*\{|:\s*(?:boolean|number|string|HTMLElement|Element)\b/, `an annotation survived: ${helper}`);
  return `${helper}\n${js}`;
})();

type El = { disabled: boolean; focused: number; isConnected: boolean; matches: (selector: string) => boolean };

/** An element as far as the focus rule can tell one from another. */
function el(): El {
  const it: El = {
    disabled: false,
    focused: 0,
    isConnected: true,
    matches(selector) {
      assert.equal(selector, ":disabled", `the model does not know the selector ${selector}`);
      return it.disabled;
    },
  };
  return it;
}

/** A React small enough to see through: ordered refs, effects with deps. */
function react() {
  const refs: { current: unknown }[] = [];
  const deps: (unknown[] | undefined)[] = [];
  let refAt = 0;
  let effAt = 0;
  const queue: (() => void)[] = [];
  const useRef = (init: unknown) => {
    if (refAt === refs.length) refs.push({ current: init });
    return refs[refAt++];
  };
  const useEffect = (fn: () => void, next?: unknown[]) => {
    const at = effAt++;
    const prev = deps[at];
    deps[at] = next;
    if (!prev || !next || next.length !== prev.length || next.some((d, k) => !Object.is(d, prev[k]))) queue.push(fn);
  };
  return {
    useRef,
    useEffect,
    /** One render, then the effects it scheduled — the order React uses. */
    render(run: () => void) {
      refAt = 0;
      effAt = 0;
      run();
      for (const fn of queue.splice(0)) fn();
    },
  };
}

/** A screen: one body, one Next button, and whatever currently holds focus. */
function screen() {
  const body = el();
  const next = el();
  const elsewhere = el();
  // The option the student pressed: the one that is switched off under them.
  const option = el();
  const doc = { body, activeElement: body as El };
  const focusable = (el: El) => ({
    ...el,
    focus() {
      // What a browser does, including the half that catches people out.
      if (el.disabled) return;
      el.focused++;
      doc.activeElement = el;
    },
  });
  return { doc, next, elsewhere, option, focusable };
}

function mountRescue() {
  const r = react();
  const make = new Function("useRef", "useEffect", "document", `${HOOK_SRC}\nreturn useFocusRescue;`);
  const s = screen();
  const hook = make(r.useRef, r.useEffect, s.doc) as (arrived: boolean) => { current: unknown };
  return { ...s, react: r, hook };
}

test("the rescue fires on the change, and only from an empty focus", () => {
  const m = mountRescue();
  const target = m.focusable(m.next);
  const r = rng(20260819);
  // Seeded the way the hook seeds itself: the value at the first render is
  // where it starts from, so the first step is never a transition. A model
  // that started at `false` would call the mount an arrival and disagree with
  // the shipped hook on the one render it deliberately sits out.
  let was: boolean | null = null;
  let expected = 0;
  let transitions = 0;
  let blocked = 0;
  const from = { body: 0, "a disabled element": 0, "a removed element": 0 };
  m.option.disabled = true;
  const removed = el();
  removed.isConnected = false;
  for (let step = 0; step < 400; step++) {
    const arrived = r() < 0.5;
    const held = r() < 0.4;
    // Somebody else has taken focus in the meantime — a Tab, the tutor, a
    // click. Or nobody has, and there are three ways a browser says so: focus
    // on <body>, focus still named on the control that was just switched off
    // (Chrome, for as long as this effect runs), and focus still named on an
    // element that has left the page.
    const empty = (["body", "a disabled element", "a removed element"] as const)[Math.floor(r() * 3)];
    m.doc.activeElement = held ? m.elsewhere : empty === "body" ? m.doc.body : empty === "a disabled element" ? m.option : removed;
    if (was !== null && arrived && !was) {
      transitions++;
      if (held) blocked++;
      else {
        expected++;
        from[empty]++;
      }
    }
    was = arrived;
    m.react.render(() => {
      const ref = m.hook(arrived);
      ref.current = target;
    });
    assert.equal(m.next.focused, expected, `step ${step}: arrived=${arrived} held=${held}`);
  }
  assert.ok(transitions >= 40, `only ${transitions} transitions, so "on the change" proved little`);
  assert.ok(blocked >= 15, `only ${blocked} of them found focus already taken`);
  assert.ok(expected >= 15, `only ${expected} of them were real rescues`);
  for (const [where, n] of Object.entries(from)) assert.ok(n >= 5, `only ${n} rescues started from ${where}`);
});

test("one press, one rescue — and none at all for a run picked back up", () => {
  // The page's own condition, driven through the sequence a student actually
  // produces. Nothing here is a paraphrase: `rescueFires`, `nextDrawn` and
  // `optionDisabled` are all expressions compiled off the page, and the hook
  // underneath them is the shipped one. Next itself is never disabled (the
  // test above reads that off its tag).
  type Meddle = (step: number, m: ReturnType<typeof mountRescue>) => void;
  function runAs(letsGo: "late" | "at once", script: State[], meddle?: Meddle) {
    const m = mountRescue();
    const target = m.focusable(m.next);
    let wasDead = false;
    script.forEach((s, step) => {
      const drawn = nextDrawn(s, 0);
      const dead = optionDisabled(s, 0);
      m.option.disabled = dead;
      // A browser empties focus when the element holding it is switched off,
      // once, and never again afterwards. Doing it on every render instead
      // would hide the very thing being checked: that the button rescued keeps
      // what it was given. When it empties it is the difference between the
      // two browsers modelled here. "At once": the body holds focus by the
      // time the effect looks. "Late", which is Chrome: the dead option is
      // still named while the effect runs and is let go after it.
      const pressed = dead && !wasDead;
      if (pressed && s.answeredHere) m.doc.activeElement = m.option;
      if (pressed && (letsGo === "at once" || !s.answeredHere)) m.doc.activeElement = m.doc.body;
      wasDead = dead;
      m.next.disabled = false;
      meddle?.(step, m);
      m.react.render(() => {
        const ref = m.hook(rescueFires(s, 0));
        ref.current = drawn ? target : null;
      });
      if (m.doc.activeElement.disabled) m.doc.activeElement = m.doc.body;
    });
    return { landed: m.next.focused, holding: m.doc.activeElement, elsewhere: m.elsewhere, next: m.next, body: m.doc.body };
  }

  const asked: State = { selected: null, loadingExplanation: false, answeredHere: false, finished: false, generating: false, questions: [0, 0, 0] };
  const wrong: State = { ...asked, selected: 1, answeredHere: true, loadingExplanation: true };
  const explained: State = { ...wrong, loadingExplanation: false };
  const right: State = { ...asked, selected: 2, answeredHere: true };

  for (const letsGo of ["late", "at once"] as const) {
    const run = (script: State[], meddle?: Meddle) => runAs(letsGo, script, meddle);

    // A wrong answer: one rescue at the press, with the explanation still in
    // flight, no second one when it lands, and Next still holding it two renders
    // later.
    const pressed = run([asked, wrong]);
    assert.equal(pressed.landed, 1, "the rescue waited for the explanation, and Next can be pressed before it");
    const one = run([asked, wrong, wrong, explained, explained]);
    assert.equal(one.landed, 1, "the wrong answer left the student on <body>");
    assert.equal(one.holding, one.next, "focus did not stay where it was put");

    // Next, then a right answer: the second question is rescued too, so the
    // rescue is not a once-per-visit trick.
    const two = run([asked, wrong, explained, asked, right, right]);
    assert.equal(two.landed, 2, "the second question was left on <body>");

    // A run restored out of storage: an answer on screen from the first render
    // on, and nothing to rescue, because nothing was taken.
    const resumed = run([asked, { ...asked, selected: 3 }, { ...asked, selected: 3 }]);
    assert.equal(resumed.landed, 0, "a resumed run jumped the student to Next");

    // And the student who tabbed away while the explanation loaded keeps their
    // place: the rescue was spent at the press, and the reply landing is not
    // another one.
    const moved = run([asked, wrong, explained, explained], (step, m) => {
      if (step === 2) m.doc.activeElement = m.elsewhere;
    });
    assert.equal(moved.landed, 1, "focus was pulled out from under a student who had moved");
    assert.equal(moved.holding, moved.elsewhere);

    // Where it lands is on Next, and not on <body> with the rescue spent.
    assert.equal(pressed.holding, pressed.next, `a browser that lets go ${letsGo} left the press on <body>`);
    assert.notEqual(two.holding, two.body);
  }
});
