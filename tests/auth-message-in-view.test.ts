/**
 * /auth's two answers to a press, the alert and "reset link sent", where the
 * student is looking.
 *
 * Measured with headless Chrome on a production build before this, in English,
 * Korean and Sinhala: after a wrong password, Forgot password? or a signup
 * with a registered address, the line was drawn 190px under the Login button,
 * below the second button, the Terms line and the have-an-account line. Its
 * top stood at 615 to 653px on a 320x568 screen that had not scrolled, so
 * nine cases of nine were off the screen, and the button had spun and nothing
 * had changed. Forgot was the worst of them: the mail had been sent and nobody
 * was told. /reset-password has always drawn its alert above Save.
 *
 * What is held here is read off app/auth/page.tsx: both lines are inside the
 * form and above its submit button, under the password block and the Forgot
 * line; whichever is said is scrolled onto the screen; the gap above them is
 * more than "Forgot password?" reaches down for a thumb; and neither is drawn,
 * nor any room kept for one, when there is nothing to say.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/auth/page.tsx"));

/** Tailwind's spacing step in px, the one tests/auth-login-tap.test.ts adds up with. */
const STEP = 4;

const FORM = PAGE.indexOf("<form ref={formRef}");
const FORM_END = PAGE.indexOf("</form>");
const SUBMIT = PAGE.indexOf('type="submit"');
const ALERT = PAGE.indexOf('id="auth-error"');
const STATUS = PAGE.indexOf('role="status"', ALERT);
const FORGOT = PAGE.indexOf("onClick={() => void forgot()}");

/** The `<p` the attribute at `at` belongs to, and its literal className. */
function paragraph(at: number): { open: number; markup: string; cls: string } {
  const open = PAGE.lastIndexOf("<p", at);
  const markup = tag(PAGE, open);
  assert.ok(open >= 0 && open + markup.length > at, "the attribute is no longer on a <p>");
  const cls = /className="([^"]*)"/.exec(markup)?.[1];
  assert.ok(cls !== undefined, `no literal className: ${markup}`);
  return { open, markup, cls };
}

/** `n` of the bare utility `name-n` in `cls`, in px; 0 when it is not there. */
function px(cls: string, name: string): number {
  const found = new RegExp(`(?<![\\w:-])${name}-(\\d+(?:\\.\\d+)?)(?![\\w.-])`).exec(cls);
  return found ? Number(found[1]) * STEP : 0;
}

test("the page still has one form, one submit button, one alert and one status line to place", () => {
  for (const [name, at] of Object.entries({ FORM, FORM_END, SUBMIT, ALERT, STATUS, FORGOT })) {
    assert.ok(at >= 0, `${name} is gone from app/auth/page.tsx`);
  }
  assert.equal(PAGE.split('type="submit"').length - 1, 1, "more than one submit button: which one is the line above?");
  assert.equal(PAGE.split('id="auth-error"').length - 1, 1, "the alert is drawn in two places");
  assert.ok(FORM < FORM_END);
});

test("the alert is drawn inside the form, above the button that was pressed", () => {
  assert.ok(ALERT > FORM && ALERT < FORM_END, "the alert is outside the form: under the buttons, the Terms line and the keyboard");
  assert.ok(ALERT < SUBMIT, "the alert is under the submit button, past the bottom of a 320x568 screen");
  const { markup } = paragraph(ALERT);
  assert.match(markup, /\srole="alert"/, "the alert lost its role");
});

test('"reset link sent" is drawn inside the form, above the button, too', () => {
  assert.ok(STATUS > FORM && STATUS < FORM_END, '"Check your email for a reset link" is outside the form, where nobody who asked for it sees it');
  assert.ok(STATUS < SUBMIT, '"Check your email for a reset link" is under the submit button');
  const { open } = paragraph(STATUS);
  assert.match(PAGE.slice(PAGE.lastIndexOf("{", open), open), /^\{message && \(\s*$/, "the status line in the form is not the one that says `message`");
});

test("both come after the password block and its Forgot line, not between the fields", () => {
  assert.ok(FORGOT > FORM && FORGOT < ALERT && FORGOT < STATUS, "a line is drawn above Forgot password?, pushing the link the student may need away from the field");
  assert.ok(PAGE.indexOf('id="password"') < ALERT);
  // Not inside the Forgot button's own block either: that is the password
  // field's `<div>`, and a line in it would sit in the 20px the link answers on.
  const between = PAGE.slice(FORGOT, PAGE.lastIndexOf("<p", ALERT));
  assert.ok(between.includes("</div>"), "the alert is inside the password block, under the Forgot line's tap region");
});

test("the fields still name the alert that is now beside them", () => {
  // groupFieldError points aria-describedby at this id; the alert kept it.
  assert.match(PAGE, /groupFieldError\(error, "email", "auth-error"\)/);
  assert.match(PAGE, /groupFieldError\(error, "password", "auth-error"\)/);
  const hint = PAGE.indexOf('t("auth.googleInWebview")');
  const { open } = paragraph(ALERT);
  assert.ok(hint > open && hint < PAGE.indexOf("</p>", open), "the line about Google is no longer inside the alert it explains");
});

test("neither line is drawn, and no room is kept, when there is nothing to say", () => {
  for (const [at, cond] of [[ALERT, "error"], [STATUS, "message"]] as const) {
    const { open } = paragraph(at);
    const before = PAGE.slice(Math.max(0, open - 40), open);
    assert.match(before, new RegExp(`\\{${cond} && \\(\\s*$`), `the ${cond} line is rendered unconditionally, or inside a wrapper that is: ${before.trim()}`);
  }
  // No always-there element between the password block and the buttons: the
  // only things in that stretch are the two conditionals.
  const blockEnd = PAGE.indexOf("</div>", PAGE.indexOf("</button>", FORGOT));
  const buttons = PAGE.lastIndexOf("<div", SUBMIT);
  const stretch = PAGE.slice(blockEnd + "</div>".length, buttons)
    .replace(/\{error && \([\s\S]*?<\/p>\s*\)\}/, "")
    .replace(/\{message && \([\s\S]*?<\/p>\s*\)\}/, "");
  assert.equal(stretch.replace(/\{\s*\}/g, "").trim(), "", `something is always drawn between the password block and the buttons: ${stretch.trim().slice(0, 120)}`);
});

test("the line that was said is scrolled onto the screen", () => {
  const refs = [ALERT, STATUS].map((at) => {
    const ref = /\sref=\{(\w+)\}/.exec(paragraph(at).markup)?.[1];
    assert.ok(ref, "a line has no ref, so nothing can bring it into view");
    return ref;
  });
  const call = /\(?([\w.?\s]+?)\)?\?\.scrollIntoView\(\{\s*block:\s*"nearest"\s*\}\)/.exec(PAGE);
  assert.ok(call, 'no scrollIntoView({ block: "nearest" }) in the page: a line under the fold stays there');
  for (const ref of refs) assert.ok(call[1].includes(`${ref}.current`), `${ref} is never scrolled into view`);
  // Inside an effect that runs again each time either is said.
  const effect = PAGE.lastIndexOf("useEffect(", call.index);
  const deps = /\}, \[([^\]]*)\]\);/.exec(PAGE.slice(call.index));
  assert.ok(effect >= 0 && deps, "the scroll is not in an effect with dependencies");
  assert.ok(!PAGE.slice(effect, call.index).includes("useEffect(", 1), "the scroll is not in an effect of its own");
  const keyed = deps[1].split(",").map((d) => d.trim()).sort();
  assert.deepEqual(keyed, ["error", "message"], `the effect is keyed on [${deps[1]}], so a second wrong password or a reset link would not be brought back`);
  // And it takes no focus: the student is in the box they have to correct.
  assert.ok(!/\.focus\(/.test(PAGE.slice(effect, call.index + call[0].length)), "the effect moves focus out of the field being corrected");
});

test('the lines stand clear of the 20px "Forgot password?" answers on below its words', () => {
  const forgotCls = /className="([^"]*)"/.exec(tag(PAGE, PAGE.lastIndexOf("<button", FORGOT)))?.[1] ?? "";
  const reach = Number(/(?<![\w-])after:-bottom-\[(\d+)px\]/.exec(forgotCls)?.[1]);
  assert.ok(reach > 0, `Forgot password? no longer says how far down it answers: ${forgotCls}`);
  const formCls = /className=\{showGoogle \? "([^"]*)"/.exec(tag(PAGE, FORM))?.[1] ?? "";
  const between = px(formCls, "space-y");
  assert.ok(between > 0, `the form no longer spaces its children with space-y: ${formCls}`);
  for (const at of [ALERT, STATUS]) {
    const { cls } = paragraph(at);
    // Sibling margins collapse to the larger of the two, they do not add.
    const gap = Math.max(between, px(cls, "mt"));
    assert.ok(gap >= reach, `a line starts ${gap}px under the password block and Forgot password? answers ${reach}px down: a press there lands on the line (${cls})`);
    assert.ok(!/(?<![\w:-])(absolute|fixed|sticky|relative)\b/.test(cls), `a positioned line paints over the Forgot region: ${cls}`);
    assert.ok(!/(?<![\w:-])-mt-/.test(cls), `a negative margin pulls the line up into the Forgot region: ${cls}`);
  }
});
