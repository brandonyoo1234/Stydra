/**
 * The message nobody hears.
 *
 * Every screen in this app answers a failed action the same way: set a string
 * into state, render it in red under the button. That works for somebody
 * watching the screen. For somebody using a screen reader it is nothing at all
 * — focus stays on the button they pressed, the new paragraph is somewhere
 * below it, and nothing says a word. They press Save, hear silence, and have no
 * way to tell a save that worked from a save that failed except to go hunting
 * through the page for text that may or may not be there.
 *
 * WCAG 2.2 calls this a status message (4.1.3, AA), and the fix is one
 * attribute: `role="alert"` for something that went wrong, `role="status"` for
 * something that went right. Both make the element a live region, so the
 * browser reads the text out when it appears.
 *
 * Half the app already did this — twelve messages carried a role, twelve did
 * not, and the split was not a decision anybody made. /settings was the clearest
 * case: five messages, and only the reminders one was announced. The other four
 * are the account itself — your username, your email, your password, your
 * photo. Change your password with a screen reader and the app told you nothing,
 * whether it worked or not.
 *
 * So: **a message rendered from state is announced.** Which messages count is
 * found by looking rather than by listing — a `useState` whose name says it
 * holds an error, a message, a success, a warning — so a new screen is in scope
 * the day somebody writes it.
 *
 * `role={x ? "status" : "alert"}` counts, and three of /settings' messages use
 * it because they carry both outcomes. It is safe there specifically because
 * each of those handlers clears the message to null before its await, so the
 * element unmounts and remounts rather than changing role while a screen reader
 * holds a reference to it.
 *
 * There is no DOM in this suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, blockEnd } from "./source-scan";

/**
 * State this app renders as a message to a person.
 *
 * By name, which is the only signal available without a DOM — and the naming is
 * consistent enough to be one: `error`, `genError`, `avatarMsg`, `usernameMsg`,
 * `saveError`, `actionError`. `loading` and `saving` are not messages; they
 * gate a spinner, and tests/stuck-button.test.ts is what watches those.
 */
const MESSAGE = /const \[(\w*(?:[Ee]rror|[Ee]rr|[Mm]sg|[Mm]essage|[Ss]uccess|[Cc]opied|[Nn]otice|[Tt]oast|[Ww]arning)\w*), set\w+\]/g;

/**
 * A live region: a literal role, or a conditional that can only ever produce
 * one of the two. `aria-live` counts on its own — it is what the roles are
 * shorthand for.
 */
const ANNOUNCED = /role="(status|alert)"|role=\{[^}]*"(status|alert)"|aria-live=/;

type Render = { rel: string; line: number; name: string; announced: boolean };

function renders(): Render[] {
  const out: Render[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const decl of code.matchAll(MESSAGE)) {
      const name = decl[1];
      // `{msg && (`, `{msg && <p`, `{error && !generating && (` — the shape
      // that puts a message on the screen. A bare `{msg}` inside markup that
      // is always mounted is a different thing and not what this rule is for.
      for (const m of code.matchAll(new RegExp(`\\{\\s*${name}\\s*&&[^(<]*[(<]`, "g"))) {
        const jsx = code.slice(m.index, Math.min(blockEnd(code, code.lastIndexOf("{", m.index)), m.index + 700));
        out.push({
          rel,
          line: code.slice(0, m.index).split("\n").length,
          name,
          announced: ANNOUNCED.test(jsx),
        });
      }
    }
  }
  return out;
}

const RENDERS = renders();

test("every message rendered from state is announced", () => {
  const offenders = RENDERS
    .filter((r) => !r.announced)
    .map((r) => `${r.rel}:${r.line} renders ${r.name} into no live region`);
  assert.deepEqual(offenders, [],
    "a screen reader says nothing when this appears — the student hears silence and cannot tell whether it worked");
});

test("the account settings say whether they saved", () => {
  // The four that were silent longest, and the ones where silence costs most:
  // a password change you cannot confirm is a password you are not sure you
  // have. Named here because /settings is where this rule was broken worst,
  // and a regression there should say so rather than be one line in a list.
  const found = RENDERS.filter((r) => r.rel === "app/settings/page.tsx");
  //
  // `deleteMsg` is the newest and is here for a second reason: the account
  // deletion used to report its failure through `emailMsg`, so this screen had
  // one fewer message than it had things that could fail, and the missing one
  // was the only one whose failure is unrecoverable if the student walks away.
  // tests/message-belongs-to-field.test.ts is about which slot it belongs in;
  // this line is about it having one at all.
  //
  // `pushMsg` is the seventh, and the only one whose control is a one-way
  // door: a browser permission is granted here and withdrawn in the browser's
  // own settings. A press that silently failed would look identical to a
  // browser that refused, and the student's next move — going to hunt for a
  // setting that isn't there — is wasted on an error we could have named.
  const names = [...new Set(found.map((r) => r.name))].sort();
  assert.deepEqual(names, ["avatarMsg", "deleteMsg", "emailMsg", "passwordMsg", "pushMsg", "remindersMsg", "usernameMsg"],
    "a message on the settings screen stopped being scanned");
  assert.deepEqual(found.filter((r) => !r.announced), []);
});

test("the messages are still there to be announced", () => {
  // Not a target to hit: 24 is what was there when the rule was written, so
  // deleting a message rather than announcing it is noticed — and so is a scan
  // that quietly stops matching the shape it looks for.
  assert.ok(RENDERS.length >= 24, `only ${RENDERS.length} message renders found — did the scan stop matching?`);
  const screens = new Set(RENDERS.map((r) => r.rel));
  assert.ok(screens.size >= 14, `${screens.size} files — a whole screen stopped being scanned`);
});
