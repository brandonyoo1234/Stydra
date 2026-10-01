/**
 * A solved problem leads to a pack on its subject.
 *
 * The solver's result ended on one button, "Try another problem". A free
 * account that photographed a problem left with the answer and with nothing to
 * come back to — no pack, so no due cards and no reminder. The subject the
 * model named is the whole of what /upload needs to build one, and the handoff
 * that carries a subject there already exists (components/TopicStart's
 * `startFromTopic`), so the result offers "Make flashcards on {subject}".
 *
 * Run, not read, wherever running is possible: the component rendered for each
 * kind of subject, its press compiled from its own source and handed the real
 * `startOnce` and the real lib/pending-topic behind a fake localStorage.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SolveToPack, solveTopic } from "../components/SolveToPack";
import { startOnce } from "../components/TopicStart";
import { LOCALES, getDictionary, loadDictionary, translate } from "../lib/i18n";
import { TOPIC_MAX_CHARS, TOPIC_MAX_WORDS, looksLikeTopic, topicFits } from "../lib/notes-limits";
import { takePendingTopic } from "../lib/pending-topic";
import { block, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const USER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";
const PAGE = withoutComments(src("app/solve/page.tsx"));
const COMPONENT = withoutComments(src("components/SolveToPack.tsx"));

/** A sentence that is a question about a subject, not the name of one. */
const SENTENCE = "A ball is thrown upward from the top of a tall building and you must find how long it takes to hit the ground";
/** Short enough for the route, too many words to be a subject. */
const WORDY = "one two three four five six seven eight nine ten eleven twelve thirteen";
/** More than the route takes at all. */
const OVER = "Calculus ".repeat(40).trim();

function installStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return store;
}

/** The component as the server draws it for one solved problem. */
function drawn(subject: string | null, problem: string | null): string {
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return renderToString(createElement(AppRouterContext.Provider, { value: router as never },
    createElement(SolveToPack, { userId: USER, subject, problem })));
}

test("the fixtures are what they claim to be", () => {
  assert.ok(topicFits(WORDY) && !looksLikeTopic(WORDY), "WORDY should fit the route and still not read as a subject");
  assert.ok(WORDY.split(" ").length > TOPIC_MAX_WORDS);
  assert.ok(OVER.length > TOPIC_MAX_CHARS && !topicFits(OVER));
  assert.ok(!looksLikeTopic(SENTENCE));
});

test("a subject the topic door would take is what the pack is on", () => {
  assert.equal(solveTopic("Calculus", "Differentiate x^2 sin x"), "Calculus");
  assert.equal(solveTopic("  Organic chemistry  ", null), "Organic chemistry");
});

test("the subject is offered as the chip shows it, without the model's emphasis marks", () => {
  assert.equal(solveTopic("**Calculus**", null), "Calculus");
});

test("with no usable subject the restated question stands in, when it reads as a subject", () => {
  assert.equal(solveTopic(null, "Differentiate x^2 sin x"), "Differentiate x^2 sin x");
  assert.equal(solveTopic("x", "The causes of the French Revolution"), "The causes of the French Revolution");
  assert.equal(solveTopic(OVER, "Photosynthesis"), "Photosynthesis");
});

test("nothing is offered for a subject the route would refuse or a button could not hold", () => {
  for (const [subject, problem, why] of [
    [null, null, "no subject and no question"],
    ["", "", "empty strings"],
    ["   ", null, "blank subject"],
    ["x", null, "a one-character subject"],
    [OVER, null, "a subject over the route's length"],
    [WORDY, null, "a subject of thirteen words"],
    ["Line one\nline two", null, "a subject of two lines"],
    [null, SENTENCE, "a question that is a sentence"],
    ["x", SENTENCE, "a one-character subject and a sentence"],
  ] as const) {
    assert.equal(solveTopic(subject, problem), null, why);
    assert.equal(drawn(subject, problem), "", `${why}: something is drawn`);
  }
});

test("every topic offered is one startFromTopic would act on", () => {
  for (const [subject, problem] of [
    ["Calculus", null], [null, "Differentiate x^2 sin x"], ["x", "Photosynthesis"], ["**AP Biology**", SENTENCE],
  ] as const) {
    const topic = solveTopic(subject, problem);
    assert.ok(topic && topicFits(topic) && looksLikeTopic(topic), `${subject} / ${problem} → ${topic}`);
  }
});

test("a fitting subject draws one filled, full-width button named for making a pack on it", () => {
  const html = drawn("Calculus", "Differentiate x^2 sin x");
  const buttons = html.match(/<button [^>]*>/g) ?? [];
  assert.equal(buttons.length, 1, html);
  assert.match(buttons[0], /type="button"/);
  assert.match(buttons[0], /class="[^"]*\bbtn-glow\b[^"]*"/, "the 44px touch floor comes from .btn-glow");
  assert.match(buttons[0], /class="[^"]*\bw-full\b[^"]*"/);
  assert.doesNotMatch(buttons[0], /\bdisabled\b(?!:)/, "it is pressable before anything has been pressed");
  // Without a LanguageProvider `t` hands back the key; the words are checked below.
  assert.match(html, />solve\.makePack</);
});

test("the label carries the subject in every language, and in English says it makes flashcards", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const raw = getDictionary(locale).solve.makePack;
    assert.equal(raw.match(/\{subject\}/g)?.length, 1, `${locale}: ${raw}`);
    const said = translate(locale, "solve.makePack", { subject: "Calculus" });
    assert.ok(said.includes("Calculus") && !said.includes("{"), `${locale}: ${said}`);
  }
  assert.equal(translate("en", "solve.makePack", { subject: "Calculus" }), "Make flashcards on Calculus");
});

/** The `{…}` value of `attr` on the component's <button>, braces off. */
function attribute(attr: string): string {
  const at = COMPONENT.indexOf("<button");
  assert.ok(at >= 0, "SolveToPack draws no <button>");
  const open = tag(COMPONENT, at);
  const found = new RegExp(`\\s${attr}=\\{`).exec(open);
  assert.ok(found, `SolveToPack's <button> has no ${attr}={…}`);
  return block(open, found.index + found[0].length - 1).slice(1, -1);
}

function compile(expr: string, names: string[]): (...values: unknown[]) => unknown {
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${expr});`, {
    fileName: "expression.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  return exported.make as (...values: unknown[]) => unknown;
}

test("a press stashes the subject for this account and opens /upload?draft=topic, once", () => {
  const store = installStorage();
  const pushes: string[] = [];
  const going: boolean[] = [];
  const leaving = { current: false };
  const onClick = compile(attribute("onClick"), ["startOnce", "leaving", "userId", "topic", "router", "setGoing"])(
    startOnce, leaving, USER, solveTopic("**Calculus**", "Differentiate x^2 sin x"),
    { push: (to: string) => void pushes.push(to) }, (v: boolean) => void going.push(v),
  ) as () => void;

  onClick();
  assert.deepEqual(pushes, ["/upload?draft=topic"]);
  assert.deepEqual(going, [true], "the button is not told it is leaving");
  assert.equal(store.size, 1);
  assert.ok([...store.keys()][0].endsWith(USER), "the stash is not keyed to the account");

  // A double tap: no second push, and the one stash is still the subject.
  onClick();
  assert.deepEqual(pushes, ["/upload?draft=topic"]);
  assert.equal(takePendingTopic(USER), "Calculus");
});

test("the button is off while the press it made is leaving", () => {
  assert.equal(attribute("disabled").trim(), "going");
});

test("the solver draws it inside the result, above the button that clears the answer", () => {
  const result = PAGE.indexOf('aria-labelledby="solve-hint-title"');
  const offer = PAGE.indexOf("<SolveToPack");
  const again = PAGE.indexOf('t("solve.tryAnother")');
  assert.ok(result >= 0 && again >= 0);
  assert.ok(offer > result, "the solver's result does not offer a pack");
  assert.ok(offer < again, "the offer is under Try another");
  const open = tag(PAGE, offer);
  for (const prop of ["userId={userId}", "subject={subject}", "problem={problem}"]) {
    assert.ok(open.includes(prop), `<SolveToPack> is not given ${prop}`);
  }
});
