/**
 * Pressing Enter in a field that has a Save button next to it.
 *
 * Four fields on /settings and one on /upload did nothing. You typed a new
 * username, pressed Enter, and the page sat there — the only way through was
 * to find the button and click it. The same field on /profile has handled
 * Enter all along, and /auth, /reset-password and /feedback are real forms, so
 * this was drift rather than a decision: the convention was in the codebase
 * and two screens were outside it.
 *
 * The change-password form got a `<form>` rather than three key handlers, and
 * that distinction is the point of the fix rather than a detail of it. A
 * password manager decides whether to offer to save a new password on a submit
 * event. There was no form on that screen, so there was no submit event — the
 * `autocomplete="new-password"` on those boxes was announcing what they held
 * and then never giving the manager the moment to act on it. Three onKeyDown
 * handlers would have fixed Enter and left that half broken.
 *
 * A `<form>` brings its own trap, which is the second test here. A `<button>`
 * inside a form with no `type` is a submit button. The "Forgot your password?"
 * link on /settings is a `<button>`, and inside the new form an untyped one
 * would send the change-password request instead of the reset email — on
 * click and on Enter alike. Every button in every form now says which it is,
 * and that is checked rather than remembered.
 *
 * There is no DOM in this suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, src, tag } from "./source-scan";

/** Types where Enter means "done", not a newline and not a date picker. */
const TEXTISH = new Set(["text", "email", "password", "search", "url", "tel", "number"]);

/**
 * Fields where Enter deliberately does nothing, and why. Each of these is a
 * decision; a field that is simply new lands in neither this list nor the two
 * mechanisms above it, and fails.
 */
const EXCEPTIONS: Record<string, string> = {
  "dashboard.searchPlaceholder":
    "filters the list as you type, so there is nothing left to submit",
  "settings.typeDeletePlaceholder":
    "confirms deleting the account — Enter on a destructive confirm is a hazard, not a convenience",
  "common.packTitle":
    "one field of a bulk edit that has its own Save and Cancel, alongside textareas where Enter is a newline",
  "common.stepHeading": "same bulk edit",
  "common.conceptTerm": "same bulk edit",
};

/** The `[start, end)` span of each top-level `<form>`, nesting counted. */
function formRanges(code: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of code.matchAll(/<form\b/g)) {
    if (out.some(([a, b]) => m.index > a && m.index < b)) continue;
    let depth = 1, i = code.indexOf(">", m.index);
    while (depth > 0) {
      const open = code.indexOf("<form", i + 1);
      const close = code.indexOf("</form>", i + 1);
      if (close < 0) { i = code.length; break; }
      if (open >= 0 && open < close) { depth++; i = open; } else { depth--; i = close + 7; }
    }
    out.push([m.index, i]);
  }
  return out;
}

/**
 * What to call a field in a failure message, preferring something that will
 * still mean the same thing after the file is reformatted.
 */
function name(t: string, rel: string, line: number): string {
  const key = (attr: string) =>
    t.match(new RegExp(`${attr}=\\{t\\("([^"]+)"\\)\\}`))?.[1] ?? t.match(new RegExp(`${attr}="([^"]+)"`))?.[1];
  return key("aria-label") ?? key("placeholder") ?? t.match(/\bid="([^"]+)"/)?.[1] ?? `${rel}:${line}`;
}

type Field = { rel: string; line: number; id: string; how: "form" | "key" | "exception" | null };

const FIELDS: Field[] = [];
const BUTTONS: string[] = [];

for (const [rel, raw] of sources()) {
  const code = withoutComments(raw);
  const forms = formRanges(code);
  const at = (i: number) => code.slice(0, i).split("\n").length;

  for (const m of code.matchAll(/<input\b/g)) {
    const t = tag(code, m.index);
    const literal = t.match(/\btype="([^"]+)"/)?.[1];
    const expr = t.match(/\btype=\{([^}]*)\}/)?.[1];
    if (literal && !TEXTISH.has(literal)) continue;
    // `type={showPassword ? "text" : "password"}` is a password box either way.
    if (expr && !/"(text|password|email)"/.test(expr)) continue;
    // `readOnly` answers this guard's own question: nothing can be typed into
    // it, so there is nothing Enter could submit. The premise widened when
    // /upgrade grew the copy-the-payment-link fallback — a field that exists
    // only to be selected and copied by hand when the clipboard refuses, which
    // is the opposite of a field somebody fills in. Narrow on purpose: an
    // editable field with a button beside it is still caught.
    if (/\breadOnly\b/.test(t)) continue;

    const line = at(m.index);
    const id = name(t, rel, line);
    // Form ancestry per field, not per file: /settings now has a form around
    // its password boxes and a delete-account confirm well outside it, and a
    // file-level flag would call that confirm handled.
    const how = forms.some(([a, b]) => m.index > a && m.index < b) ? "form"
      : /onKeyDown/.test(t) ? "key"
      : id in EXCEPTIONS ? "exception"
      : null;
    FIELDS.push({ rel, line, id, how });
  }

  for (const [a, b] of forms) {
    const body = code.slice(a, b);
    for (const m of body.matchAll(/<button\b/g)) {
      if (!/\btype="(submit|button|reset)"/.test(tag(body, m.index))) {
        BUTTONS.push(`${rel}:${at(a + m.index)} is a <button> inside a <form> with no type — it submits`);
      }
    }
  }
}

test("a field with a button beside it submits when you press Enter", () => {
  const dead = FIELDS.filter((f) => f.how === null).map((f) => `${f.rel}:${f.line} (${f.id}) is in no form and handles no key`);
  assert.deepEqual(dead, [],
    "type into this, press Enter, and nothing happens — wrap it in a form, handle Enter, or add it to EXCEPTIONS with the reason");
});

test("every button inside a form says whether it submits", () => {
  assert.deepEqual(BUTTONS, [],
    "an untyped button in a form is a submit button, so this fires the form's action instead of its own onClick");
});

test("the change-password boxes are a real form, not three key handlers", () => {
  // The half of this that Enter alone does not fix: a password manager offers
  // to save a new password when a form submits, and only then.
  const code = withoutComments(src("app/settings/page.tsx"));
  const forms = formRanges(code);
  const holding = forms.filter(([a, b]) => code.slice(a, b).includes('id="settings-new-password"'));
  assert.equal(holding.length, 1, "the new-password box is not inside exactly one form");
  const body = code.slice(...holding[0]);
  for (const id of ["settings-current-password", "settings-new-password", "settings-confirm-password"]) {
    assert.ok(body.includes(`id="${id}"`), `${id} is outside the form its two siblings are in`);
  }
  assert.match(body, /onSubmit=\{[^}]*preventDefault/, "the form submits to the server and reloads the page");
  assert.match(body, /<button type="submit"/, "no submit button, so Enter submits nothing");
});

test("the fields are still there to be submitted", () => {
  // Not targets. They are what was there when the rule was written, so a scan
  // that quietly stops matching the shape it looks for is noticed.
  assert.ok(FIELDS.length >= 24, `only ${FIELDS.length} fields found — did the scan stop matching?`);
  const covered = FIELDS.filter((f) => f.how === "form").length;
  assert.ok(covered >= 8, `only ${covered} fields sit inside a form — did form detection stop working?`);
  const keyed = FIELDS.filter((f) => f.how === "key").length;
  assert.ok(keyed >= 8, `only ${keyed} fields handle Enter themselves`);
});
