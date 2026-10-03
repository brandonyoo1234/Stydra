/**
 * A Generate press made before React has loaded.
 *
 * /try's button is enabled in the prerendered HTML on purpose
 * (tests/try-within-reach.test.ts), and that was only half of what a phone on
 * Slow 4G needed. Enabled is not handled: until the scripts arrive the button
 * has no listener, so a visitor who pasted their notes and pressed it in that
 * window — 6.7 s long, measured on a local production build in w25 — pressed
 * a button that did nothing and said nothing. React's own replay of a click
 * starts once `hydrateRoot` is listening, which is the end of that window, not
 * the start.
 *
 * What React does keep from the start is a submit to a form whose `action` is a
 * function: the server HTML carries a small inline listener that cancels the
 * submit and queues it, and React runs the queued ones through `action` once the
 * form hydrates. So the press sits in such a form, and these check the four
 * things that make that work for this page rather than for a form in general:
 * the button submits that form; a hydrated tap is still `onClick`'s alone; the
 * replay starts a run only for a box or topic the route would take; and it
 * starts it outside the transition an action runs in.
 *
 * The same window swallowed the two doors under it — "No notes on you? Start
 * from a topic" and "See it work on sample notes" — and those are the ones a
 * visitor an advert sent reaches for, having no notes to paste: with an empty
 * box the primary's replay rightly starts nothing, so until w35 that visitor
 * had no control on the page that worked before React did. Each door now sits
 * in a form of its own, and the second half of this file holds them to the
 * same four things, plus the one that is theirs: two of them can be pressed
 * in that window, and only the first is opened.
 *
 * And one thing a replay has that a tap does not: its handler is the one the
 * hydration render made, and on that render the provider's `locale` is still
 * English for everybody. The last part of this file holds the sample to the
 * visitor's language as the page knows it at the press, not as that render did.
 *
 * The page's own handlers are compiled out of its source with the real
 * TypeScript transpiler and called, rather than matched as text, so a mutant
 * that keeps the spelling and changes the decision still fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import ts from "typescript";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";

import { block, src, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { isSubmitEnter } from "../lib/keyboard";
import { topicFits } from "../lib/notes-limits";
import { fpText } from "../lib/i18n/first-paint";
import { isLocale, LOCALES, STORAGE_KEY, type Locale } from "../lib/i18n/config";
import { preHydrationLanguageScript } from "../lib/i18n/pre-hydration";

const PAGE = withoutComments(src("app/try/page.tsx"));
const PRESS = PAGE.indexOf("ref={pressRef}");
const BUTTON = PAGE.lastIndexOf("<button", PRESS);
const FORM = PAGE.lastIndexOf("<form", BUTTON);

/**
 * The `{…}` value of `attr` in the opening tag at `at`, braces off. The name
 * must stand alone: `data-action={…}` is an attribute React leaves on the
 * element and never calls.
 */
function attribute(at: number, attr: string): string {
  const open = tag(PAGE, at);
  const found = new RegExp(`\\s${attr}=\\{`).exec(open);
  assert.ok(found, `the tag at ${at} has no ${attr}={…}`);
  const value = block(open, found.index + found[0].length - 1);
  return value.slice(1, -1);
}

/** An expression from the page, compiled, as a function of the names it closes over. */
function compile(expr: string, names: string[]): (...values: unknown[]) => unknown {
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${expr});`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "the expression didn't compile to a function");
  return exported.make as (...values: unknown[]) => unknown;
}

test("the Generate press submits a form of its own, which draws no box", () => {
  assert.ok(PRESS > 0 && BUTTON > 0, "the Generate press moved");
  assert.ok(FORM > 0 && PAGE.lastIndexOf("</form>", BUTTON) < FORM, "the press is in no form, so a tap before hydration is lost");
  assert.equal(PAGE.slice(tagEnd(PAGE, FORM), BUTTON).trim(), "", "the form holds something ahead of the press");
  const form = tag(PAGE, FORM);
  assert.match(form, /\saction=\{/, "a form with no function action has nothing for React to replay");
  // `display: contents`: the button keeps laying out against the row it was in.
  assert.match(form, /className="contents"/, "the form draws a box of its own, and the button moves");
  assert.match(tag(PAGE, BUTTON), /\btype="submit"/);
  const close = PAGE.indexOf("</button>", PRESS);
  assert.match(PAGE.slice(close + "</button>".length), /^\s*<\/form>/, "the form holds something after the press");
});

test("a hydrated tap is onClick's, and cancels the submit so the action never also runs", () => {
  const onClick = compile(attribute(BUTTON, "onClick"), ["generate"]);
  let runs = 0;
  let prevented = 0;
  const handler = onClick(() => { runs++; }) as (e: { preventDefault(): void }) => void;
  handler({ preventDefault: () => { prevented++; } });
  assert.equal(runs, 1, "a tap on a hydrated button starts no run");
  // Not cancelled, the same tap submits too, and the form's action queues a
  // second run behind the first.
  assert.equal(prevented, 1, "a hydrated tap also submits the form");
});

/** The form's action from the page, run against one state of the page. */
function replay(state: { box: string | null; press: boolean; topicOpen?: boolean; topic?: string }) {
  const action = compile(attribute(FORM, "action"), ["pressRef", "notesRef", "topicOpen", "topic", "topicFits", "generate", "setTimeout"]);
  const timers: (() => void)[] = [];
  let runs = 0;
  const fn = action(
    { current: state.press ? {} : null },
    { current: state.box === null ? null : { value: state.box } },
    state.topicOpen ?? false,
    state.topic ?? "",
    topicFits,
    () => { runs++; },
    (cb: () => void) => { timers.push(cb); },
  ) as () => void;
  fn();
  const beforeTimers = runs;
  for (const cb of timers.splice(0)) cb();
  return { beforeTimers, runs };
}

test("the replayed press runs once, a macrotask after React hands it over", () => {
  const r = replay({ box: "Photosynthesis turns light into chemical energy in the chloroplast.", press: true });
  // Inside the action React is still in the transition it wraps the action
  // in, and `generate` is written for a click: it sets state and flushes.
  assert.equal(r.beforeTimers, 0, "the replay runs inside the action's transition");
  assert.equal(r.runs, 1, "a press made before hydration, with notes in the box, starts no run");
});

// PREMISE UPDATED 2026-10-03 (w41 try-empty-press): an empty box used to make
// the replay return without a word. It goes to `generate` now, as a hydrated
// tap on one does, and `generate` answers it with the count and the caret in
// the box before anything is sent — tests/try-empty-press.test.ts.
test("the replay hands an empty box to generate, which answers it", () => {
  assert.equal(replay({ box: "", press: true }).runs, 1, "a press on an empty box made before hydration is dropped without a word");
  assert.equal(replay({ box: "  \n\t ", press: true }).runs, 1, "a press on a box of whitespace is dropped without a word");
});

test("a topic is held to the route's rule, the way the button is", () => {
  assert.equal(replay({ box: "", press: true, topicOpen: true, topic: "the Krebs cycle" }).runs, 1);
  assert.equal(replay({ box: "", press: true, topicOpen: true, topic: "k" }).runs, 0, "a one-letter topic started a run");
  assert.equal(replay({ box: "notes", press: true, topicOpen: true, topic: " " }).runs, 0, "the box answered for an empty topic");
});

test("no run when the press has gone — the demo turned out to be spent", () => {
  assert.equal(replay({ box: "Photosynthesis turns light into chemical energy.", press: false }).runs, 0);
});

// ── the premise: what React's server HTML keeps before any script loads ────

/**
 * Runs React's inline runtime from `html` in a window with no React in it, and
 * submits the first form. Returns whether the submit was cancelled and what
 * React will find queued on the document when it arrives.
 */
function submitBeforeHydration(html: string) {
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
  const action = /<form[^>]*\baction="([^"]*)"/.exec(html)?.[1]?.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const listeners: ((e: unknown) => void)[] = [];
  const document: Record<string, unknown> = {
    createElement: () => ({ name: "", value: "", parentNode: null as unknown }),
  };
  const parent = {
    insertBefore(node: { parentNode: unknown }) { node.parentNode = parent; },
    removeChild() {},
  };
  const form = { action: action ?? "http://localhost/try", ownerDocument: document };
  const button = { name: "", value: "", parentNode: parent, getAttribute: () => null };
  const sandbox = {
    addEventListener: (type: string, fn: (e: unknown) => void) => { if (type === "submit") listeners.push(fn); },
    document,
    FormData: class {},
  };
  vm.runInNewContext(script, sandbox);
  let prevented = false;
  const event = { defaultPrevented: false, target: form, submitter: button, preventDefault() { prevented = true; } };
  for (const fn of listeners) fn(event);
  const queue = (document.$$reactFormReplay ?? []) as unknown[];
  return { prevented, queued: queue[0] === form && queue[1] === button, listeners: listeners.length };
}

test("React's server HTML keeps a submit made before any script has loaded", () => {
  // The same shape as the page: a function action, a submit button in it.
  const html = renderToString(
    h("div", null, h("form", { action: () => {}, className: "contents" }, h("button", { type: "submit", onClick: () => {} }, "Go"))),
  );
  assert.match(html, /\$\$reactFormReplay/, "this React no longer inlines its form replay");
  const kept = submitBeforeHydration(html);
  assert.equal(kept.listeners, 1);
  assert.equal(kept.prevented, true, "the submit went to the browser, which navigates to the action URL");
  assert.equal(kept.queued, true, "the submit was not queued for React to replay");
});

test("the button the page had before keeps nothing", () => {
  // What shipped until w25: a bare button with an onClick. The HTML has no
  // handler and no script, so there was nothing to hold the tap until React.
  const html = renderToString(h("div", null, h("button", { onClick: () => {}, disabled: false }, "Go")));
  assert.doesNotMatch(html, /<script|\$\$reactFormReplay|onclick/i);
});

// ── the two doors for a visitor with no notes ──────────────────────────────

type Button = { disabled: boolean };
type Door = { name: string; ref: string; run: string; button: number; form: number };

function door(name: string, ref: string, run: string): Door {
  const at = PAGE.indexOf(`ref={${ref}}`);
  assert.ok(at > 0, `the ${name} door lost its ref`);
  const button = PAGE.lastIndexOf("<button", at);
  return { name, ref, run, button, form: PAGE.lastIndexOf("<form", button) };
}

const TOPIC = door("topic", "topicDoorRef", "openTopic");
const SAMPLE = door("sample", "sampleDoorRef", "startSample");
const DOORS = [TOPIC, SAMPLE];

test("each door is the button it was, now submitting a form of its own", () => {
  assert.match(PAGE.slice(TOPIC.button, PAGE.indexOf("</button>", TOPIC.button)), /\{t\("uploads\.topicHint"\)\}/);
  assert.match(PAGE.slice(SAMPLE.button, PAGE.indexOf("</button>", SAMPLE.button)), /\{t\("growth\.try\.sampleCta"\)\}/);
  for (const d of DOORS) {
    assert.ok(d.form > 0 && PAGE.lastIndexOf("</form>", d.button) < d.form, `the ${d.name} door is in no form, so a tap before hydration is lost`);
    assert.equal(PAGE.slice(tagEnd(PAGE, d.form), d.button).trim(), "", `the ${d.name} door's form holds something ahead of it`);
    const form = tag(PAGE, d.form);
    assert.match(form, /\saction=\{/, `the ${d.name} door's form has no function action, so React has nothing to replay`);
    assert.match(form, /className="contents"/, `the ${d.name} door's form draws a box of its own, and the button moves`);
    assert.match(tag(PAGE, d.button), /\btype="submit"/, `the ${d.name} door does not submit its form`);
    const close = PAGE.indexOf("</button>", d.button);
    assert.match(PAGE.slice(close + "</button>".length), /^\s*<\/form>/, `the ${d.name} door's form holds something after it`);
  }
});

test("no form on the page sits inside another", () => {
  // A form in a form is not HTML: the parser drops the inner one, and the
  // press in it would submit the outer — the primary's replay, for a door.
  const opens = [...PAGE.matchAll(/<form\b/g)].map((m) => m.index ?? 0);
  assert.ok(opens.length >= 3, `only ${opens.length} forms found`);
  for (const [i, open] of opens.entries()) {
    const close = PAGE.indexOf("</form>", open);
    assert.ok(close > open, "a form is never closed");
    if (i + 1 < opens.length) assert.ok(opens[i + 1] > close, "a form opens inside another");
  }
});

/** One state of the page, as the doors' handlers see it. */
type State = {
  /** `null`: the button is not drawn. */
  topicButton?: Button | null;
  sampleButton?: Button | null;
  box?: string | null;
  taken?: boolean;
  attempted?: boolean;
};

function page(state: State = {}) {
  const timers: (() => void)[] = [];
  const runs = { openTopic: 0, startSample: 0 };
  const doorTaken = { current: state.taken ?? false };
  const values: Record<string, unknown> = {
    doorTaken,
    attempted: { current: state.attempted ?? false },
    topicDoorRef: { current: state.topicButton === undefined ? { disabled: false } : state.topicButton },
    sampleDoorRef: { current: state.sampleButton === undefined ? { disabled: false } : state.sampleButton },
    notesRef: { current: state.box === null ? null : { value: state.box ?? "" } },
    openTopic: () => { runs.openTopic++; },
    startSample: () => { runs.startSample++; },
    setTimeout: (cb: () => void) => { timers.push(cb); },
  };
  const names = Object.keys(values);
  const make = (d: Door, attr: string) => compile(attribute(d[attr === "action" ? "form" : "button"], attr), names)(...names.map((n) => values[n]));
  return {
    runs,
    doorTaken,
    /** React handing over a press made before it loaded. */
    replay: (d: Door) => (make(d, "action") as () => void)(),
    /** A tap on the hydrated button; returns how often it cancelled the submit. */
    tap: (d: Door) => {
      let prevented = 0;
      (make(d, "onClick") as (e: { preventDefault(): void }) => void)({ preventDefault: () => { prevented++; } });
      return prevented;
    },
    flush: () => { for (const cb of timers.splice(0)) cb(); },
  };
}

const ran = (p: ReturnType<typeof page>, d: Door) => p.runs[d.run as "openTopic" | "startSample"];

test("a hydrated tap on a door is onClick's, and cancels the submit", () => {
  for (const d of DOORS) {
    const p = page();
    assert.equal(p.tap(d), 1, `a hydrated tap on the ${d.name} door also submits its form`);
    assert.equal(ran(p, d), 1, `a hydrated tap on the ${d.name} door opens nothing`);
    p.flush();
    assert.equal(ran(p, d), 1, `a hydrated tap on the ${d.name} door left something queued`);
  }
});

test("a door pressed before React opens once, a macrotask after React hands it over", () => {
  for (const d of DOORS) {
    const p = page();
    p.replay(d);
    assert.equal(ran(p, d), 0, `the ${d.name} door's replay runs inside the action's transition`);
    p.flush();
    assert.equal(ran(p, d), 1, `a press on the ${d.name} door made before hydration opens nothing`);
    assert.deepEqual(p.runs, { openTopic: 0, startSample: 0, [d.run]: 1 });
  }
});

test("the replay asks the button: gone or disabled is no press", () => {
  for (const d of DOORS) {
    const key = d === TOPIC ? "topicButton" : "sampleButton";
    const gone = page({ [key]: null });
    gone.replay(d); gone.flush();
    assert.equal(ran(gone, d), 0, `the ${d.name} door opened with its button off the screen`);
    const off = page({ [key]: { disabled: true } });
    off.replay(d); off.flush();
    assert.equal(ran(off, d), 0, `the ${d.name} door opened through a disabled button`);
  }
});

test("no replay once a run has begun, or once either door has been opened", () => {
  for (const d of DOORS) {
    const running = page({ attempted: true });
    running.replay(d); running.flush();
    assert.equal(ran(running, d), 0, `the ${d.name} door opened over a run already started`);
    const taken = page({ taken: true });
    taken.replay(d); taken.flush();
    assert.equal(ran(taken, d), 0, `the ${d.name} door opened after the other one`);
  }
});

test("both doors pressed before React: the first is opened, the second is dropped", () => {
  // Both timers run before React has drawn what the first one did, so neither
  // button can answer for the other yet.
  for (const [first, second] of [[TOPIC, SAMPLE], [SAMPLE, TOPIC]]) {
    const p = page();
    p.replay(first); p.replay(second);
    p.flush();
    assert.equal(ran(p, first), 1);
    assert.equal(ran(p, second), 0, `the ${second.name} door opened behind the ${first.name} door`);
  }
});

test("a tap that lands between React arriving and the replay's turn is not doubled", () => {
  for (const d of DOORS) {
    const p = page();
    p.replay(d);
    p.tap(d);
    p.flush();
    assert.equal(ran(p, d), 1, `the ${d.name} door ran twice for a replay and a tap`);
  }
  // And the other way round, across doors: the sample tapped, the topic replayed.
  const p = page();
  p.replay(TOPIC);
  p.tap(SAMPLE);
  p.flush();
  assert.deepEqual(p.runs, { openTopic: 0, startSample: 1 });
});

test("the sample's replay never writes over a box with something in it", () => {
  // The button is drawn for an empty `notes`; the box can be ahead of the state.
  const typed = page({ box: "ATP is made in the mitochondria" });
  typed.replay(SAMPLE); typed.flush();
  assert.equal(typed.runs.startSample, 0, "the sample replaced notes typed before React loaded");
  for (const box of ["", "  \n\t ", null]) {
    const empty = page({ box });
    empty.replay(SAMPLE); empty.flush();
    assert.equal(empty.runs.startSample, 1, `the sample did not run for a box of ${JSON.stringify(box)}`);
  }
  // The topic line does not fill the box, and is offered whatever is in it.
  const topic = page({ box: "ATP is made in the mitochondria" });
  topic.replay(TOPIC); topic.flush();
  assert.equal(topic.runs.openTopic, 1);
});

test("what a door runs is what its button always ran, and the sample still costs nothing", () => {
  const body = (name: string) => {
    const at = PAGE.indexOf(`function ${name}()`);
    assert.ok(at > 0, `${name} is gone`);
    return block(PAGE, PAGE.indexOf("{", at));
  };
  const topic = body("openTopic");
  assert.match(topic, /setTopicOpen\(true\)/);
  assert.match(topic, /setError\(noticeSurvivingEdit\)/);
  const sample = body("startSample");
  assert.match(sample, /setNotes\(pastedSample\.current\)/);
  assert.match(sample, /await sample\(lang\)/, "the sample no longer goes through its single-flight");
  assert.doesNotMatch(sample, /fetch|\/api\/|generate\(/, "the sample button reaches the route");
});

// ── the language of a press older than the page's answer ───────────────────

/** `function name(…) {…}` from the page, as an expression `compile` takes. */
function declared(name: string): string {
  const at = PAGE.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} is gone`);
  return `(${PAGE.slice(at, PAGE.indexOf("{", at))}${block(PAGE, PAGE.indexOf("{", at))})`;
}

/** A document whose <html> says `lang`; `undefined` is a document that throws. */
function documentSaying(lang: string | null | undefined) {
  if (lang === undefined) return { get documentElement(): never { throw new Error("no document"); } };
  return { documentElement: { getAttribute: (name: string) => (name === "data-lang" ? lang : null) } };
}

const readerLocaleOn = (doc: unknown) =>
  compile(declared("readerLocale"), ["document", "isLocale"])(doc, isLocale) as (fallback: Locale) => Locale;

/**
 * `startSample` as one render made it — `closed` is the `locale` that render
 * closed over — pressed on a page whose <html> says `said`.
 */
async function pressSample(closed: Locale, said: string | null | undefined) {
  const seen = { notes: [] as unknown[], pack: [] as unknown[][], box: [] as unknown[] };
  const start = compile(declared("startSample"), ["locale", "readerLocale", "sampleNotes", "SAMPLE", "pastedSample", "setNotes", "setError", "sample"])(
    closed,
    readerLocaleOn(documentSaying(said)),
    async (l: Locale) => { seen.notes.push(l); return l === "en" ? null : `notes in ${l}`; },
    "notes in en",
    { current: "" },
    (text: unknown) => { seen.box.push(text); },
    () => {},
    async (...args: unknown[]) => { seen.pack.push(args); },
  ) as () => void;
  start();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  return seen;
}

test("a replayed sample is in the visitor's language, not the one its render closed over", async () => {
  // The replay: made on the hydration render (`locale` is English), run on a
  // page the head script has already marked with the visitor's own.
  for (const l of LOCALES) {
    const seen = await pressSample("en", l);
    assert.deepEqual(seen.notes, [l], `a ${l} visitor's replayed sample fetched other notes`);
    assert.deepEqual(seen.box, [`notes in ${l}`], `a ${l} visitor's replayed sample pasted other notes`);
    assert.deepEqual(seen.pack, [[l]], `a ${l} visitor's replayed sample built another language's deck`);
  }
  // And the other way: a render that closed over Korean, on a page since
  // switched to English with the picker.
  assert.deepEqual((await pressSample("ko", "en")).pack, [["en"]]);
});

test("a page that names no language we ship leaves the sample with the render's own", async () => {
  for (const said of [null, "", "xx", "KO", undefined]) {
    const seen = await pressSample("ko", said);
    assert.deepEqual([seen.notes, seen.pack], [["ko"], [["ko"]]], `<html data-lang=${JSON.stringify(said)}> changed the sample's language`);
  }
});

test("what the press reads is what the head script wrote before React", () => {
  // The premise of reading <html>: the script in every response has already
  // answered, from storage, by the time anything can be tapped.
  for (const l of LOCALES) {
    const attrs: Record<string, string> = {};
    vm.runInNewContext(preHydrationLanguageScript(), {
      location: { search: "", pathname: "/try" },
      localStorage: { getItem: (k: string) => (k === STORAGE_KEY ? l : null), setItem() {} },
      navigator: { language: "en-US" },
      URLSearchParams,
      document: { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } },
    });
    const read = readerLocaleOn({ documentElement: { getAttribute: (k: string) => attrs[k] ?? null } });
    assert.equal(read("en"), l, `a visitor whose stored language is ${l} is read as another`);
  }
});

test("the sample's own event carries the visitor's language too", () => {
  const at = PAGE.indexOf("async function runSample(");
  assert.ok(at > 0, "runSample is gone");
  const body = block(PAGE, PAGE.indexOf("{", PAGE.indexOf(")", at)));
  const tracked = /track\("demo_sample", (\{[^}]*\})\)/.exec(body)?.[1];
  assert.equal(tracked, "{ locale: readerLocale(locale) }", "demo_sample is recorded in the language of the render that made the handler");
});

/* ── The photo control ────────────────────────────────────────────────────── */

/**
 * "Notes on paper? Use a photo instead" was the one control in that window the
 * forms above could not carry. It was a button whose listener clicked a hidden
 * file input, and a picker can only be opened inside the tap that asked for it:
 * a replay a macrotask later, the way the doors do it, is a `click()` with no
 * user activation behind it, which a browser drops. Measured on a local
 * production build at Slow 4G, a tap 300 ms after the control was drawn opened
 * nothing — on the action one of the two adverts shows.
 *
 * So it is a `<label>` for the input. A label opens its input's picker natively,
 * from the server's HTML, with no script on the page. What is left for React is
 * the photograph: a file chosen before hydration fires its `change` at nobody,
 * and an effect reads it off the input once the page is there.
 */
const PHOTO_INPUT = PAGE.indexOf("<input", PAGE.search(/!realPackOnScreen && !spentSlot && \(\s*<>\s*<input/));
const PHOTO = PAGE.lastIndexOf("<label", PAGE.indexOf('{reading ? t("growth.try.photoReading")'));
const hasAttr = (open: string, attr: string) => new RegExp(`\\s${attr}=`).test(open);

test("the photo control is a label for the file input, with no listener to wait for", () => {
  const input = tag(PAGE, PHOTO_INPUT);
  assert.match(input, /\sid="try-photo"/);
  assert.match(input, /\stype="file"/);
  assert.ok(PHOTO > PHOTO_INPUT, "the photo control is not a label");
  const label = tag(PAGE, PHOTO);
  assert.match(label, /\shtmlFor="try-photo"/, "the label is not bound to the input");
  // A click listener is what the button had, and what a tap before hydration
  // never reached. One here would also open the picker a second time.
  assert.ok(!hasAttr(label, "onClick"), "the label opens the picker from a listener again");
  assert.equal(PAGE.split('id="try-photo"').length - 1, 1, "two elements answer to try-photo");
});

/** The label as the page wrote it, rendered for one state of the two it reads. */
function photoLabel(streaming: boolean, reading: boolean): { html: string; cls: string } {
  const jsx = ts.transpileModule(`${tag(PAGE, PHOTO)}>x</label>`, {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
  }).outputText.trim().replace(/;$/, "");
  // `fpText`: the label carries its first-paint mark (lib/i18n/first-paint.ts).
  const make = compile(jsx, ["React", "streaming", "reading", "photoRef", "fpText"]);
  const html = renderToString(make({ createElement: h }, streaming, reading, { current: null }, fpText) as ReturnType<typeof h>);
  return { html, cls: /\sclass="([^"]*)"/.exec(html)?.[1] ?? "" };
}

test("React's server HTML is a label a tap opens: bound, enabled, a button to a screen reader", () => {
  // The way the prerender has it: nothing running, nothing being read.
  const { html, cls } = photoLabel(false, false);
  assert.match(html, /^<label[^>]*\sfor="try-photo"/);
  assert.match(html, /^<label[^>]*\srole="button"/);
  assert.match(html, /^<label[^>]*\stabindex="0"/i);
  assert.match(html, /^<label[^>]*\saria-disabled="false"/);
  assert.ok(!/(?:^|\s)pointer-events-none(?:\s|$)/.test(cls), `the prerendered label takes no pointer: ${cls}`);
  assert.match(cls, /(?:^|\s)min-h-11(?:\s|$)/, "the label is under 44 px");
  // A label is inline, and `min-height` and `w-full` do nothing to an inline box.
  assert.match(cls, /(?:^|\s)inline-flex(?:\s|$)/);
});

test("while a photo is being read or a pack built, the label says so and takes no tap", () => {
  for (const [streaming, reading] of [[false, true], [true, false]] as const) {
    const { html, cls } = photoLabel(streaming, reading);
    assert.match(html, /^<label[^>]*\saria-disabled="true"/, "busy is not said");
    // Tied to the attribute above rather than to a second reading of the
    // state: Tailwind's `aria-disabled:` is `[aria-disabled="true"]`.
    assert.match(cls, /(?:^|\s)aria-disabled:pointer-events-none(?:\s|$)/, `a tap opens the picker while ${reading ? "a photo is being read" : "a pack is being built"}`);
  }
});

test("Enter and Space open the picker as they did on the button, and not while busy", () => {
  const press = (key: string, streaming: boolean, reading: boolean) => {
    let clicks = 0, prevented = 0;
    const onKeyDown = compile(attribute(PHOTO, "onKeyDown"), ["streaming", "reading", "photoRef", "isSubmitEnter"])(streaming, reading, { current: { click: () => { clicks++; } } }, isSubmitEnter) as (e: unknown) => void;
    onKeyDown({ key, preventDefault: () => { prevented++; } });
    return { clicks, prevented };
  };
  assert.deepEqual(press("Enter", false, false), { clicks: 1, prevented: 1 });
  // Prevented, or Space scrolls the page under the picker.
  assert.deepEqual(press(" ", false, false), { clicks: 1, prevented: 1 });
  assert.deepEqual(press("Tab", false, false), { clicks: 0, prevented: 0 });
  assert.deepEqual(press("a", false, false), { clicks: 0, prevented: 0 });
  assert.equal(press("Enter", false, true).clicks, 0, "Enter opens the picker while a photo is being read");
  assert.equal(press(" ", true, false).clicks, 0, "Space opens the picker while a pack is being built");
});

/** The effect that reads a photograph chosen before hydration, compiled out of the page. */
function earlyPhoto(input: { files: unknown[]; value: string } | null, spent = false) {
  const call = PAGE.indexOf("void photo(file);");
  assert.ok(call > 0, "nothing reads a photograph off the input at mount");
  const at = PAGE.lastIndexOf("useEffect(() => {", call);
  const open = PAGE.indexOf("{", at);
  const body = block(PAGE, open);
  assert.ok(body.includes("void photo(file);"), "the read is not inside the effect found");
  assert.match(PAGE.slice(open + body.length, open + body.length + 20), /^, \[photo\]\);/, "the effect re-runs on something other than the stable `photo`");
  const read: unknown[] = [];
  const effect = compile(`() => ${body}`, ["photoRef", "photo", "demoSpent"])({ current: input }, (f: unknown) => { read.push(f); return Promise.resolve(); }, () => spent) as () => void;
  return { effect, read };
}

test("a photograph chosen before React had loaded is read once it has, exactly once", () => {
  const file = { name: "page.jpg" };
  // What a browser does when `value` is emptied: the selection goes with it.
  const input = {
    files: [file] as unknown[],
    get value() { return this.files.length ? "C:\\fakepath\\page.jpg" : ""; },
    set value(v: string) { if (v === "") this.files = []; },
  };
  const { effect, read } = earlyPhoto(input);
  effect();
  assert.deepEqual(read, [file], "the photograph left on the input at hydration is never read");
  // A second run of the effect — strict mode, or a remount — finds it taken.
  effect();
  assert.equal(read.length, 1, "the same photograph is sent twice");
  assert.equal(input.files.length, 0, "the input still holds the file, so the same photo picked again fires no change");
});

test("nothing chosen, no input, or a spent demo: no read", () => {
  for (const input of [null, { files: [], value: "" }]) {
    const { effect, read } = earlyPhoto(input);
    effect();
    assert.equal(read.length, 0);
  }
  const { effect, read } = earlyPhoto({ files: [{ name: "page.jpg" }], value: "x" }, true);
  effect();
  assert.equal(read.length, 0, "a vision call for a box nothing will build from");
});

test("both ways in share one guard, so a photograph is never read twice at once", () => {
  assert.match(PAGE, /const photo = useSingleFlight\(runPhoto\);/);
  assert.match(tag(PAGE, PHOTO_INPUT), /if \(file\) void photo\(file\);/, "the input's change goes round the guard");
  assert.equal(PAGE.split(/\brunPhoto\b/).length - 1, 2, "something calls runPhoto past the guard");
});
