/**
 * The taller hit areas win the cascade, not just exist in it.
 *
 * `.tap-tall` and `.tap-tall-under` set only `inset`. They ride on `.tap`,
 * which sets the pseudo-element's content and position and an inset of its
 * own, and both classes sit on the same element as `.tap`. So all three rules
 * set `inset` on one `::after`, at the same specificity, and the sheet's order
 * is the only thing that picks one. Put the two after `.tap::after` and the
 * lines under /upload's tabs answer 44px; put them before and `.tap` wins, and
 * both are 32px strips again.
 *
 * Nothing else noticed. tests/generate-topic.test.ts adds the insets up
 * against the margins, reading each rule's numbers wherever it sits, so in w18
 * a mutant that moved both rules above `.tap::after` left every test passing.
 * The rules were written in the right order (Session 28 read them in that
 * order off the live stylesheet); this keeps them there.
 *
 * Order decides only between rules in the same cascade context. A rule moved
 * into an `@layer` loses to an unlayered one whatever its specificity, and
 * one moved into an `@media` applies only sometimes, so the check is: the same
 * context, no lower specificity, and later in the sheet. And it asks for one
 * `.tap::after` inset, because a second one further down, in any context,
 * would win over both.
 *
 * Importance comes before all three. w21's review put `!important` on
 * `.tap::after`'s inset and every check here still passed, while both lines
 * went back to 32px; so `.tap`'s inset may be important only if the tall ones
 * are too.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutCssComments } from "./strip-comments";

const CSS = withoutCssComments(src("app/globals.css"));

type Rule = { selectors: string[]; at: number; context: string; body: string };

/**
 * Every style rule in the sheet: its selectors, where its block opens, the
 * at-rules around it, and its declarations. Nested style rules are listed in
 * their own right, with the parent's selector in their context.
 */
function rulesOf(css: string): Rule[] {
  const out: Rule[] = [];
  const stack: { prelude: string; rule?: Rule }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const close = css.indexOf(c, i + 1);
      i = close < 0 ? css.length : close;
      continue;
    }
    if (c === "{") {
      const prelude = css.slice(start, i).trim();
      const entry: { prelude: string; rule?: Rule } = { prelude };
      if (!prelude.startsWith("@")) {
        entry.rule = {
          selectors: prelude.split(",").map((s) => s.trim().replace(/\s+/g, " ")),
          at: i,
          context: stack.map((s) => s.prelude.replace(/\s+/g, " ")).join(" > "),
          body: "",
        };
        out.push(entry.rule);
      }
      stack.push(entry);
      start = i + 1;
    } else if (c === "}") {
      const entry = stack.pop();
      if (entry?.rule) entry.rule.body = css.slice(entry.rule.at + 1, i);
      start = i + 1;
    } else if (c === ";") {
      start = i + 1;
    }
  }
  assert.equal(stack.length, 0, "app/globals.css has an unclosed block, so nothing below can be read from it");
  return out;
}

/**
 * Specificity as (ids, classes, types), for the plain selectors these rules
 * use. A functional pseudo-class (`:is`, `:where`, `:not`) takes its
 * specificity from its arguments, which this does not work out, so it refuses
 * one rather than guess.
 */
function specificity(selector: string): [number, number, number] {
  assert.ok(!selector.includes("("), `${selector} needs a real specificity calculation, not this one`);
  const ids = (selector.match(/#[\w-]+/g) ?? []).length;
  const pseudoElements = (selector.match(/::[\w-]+/g) ?? []).length;
  const rest = selector.replace(/::[\w-]+/g, " ");
  const classes = (rest.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) ?? []).length;
  const types = (rest.replace(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|:[\w-]+/g, " ").match(/(?:^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length;
  return [ids, classes, types + pseudoElements];
}

const atLeast = (a: [number, number, number], b: [number, number, number]) => {
  for (let k = 0; k < 3; k++) if (a[k] !== b[k]) return a[k] > b[k];
  return true;
};

const RULES = rulesOf(CSS);
const setsInset = (r: Rule) => /(^|[;\s])inset\s*:/.test(r.body);

/** The rules that set `inset` on the `::after` of an element carrying `cls`. */
function insetsFor(cls: string): { rule: Rule; selector: string }[] {
  const names = new RegExp(`\\.${cls.replace(/-/g, "\\-")}(?![\\w-])[^\\s>+~]*::after$`);
  return RULES.filter(setsInset).flatMap((rule) =>
    rule.selectors.filter((s) => names.test(s)).map((selector) => ({ rule, selector })),
  );
}

const lineOf = (at: number) => CSS.slice(0, at).split("\n").length;

/** Whether the rule's `inset` declaration is marked `!important`. */
function insetImportant(rule: Rule): boolean {
  return rule.body
    .split(";")
    .some((d) => /^\s*inset\s*:/i.test(d) && /!\s*important\s*$/i.test(d));
}

test("one rule sets .tap's inset, and it is the one the tall rules are ordered against", () => {
  const found = insetsFor("tap");
  assert.equal(
    found.length,
    1,
    `.tap::after's inset is set at lines ${found.map((f) => lineOf(f.rule.at)).join(", ")}; a later one would win over the tall rules`,
  );
  assert.equal(found[0].selector, ".tap::after");
  assert.match(found[0].rule.body, /position:\s*absolute/, "the rule read as .tap's is not the one that makes the region");
});

// `.tap-y`, the pack page's rating buttons' up-and-down-only region, is built
// the same way and loses the same way: moved above `.tap::after`, it gets
// `.tap`'s 8px each side back and the buttons reach across the gap between them.
for (const cls of ["tap-tall", "tap-tall-under", "tap-y"]) {
  test(`.${cls} wins over .tap on the element that carries both`, () => {
    const [base] = insetsFor("tap");
    const found = insetsFor(cls);
    assert.equal(found.length, 1, `.${cls}::after's inset is set ${found.length} times`);
    const [{ rule, selector }] = found;

    assert.equal(
      rule.context,
      base.rule.context,
      `.${cls} sits in "${rule.context || "the top level"}" and .tap in "${base.rule.context || "the top level"}", so order cannot decide between them`,
    );
    assert.ok(
      atLeast(specificity(selector), specificity(base.selector)),
      `${selector} is less specific than ${base.selector}, so .tap wins wherever it is`,
    );
    assert.ok(
      rule.at > base.rule.at,
      `.${cls}::after (line ${lineOf(rule.at)}) comes before .tap::after (line ${lineOf(base.rule.at)}), so .tap's inset wins and the line is a 32px strip`,
    );
    // Importance is weighed before specificity and order. An `!important` on
    // .tap's inset alone beats every normal declaration after it, and the
    // three checks above would all still hold.
    assert.ok(
      !insetImportant(base.rule) || insetImportant(rule),
      `.tap::after's inset is !important and .${cls}::after's is not, so .tap wins wherever the rules sit`,
    );
  });
}

test("the importance reading sees an !important inset, spacing aside", () => {
  // Proof of life for the check above: if this read nothing, `!important`
  // on .tap would pass it.
  const rule = (body: string): Rule => ({ selectors: [".tap::after"], at: 0, context: "", body });
  assert.equal(insetImportant(rule("content:\"\";position:absolute;inset:-6px -8px")), false);
  assert.equal(insetImportant(rule("inset: -6px -8px !important;")), true);
  assert.equal(insetImportant(rule("inset:-6px -8px!IMPORTANT")), true);
  assert.equal(insetImportant(rule("inset: -6px -8px ! important")), true);
  assert.equal(insetImportant(rule("inset:-6px -8px;color:red !important")), false);
});

test("the specificity reading counts what it says it does", () => {
  // Proof of life for the helper the order check leans on: if these tied,
  // "no lower specificity" would pass anything.
  assert.deepEqual(specificity(".tap::after"), [0, 1, 1]);
  assert.deepEqual(specificity(".tap-tall::after"), [0, 1, 1]);
  assert.deepEqual(specificity("a.tap::after"), [0, 1, 2]);
  assert.deepEqual(specificity(".tap.relative::after"), [0, 2, 1]);
  assert.deepEqual(specificity("#x .tap::after"), [1, 1, 1]);
  assert.ok(!atLeast(specificity(".tap-tall::after"), specificity("a.tap::after")));
});
