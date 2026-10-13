/**
 * /try's outage alert offers the one thing that still works: the sample pack.
 *
 * While the AI is down, a stranger who typed notes and pressed got an alert
 * saying so ("paused for everyone right now, with an account too. Your notes
 * stay in this box") over two buttons: Try again, which is refused the same
 * way, and Create a free account, which the sentence above had just said does
 * not build either. The sample pack costs no model call, and the only door to
 * it is drawn for an empty box, which this visitor's is not. Walked on a local
 * build with /api/try answered 502 `ai_unavailable` and the health route 503,
 * at 390x844: two buttons, no sample anywhere on the page, no card.
 *
 * So the alert gets a third button when, and only when, the health route has
 * confirmed the outage (`aiDown`). These hold what that button is and is not:
 * where it is drawn and for whom, that it runs the sample without touching
 * the box the alert promised to leave alone, and that the way back from the
 * sample ("Paste my own notes") no longer empties a box holding the visitor's
 * own notes. The row and the two handlers are compiled out of the page with
 * the real TypeScript transpiler and run, rather than matched as text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { block, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const PAGE = withoutComments(src("app/try/page.tsx"));

function compile(expr: string, names: string[], jsx = false): (...values: unknown[]) => unknown {
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${expr});`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, ...(jsx ? { jsx: ts.JsxEmit.React } : {}) },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", js)(exported);
  assert.equal(typeof exported.make, "function", "the expression didn't compile to a function");
  return exported.make as (...values: unknown[]) => unknown;
}

/** `function name(…) {…}` from the page, as an expression. */
function declared(name: string): string {
  const at = PAGE.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} is gone`);
  return `(${PAGE.slice(at, PAGE.indexOf("{", at))}${block(PAGE, PAGE.indexOf("{", at))})`;
}

/* ── What the alert draws ─────────────────────────────────────────────────── */

type Props = Record<string, unknown> & { children?: ReactNode };
const Link = (p: Props) => createElement("a", { href: p.href as string, className: p.className as string }, p.children);
const t = (key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], en) as string;

type Row = { aiDown: boolean; offerRetry?: boolean; offerAccount?: boolean; hasPack?: boolean; streaming?: boolean; reading?: boolean };

/** The alert's button row, as the page wrote it, for one set of the values it closes over. */
function row(state: Row) {
  const at = PAGE.indexOf("{offerAccount && !hasPack && (");
  assert.ok(at > 0, "the alert's offer is gone");
  const make = compile(
    block(PAGE, at).slice(1, -1),
    ["React", "Link", "t", "generate", "sampleOverNotes", "aiDown", "offerAccount", "offerRetry", "hasPack", "streaming", "reading", "accountId", "carry", "topicOpen", "draftStashed", "DRAFT_SIGNUP", "signupPath"],
    true,
  );
  const runs = { generate: 0, sample: [] as unknown[][] };
  const tree = make(
    { createElement },
    Link,
    t,
    () => { runs.generate++; return Promise.resolve(); },
    (...args: unknown[]) => { runs.sample.push(args); },
    state.aiDown,
    state.offerAccount ?? true,
    state.offerRetry ?? true,
    state.hasPack ?? false,
    state.streaming ?? false,
    state.reading ?? false,
    null,
    (href: string) => href,
    false,
    true,
    "/auth?mode=signup&draft=1",
    () => "/auth?mode=signup",
  ) as ReactNode;
  const found: ReactElement<Props>[] = [];
  let wrapper: ReactElement<Props> | null = null;
  const walk = (n: ReactNode) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isValidElement<Props>(n)) return;
    if (n.type === "div" && wrapper === null) wrapper = n;
    if (n.type === "button" || n.type === Link) found.push(n);
    walk(n.props.children);
  };
  walk(tree);
  return { html: tree ? renderToStaticMarkup(tree as ReactElement) : "", controls: found, wrapper: wrapper as ReactElement<Props> | null, runs };
}

const cls = (e: ReactElement<Props>) => String(e.props.className);

test("an outage the health route confirmed: the sample first and filled, Try again and the account as outlines", () => {
  const o = row({ aiDown: true });
  assert.equal(o.controls.length, 3, "the alert does not draw three controls");
  const [sample, retry, account] = o.controls;
  assert.equal(sample.type, "button");
  assert.equal(sample.props.type, "button", "a submit inside the alert would be a second form");
  assert.equal(sample.props.children, en.growth.try.sampleCta, "the label is not the existing growth.try.sampleCta");
  assert.match(cls(sample), /\bbtn-glow\b/, "the one button that works is not the filled one");
  assert.equal(sample.props.disabled, false);
  assert.equal(retry.props.children, en.common.retry);
  assert.equal(account.type, Link);
  assert.equal(account.props.children, en.growth.try.createAccount);
  for (const [name, c] of [["Try again", retry], ["the account", account]] as const) {
    assert.match(cls(c), /\bbtn-ghost\b/, `${name} is still filled beside the sample`);
    assert.doesNotMatch(cls(c), /\bbtn-glow\b/, `${name} is filled and outlined at once`);
  }
  assert.equal(o.html.split("btn-glow").length - 1, 1, "more than one filled button in the row");
});

test("three buttons still fit a 320 px phone: the row wraps, and each is 44 px and never wider than its text", () => {
  const o = row({ aiDown: true });
  assert.ok(o.wrapper, "the row has no wrapper");
  assert.match(cls(o.wrapper), /\bflex\b/);
  assert.match(cls(o.wrapper), /\bflex-wrap\b/, "three buttons on one line at 320 px");
  assert.match(cls(o.wrapper), /\bgap-y-2\b/, "wrapped buttons touch");
  for (const c of o.controls) {
    assert.match(cls(c), /\bmin-h-11\b/, `${String(c.props.children)} is not held to 44 px`);
    assert.match(cls(c), /\binline-flex\b/);
    assert.doesNotMatch(cls(c), /\b(w-full|whitespace-nowrap|min-w-\S+)\b/, `${String(c.props.children)} cannot shrink or wrap`);
  }
});

test("never for a cap, a failure that is not an outage, or an outage the health route did not confirm", () => {
  // `aiDown` is false in all three: a cap's code is not an outage code so the
  // health route is never asked, a plain 500 likewise, and a 200 from health
  // answers "not down".
  const transient = row({ aiDown: false, offerRetry: true });
  assert.equal(transient.controls.length, 2);
  assert.ok(!transient.html.includes(en.growth.try.sampleCta), "the sample is offered for a failure that passes");
  assert.match(cls(transient.controls[0]), /\bbtn-glow\b/, "Try again lost its fill outside an outage");
  assert.match(cls(transient.controls[1]), /\bbtn-ghost\b/);
  const cap = row({ aiDown: false, offerRetry: false });
  assert.equal(cap.controls.length, 1);
  assert.equal(cap.controls[0].type, Link, "a cap's only way on is the account");
  assert.match(cls(cap.controls[0]), /\bbtn-glow\b/);
  assert.ok(!cap.html.includes(en.growth.try.sampleCta));
  // And it is the health route's answer that is asked, for an outage code only.
  assert.match(PAGE, /const aiDown = useAiDown\(isAiOutageCode\(failCode\) && offerAccount && error !== null\);/);
  const button = PAGE.lastIndexOf("<button", PAGE.lastIndexOf('{t("growth.try.sampleCta")}'));
  assert.match(PAGE.slice(button - 40, button), /\{aiDown && \(\s*$/, "the sample button in the alert is not gated on aiDown");
  // Not drawn at all where the row is not: over a pack that survived.
  assert.equal(row({ aiDown: true, hasPack: true }).html, "");
  assert.equal(row({ aiDown: true, offerAccount: false }).html, "");
});

test("the press is the sample's own run, once, and nothing else in the row", () => {
  const o = row({ aiDown: true });
  (o.controls[0].props.onClick as () => void)();
  assert.equal(o.runs.sample.length, 1, "the button did not run sampleOverNotes");
  assert.equal(o.runs.generate, 0, "the sample button pressed the build");
  // Greyed while a run or a photo read is in flight, like the two beside it.
  assert.equal(row({ aiDown: true, streaming: true }).controls[0].props.disabled, true);
  assert.equal(row({ aiDown: true, reading: true }).controls[0].props.disabled, true);
});

/* ── What the press does to the box ───────────────────────────────────────── */

test("it runs the sample through the single flight, in the reader's language, and leaves the box alone", () => {
  const body = declared("sampleOverNotes");
  // The door under an empty box pastes our paragraph over the box. This press
  // is made over notes the alert has just promised to keep.
  assert.doesNotMatch(body, /startSample|setNotes|pastedSample|sampleNotes\(/, "the outage's sample writes the notes box");
  assert.doesNotMatch(body, /fetch|\/api\/|generate\(/, "the outage's sample reaches a route");
  const calls: unknown[][] = [];
  // Nothing but these three names is in scope: a `setNotes` or a
  // `startSample` in the body is a ReferenceError here.
  const press = compile(body, ["sample", "readerLocale", "locale"])(
    (...args: unknown[]) => { calls.push(args); return Promise.resolve(); },
    (fallback: string) => (fallback === "en" ? "si" : "wrong"),
    "en",
  ) as () => void;
  press();
  assert.deepEqual(calls, [["si", true]], "not the single-flight sample, in the language the page is in, marked as run over the visitor's notes");
  assert.match(PAGE, /const sample = useSingleFlight\(runSample\);/);
});

test("runSample records, on every run, whether it was started over the visitor's notes", () => {
  const at = PAGE.indexOf("async function runSample(");
  assert.match(PAGE.slice(at, PAGE.indexOf("{", at)), /\(packLocale: Locale = locale, overNotes = false\)/);
  const body = block(PAGE, PAGE.indexOf("{", at));
  assert.match(body, /setSampleShown\(true\);\s*setOwnNotesKept\(overNotes\);/);
  // Written there and nowhere else, so an earlier sample never leaves it up.
  assert.equal(PAGE.split("setOwnNotesKept(").length - 1, 1);
  // The two samples that do own the box say nothing, which is `false`.
  assert.match(block(PAGE, PAGE.indexOf("{", PAGE.indexOf("function startSample()"))), /await sample\(lang\);/);
  assert.match(PAGE, /await runSample\(samplePackLocale\(pastedLocale, locale\)\);/);
});

test("with the visitor's notes in the box, the sample is not announced as their notes being read", () => {
  const status = PAGE.indexOf('role="status"', PAGE.indexOf('t("growth.try.buildingTitle")'));
  assert.ok(status > 0);
  const span = PAGE.lastIndexOf("<span", status);
  assert.match(PAGE.slice(span - 70, span), /\{streaming && !\(sampleShown && ownNotesKept\) && \(\s*$/);
  assert.match(PAGE.slice(status, status + 500), /t\("growth\.try\.stepReading"\)/, "the tag found is not the step line");
});

/* ── The way back ─────────────────────────────────────────────────────────── */

/** "Paste my own notes", pressed under a sample. */
function pasteMyOwn(state: { ownNotesKept: boolean; topicOpen?: boolean }) {
  const label = PAGE.indexOf('t("growth.try.sampleUseMine")');
  assert.ok(label > 0, "\"Paste my own notes\" is gone");
  const button = tag(PAGE, PAGE.lastIndexOf("<button", label));
  const handler = block(button, button.indexOf("{", button.indexOf("onClick="))).slice(1, -1);
  const seen: Record<string, unknown[][]> = {};
  const spy = (name: string) => (...args: unknown[]) => { (seen[name] ??= []).push(args); };
  const order: string[] = [];
  const setters = ["setCards", "setTitle", "setNotes", "setSampleShown", "setFromStash", "setError", "setOfferAccount", "setOfferRetry", "setSaveFailed", "clearPendingNotes", "setDraftStashed", "setTopicOpen", "scrollBehavior"];
  const press = compile(handler, [...setters, "ownNotesKept", "topicOpen", "flushSync", "window", "notesRef"])(
    ...setters.map(spy),
    state.ownNotesKept,
    state.topicOpen ?? false,
    (run: () => void) => { order.push("flush"); run(); },
    { scrollTo: spy("scrollTo") },
    { current: { focus: () => { order.push("focus"); } } },
  ) as () => void;
  press();
  return { seen, order };
}

test("\"Paste my own notes\" after an outage's sample goes back to the notes the visitor typed", () => {
  const kept = pasteMyOwn({ ownNotesKept: true });
  assert.equal(kept.seen.setNotes, undefined, "the box the alert promised to keep was written");
  assert.equal(kept.seen.clearPendingNotes, undefined, "the draft of notes still in the box was dropped");
  assert.equal(kept.seen.setDraftStashed, undefined);
  // The sample itself still goes, and the cursor still lands in the box.
  assert.deepEqual(kept.seen.setCards, [[[]]]);
  assert.deepEqual(kept.seen.setSampleShown, [[false]]);
  assert.deepEqual(kept.order, ["focus"]);
  // From the topic box as well: back to notes mode first, then the focus.
  assert.deepEqual(pasteMyOwn({ ownNotesKept: true, topicOpen: true }).order, ["flush", "focus"]);
});

test("under the sample that pasted our paragraph, it still empties the box and drops the draft", () => {
  const ours = pasteMyOwn({ ownNotesKept: false });
  assert.deepEqual(ours.seen.setNotes, [[""]], "the sample paragraph was left in the box as if it were theirs");
  assert.equal(ours.seen.clearPendingNotes?.length, 1);
  assert.deepEqual(ours.seen.setDraftStashed, [[false]]);
  assert.deepEqual(ours.seen.setSampleShown, [[false]]);
  assert.deepEqual(ours.order, ["focus"]);
});

/* ── No new copy ──────────────────────────────────────────────────────────── */

test("the label is the sentence every language already has", async () => {
  for (const locale of LOCALES) {
    const d = (await import(`../lib/i18n/dictionaries/${locale}`)).default as { growth: { try: { sampleCta: string; aiDownNote: string } } };
    assert.ok(d.growth.try.sampleCta.trim().length > 0, locale);
    assert.ok(d.growth.try.aiDownNote.trim().length > 0, locale);
  }
});
