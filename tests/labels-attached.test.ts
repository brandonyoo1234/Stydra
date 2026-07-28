/**
 * Labels that label nothing, and password boxes no password manager can see.
 *
 * Two rules about the same five fields, both broken the same way — half the
 * app got it right and half drifted.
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

const FIELDS: Field[] = [];
const ORPHANS: Orphan[] = [];
let labels = 0;

for (const [rel, raw] of sources()) {
  const code = withoutComments(raw);
  const at = (i: number) => code.slice(0, i).split("\n").length;

  for (const m of code.matchAll(/<input\b/g)) {
    const t = tag(code, m.index);
    const kind = credential(t);
    if (kind) FIELDS.push({ rel, line: at(m.index), kind, auto: t.match(/autoComplete="([^"]*)"/)?.[1] ?? null });
  }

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
      if (new RegExp(`\\bid="${target}"`).test(code)) continue;
      ORPHANS.push({ rel, line: at(m.index), text: `${text} — htmlFor="${target}" names no id in this file` });
      continue;
    }
    if (close > 0 && /<(input|textarea|select)\b/.test(code.slice(open, close))) continue;
    ORPHANS.push({ rel, line: at(m.index), text });
  }
}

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
  const screens = new Set(FIELDS.map((f) => f.rel));
  assert.ok(screens.size >= 4, `${screens.size} screens carry credential fields — one stopped being scanned`);
});
