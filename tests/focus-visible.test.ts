/**
 * Fields that turn off their own focus ring, and the CSS that has to give one
 * back.
 *
 * Every text field in this app carries Tailwind's `outline-none`, because the
 * browser's default ring is a grey box that ignores the theme. globals.css is
 * what replaces it. That rule used to name the types it covered:
 *
 *     input[type="text"], input[type="email"], input[type="password"],
 *     input[type="number"], textarea, select
 *
 * An attribute selector matches the attribute, not the effective type. So
 * `<input value={title} …>` — no `type=` at all, which the browser treats as
 * text — matched none of them. It kept `outline-none` and got nothing back:
 * tabbing into it moved focus somewhere with no visible sign of it. That was
 * the pack title on two screens, the card question and answer editors, and
 * both exam date pickers (`type="date"`, also unnamed). Eight fields, all of
 * them things you edit, all of them reachable only by tab if you are not using
 * a mouse. WCAG 2.4.7 Focus Visible, AA.
 *
 * The rule is now written as an exclusion — everything except the types that
 * draw their own control — so a field type nobody thought of is covered
 * instead of skipped.
 *
 * This test reads the selector out of globals.css rather than restating it.
 * A copy here would be a second list that has to agree with the first, which
 * is the failure being fixed. Narrow the CSS and this fails; add a field with
 * an exotic type and it keeps passing, because the CSS genuinely covers it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { sources, src, tag, blockEnd, closeParen } from "./source-scan";

/**
 * Comments stripped once, so the walkers below never have to think about them.
 *
 * The CSS stripper, not the TypeScript one. On this sheet today they agree to the
 * byte, so this is not a bug fix — it is the walker written for the language the
 * file is in, ahead of the first `border-radius: 50% / 20%` or unquoted `url()`
 * that makes the difference. The reasons are set out where it is defined.
 */
const CSS = withoutCssComments(src("app/globals.css"));

type Rule = { selector: string; body: string };

/**
 * Every style rule in the sheet, at-rule blocks walked into.
 *
 * The rule is found by what it does, not by where it sits. An earlier version
 * of this test looked up a fixed substring and sliced backwards to the
 * preceding `}` or `*​/` — which meant a comment above the rule shifted the
 * slice by one character and the test reported the entire app as broken, and
 * deleting the rule outright threw at import instead of failing a named test.
 */
function rules(css: string, out: Rule[] = []): Rule[] {
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    // `@import "…";` and `@charset` end without a block; without this the
    // statement glues itself to the front of the next rule's selector.
    if (c === ";") { start = i + 1; continue; }
    if (c === "}") { start = i + 1; continue; }
    if (c !== "{") continue;
    const selector = css.slice(start, i).replace(/\s+/g, " ").trim();
    const end = blockEnd(css, i);
    const body = css.slice(i + 1, end - 1);
    if (selector.startsWith("@")) rules(body, out);
    else out.push({ selector, body });
    i = end - 1;
    start = end;
  }
  return out;
}

/** A selector list split on its top-level commas — the ones inside `:not()` are not separators. */
function selectorList(list: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) { out.push(list.slice(start, i).trim()); start = i + 1; }
  }
  out.push(list.slice(start).trim());
  return out.filter(Boolean);
}

/**
 * The rules that draw a ring on a focused field: `:focus` (not
 * `:focus-visible`, which is the button half) with a `box-shadow` in the body.
 */
const FIELD_RULES = rules(CSS).filter(
  (r) => r.selector.includes(":focus") && !r.selector.includes(":focus-visible") && r.body.includes("box-shadow"),
);

/** Every selector across those rules, so splitting one rule into two is fine. */
const SELECTORS = FIELD_RULES.flatMap((r) => selectorList(r.selector));

/**
 * Does the CSS cover an `<input>` whose `type` attribute is `t` (null when it
 * has none)? Only the shapes the rule has ever used: a bare tag, an exact
 * type, and an exclusion list.
 */
function coversInput(t: string | null): boolean {
  return SELECTORS.some((s) => {
    if (!/^input\b/.test(s)) return false;
    // A compound narrows twice. `input[type="text"]:not([type="date"])` is
    // still only text fields, and reading the :not() alone would call it a
    // rule that covers everything — a parser passing itself.
    const exact = s.match(/^input\[type="([^"]+)"\]/);
    if (exact && t !== exact[1]) return false;
    const at = s.indexOf(":not(");
    if (at >= 0) {
      const inner = s.slice(at + 4, closeParen(s, at + 4));
      const excluded = [...inner.matchAll(/\[type="([^"]+)"\]/g)].map((m) => m[1]);
      // :not([type="checkbox"]) is true of an element with no type attribute.
      if (t !== null && excluded.includes(t)) return false;
    }
    return exact !== null || at >= 0 || /^input:focus/.test(s);
  });
}

/** `textarea` and `select` are named outright, or they are not covered. */
const coversTag = (name: string) => SELECTORS.includes(`${name}:focus`);

type Field = { rel: string; line: number; what: string; covered: boolean };

const FIELDS: Field[] = [];
for (const [rel, raw] of sources()) {
  const code = withoutComments(raw);
  for (const m of code.matchAll(/<(input|textarea|select)\b/g)) {
    const t = tag(code, m.index);
    if (!/outline-none/.test(t)) continue;
    const line = code.slice(0, m.index).split("\n").length;
    // textarea and select are named outright and have never been the problem.
    if (m[1] !== "input") { FIELDS.push({ rel, line, what: m[1], covered: coversTag(m[1]) }); continue; }

    const literal = t.match(/\btype="([^"]+)"/)?.[1];
    const expr = t.match(/\btype=\{([^}]*)\}/)?.[1];
    if (literal) FIELDS.push({ rel, line, what: `type="${literal}"`, covered: coversInput(literal) });
    else if (expr) {
      // `type={showPassword ? "text" : "password"}` is covered only if every
      // value it can take is.
      const vals = [...expr.matchAll(/"([a-z]+)"/g)].map((v) => v[1]);
      FIELDS.push({ rel, line, what: `type={${expr.trim().slice(0, 32)}}`, covered: vals.length > 0 && vals.every(coversInput) });
    } else FIELDS.push({ rel, line, what: "no type attribute", covered: coversInput(null) });
  }
}

test("every field that hides its focus ring is given one back", () => {
  const invisible = FIELDS.filter((f) => !f.covered)
    .map((f) => `${f.rel}:${f.line} (${f.what}) sets outline-none and no rule in globals.css matches it`);
  assert.deepEqual(invisible, [],
    "tab into this and nothing moves on screen — a keyboard user cannot tell where they are");
});

test("the focus ring is drawn by excluding, not by listing", () => {
  // The shape matters, not just today's outcome. A list of types is a list
  // that goes stale silently; the failure it caused was an <input> with no
  // type attribute at all, which no list of types can ever name.
  assert.ok(SELECTORS.some((s) => s.startsWith("input:not(")),
    `no exclusion selector among ${JSON.stringify(SELECTORS)} — the input focus rule went back to naming types, and the next field with an unlisted type gets no ring and nothing says so`);
  const named = SELECTORS.filter((s) => /^input\[type="/.test(s));
  assert.deepEqual(named, [], "an exact-type input selector is back alongside the exclusion");
});

test("keyboard focus is visible on buttons and links too", () => {
  // The other half of 2.4.7, and the half that was already right. Here so that
  // deleting it is a failing test rather than a quiet regression.
  const ring = rules(CSS).filter((r) => r.selector.includes(":focus-visible") && /outline:\s*2px solid/.test(r.body));
  const covered = ring.flatMap((r) => selectorList(r.selector));
  for (const target of ["a:focus-visible", "button:focus-visible", '[role="button"]:focus-visible']) {
    assert.ok(covered.includes(target), `${target} has no 2px outline — ${JSON.stringify(covered)}`);
  }
});

test("the fields are still there to be focused", () => {
  // Not a target. It is what was there when the rule was written, so a scan
  // that stops matching the shape it looks for is noticed.
  assert.ok(FIELDS.length >= 39, `only ${FIELDS.length} fields hide their outline — did the scan stop matching?`);
  const screens = new Set(FIELDS.map((f) => f.rel));
  assert.ok(screens.size >= 12, `${screens.size} screens — one stopped being scanned`);
});
