/**
 * A button that says one thing and does another.
 *
 * The orb is the whole of /voice-tutor: one control, four phases, and a label
 * that is the only description of it a student who cannot see the colour ever
 * gets. That label read `phase === "idle" ? "Tap the orb to start" : "Tap orb
 * or speak to interrupt"` — two answers — while the handler beneath it had
 * three branches, and they did not line up:
 *
 *   - **listening**: the label promised an interruption; the tap ended the
 *     session. A student who spoke, thought better of it and tapped to take it
 *     back lost the session and whatever the tutor was about to say.
 *   - **thinking**: the label promised an interruption; the handler had no
 *     branch at all, so the tap did nothing, silently. The second tap — what
 *     anyone does when the first seems not to have worked — did nothing too.
 *   - **speaking**: the one phase where the promise was kept.
 *
 * Neither half was wrong on its own. What was wrong is that there were two
 * halves: a label decided in the markup and an action decided in a handler, and
 * nothing that made them answer the same question. So the rule here is not
 * "listening should do X" — that is today's four phases, and a fifth would
 * arrive with the same two halves. It is that every phase the orb can be in has
 * **one** entry saying what it says and what it does, that the label and the
 * tap both read that entry, and that a phase with nothing to do says so instead
 * of claiming an action.
 *
 * Which is why the phases are read out of the `Phase` union rather than listed
 * below: adding a fifth fails this file until somebody decides what the orb
 * offers in it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, block, skipString, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const SCREEN = "app/voice-tutor/page.tsx";
const code = withoutComments(src(SCREEN));

/** Every phase the orb can be drawn in, off the union rather than listed. */
function phases(): string[] {
  const union = /type Phase =([^;]+);/.exec(code);
  assert.ok(union, "the phase union moved — this file is checking nothing");
  const out = [...union[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(out.length >= 2, "a screen with one phase doesn't need this rule");
  return out.sort();
}

/** The body of a same-file `const NAME = …` whose value is a function. */
function helperBody(name: string): string | null {
  const decl = new RegExp(`\\b(?:const|let)\\s+${name}\\s*=\\s*`).exec(code);
  if (!decl) return null;
  const open = code.indexOf("{", decl.index + decl[0].length);
  return open === -1 ? null : block(code, open);
}

/**
 * The `key: value` pairs of an object literal, its own level only.
 *
 * Its own level is the point: the entries are objects themselves, and one of
 * them is a ternary between two of those, so a flat scan for `\w+:` reads
 * `labelKey` and `onPress` as phases and every phase as missing. Braces,
 * parens and brackets all raise the depth, because an entry may be written as
 * a call or an array and its insides are not entries either.
 */
function entries(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let depth = 0;
  let expect = false;
  let key = "";
  let from = 0;
  const close = (at: number) => {
    if (key) out.set(key, text.slice(from, at));
    key = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(text, i); continue; }
    if (c === "{" || c === "(" || c === "[") { depth++; if (depth === 1) expect = true; continue; }
    if (c === "}" || c === ")" || c === "]") { if (depth === 1) close(i); depth--; continue; }
    if (depth !== 1) continue;
    if (c === ",") { close(i); expect = true; continue; }
    if (!expect || /\s/.test(c)) continue;
    const m = /^([A-Za-z_$][\w$]*)\s*:/.exec(text.slice(i));
    expect = false;
    if (m) { key = m[1]; from = i + m[0].length; i += m[0].length - 1; }
  }
  return out;
}

/**
 * The orb's own `<button …>`: since w68 the big talk / stop circle, marked
 * `data-orb`, and the one such button on the screen.
 */
function orbTag(): string {
  const marks = [...code.matchAll(/<button\b[^>]*?\bdata-orb\b/g)];
  assert.equal(marks.length, 1, "the orb moved, or there are two");
  return tag(code, marks[0].index);
}

/** The value of a JSX attribute written `name={…}`, braces balanced. */
function attr(el: string, name: string): string {
  const at = el.indexOf(`${name}={`);
  assert.ok(at > -1, `the orb has no ${name}`);
  return block(el, el.indexOf("{", at));
}

/**
 * What the orb reads to know what it is: `[value, decider, label, press]`.
 *
 * Every name is derived. The rule is that the label and the tap agree, not
 * that they agree through identifiers spelled the way they are spelled today —
 * and a test that named them would keep passing over a second, unread call to
 * the decider, which is the shape the defect would come back in.
 */
function wiring(): { value: string; decider: string; label: string; press: string } {
  const el = orbTag();

  const shown = attr(el, "aria-label");
  assert.doesNotMatch(
    shown,
    /"/,
    "the orb's label is a key written in the markup, so it is decided somewhere the tap can't read",
  );
  const read = /\b([A-Za-z_$][\w$]*)\.([\w$]+)\b/.exec(shown);
  assert.ok(read, `the orb's label doesn't read a field off anything: ${shown}`);

  // The other half of the claim. A phase with nothing to do has to reach the
  // student as a button that cannot be pressed; without this the orb goes on
  // looking alive through a phase where every tap is swallowed.
  const off = /disabled=\{!\s*([A-Za-z_$][\w$]*)\.([\w$]+)\s*\}/.exec(el);
  assert.ok(off, "the orb is never disabled, so a phase with nothing to do still looks pressable");
  assert.equal(
    off[1],
    read[1],
    "the orb is disabled on one value and labelled from another, which is the two halves again",
  );

  const decl = new RegExp(`\\b(?:const|let)\\s+${read[1]}\\s*=\\s*([A-Za-z_$][\\w$]*)\\(`).exec(code);
  assert.ok(decl, `${read[1]} isn't decided by a call in this file`);
  return { value: read[1], decider: decl[1], label: read[2], press: off[2] };
}

/** The orb's handler, and its body. */
function handler(): { name: string; body: string } {
  const found = /onClick=\{([\w$]+)\}/.exec(orbTag());
  assert.ok(found, "the orb has no handler");
  const body = helperBody(found[1]);
  assert.ok(body, `${found[1]} isn't declared in this file`);
  return { name: found[1], body };
}

/** Every key of every object literal written inside `body`, at any depth. */
function tableKeys(body: string): Set<string> {
  const keys = new Set<string>();
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(body, i); continue; }
    if (c !== "{") continue;
    for (const k of entries(block(body, i)).keys()) keys.add(k);
  }
  return keys;
}

/**
 * The one table in the decider whose keys are exactly the phases.
 *
 * Found by its keys rather than by where it sits, so it can move or be renamed.
 * There has to be exactly one: two tables keyed by phase are the same two
 * halves again, in a smaller room.
 */
function phaseTable(decider: string): Map<string, string> {
  const body = helperBody(decider);
  assert.ok(body, `${decider} isn't declared in this file`);
  const want = phases();
  const found: Map<string, string>[] = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(body, i); continue; }
    if (c !== "{") continue;
    const table = entries(block(body, i));
    if (table.size && [...table.keys()].sort().join() === want.join()) found.push(table);
  }
  assert.equal(
    found.length,
    1,
    `${decider} has ${found.length} tables covering exactly [${want}] — every phase needs an entry, in one place`,
  );
  return found[0];
}

test("what the orb says and what a tap does are the same decision", () => {
  const { value, decider, label, press } = wiring();
  assert.notEqual(label, press, "the label and the action are the same field");
  const { name, body } = handler();

  assert.match(
    body,
    new RegExp(`\\b${decider}\\s*\\(`),
    `the tap doesn't ask ${decider}, so it can answer differently from the label`,
  );
  assert.match(
    body,
    new RegExp(`\\b${press}\\b`),
    `the tap doesn't read the \`${press}\` the label was chosen alongside`,
  );
  // The defect itself: a handler that re-reads the phase is a second decision,
  // however carefully it is written to match the first.
  assert.doesNotMatch(
    body,
    /\bphase\s*===/,
    `${name} branches on the phase again instead of doing what ${value} says`,
  );

  // And every event a phase can name is one this handler raises. The type says
  // so too, and the type is stripped before any of this runs: a name in the
  // table with nothing here is a tap that promises something and returns.
  const wired = tableKeys(body);
  for (const [phase, offer] of phaseTable(decider)) {
    for (const named of offer.matchAll(new RegExp(`\\b${press}\\s*:\\s*"([^"]+)"`, "g"))) {
      assert.ok(wired.has(named[1]), `"${phase}" offers \`${named[1]}\` and ${name} does nothing with it`);
    }
  }
});

test("every phase the orb can be in has one answer, and both halves of it", () => {
  const { decider, label, press } = wiring();
  for (const [phase, offer] of phaseTable(decider)) {
    assert.match(offer, new RegExp(`\\b${label}\\s*:`), `the orb says nothing in "${phase}"`);
    assert.match(offer, new RegExp(`\\b${press}\\s*:`), `nothing decides what a tap does in "${phase}"`);
  }
});

test("every label the orb can show resolves in all ten languages", () => {
  // These reach `t` through a variable, so the scan in tests/i18n.test.ts —
  // which reads `t("literal")` out of the source — cannot see them. A key that
  // resolves nowhere renders as itself, and on this screen the orb's label is
  // the only description of the control there is.
  const { decider, label } = wiring();
  const keys = [...phaseTable(decider).values()]
    .flatMap((offer) => [...offer.matchAll(new RegExp(`\\b${label}\\s*:\\s*"([^"]+)"`, "g"))].map((m) => m[1]));
  assert.ok(
    keys.length >= phases().length,
    `expected a label for every phase, found ${keys.length}: [${keys}]`,
  );
  for (const [name, dict] of Object.entries(LOCALES)) {
    for (const key of keys) {
      const value = key.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], dict);
      assert.equal(typeof value, "string", `${name}: ${key} does not resolve`);
      assert.notEqual((value as string).trim(), "", `${name}: ${key} is empty`);
    }
  }
});
