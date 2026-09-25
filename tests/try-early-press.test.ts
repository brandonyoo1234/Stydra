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
import { topicFits } from "../lib/notes-limits";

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

test("the replay reads the box, and an empty one starts nothing", () => {
  assert.equal(replay({ box: "", press: true }).runs, 0, "an empty box started a run");
  assert.equal(replay({ box: "  \n\t ", press: true }).runs, 0, "a box of whitespace started a run");
  assert.equal(replay({ box: null, press: true }).runs, 0, "no box at all started a run");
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
