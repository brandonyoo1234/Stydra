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
 *
 * The second half of the file is the same argument about the same file one rule
 * further down — buttons, links, and anything given a `tabIndex` — which was
 * still a list when this one stopped being one, and had already gone stale.
 * Its docblock is above the scan it belongs to.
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

/**
 * The other half of 2.4.7: everything that takes focus and is not a field.
 *
 * The same failure as the fields, one rule further down. That selector was a
 * list too — `a`, `button`, `[role="button"]` — and it went stale the same way:
 * `[role="button"]` matches nothing in the tree, and the five `tabIndex={0}`
 * scroll containers tests/wrapping.test.ts requires are not `a` or `button`, so
 * the app's ring skipped every one of them. It is an exclusion now, so the
 * check below is what it should always have been: find what can be tabbed to,
 * and ask the stylesheet whether it reaches it.
 */
const RING_SELECTORS = rules(CSS)
  .filter((r) => r.selector.includes(":focus-visible") && /outline:\s*2px solid/.test(r.body))
  .flatMap((r) => selectorList(r.selector));

/** An element as much of it as a selector can see. */
type El = { rel: string; line: number; what: string; tag: string; role: string | null; tabIndex: string | null };

/** Does one simple selector — a tag name or one `[attr="value"]` — match `el`? */
function matches(sel: string, el: El): boolean {
  const attr = /^\[([a-z-]+)="([^"]*)"\]$/.exec(sel);
  if (!attr) return sel === el.tag;
  if (attr[1] === "role") return el.role === attr[2];
  if (attr[1] === "tabindex") return el.tabIndex === attr[2];
  return false;
}

/**
 * Does the ring rule reach `el`? Only the shapes this selector has ever used: a
 * bare `:focus-visible`, one narrowed by a tag or an attribute, and either of
 * those with a `:not()` list — which is read, not skipped, because a rule that
 * excludes an element is a rule that does not cover it.
 */
function ringReaches(el: El): boolean {
  return RING_SELECTORS.some((s) => {
    const at = s.indexOf(":not(");
    const head = (at === -1 ? s : s.slice(0, at)).replace(":focus-visible", "").trim();
    if (head && !matches(head, el)) return false;
    if (at >= 0 && selectorList(s.slice(at + 5, closeParen(s, at + 4) - 1)).some((part) => matches(part, el))) return false;
    return true;
  });
}

/**
 * Everything in the tree a Tab key can land on, minus the fields above.
 *
 * Three ways in, and the third is the one the old list could not have named:
 * `<button>`, a link (`<a>` or next/link's `<Link>`, which renders one), and
 * `tabIndex={0}` on anything at all.
 */
const FOCUSABLE: El[] = [];
for (const [rel, raw] of sources()) {
  if (!rel.endsWith(".tsx")) continue;
  const code = withoutComments(raw);
  for (let i = 0; i < code.length; i++) {
    if (code[i] !== "<" || !/[A-Za-z]/.test(code[i + 1] ?? "")) continue;
    const opening = tag(code, i);
    i += opening.length - 1;
    const name = /^<([A-Za-z][\w.]*)/.exec(opening)?.[1] ?? "";
    const tabIndex = /\btabIndex=\{(-?\d+)\}/.exec(opening)?.[1] ?? null;
    if (name !== "button" && name !== "a" && name !== "Link" && tabIndex !== "0") continue;
    FOCUSABLE.push({
      rel,
      line: code.slice(0, i).split("\n").length,
      what: name === "Link" ? "<Link> (an <a>)" : `<${name}>${tabIndex === "0" ? " tabIndex={0}" : ""}`,
      tag: name === "Link" ? "a" : name,
      role: /\brole="([^"]+)"/.exec(opening)?.[1] ?? null,
      tabIndex,
    });
  }
}

test("keyboard focus is visible on everything else that can hold it", () => {
  const invisible = [...new Set(FOCUSABLE.filter((e) => !ringReaches(e)).map((e) => `${e.rel}:${e.line} ${e.what}`))];
  assert.deepEqual(invisible, [],
    `no rule in globals.css draws a ring on these, so tabbing to one moves focus with nothing on screen to say where it went — the ring selectors are ${JSON.stringify(RING_SELECTORS)}`);
});

test("the ring is drawn by excluding too, and stops where focus is only moved to", () => {
  // Same argument as the fields: a list of what to cover is a list that goes
  // stale in silence. `[role="button"]` sat in the old one matching nothing at
  // all while five real scroll boxes went without.
  assert.ok(RING_SELECTORS.some((s) => s.startsWith(":focus-visible:not(")),
    `no exclusion selector among ${JSON.stringify(RING_SELECTORS)} — the ring rule went back to naming tags, and the next focusable thing that is not one of them gets nothing`);
  const named = RING_SELECTORS.filter((s) => /^[a-z]/.test(s));
  assert.deepEqual(named, [], "a tag-named ring selector is back alongside the exclusion");

  // `tabindex="-1"` is not in the tab order — it is where the app *puts* focus:
  // <main> for the skip link on 37 screens, the three dialogs, the two "done"
  // headings. A ring there is a box drawn round the whole page as the reward
  // for skipping to the content.
  const main: El = { rel: "", line: 0, what: "", tag: "main", role: null, tabIndex: "-1" };
  assert.equal(ringReaches(main), false,
    "the ring reaches <main tabIndex={-1}>, the skip link's target on every screen");
  for (const t of ["input", "textarea", "select"]) {
    assert.equal(ringReaches({ ...main, tag: t, tabIndex: null }), false,
      `the ring reaches <${t}>, which already gets the box-shadow one above — two rings, not one`);
  }

  // Skipping our own rule leaves the browser's, which Chrome does draw. So the
  // exclusion is only half the answer and the other half has to be in the file.
  assert.ok(
    rules(CSS).some((r) => selectorList(r.selector).includes('[tabindex="-1"]:focus') && /outline:\s*none/.test(r.body)),
    'nothing in globals.css turns the ring off for [tabindex="-1"]. Excluding those elements from the app\'s rule only hands them back to the browser\'s, which is a 1px box drawn around the whole of <main>.',
  );
});

/**
 * The class on an opening tag that says "no focus ring, this one element", or
 * null. Any stack of Tailwind variants in front of it, because `focus:` is one
 * spelling of it and `focus-visible:` and `md:focus:` are others — and the tail
 * is guarded so an arbitrary utility that merely starts the same way is not it.
 */
const suppressesRing = (opening: string) => /(?:^|[\s"'])((?:[\w-]+:)*outline-none)(?![\w-])/.exec(opening)?.[1] ?? null;

test("no element turns its own focus ring off by hand", () => {
  // Five did — the three dialogs and the two confirmation headings — and the
  // voice tutor's orb carried `focus:outline-none`, which had never once
  // applied: Tailwind's utilities live in `@layer utilities` and globals.css
  // is in no layer at all, so the app's rule wins whatever the specificity is.
  // Both shapes are the same mistake as a selector list, written per element:
  // 42 more elements needed the same thing and did not say so.
  const byHand: string[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    for (let i = 0; i < code.length; i++) {
      if (code[i] !== "<" || !/[A-Za-z]/.test(code[i + 1] ?? "")) continue;
      const opening = tag(code, i);
      i += opening.length - 1;
      const name = /^<([A-Za-z][\w.]*)/.exec(opening)?.[1] ?? "";
      // The fields are the exception and have their own rule and their own
      // test above: `outline-none` is what makes room for the box-shadow.
      if (name === "input" || name === "textarea" || name === "select") continue;
      const hit = suppressesRing(opening);
      if (hit) byHand.push(`${rel}:${code.slice(0, i).split("\n").length} <${name}> has \`${hit}\``);
    }
  }

  // Both spellings named outright. The scan finds nothing in the tree today,
  // which is the point of it — and also means it could quietly stop matching
  // half of what it is for and still pass.
  assert.equal(suppressesRing('<div className="rounded-2xl outline-none">'), "outline-none");
  assert.equal(suppressesRing('<button className="focus:outline-none">'), "focus:outline-none");
  assert.equal(suppressesRing('<div className="focus-visible:outline-none">'), "focus-visible:outline-none");
  assert.equal(suppressesRing('<div className="outline-none-of-your-business">'), null);
  assert.equal(suppressesRing('<div className="ring-outline-none">'), null);

  assert.deepEqual(byHand, [],
    "globals.css already decides who gets a focus ring — everything focusable, except the fields and " +
      "the elements focus is only moved to. An `outline-none` on one element is either a duplicate of " +
      "that or a disagreement with it, and neither is visible from the stylesheet.");
});

test("the fields are still there to be focused", () => {
  // Not a target. It is what was there when the rule was written, so a scan
  // that stops matching the shape it looks for is noticed.
  assert.ok(FIELDS.length >= 39, `only ${FIELDS.length} fields hide their outline — did the scan stop matching?`);
  const screens = new Set(FIELDS.map((f) => f.rel));
  assert.ok(screens.size >= 12, `${screens.size} screens — one stopped being scanned`);

  assert.ok(FOCUSABLE.length >= 380, `only ${FOCUSABLE.length} focusable elements — did the scan stop matching?`);
  const boxes = FOCUSABLE.filter((e) => e.tabIndex === "0");
  assert.ok(boxes.length >= 5,
    `${boxes.length} elements are focusable by \`tabIndex={0}\` alone. Those are the scroll containers ` +
      "tests/wrapping.test.ts requires, and they are the reason this rule is an exclusion — if the scan " +
      "stops finding them it stops testing the thing that was broken.");
});
