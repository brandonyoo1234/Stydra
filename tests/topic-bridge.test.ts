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
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import Link from "next/link";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { TopicStart, startFromTopic } from "../components/TopicStart";
import { isSubmitEnter } from "../lib/keyboard";
import { TOPIC_MAX_CHARS, topicFits } from "../lib/notes-limits";
import { takePendingTopic } from "../lib/pending-topic";
import { block, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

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
const bridgeFor = compile(initialiser(PAGE, "summaryBridge"),
  ["isSample", "isOwner", "ownsOtherPack", "userId", "t", "TopicStart", "Link", "React"]);
const bridge = (isSample: boolean, isOwner: boolean, ownsOtherPack: boolean | null) =>
  bridgeFor(isSample, isOwner, ownsOtherPack, USER, t, TopicStart, Link, React) as ReactElement<Record<string, unknown>> | null;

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
});

/** TopicStart as the server draws it, before anything is typed. */
function drawn(): string {
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return renderToString(createElement(AppRouterContext.Provider, { value: router as never },
    createElement(TopicStart, { userId: USER })));
}

test("the question is onboarding's: a labelled one-line box, a button, and the notes box under them", () => {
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

  const button = /<button [^>]*>onboarding\.buildFromTopic<\/button>/.exec(html)?.[0];
  assert.ok(button, "no button builds from the subject");
  assert.match(button, /\stype="button"/);
  assert.match(button, /\sdisabled=""/, "the button is live before anything is typed");
  assert.ok(html.indexOf(input) < html.indexOf(button), "the button is above the box");

  const notes = /<a [^>]*>pack\.haveNotesToPaste<\/a>/.exec(html)?.[0];
  assert.ok(notes, "the student with notes has no way to the notes box");
  assert.match(notes, /\shref="\/upload\?draft=try"/, "the notes link goes somewhere else");
  assert.doesNotMatch(notes, /\starget=/, "the notes link opens a new tab");
  assert.ok(html.indexOf(button) < html.indexOf(notes), "the notes link is above the button");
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
  const build = compile(initialiser(COMPONENT, "build"), ["startFromTopic", "userId", "topic", "router"])(
    startFromTopic, USER, SUBJECT, router) as () => void;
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

test("the button is disabled for every subject topicFits refuses, and only those", () => {
  const disabled = compile(attribute("button", "disabled"), ["topicFits", "topic"]);
  const cases = ["", "a", "   ", " a ", "x".repeat(TOPIC_MAX_CHARS + 1), "ab", " ab ", SUBJECT, "x".repeat(TOPIC_MAX_CHARS)];
  for (const topic of cases) {
    assert.equal(disabled(topicFits, topic), !topicFits(topic), `${JSON.stringify(topic.slice(0, 12))} (${topic.length})`);
  }
  // And the table above covers both answers, or it proves nothing.
  assert.deepEqual(new Set(cases.map((c) => topicFits(c))), new Set([true, false]));
  for (const refused of ["", "a", "   ", " a ", "x".repeat(TOPIC_MAX_CHARS + 1)]) {
    assert.equal(disabled(topicFits, refused), true, `a live button for ${JSON.stringify(refused.slice(0, 12))}`);
  }
});
