/**
 * The sample's session summary asks the sampler with no pack what they study.
 *
 * Its way on was one button to /upload's notes box, and without /try's notes
 * in the browser that box is empty and wants 200 characters. On 2026-09-25 a
 * paid signup rated fifteen of the sample's sixteen cards, pressed it, reached
 * the empty box and left. Onboarding had already answered the same problem for
 * a new account with a one-line "What are you studying?" that /upload builds
 * from straight away, so the summary asks that — components/TopicStart — and
 * keeps the notes box one tap under it.
 *
 * Run, not read, wherever running is possible: the page's own `summaryBridge`
 * compiled and handed each answer of the `ownsOtherPack` read; the component
 * rendered; its press handed the real lib/pending-topic behind a fake
 * localStorage; its `disabled` evaluated against the real `topicFits`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createElement, useState, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import Link from "next/link";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PRESS_GRACE_MS, TopicStart, startFromTopic, startOnce, watchPress, type PressWatch } from "../components/TopicStart";
import { holdBridge, useHeldBridge } from "../lib/held-bridge";
import { isSubmitEnter } from "../lib/keyboard";
import { TOPIC_MAX_CHARS, topicFits } from "../lib/notes-limits";
import { takePendingTopic } from "../lib/pending-topic";
import { block, blockEnd, closeParen, guardsAt, src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const USER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";
const SUBJECT = "AP Biology: cell respiration";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));
const COMPONENT = withoutComments(src("components/TopicStart.tsx"));

/** A localStorage that can be told to refuse, as a private window does. */
function installStorage(): { store: Map<string, string>; fail: (on: boolean) => void } {
  const store = new Map<string, string>();
  let failing = false;
  const guard = () => {
    if (failing) throw new DOMException("denied", "SecurityError");
  };
  const fake = {
    getItem: (k: string) => (guard(), store.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void store.set(k, String(v))),
    removeItem: (k: string) => (guard(), void store.delete(k)),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failing = on) };
}

/** A source expression, TSX allowed, compiled as a function of the names it closes over. */
function compile(expr: string, names: string[]): (...values: unknown[]) => unknown {
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${expr});`, {
    fileName: "expression.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "the expression didn't compile to a function");
  return exported.make as (...values: unknown[]) => unknown;
}

/** The `{…}` value of `attr` on the first `<element` in the component, braces off. */
function attribute(element: string, attr: string): string {
  const at = COMPONENT.indexOf(`<${element}`);
  assert.ok(at >= 0, `TopicStart draws no <${element}>`);
  const open = tag(COMPONENT, at);
  const found = new RegExp(`\\s${attr}=\\{`).exec(open);
  assert.ok(found, `TopicStart's <${element}> has no ${attr}={…}`);
  return block(open, found.index + found[0].length - 1).slice(1, -1);
}

/** The initialiser of `const <name> = …;` in `source`, braces and parentheses balanced. */
function initialiser(source: string, name: string): string {
  const start = source.indexOf(`const ${name} = `);
  assert.ok(start >= 0, `\`${name}\` is gone`);
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === "(" || c === "{") depth++;
    else if (c === ")" || c === "}") depth--;
    else if (c === ";" && depth === 0) return source.slice(start + `const ${name} = `.length, i);
  }
  throw new Error(`\`${name}\` never ends`);
}

// ── 1. Who gets the question ────────────────────────────────────────────────

const t = (key: string) => key;
const React = { createElement };
const asksFor = compile(initialiser(PAGE, "summaryAsksTopic"), ["isSample", "isOwner", "ownsOtherPack"]);
const asks = (isSample: boolean, isOwner: boolean, ownsOtherPack: boolean | null) =>
  asksFor(isSample, isOwner, ownsOtherPack) as boolean;
const bridgeFor = compile(initialiser(PAGE, "summaryBridge"),
  ["summaryAsksTopic", "isSample", "isOwner", "userId", "t", "TopicStart", "Link", "React"]);
const bridge = (isSample: boolean, isOwner: boolean, ownsOtherPack: boolean | null) =>
  bridgeFor(asks(isSample, isOwner, ownsOtherPack), isSample, isOwner, USER, t, TopicStart, Link, React) as
    ReactElement<Record<string, unknown>> | null;

/** What every sampler got before, and what everyone but the first-timer still gets. */
function assertTodaysLink(el: ReactElement<Record<string, unknown>> | null, who: string) {
  assert.ok(el, `${who}: the summary leads nowhere`);
  assert.equal(el.type, "div", `${who}: ${String(el.type)}`);
  assert.equal(el.props.className, "flex justify-center", `${who}: the link lost its centred row`);
  const link = el.props.children as ReactElement<Record<string, unknown>>;
  assert.equal(link.type, Link, `${who}: no longer a link`);
  assert.equal(link.props.href, "/upload?draft=try", `${who}: the link goes somewhere else`);
  assert.equal(link.props.className, "btn-glow inline-flex px-5 py-2.5 text-sm", `${who}: the link changed`);
  assert.equal(link.props.children, "pack.createNewPack", `${who}: the link says something else`);
  assert.equal(link.props.target, undefined, `${who}: the link opens a new tab`);
}

test("the sampler who owns no other pack is asked what they study; everyone else keeps today's link", () => {
  const first = bridge(true, true, false);
  assert.ok(first, "the sampler with no pack is shown nothing");
  assert.equal(first.type, TopicStart, "the sampler with no pack is not asked what they are studying");
  assert.deepEqual(first.props, { userId: USER }, "the question is asked for somebody else's account");

  // A library of their own, and a read that has not answered or failed: the
  // form builds "my first pack", which is not a thing to say to either.
  assertTodaysLink(bridge(true, true, true), "a sampler with packs of their own");
  assertTodaysLink(bridge(true, true, null), "a sampler the read has not answered for");

  // A classmate on a shared sample, and every pack that is not the sample.
  for (const ownsOtherPack of [false, true, null]) {
    assert.equal(bridge(true, false, ownsOtherPack), null, "a classmate studying a shared sample is asked");
    assert.equal(bridge(false, true, ownsOtherPack), null, "a pack that is not the sample is asked");
  }

  // What the overlays are told alongside, so they make room for the question:
  // true exactly when the node is the question, for every reader.
  for (const isSample of [true, false]) {
    for (const isOwner of [true, false]) {
      for (const ownsOtherPack of [false, true, null]) {
        const el = bridge(isSample, isOwner, ownsOtherPack);
        assert.equal(asks(isSample, isOwner, ownsOtherPack) === true, el !== null && el.type === TopicStart,
          `summaryAsksTopic and summaryBridge disagree for ${JSON.stringify({ isSample, isOwner, ownsOtherPack })}`);
      }
    }
  }
});

/** TopicStart as the server draws it, before anything is typed. */
function drawn(): string {
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return renderToString(createElement(AppRouterContext.Provider, { value: router as never },
    createElement(TopicStart, { userId: USER })));
}

test("the question is onboarding's: a labelled one-line box, a button named for what it does, and the notes box under them", () => {
  const html = drawn();
  const input = /<input [^>]*>/.exec(html)?.[0];
  assert.ok(input, "no box to type the subject in");
  const id = /\sid="([^"]+)"/.exec(input)?.[1];
  assert.ok(id, "the box has no id for its label to name");
  const label = new RegExp(`<label [^>]*for="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>uploads\\.topicLabel</label>`);
  assert.match(html, label, "the box is not labelled \"What are you studying?\"");
  assert.match(input, /\stype="text"/);
  assert.match(input, /\splaceholder="uploads\.topicPlaceholder"/, "the box lost its example");
  assert.match(input, new RegExp(`\\smaxLength="${TOPIC_MAX_CHARS}"`), "the box takes more than the route does");
  assert.match(input, /\senterKeyHint="go"/i);
  assert.doesNotMatch(input, /\sautofocus/i, "a phone raises its keyboard over the summary");

  // An arrow beside the box, named by onboarding's words: "Build my first
  // pack on this" does not fit beside a box at 320 wide — see the fold test.
  const button = /<button [^>]*>([\s\S]*?)<\/button>/.exec(html);
  assert.ok(button, "no button builds from the subject");
  const [open] = /<button [^>]*>/.exec(button[0])!;
  assert.match(open, /\saria-label="onboarding\.buildFromTopic"/, "the button is not named for what it does");
  assert.match(open, /\stype="button"/);
  assert.match(open, /\sdisabled=""/, "the button is live before anything is typed");
  assert.match(button[1], /^<svg [^>]*aria-hidden="true"[^>]*>/, "the arrow is read out on top of the button's name");
  assert.doesNotMatch(button[1].replace(/<svg[\s\S]*<\/svg>/, ""), /\S/, "the button draws words its name doesn't say");
  assert.ok(html.indexOf(input) < html.indexOf(button[0]), "the button is before the box");

  const notes = /<a [^>]*>pack\.haveNotesToPaste<\/a>/.exec(html)?.[0];
  assert.ok(notes, "the student with notes has no way to the notes box");
  assert.match(notes, /\shref="\/upload\?draft=try"/, "the notes link goes somewhere else");
  assert.doesNotMatch(notes, /\starget=/, "the notes link opens a new tab");
  assert.ok(html.indexOf(button[0]) < html.indexOf(notes), "the notes link is above the button");
});

// ── 2. The press ────────────────────────────────────────────────────────────

/** Anything of the subject in an address: the whole of it, encoded, or a word. */
function carriesSubject(url: string, subject: string): boolean {
  const words = subject.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const lower = decodeURIComponent(url.replace(/\+/g, " ")).toLowerCase();
  return lower.includes(subject.trim().toLowerCase()) || words.some((w) => lower.includes(w.toLowerCase()));
}

test("a press stashes the subject for the account and goes to /upload?draft=topic, with no subject in the address", () => {
  installStorage();
  const pushed: string[] = [];
  startFromTopic(USER, `  ${SUBJECT}  `, (to) => void pushed.push(to));
  assert.deepEqual(pushed, ["/upload?draft=topic"], "the press goes somewhere /upload does not build from");
  for (const url of pushed) assert.ok(!carriesSubject(url, SUBJECT), `the subject is in the address: ${url}`);
  // What /upload will take, and for this account only.
  assert.equal(takePendingTopic("b1946ac9-2eb1-4a7d-9c6e-9f1a7a2b3c4d"), null, "the subject is waiting for another account");
  assert.equal(takePendingTopic(USER), SUBJECT, "the subject is not waiting at /upload");
});

test("a stash the browser will not keep sends them to plain /upload, and a subject the route refuses goes nowhere", () => {
  const storage = installStorage();
  storage.fail(true);
  const refused: string[] = [];
  startFromTopic(USER, SUBJECT, (to) => void refused.push(to));
  assert.deepEqual(refused, ["/upload"], "a mark with nothing behind it");
  storage.fail(false);

  const noAccount: string[] = [];
  startFromTopic(null, SUBJECT, (to) => void noAccount.push(to));
  assert.deepEqual(noAccount, ["/upload"], "a subject stashed for nobody");

  for (const topic of ["", "a", "   ", "x".repeat(TOPIC_MAX_CHARS + 1)]) {
    const pushed: string[] = [];
    startFromTopic(USER, topic, (to) => void pushed.push(to));
    assert.deepEqual(pushed, [], `${JSON.stringify(topic.slice(0, 8))} left the page`);
  }
  assert.equal(storage.store.size, 0, "a refused subject was stashed");
});

test("the button and Enter both run the component's press, which is startFromTopic on the typed subject", () => {
  installStorage();
  const pushed: string[] = [];
  const router = { push: (to: string) => void pushed.push(to) };
  const build = compile(initialiser(COMPONENT, "build"), ["startOnce", "leaving", "userId", "topic", "router", "setGoing"])(
    startOnce, { current: false }, USER, SUBJECT, router, () => {}) as () => void;
  build();
  assert.deepEqual(pushed, ["/upload?draft=topic"]);
  assert.equal(takePendingTopic(USER), SUBJECT, "the press stashed something other than what was typed");

  assert.equal(attribute("button", "onClick").trim(), "build", "the button does something other than the press");

  // Enter as the button: only with a subject the button would take, never an
  // input method's Enter.
  const onKeyDown = compile(attribute("input", "onKeyDown"), ["isSubmitEnter", "topicFits", "topic", "build"]);
  const runs = (topic: string, e: Record<string, unknown>) => {
    let n = 0;
    (onKeyDown(isSubmitEnter, topicFits, topic, () => void n++) as (e: unknown) => void)(e);
    return n;
  };
  assert.equal(runs(SUBJECT, { key: "Enter" }), 1, "Enter doesn't build");
  assert.equal(runs("a", { key: "Enter" }), 0, "Enter builds from a subject the button refuses");
  assert.equal(runs(SUBJECT, { key: "Enter", nativeEvent: { isComposing: true } }), 0, "an input method's Enter builds");
  assert.equal(runs(SUBJECT, { key: "Enter", keyCode: 229 }), 0, "an input method's Enter builds");
  assert.equal(runs(SUBJECT, { key: "a" }), 0);

  // The component changes the address in one place, with a string handed to
  // it, and never builds an address of its own.
  const navigations = COMPONENT.match(/\brouter\.(?:push|replace)\([^)]*\)/g) ?? [];
  assert.deepEqual(navigations, ["router.push(to)"]);
  for (const template of COMPONENT.match(/`[^`]*`/g) ?? []) {
    assert.doesNotMatch(template, /upload|draft|topic/i, `an address built in a template: ${template}`);
  }
  assert.doesNotMatch(COMPONENT, /href=\{/, "a link built from something");
});

// ── 3. The button waits for a subject the route will take ────────────────────

test("the button is disabled for every subject topicFits refuses, and only those, until a press leaves", () => {
  const disabled = compile(attribute("button", "disabled"), ["going", "topicFits", "topic"]);
  const cases = ["", "a", "   ", " a ", "x".repeat(TOPIC_MAX_CHARS + 1), "ab", " ab ", SUBJECT, "x".repeat(TOPIC_MAX_CHARS)];
  for (const topic of cases) {
    assert.equal(disabled(false, topicFits, topic), !topicFits(topic), `${JSON.stringify(topic.slice(0, 12))} (${topic.length})`);
    assert.equal(disabled(true, topicFits, topic), true, `a live button while the press is leaving, for ${JSON.stringify(topic.slice(0, 12))}`);
  }
  // And the table above covers both answers, or it proves nothing.
  assert.deepEqual(new Set(cases.map((c) => topicFits(c))), new Set([true, false]));
  for (const refused of ["", "a", "   ", " a ", "x".repeat(TOPIC_MAX_CHARS + 1)]) {
    assert.equal(disabled(false, topicFits, refused), true, `a live button for ${JSON.stringify(refused.slice(0, 12))}`);
  }
});

// ── 3b. One press leaves ────────────────────────────────────────────────────

test("a double tap stashes once and pushes once, and the button stays off after the press that left", () => {
  const storage = installStorage();
  let stashes = 0;
  const setItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (k: string, v: string) => (stashes++, setItem(k, v));
  const pushed: string[] = [];
  const going: boolean[] = [];
  const router = { push: (to: string) => void pushed.push(to) };
  const build = compile(initialiser(COMPONENT, "build"), ["startOnce", "leaving", "userId", "topic", "router", "setGoing"])(
    startOnce, { current: false }, USER, SUBJECT, router, (v: boolean) => void going.push(v)) as () => void;
  // Measured on main: `build(); build()` was two stashes and
  // ["/upload?draft=topic", "/upload?draft=topic"].
  build();
  build();
  build();
  assert.deepEqual(pushed, ["/upload?draft=topic"], "a double tap opened /upload twice");
  assert.equal(stashes, 1, "a double tap stashed the subject twice");
  assert.deepEqual(going, [true], "the button did not go off with the press that left");
  assert.equal(storage.store.size, 1);
});

test("a press that does not leave lets go, so the next one can", () => {
  const storage = installStorage();
  const held = { current: false };

  // A subject the route refuses goes nowhere, and holds nothing.
  assert.equal(startOnce(held, USER, "a", () => assert.fail("a refused subject left")), false);
  assert.equal(held.current, false, "a refused subject held the press");

  // A push that throws: the throw reaches the page, and the press is free.
  assert.throws(() => startOnce(held, USER, SUBJECT, () => { throw new Error("push failed"); }), /push failed/);
  assert.equal(held.current, false, "a push that threw left the button dead");

  // A stash the browser refuses still goes, to plain /upload, and holds.
  storage.fail(true);
  const pushed: string[] = [];
  assert.equal(startOnce(held, USER, SUBJECT, (to) => void pushed.push(to)), true);
  assert.equal(startOnce(held, USER, SUBJECT, (to) => void pushed.push(to)), false);
  assert.deepEqual(pushed, ["/upload"], "a refused stash went nowhere, or went twice");
  storage.fail(false);

  // Back to the page as the browser kept it frees the press, and nothing else does.
  const effect = COMPONENT.slice(COMPONENT.indexOf("useEffect("), COMPONENT.indexOf("return (\n"));
  assert.match(effect, /addEventListener\("pageshow", back\)/, "Back into a kept page leaves the button off for good");
  assert.match(effect, /removeEventListener\("pageshow", back\)/);
  const back = compile(initialiser(effect, "back"), ["leaving", "setGoing"]);
  const leaving = { current: true };
  const set: boolean[] = [];
  const onShow = back(leaving, (v: boolean) => void set.push(v)) as (e: { persisted: boolean }) => void;
  onShow({ persisted: false });
  assert.deepEqual([leaving.current, set], [true, []], "a fresh page load freed a press that is leaving");
  onShow({ persisted: true });
  assert.deepEqual([leaving.current, set], [false, [false]], "Back into the kept page left the press held");
});

/**
 * A window a press is watched through, driven by hand: the address, the
 * traverses (Back and Forward are both a `popstate`), and a clock.
 */
function pressWindow(path: string) {
  const pops = new Set<() => void>();
  const timers: { fn: () => void; at: number; live: boolean }[] = [];
  let now = 0;
  const at = { path };
  const w = {
    get path() {
      return at.path;
    },
    set path(to: string) {
      at.path = to;
    },
    watch: {
      path: () => at.path,
      onPop: (fn) => {
        pops.add(fn);
        return () => void pops.delete(fn);
      },
      later: (fn, ms) => {
        const timer = { fn, at: now + ms, live: true };
        timers.push(timer);
        return () => void (timer.live = false);
      },
    } satisfies PressWatch,
    pop: () => [...pops].forEach((fn) => fn()),
    advance: (ms: number) => {
      now += ms;
      for (const timer of timers) {
        if (timer.live && timer.at <= now) {
          timer.live = false;
          timer.fn();
        }
      }
    },
    listening: () => pops.size + timers.filter((timer) => timer.live).length,
  };
  return w;
}

/**
 * The component's own press and its own `going` effect, run against `w`: the
 * `build` it binds to the button, and the effect's body compiled from the
 * source and re-run, cleanup first, whenever `going` changes — `[going]` is
 * its dependency list, which is checked here too.
 */
function pressScreen(w: ReturnType<typeof pressWindow>) {
  const at = COMPONENT.search(/useEffect\(\(\) => \{\s*if \(!going\) return;/);
  assert.ok(at >= 0, "nothing watches a press that went");
  const call = COMPONENT.slice(at + "useEffect".length, closeParen(COMPONENT, at + "useEffect".length));
  const open = call.indexOf("{");
  const body = block(call, open);
  assert.match(call.slice(open + body.length), /^\s*,\s*\[going\]\s*\)$/, "the watch isn't keyed on `going`");
  const effect = compile(`() => ${body}`, ["going", "watchPress", "leaving", "setGoing"]);

  const leaving = { current: false };
  const pushed: string[] = [];
  let going = false;
  let cleanup: (() => void) | undefined;
  const run = () => {
    cleanup?.();
    const watched = (release: () => void) => watchPress(release, w.watch);
    cleanup = (effect(going, watched, leaving, setGoing) as () => (() => void) | undefined)();
  };
  function setGoing(v: boolean) {
    if (v === going) return;
    going = v;
    run();
  }
  const router = { push: (to: string) => void pushed.push(to) };
  const build = compile(initialiser(COMPONENT, "build"), ["startOnce", "leaving", "userId", "topic", "router", "setGoing"])(
    startOnce, leaving, USER, SUBJECT, router, setGoing) as () => void;
  run();
  return {
    build,
    pushed,
    leaving,
    get going() {
      return going;
    },
    unmount: () => cleanup?.(),
  };
}

test("a press whose push was dropped by Back or Forward lets go, so the arrow works again", () => {
  installStorage();
  const w = pressWindow("/pack/26026");
  const screen = pressScreen(w);

  screen.build();
  screen.build();
  screen.build();
  assert.deepEqual(screen.pushed, ["/upload?draft=topic"], "a triple press pushed more than once");
  assert.equal(screen.going, true);

  // Measured on main: after a traverse the press stayed held, the arrow off,
  // and every later press was refused until the page went.
  w.advance(PRESS_GRACE_MS - 1);
  assert.equal(screen.going, true, "the press let go before the grace was up");
  w.pop();
  assert.deepEqual([screen.going, screen.leaving.current], [false, false], "a traverse left the press held");
  assert.equal(w.listening(), 0, "a freed press is still being watched");

  // The next press goes, once, and is watched in its turn.
  screen.build();
  screen.build();
  assert.deepEqual(screen.pushed, ["/upload?draft=topic", "/upload?draft=topic"], "the press after a dropped one didn't go, or went twice");
  assert.equal(screen.going, true);
  w.pop();
  assert.equal(screen.going, false, "the second press was not watched");
});

test("a push still not gone after the grace lets go on the address it left from, and never on one it reached", () => {
  installStorage();
  const w = pressWindow("/pack/26026");
  const screen = pressScreen(w);

  screen.build();
  w.advance(PRESS_GRACE_MS);
  assert.deepEqual([screen.going, screen.leaving.current], [false, false], "a push that stalled held the press for good");
  assert.equal(w.listening(), 0);

  // Still here after the grace, but the address has moved on: the push landed
  // and the page is on its way out, so the press stays held.
  screen.build();
  assert.equal(screen.pushed.length, 2);
  w.path = "/upload";
  w.advance(PRESS_GRACE_MS);
  assert.deepEqual([screen.going, screen.leaving.current], [true, true], "a push that landed handed the press back");
  screen.build();
  assert.equal(screen.pushed.length, 2, "a press went while the last one was landing");

  // The page going is the end of the watch.
  screen.unmount();
  assert.equal(w.listening(), 0, "a page that went is still watching its press");
});

test("watchPress lets go once, never after its cancel, and in a browser listens for popstate on the page's path", () => {
  const w = pressWindow("/pack/7");
  let freed = 0;
  watchPress(() => void freed++, w.watch);
  w.pop();
  w.pop();
  w.advance(PRESS_GRACE_MS);
  assert.equal(freed, 1, "one press was let go more than once");

  const stop = watchPress(() => void freed++, w.watch);
  stop();
  w.pop();
  w.advance(PRESS_GRACE_MS);
  assert.equal(freed, 1, "a cancelled watch let go");
  assert.equal(w.listening(), 0, "a cancelled watch is still listening");

  // The default: the real window's `popstate`, its path, and its clock.
  const target = new EventTarget();
  const timers = new Map<number, () => void>();
  let handle = 0;
  const location = { pathname: "/pack/7", search: "?study=1" };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: Object.assign(target, {
      location,
      setTimeout: (fn: () => void, ms: number) => {
        assert.equal(ms, PRESS_GRACE_MS);
        timers.set(++handle, fn);
        return handle;
      },
      clearTimeout: (h: number) => void timers.delete(h),
    }),
  });
  try {
    let browserFreed = 0;
    const cancel = watchPress(() => void browserFreed++);
    target.dispatchEvent(new Event("pageshow"));
    target.dispatchEvent(new Event("hashchange"));
    assert.equal(browserFreed, 0, "something other than a traverse let the press go");
    target.dispatchEvent(new Event("popstate"));
    assert.equal(browserFreed, 1, "Back or Forward didn't let the press go");
    assert.equal(timers.size, 0, "a freed press left its timer running");
    cancel();

    // The grace reads the path, and only the path: a query the page rewrote
    // is the same page.
    watchPress(() => void browserFreed++);
    location.search = "";
    [...timers.values()].forEach((fn) => fn());
    assert.equal(browserFreed, 2, "the grace didn't let a stalled press go");

    watchPress(() => void browserFreed++);
    location.pathname = "/upload";
    [...timers.values()].forEach((fn) => fn());
    assert.equal(browserFreed, 2, "the grace let a press go from a page it had already left");
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});

test("the question is never a form, so no submission can carry the subject in an address", () => {
  // A GET form puts every named field in the query string, and Enter in a
  // text box submits the form around it without a button being pressed — to
  // /pack/<id>?topic=…, which funnel_events.path keeps. So: no form in the
  // component or around it, and no name on the box for one to submit.
  const html = drawn();
  assert.doesNotMatch(html, /<form[\s>]/i, "TopicStart draws a form");
  const input = /<input [^>]*>/.exec(html)?.[0] ?? "";
  assert.doesNotMatch(input, /\s(?:name|form)=/i, `the box carries a name or a form for a submission to send: ${input}`);
  const button = /<button [^>]*>/.exec(html)?.[0] ?? "";
  assert.doesNotMatch(button, /\s(?:form|formAction|formMethod|formTarget)=|\stype="submit"/i, `the button submits: ${button}`);
  assert.doesNotMatch(COMPONENT, /<form\b|\bformAction=|\bformMethod=/, "TopicStart's source can submit");
  assert.doesNotMatch(tag(COMPONENT, COMPONENT.indexOf("<input")), /\s(?:name|form)=/, "the box has a name to be submitted by");
  // Every summary it is drawn on is inside the pack page.
  assert.doesNotMatch(PAGE, /<form\b/, "the pack page draws a form, and the question can sit inside it");
});

// ── 4. Room on the summary ──────────────────────────────────────────────────

/**
 * The question stacked — the label, the box, a full-width button under it, the
 * notes link — was 166px where the button it replaced was 39. Every sample
 * summary then scrolled, and the in-app "Copy link" that closes the return
 * block (components/SessionNextSteps, whose `inApp` comment is the fold fix
 * this undid) was below an 844px Instagram view in 14 of the 16 measured:
 * finished and paused, study and recall, en and si, 390 and 320 wide. The
 * finished recall summary at 320 had no pixel to spare before the question.
 *
 * So the question may cost no more than the summary gives back while it is
 * drawn. No class list says how tall any of this is; this adds it up from the
 * classes, the way the browser lays them out, with the numbers that are not
 * classes said here: a text-sm line is 20px, a text-base line 24, and a
 * `.btn-glow` line 1.2 of text-sm's 14px (app/globals.css).
 */
const SM_LINE = 20;
const BASE_LINE = 24;
const BTN_LINE = 14 * 1.2;
const BORDERS = 2;

/** Tailwind's `<prefix>-<n>` in px, or 0; `min-h-11` is 44, `py-2.5` is 10. */
function spacing(cls: string, prefix: string): number {
  const m = new RegExp(`(?<![\\w:-])${prefix}-(\\d+(?:\\.\\d+)?)(?![\\w.-])`).exec(cls);
  return m ? Number(m[1]) * 4 : 0;
}
const classOf = (source: string, at: number) => /className="([^"]*)"/.exec(tag(source, at))?.[1] ?? "";
const words = (cls: string) => cls.split(/\s+/);

/** The body of the page's module-level `function <name>(`. */
function summaryOf(name: string): string {
  const at = PAGE.indexOf(`\nfunction ${name}(`);
  assert.notEqual(at, -1, `${name} is gone from the pack page`);
  return block(PAGE, PAGE.indexOf(") {\n", at) + 2);
}

/** How tall TopicStart draws, from its classes. */
function questionHeight(): number {
  const inputAt = COMPONENT.indexOf("<input");
  const buttonAt = COMPONENT.indexOf("<button");
  const labelAt = COMPONENT.indexOf("<label");
  const lineAt = COMPONENT.indexOf("<p ", buttonAt);
  assert.ok(labelAt >= 0 && inputAt > labelAt && buttonAt > inputAt && lineAt > buttonAt, "TopicStart is no longer label, box, button, notes link");

  // One row: the box and the button inside the same `<div>`, which lays them
  // side by side and does not wrap. Stacked, the button alone is 52px more.
  const rowAt = COMPONENT.lastIndexOf("<div", inputAt);
  assert.ok(rowAt > labelAt, "the label is inside the box's row");
  assert.equal(COMPONENT.lastIndexOf("<div", buttonAt), rowAt, "the button is not in the box's row");
  assert.doesNotMatch(COMPONENT.slice(rowAt, buttonAt), /<\/div>/, "the box's row closes before the button");
  const row = words(classOf(COMPONENT, rowAt));
  assert.ok(row.includes("flex"), `the box and the button are not laid side by side: ${row.join(" ")}`);
  for (const stacked of ["flex-col", "flex-col-reverse", "flex-wrap", "grid", "block"]) {
    assert.ok(!row.includes(stacked), `the box's row stacks: ${stacked}`);
  }

  const input = classOf(COMPONENT, inputAt);
  const button = classOf(COMPONENT, buttonAt);
  // The box takes what the button leaves, and can shrink below its
  // placeholder's width; the button keeps its 44.
  for (const cls of ["flex-1", "min-w-0", "text-base"]) assert.ok(words(input).includes(cls), `the box lost \`${cls}\``);
  assert.ok(words(button).includes("shrink-0"), "the button can be squeezed by a long subject");
  for (const [who, cls] of [["box", input], ["button", button]] as const) {
    assert.ok(!words(cls).includes("w-full"), `the ${who} wants the whole row`);
    assert.equal(spacing(cls, "mt"), 0, `the ${who} is pushed down inside its row`);
  }
  assert.match(tag(COMPONENT, inputAt), /1px solid/, "the box's border is no longer 1px, so the sums below are wrong");
  const iconSize = Number(/<Icon [^>]*size=\{(\d+)\}/.exec(COMPONENT.slice(buttonAt))?.[1]);
  assert.ok(iconSize > 0, "the button's arrow has no size");
  const inputH = Math.max(spacing(input, "min-h"), 2 * spacing(input, "py") + BASE_LINE + BORDERS);
  const buttonH = Math.max(spacing(button, "min-h"), 2 * spacing(button, "py") + iconSize + BORDERS);
  assert.ok(inputH >= 44 && buttonH >= 44, `the box (${inputH}) or the button (${buttonH}) is under 44px`);
  assert.ok(spacing(button, "min-w") >= 44, "the button is narrower than a thumb");

  const label = classOf(COMPONENT, labelAt);
  assert.ok(words(label).includes("text-sm") && words(label).includes("block"), `the label is no longer one text-sm line: ${label}`);

  // The notes link's line: text-sm on the line itself, or it is the body's
  // 24px. And its `.tap-tall` region, which grows up from the link, stops at
  // the row.
  const line = classOf(COMPONENT, lineAt);
  assert.ok(words(line).includes("text-sm"), "the notes line is the body's 24px, not 20");
  assert.doesNotMatch(line, /\bleading-/, "the notes line's height is no longer text-sm's 20px");
  const css = withoutCssComments(src("app/globals.css"));
  const tall = css.indexOf(".tap-tall::after");
  const reach = -parseFloat(/inset:\s*(-?[\d.]+)px/.exec(css.slice(tall, blockEnd(css, css.indexOf("{", tall))))?.[1] ?? "NaN");
  assert.match(tag(COMPONENT, COMPONENT.indexOf("<Link", lineAt)), /\btap-tall\b/, "the notes link lost its tall region");
  assert.ok(reach <= spacing(line, "mt"), `the notes link's region reaches ${reach}px up, into the row ${spacing(line, "mt")}px above it`);

  return SM_LINE + spacing(label, "mb") + Math.max(inputH, buttonH) + spacing(line, "mt") + SM_LINE;
}

test("the question is one row under its label, and costs the summary no more than it gives back", () => {
  // What the summary gives back while the question is drawn, in each of the
  // two summaries that draw it.
  const gives: number[] = [];
  for (const [name, rated, icon] of [
    ["StudyMode", "deck", '<Icon name={passDone ? "burst"'],
    ["RecallMode", "answered", '<Icon name={done ? "brain"'],
  ] as const) {
    const body = summaryOf(name);

    // What the summary draws is the bridge it held when it opened, and only
    // that: the page's `bridge` and `bridgeAsksTopic` go in there and nowhere
    // else, so an answer that lands under an open summary moves nothing.
    assert.equal(initialiser(body, "shown").replace(/\s+/g, " ").trim(),
      "useHeldBridge(showSummary, bridge, bridgeAsksTopic)", `${name} doesn't hold the bridge the summary opened with`);
    assert.equal((body.match(/(?<![\w.$])bridge(?:AsksTopic)?\b/g) ?? []).length, 2,
      `${name} reads the page's bridge somewhere other than the hold, so it can change under an open summary`);

    // `asking`: the question is drawn — the held bridge, told it is the
    // question, on a summary with something rated, which is the bridge's own
    // gate.
    const asking = compile(initialiser(body, "asking"), ["shown", rated]);
    const held = (node: unknown, asks: boolean | undefined) =>
      holdBridge(null, true, node as ReactElement | null, asks) ?? { node: null, asks: false };
    const some = rated === "deck" ? { done: 3 } : 3;
    const none = rated === "deck" ? { done: 0 } : 0;
    const node = createElement("div");
    assert.equal(asking(held(node, true), some), true, `${name} doesn't make room for the question`);
    assert.equal(asking(held(node, false), some), false, `${name} makes room for a button`);
    assert.equal(asking(held(node, undefined), some), false, `${name} makes room when nobody said it asks`);
    assert.equal(asking(held(null, true), some), false, `${name} makes room for a bridge it doesn't draw`);
    assert.equal(asking(held(node, true), none), false, `${name} makes room on a summary that draws no bridge`);

    // The icon goes, and only then.
    const iconAt = body.indexOf(icon);
    assert.notEqual(iconAt, -1, `${name}'s summary icon is gone, or changed`);
    assert.equal(guardsAt(body, iconAt)[0]?.replace(/\s+/g, " ").trim(), "!asking &&", `${name} draws its icon over the question`);
    const iconTag = tag(body, iconAt);
    const size = Number(/\ssize=\{(\d+)\}/.exec(iconTag)?.[1]);
    assert.ok(size > 0, `${name}'s icon has no size`);
    const under = spacing(classOf(body, iconAt), "mb");

    // And 8 of the 32 above the bridge, and only then: every other bridge,
    // "Create new pack", keeps the summary as it was.
    const at = body.indexOf("{shown.node}");
    assert.notEqual(at, -1, `${name} draws something other than the bridge it holds`);
    const wrap = tag(body, body.lastIndexOf("<div", at));
    const cls = /\sclassName=\{/.exec(wrap);
    assert.ok(cls, `${name}'s bridge wrapper no longer depends on the question: ${wrap}`);
    const margin = compile(block(wrap, cls.index + cls[0].length - 1).slice(1, -1), ["asking"]);
    const [on, off] = [margin(true), margin(false)] as string[];
    assert.equal(spacing(off, "mt"), 32, `${name} moved "Create new pack": ${off}`);
    assert.ok(spacing(on, "mt") >= 24, `${name} crowds the question against its buttons: ${on}`);

    gives.push(size + under + spacing(off, "mt") - spacing(on, "mt"));
  }

  // "Create new pack", which the summaries fitted with: btn-glow, py-2.5, text-sm.
  const todays = 2 * spacing("btn-glow inline-flex px-5 py-2.5 text-sm", "py") + BTN_LINE + BORDERS;
  const question = questionHeight();
  for (const room of gives) {
    assert.ok(question <= todays + room,
      `the question is ${question}px against the ${Math.round(todays)}px button it replaced, and the summary gives back ${room}`);
  }
});

// ── 5. A summary keeps the bridge it opened with ─────────────────────────────

/**
 * Which bridge the owner gets waits on the `ownsOtherPack` read, and the w26
 * walk, with that read held back until the summary was up, measured its answer
 * landing as a layout shift of 0.033 to 0.042 on all sixteen summaries: the
 * 39px link and the 48px icon became the 104px question under the student,
 * and everything below it moved. A summary now draws what it opened with, and
 * the answer reaches the next one.
 */
test("a summary keeps the bridge it opened with, and the next one opens with the read's answer", () => {
  const pending = bridge(true, true, null);
  const answered = bridge(true, true, false);
  assert.ok(pending && answered && pending.type !== answered.type, "the two bridges are the same node, so this proves nothing");

  // Opened while the read is out: "Create new pack", with room for a button.
  const opened = holdBridge(null, true, pending, asks(true, true, null));
  assert.deepEqual(opened, { node: pending, asks: false });
  // The read says no while it is on screen: nothing on it changes.
  assert.equal(holdBridge(opened, true, answered, asks(true, true, false)), opened,
    "the question replaced the button under an open summary, and moved everything below it");
  // Closed, it holds nothing, and the next summary is asked.
  assert.equal(holdBridge(opened, false, answered, true), null, "a closed summary still holds the old bridge");
  assert.deepEqual(holdBridge(null, true, answered, asks(true, true, false)), { node: answered, asks: true },
    "a summary opened after the read said no is not asked");
  // The flag without a node makes no room.
  assert.deepEqual(holdBridge(null, true, null, true), { node: null, asks: false });
  assert.equal(holdBridge(null, false, answered, true), null);
});

test("the hold settles in the render that opens the summary", () => {
  // Set during render, and only when it changes: a hold that made a new value
  // every render would never settle, and React stops that with a throw.
  function Summary({ open, node, asks: a }: { open: boolean; node: ReactElement | null; asks: boolean }) {
    const shown = useHeldBridge(open, node, a);
    return createElement("p", { "data-asks": String(shown.asks) }, shown.node);
  }
  const html = (open: boolean) =>
    renderToString(createElement(Summary, { open, node: createElement("i", null, "q"), asks: true }));
  assert.equal(html(true), '<p data-asks="true"><i>q</i></p>');
  assert.equal(html(false), '<p data-asks="false"></p>', "a closed summary draws a bridge");
});

test("across renders, the hook keeps what the summary opened with while the read's answer lands", () => {
  // The page's own sequence, one render at a time: the summary opens on
  // "Create new pack" while the read is out, the read answers with the
  // question while it is up, the summary closes, and the next one opens.
  // Driven by a render-phase update of the test's own, which the server
  // renderer re-renders in place, so every step is a real render of the hook.
  const button = createElement("i", null, "button");
  const question = createElement("b", null, "question");
  const steps: [boolean, ReactElement, boolean][] = [
    [true, button, false],
    [true, question, true],
    [false, question, true],
    [true, question, true],
  ];
  const drawn = new Map<number, string>();
  function Page() {
    const [step, setStep] = useState(0);
    const [open, node, a] = steps[step];
    const shown = useHeldBridge(open, node, a);
    drawn.set(step, `${shown.node === button ? "button" : shown.node === question ? "question" : "nothing"}/${shown.asks}`);
    if (step < steps.length - 1) setStep(step + 1);
    return null;
  }
  renderToString(createElement(Page));
  assert.deepEqual([...drawn.values()], ["button/false", "button/false", "nothing/false", "question/true"],
    "an open summary swapped its bridge when the read answered, or the next summary kept the old one");
});
