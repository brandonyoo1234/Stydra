/**
 * A press on /try's main button with nothing in the box is answered.
 *
 * It is the first thing a visitor from the advert does: press "Get my 6
 * flashcards" before pasting. Until w41 an empty box disabled the button the
 * instant React hydrated, and a disabled button dispatches no click — so that
 * press got a grey button and nothing else: no line, no focus, no scroll. The
 * press made before hydration was dropped the same way, by the form's replay.
 *
 * `generate` already had the answer for too little text: `growth.try.needMore`
 * with the count. So the button stays live for an empty box, both presses go
 * to `generate`, and its too-short branch also puts the caret in an empty box
 * so a phone raises its keyboard where the paste goes. Nothing in that branch
 * reaches /api/try, marks the press as attempted, or touches the paste rescue.
 *
 * Behavioural where the page lets it be: the `disabled` value, `emptyBox` and
 * the too-short branch are compiled out of the page and run against stubs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { block, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { topicFits } from "../lib/notes-limits";
import { demoCharsToGo, demoTooShort } from "../lib/demo-limits";

const PAGE = withoutComments(src("app/try/page.tsx"));
const PRESS = PAGE.indexOf("ref={pressRef}");
const BUTTON = PAGE.lastIndexOf("<button", PRESS);

/** An expression or body from the page, compiled, as a function of the names it closes over. */
function compile(code: string, names: string[]): (...values: unknown[]) => unknown {
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => ${code};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "the code didn't compile to a function");
  return exported.make as (...values: unknown[]) => unknown;
}

/** The `{…}` value of `attr` on the main button, braces off. */
function buttonAttr(attr: string): string {
  const open = tag(PAGE, BUTTON);
  const found = new RegExp(`\\s${attr}=\\{`).exec(open);
  assert.ok(found, `the main button has no ${attr}={…}`);
  return block(open, found.index + found[0].length - 1).slice(1, -1);
}

type Disabled = {
  streaming?: boolean; reading?: boolean; justRefused?: boolean; mounted?: boolean;
  topicOpen?: boolean; topic?: string; notes?: string;
};
const DISABLED_NAMES = ["streaming", "reading", "justRefused", "mounted", "topicOpen", "topic", "notes", "topicFits"];
function disabled(s: Disabled): unknown {
  const fn = compile(`(${buttonAttr("disabled")})`, DISABLED_NAMES);
  return fn(
    s.streaming ?? false, s.reading ?? false, s.justRefused ?? false, s.mounted ?? true,
    s.topicOpen ?? false, s.topic ?? "", s.notes ?? "", topicFits,
  );
}

test("an empty box leaves the main button pressable, before and after hydration", () => {
  assert.ok(PRESS > 0 && BUTTON > 0, "the main button moved");
  for (const notes of ["", "   \n\t"]) {
    assert.equal(!!disabled({ mounted: true, notes }), false, `a hydrated button is disabled for a box of ${JSON.stringify(notes)}, so a press on it is ignored`);
    assert.equal(!!disabled({ mounted: false, notes }), false, "the server HTML ships the button disabled");
  }
  assert.equal(!!disabled({ notes: "Photosynthesis turns light into chemical energy." }), false);
});

test("the button still refuses what it refused for other reasons", () => {
  // The topic rule stays: a one-letter topic is a press the route would answer
  // with topic_length, and the button says so without a round trip.
  assert.equal(!!disabled({ topicOpen: true, topic: "k" }), true, "a topic that doesn't fit no longer disables the button");
  assert.equal(!!disabled({ topicOpen: true, topic: "the Krebs cycle" }), false);
  assert.equal(!!disabled({ topicOpen: true, topic: "k", mounted: false }), false, "the topic guard is decided before React can read the box");
  assert.equal(!!disabled({ streaming: true, notes: "x".repeat(200) }), true);
  assert.equal(!!disabled({ reading: true, notes: "x".repeat(200) }), true);
  assert.equal(!!disabled({ justRefused: true, notes: "x".repeat(200) }), true);
  // No aria-disabled either: it would announce as unavailable a press that
  // does something.
  assert.doesNotMatch(tag(PAGE, BUTTON), /aria-disabled/, "the main button announces itself unavailable");
});

test("an empty box only dims the button, and only once React can read the box", () => {
  const m = /const emptyBox = ([^;]+);/.exec(PAGE);
  assert.ok(m, "the empty box's look is no longer one named value");
  const emptyBox = compile(`(${m[1]})`, ["mounted", "topicOpen", "notes"]);
  assert.equal(emptyBox(true, false, ""), true);
  assert.equal(emptyBox(true, false, "  "), true);
  assert.equal(emptyBox(false, false, ""), false, "the server HTML draws the button dimmed");
  assert.equal(emptyBox(true, true, ""), false, "a topic press is dimmed for the empty notes box it doesn't use");
  assert.equal(emptyBox(true, false, "notes"), false);
  assert.match(buttonAttr("className"), /\$\{emptyBox \? " opacity-60" : ""\}/, "the button no longer draws an empty box quieter");
});

// ── generate's answer ─────────────────────────────────────────────────────

const RUN = PAGE.indexOf("async function runGenerate()");
const RUN_END = PAGE.indexOf("\n  }\n", RUN);
const SHORT_IF = PAGE.indexOf("if (asked === null && demoTooShort(typed)) {", RUN);
const SHORT_BODY = SHORT_IF < 0 ? "" : block(PAGE, PAGE.indexOf("{", SHORT_IF + "if (asked === null && demoTooShort(typed)) ".length - 1));

/** The too-short branch of runGenerate, run against one box and stubbed setters. */
function shortBranch(typed: string) {
  const calls: { focus: unknown[]; error: unknown[]; reveal: unknown[]; offer: unknown[] } = { focus: [], error: [], reveal: [], offer: [] };
  const names = ["typed", "notesRef", "setError", "t", "demoCharsToGo", "setTopicOffer", "looksLikeTopic", "setOfferAccount", "setOfferRetry", "revealError"];
  const fn = compile(`{ ${SHORT_BODY.slice(1, -1)} }`, names);
  fn(
    typed,
    { current: { focus: (o: unknown) => calls.focus.push(o) } },
    (e: unknown) => calls.error.push(e),
    (key: string, vars?: { count: number }) => `${key}:${vars?.count}`,
    demoCharsToGo,
    (o: unknown) => calls.offer.push(o),
    () => false,
    () => {},
    () => {},
    (b: unknown) => calls.reveal.push(b),
  );
  return calls;
}

test("a press on an empty box shows the count and puts the caret in the box", () => {
  assert.ok(RUN > 0 && SHORT_IF > RUN && SHORT_IF < RUN_END, "runGenerate's too-short branch moved");
  // The branch is the one an empty box reaches.
  assert.equal(demoTooShort(""), true);
  for (const typed of ["", " \n "]) {
    const c = shortBranch(typed);
    assert.deepEqual(
      c.error,
      [{ text: `growth.try.needMore:${demoCharsToGo(typed)}`, aboutNotes: true, needMore: demoCharsToGo(typed) }],
      "an empty box is not told how much to add",
    );
    assert.deepEqual(c.reveal, ["nearest"], "the line is not brought into view");
    assert.deepEqual(c.focus, [{ preventScroll: true }], `a box of ${JSON.stringify(typed)} is not focused, or focusing it scrolls the page`);
  }
});

test("a short note keeps its place: the line, but no caret over the topic offer", () => {
  const c = shortBranch("Krebs cycle");
  assert.equal(c.error.length, 1);
  assert.deepEqual(c.focus, [], "a short note is focused, raising a keyboard over the topic offer under it");
});

test("the empty-box answer sends nothing and spends nothing", () => {
  const run = PAGE.slice(RUN, RUN_END);
  const at = SHORT_IF - RUN;
  const after = (needle: string) => {
    const i = run.indexOf(needle);
    assert.ok(i > 0, `runGenerate no longer has ${needle}`);
    return i > at + SHORT_BODY.length;
  };
  assert.ok(after("attempted.current = true"), "the press is marked attempted before the box is checked, so the paste rescue gives way to it");
  assert.ok(after('fetchWithDeadline("/api/try"'), "/api/try is reached before the box is checked");
  assert.match(SHORT_BODY, /return;\s*\}$/, "the too-short branch no longer returns");
  for (const banned of ["fetch", "attempted", "track", "record", "stash"]) {
    assert.ok(!SHORT_BODY.includes(banned), `the too-short branch now touches ${banned}`);
  }
});

test("a press made before hydration on an empty box reaches generate too", () => {
  // The form's action is the replay of a tap React kept before it loaded.
  const FORM = PAGE.lastIndexOf("<form", BUTTON);
  const open = tag(PAGE, FORM);
  const found = /\saction=\{/.exec(open);
  assert.ok(found, "the form lost its action");
  const action = compile(`(${block(open, found.index + found[0].length - 1).slice(1, -1)})`, ["pressRef", "notesRef", "topicOpen", "topic", "topicFits", "generate", "setTimeout"]);
  const run = (box: string, topicOpen = false, topic = "") => {
    let runs = 0;
    const timers: (() => void)[] = [];
    (action({ current: {} }, { current: { value: box } }, topicOpen, topic, topicFits, () => { runs++; }, (cb: () => void) => { timers.push(cb); }) as () => void)();
    for (const cb of timers) cb();
    return runs;
  };
  assert.equal(run(""), 1, "a press on an empty box before hydration is dropped without a word");
  assert.equal(run("", true, "k"), 0, "an unfit topic now starts a run from the replay");
});

test("the count is said in the reader's language when the press beat the dictionary", () => {
  // A press made before hydration is replayed the moment React lands, which is
  // before the reader's dictionary has: a `text` translated then is English,
  // and stays English on a Sinhala page. The alert translates the number when
  // it draws instead, so the line follows the dictionary in.
  const at = PAGE.indexOf("{error && (");
  assert.ok(at > 0, "the demo's alert moved");
  const p = /<p>\{([^\n]*?error\.text[^\n]*?)\}<\/p>/.exec(PAGE.slice(at));
  assert.ok(p, "the alert's sentence moved");
  const say = compile(`(${p[1]})`, ["error", "t"]);
  let dict = "en";
  const t = (key: string, vars?: { count: number }) => `${dict}:${key}:${vars?.count}`;
  const raised = { text: t("growth.try.needMore", { count: 80 }), aboutNotes: true, needMore: 80 };
  dict = "si";
  assert.equal(say(raised, t), "si:growth.try.needMore:80", "the count is drawn in the language it was raised in, not the reader's");
  assert.equal(say({ text: "a sentence", aboutNotes: false }, t), "a sentence", "the other notices are no longer printed as raised");
});
