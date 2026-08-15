/**
 * Fields with no name, labels that label nothing, and password boxes no
 * password manager can see.
 *
 * Three rules about the same handful of fields, all broken the same way — half
 * the app got it right and half drifted.
 *
 * **A field nothing names is announced as "edit text".** This rule was missing
 * for as long as the file existed, and the gap is the shape of the file: it
 * checked that every <label> labels a field, which is not the same question as
 * whether every field has a label. Twelve didn't. The paste box on /upload —
 * the front door of a product built around pasting notes — was one of them,
 * and it went unnoticed until something else was being attached to it. The
 * others were both search boxes, both AI tutor message boxes, the recall
 * answer box, the four inline card editors on /pack and /upload (whose step
 * and concept siblings, in the same grid, all had names), the rename box on
 * /profile, and both boxes in the delete-account flow — including the one
 * where you type DELETE, on the one screen where getting it wrong is
 * irreversible.
 *
 * Every one of them had a placeholder, which is why it looked handled. A
 * placeholder is not a name: it is grey, it fails contrast, and it is gone at
 * the first keystroke — so the moment you most need to know which box you are
 * in is the moment nothing tells you.
 *
 * **A <label> is only a label if it points at a control.** Five of them didn't.
 * The change-password form on /settings was three boxes with the words
 * "Current password", "New password" and "Confirm password" sitting above
 * them, each a plain <label> with no `htmlFor` and each input with no `id`.
 * On screen that reads as a labelled form. To anything that isn't looking at
 * it, it is three unnamed password boxes with three unrelated bits of text
 * nearby: clicking the word doesn't focus the field, and a screen reader
 * announces "password, edit text" three times in a row. The placeholder was
 * the only name they had, and a placeholder disappears the moment you type —
 * so the one point where you most need to know which box you are in is the one
 * point where nothing tells you.
 *
 * **A credential field has to say what it holds.** `autocomplete` is what
 * decides whether a password manager offers to fill a login and offers to save
 * a new password (and WCAG 1.3.5 Identify Input Purpose, AA, asks for it). Two
 * fields had it, five didn't — including all three on the change-password
 * form, which is exactly where a manager needs to know that one box is the old
 * password and two are the new one. Without it, changing your password means
 * doing it by hand, and a password typed by hand is a password chosen to be
 * typeable.
 *
 * /auth and /reset-password were already right, which is what made this drift
 * rather than an oversight — the pattern was in the codebase, it just wasn't
 * everywhere.
 *
 * The autocomplete rule stops at email and password on purpose. Username reads
 * two ways: on signup it is "the account identifier, remember it with the
 * password", and on /settings and /profile it is "choose a new one", where a
 * manager filling in the old value would type over what the student is
 * writing. Those are different intents and one blanket rule would put the
 * wrong attribute on the two rename fields, so the rule covers the fields
 * where there is no ambiguity — a password box has never wanted to be
 * anonymous.
 *
 * There is no DOM in this suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, tag, tagEnd } from "./source-scan";

type Field = { rel: string; line: number; kind: string; auto: string | null };
type Orphan = { rel: string; line: number; text: string };
type Unnamed = { rel: string; line: number; el: string; why: string };

/**
 * `type="password"` and `type={showPassword ? "text" : "password"}` are the
 * same field. The second is how both /auth and /reset-password write theirs,
 * so a rule that only saw the literal would be checking the two screens that
 * already passed and none of the ones that didn't.
 */
function credential(t: string): string | null {
  const literal = t.match(/\btype="(email|password)"/)?.[1];
  if (literal) return literal;
  const expr = t.match(/\btype=\{([^}]*)\}/)?.[1] ?? "";
  return /"password"/.test(expr) ? "password" : null;
}

/**
 * What a field states its purpose to be, or null if it states nothing.
 *
 * Not every purpose is a constant. A password box on a form that both
 * authenticates and creates an account is asking for a different password on
 * each of those, so it names the token from whatever the page derives the job
 * from — `autoComplete={…}` rather than `autoComplete="…"`. This rule only
 * asks that the field says something; whether what it says matches the job the
 * form is doing is tests/password-purpose.test.ts, which reads the expression.
 * A scan that only saw the quoted form would report the derived box as silent
 * and push it back to a constant, which is the defect that test exists about.
 */
function stated(t: string): string | null {
  const literal = t.match(/autoComplete="([^"]*)"/)?.[1];
  if (literal !== undefined) return literal;
  return /autoComplete=\{/.test(t) ? "derived" : null;
}

const FIELDS: Field[] = [];
const ORPHANS: Orphan[] = [];
const UNNAMED: Unnamed[] = [];
let labels = 0;
let controls = 0;
/**
 * Which mechanism named each field.
 *
 * Counted rather than discarded because "no field is unnamed" is also what a
 * scan that waves everything through reports, and the two are indistinguishable
 * from the outside. If a branch here stops being reached, its tally goes to
 * zero and the floor test below says so.
 */
const named = { ariaLabel: 0, labelledBy: 0, htmlFor: 0, wrapping: 0 };

for (const [rel, raw] of sources()) {
  const code = withoutComments(raw);
  const at = (i: number) => code.slice(0, i).split("\n").length;
  const hasId = (id: string) => new RegExp(`\\bid="${id}"`).test(code);

  // The labels first, because the field scan needs to know which ids something
  // points at and which stretches of the file a <label> wraps.
  const wraps: [number, number][] = [];
  const pointedAt = new Set<string>();

  for (const m of code.matchAll(/<label\b/g)) {
    labels++;
    const open = tagEnd(code, m.index);
    const close = code.indexOf("</label>", open);
    const text = close < 0 ? "" : code.slice(open, close).replace(/\s+/g, " ").trim();
    // Pointing at a control, or wrapping one. Both are real labels; the
    // wrapping form is how the radio group on /feedback does it.
    //
    // `htmlFor` has to name an id that exists. A typo is the failure this rule
    // was written about wearing the attribute that fixes it: it reads as
    // handled in review and labels nothing in the browser.
    const target = code.slice(m.index, open).match(/htmlFor="([^"]+)"/)?.[1];
    if (target) {
      if (hasId(target)) { pointedAt.add(target); continue; }
      ORPHANS.push({ rel, line: at(m.index), text: `${text} — htmlFor="${target}" names no id in this file` });
      continue;
    }
    if (close > 0 && /<(input|textarea|select)\b/.test(code.slice(open, close))) { wraps.push([open, close]); continue; }
    ORPHANS.push({ rel, line: at(m.index), text });
  }

  for (const m of code.matchAll(/<(input|textarea|select)\b/g)) {
    const t = tag(code, m.index);

    if (m[1] === "input") {
      const kind = credential(t);
      if (kind) FIELDS.push({ rel, line: at(m.index), kind, auto: stated(t) });
    }

    // Not every <input> is a control somebody meets. `type="hidden"` carries a
    // value, and `className="hidden"` is `display: none` — off the page and out
    // of the accessibility tree, which is how both styled file pickers work:
    // the button or label that drives them is the control, and it has its own
    // name. Matched as the exact literal, so `hidden sm:block` — visible on a
    // laptop — is still held to the rule.
    const type = t.match(/\btype="([^"]*)"/)?.[1] ?? "";
    if (type === "hidden" || /className="hidden"/.test(t)) continue;
    controls++;

    if (/\baria-label=/.test(t)) { named.ariaLabel++; continue; }

    // Held to the same standard as htmlFor, and for the same reason: an
    // aria-labelledby naming an id that doesn't exist is a field with no name
    // wearing the attribute that would have given it one.
    const by = t.match(/\baria-labelledby="([^"]+)"/)?.[1];
    if (by) {
      if (by.split(/\s+/).every(hasId)) { named.labelledBy++; continue; }
      UNNAMED.push({ rel, line: at(m.index), el: m[1], why: `aria-labelledby="${by}" names nothing in this file` });
      continue;
    }

    const id = t.match(/\bid="([^"]+)"/)?.[1];
    if (id && pointedAt.has(id)) { named.htmlFor++; continue; }
    if (wraps.some(([a, b]) => m.index > a && m.index < b)) { named.wrapping++; continue; }

    UNNAMED.push({
      rel, line: at(m.index), el: m[1],
      why: /placeholder=/.test(t)
        ? "has only a placeholder, which is grey, fails contrast, and is gone at the first keystroke"
        : "has nothing at all to announce itself as",
    });
  }
}

test("every field in the app says what it is", () => {
  assert.deepEqual(UNNAMED.map((u) => `${u.rel}:${u.line} <${u.el}> ${u.why}`), [],
    "a screen reader announces this as \"edit text\" and nothing else — give it an aria-label, an aria-labelledby, or a <label>");
});

test("every label in the app labels a field", () => {
  assert.deepEqual(ORPHANS.map((o) => `${o.rel}:${o.line} ${o.text}`), [],
    "this reads as a labelled field on screen and as an unnamed box to everything else — give the input an id and the label an htmlFor, or wrap the input in it");
});

test("every credential field tells a password manager what it holds", () => {
  const silent = FIELDS.filter((f) => !f.auto).map((f) => `${f.rel}:${f.line} is a ${f.kind} field with no autoComplete`);
  assert.deepEqual(silent, [], "a manager can neither fill this nor offer to save it");
});

test("the change-password form says which box is the old password", () => {
  // Named on its own because the three-box form is where a wrong value is
  // worst: `new-password` on the current-password box makes a manager offer to
  // save the password you are replacing.
  const set = FIELDS.filter((f) => f.rel === "app/settings/page.tsx" && f.kind === "password");
  assert.deepEqual(set.map((f) => f.auto), ["current-password", "new-password", "new-password"],
    "the change-password form stopped saying which box is which");
});

test("the fields are still there to be labelled", () => {
  // Not targets. They are what was there when the rule was written, so a scan
  // that quietly stops matching the shape it looks for is noticed, and so is a
  // field deleted rather than fixed.
  assert.ok(FIELDS.length >= 9, `only ${FIELDS.length} credential fields found — did the scan stop matching?`);
  assert.ok(labels >= 18, `only ${labels} labels found — did the scan stop matching?`);
  assert.ok(controls >= 40, `only ${controls} controls found — did the scan stop matching?`);
  // Every way of naming a field has a real user, so a branch that starts
  // waving everything through is a zero here rather than a clean run.
  assert.ok(named.ariaLabel >= 20, `${named.ariaLabel} fields named by aria-label`);
  assert.ok(named.htmlFor >= 14, `${named.htmlFor} fields named by a label's htmlFor`);
  assert.ok(named.labelledBy >= 2, `${named.labelledBy} fields named by aria-labelledby`);
  assert.ok(named.wrapping >= 1, `${named.wrapping} fields named by a label wrapping them`);
  const screens = new Set(FIELDS.map((f) => f.rel));
  assert.ok(screens.size >= 4, `${screens.size} screens carry credential fields — one stopped being scanned`);
});
