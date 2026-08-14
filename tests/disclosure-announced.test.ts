/**
 * A button that opens something has to say that it opened it.
 *
 * The members button on a pack is the one that showed why this matters. It is a
 * silhouette and a number — "👥 3" — and pressing it opens the invite and
 * members panel several hundred lines further down the page. Its accessible
 * name is the same sentence whether the panel is open or shut, and the panel
 * itself is nowhere near it in the reading order. So to a student on VoiceOver
 * or TalkBack, pressing that button did nothing at all: no announcement, no
 * change in what the button says, and nothing under the cursor. The only way to
 * find out what it had done was to go looking for the panel — and the only way
 * to find out whether a second press would open or close it was to press it and
 * go looking again.
 *
 * `aria-expanded` is the one attribute that answers that, and this app already
 * uses it in five files. Three toggles were written without it.
 *
 * The rule this holds, rather than those three: **a button whose press flips a
 * boolean that decides whether a region is drawn must carry `aria-expanded`
 * bound to that same boolean.** Written over every `.tsx` under `app/` and
 * `components/`, so the next disclosure inherits it without anyone remembering
 * this file.
 *
 * The show/hide-password buttons on `/auth` and `/reset-password` flip a
 * boolean too, and they are correctly left alone — not by name, but because
 * their boolean draws no region. It picks an existing input's `type`. Nothing
 * appears or disappears, the button's own label already changes between "Show"
 * and "Hide", and `aria-expanded` on it would announce a region that does not
 * exist.
 *
 * The rule is a floor, not a ceiling. Two of the flip cards keep both faces in
 * the DOM and turn them with a CSS transform, so nothing is conditionally drawn
 * and this scan does not require anything of them — they carry `aria-expanded`
 * anyway, which is right, and is left alone here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

function screens(): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of ["app", "components"]) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".tsx")) out.push([`${dir}/${rel}`, readFileSync(join(ROOT, dir, rel), "utf8")]);
    }
  }
  return out;
}

/**
 * The text of every `<button …>` opening tag in a file.
 *
 * Read by walking rather than by regex, because these tags carry whole event
 * handlers inside them — `>` appears in arrow functions and in comparisons long
 * before the tag ends, so anything that stops at the first `>` reads a fragment
 * and quietly matches nothing.
 */
function buttonTags(code: string): string[] {
  const tags: string[] = [];
  for (let i = code.indexOf("<button"); i !== -1; i = code.indexOf("<button", i + 1)) {
    if (/[\w-]/.test(code[i + "<button".length] ?? "")) continue; // <buttonish>
    let depth = 0;
    let quote = "";
    for (let j = i; j < code.length; j++) {
      const c = code[j];
      if (quote) {
        if (c === quote && code[j - 1] !== "\\") quote = "";
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{" || c === "(") depth++;
      else if (c === "}" || c === ")") depth--;
      else if (c === ">" && depth === 0) {
        tags.push(code.slice(i, j + 1));
        break;
      }
    }
  }
  return tags;
}

/** The name of the boolean a tag's handler flips, or null if it flips none. */
function flippedState(tag: string): string | null {
  // `setFlipped((f) => !f)` — the setter names the state.
  const callback = /\bset([A-Z]\w*)\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*!\s*\2\b/.exec(tag);
  if (callback) return callback[1][0].toLowerCase() + callback[1].slice(1);
  // `setCollapsed(!collapsed)` — the argument names it, and is the truth if the
  // two ever disagree.
  const direct = /\bset[A-Z]\w*\(\s*!\s*(\w+)\s*\)/.exec(tag);
  return direct ? direct[1] : null;
}

/**
 * The polarities in which this boolean is seen guarding a drawn region.
 *
 * A conditionally-rendered subtree in this codebase opens with the guard and a
 * bracket on one line — `{studyPlan && showPlan && !generatingPlan && (` or
 * `{flipped ? (`. A boolean that only ever picks an attribute value, the way
 * `showPassword` picks an input's `type`, never appears in that position, and
 * gets an empty set back.
 *
 * Polarity rather than a yes, because `aria-expanded` is a claim about which
 * way round the thing is, and half the toggles in this app are named for the
 * shut state. The tutor sidebar's button flips `collapsed` and draws its
 * conversation under `{!collapsed && (`, so `aria-expanded={!collapsed}` is the
 * true reading and `aria-expanded={collapsed}` would be an announcement that is
 * wrong every single time. Both spellings satisfy "the attribute is there";
 * only one of them matches a region anybody can find.
 */
function guardPolarities(code: string, state: string): Set<boolean> {
  const found = new Set<boolean>();
  const occurrence = new RegExp(`(!\\s*)?\\b${state}\\b`, "g");
  for (const line of code.split("\n")) {
    if (!/(?:&&|\?)\s*\($/.test(line.trim())) continue;
    for (const m of line.matchAll(occurrence)) found.add(m[1] === undefined);
  }
  return found;
}

test("a button that opens a region says whether the region is open", () => {
  const silent: string[] = [];
  const seen: string[] = [];
  for (const [rel, raw] of screens()) {
    const code = withoutComments(raw);
    for (const tag of buttonTags(code)) {
      const state = flippedState(tag);
      if (state === null) continue;
      const drawn = guardPolarities(code, state);
      if (drawn.size === 0) continue;
      seen.push(rel);
      const says = new RegExp(`aria-expanded=\\{(!?)\\s*${state}\\b`).exec(tag);
      if (says === null) {
        silent.push(`${rel}: the button that flips \`${state}\` says nothing`);
      } else if (!drawn.has(says[1] === "")) {
        silent.push(`${rel}: the button that flips \`${state}\` says the opposite of what is drawn`);
      }
    }
  }

  // A scan that reads JSX by shape fails by going blind: a tag it can no longer
  // parse is a tag it reports nothing about, and a rule that has stopped
  // reading the tree passes every time. Two guards against that, both derived
  // from the scan's own job rather than from a remembered number.
  //
  // The walker must still find every button element there is.
  let opened = 0;
  let parsed = 0;
  for (const [, raw] of screens()) {
    const code = withoutComments(raw);
    opened += (code.match(/<button[\s>]/g) ?? []).length;
    parsed += buttonTags(code).length;
  }
  assert.equal(parsed, opened, `the walker read ${parsed} of ${opened} button tags`);

  // And the classifier must still be recognising disclosures across the app,
  // not in whichever single file it happens to survive on.
  const files = new Set(seen);
  assert.ok(files.size >= 3, `disclosures found in ${files.size} files — the classifier has narrowed`);

  assert.deepEqual(silent, [], "pressing these announces nothing to a screen reader");
});

test("the attribute is bound to the state, not written down as a constant", () => {
  // `aria-expanded="false"` is the shape this rule decays into: it satisfies a
  // linter, it reads as done, and it tells every student the panel is shut for
  // as long as they leave it open.
  const frozen: string[] = [];
  for (const [rel, raw] of screens()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/aria-expanded=(?:"([^"]*)"|\{\s*(true|false)\s*\})/g)) {
      frozen.push(`${rel}: aria-expanded is fixed at ${m[1] ?? m[2]}`);
    }
  }
  assert.deepEqual(frozen, [], "an expanded state that never changes is worse than none");
});
