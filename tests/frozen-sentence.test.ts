/**
 * A sentence a screen has put away is a sentence in the language it was put
 * away in.
 *
 * `t()` reads the language that is loaded when it is called. Store what it
 * returns and you have stored that language too: the message is a `string` from
 * then on, and no later render can tell it was ever about anything. /settings is
 * where this shows, because /settings is where the language is chosen — save
 * something, change the language, and the confirmation sits a few centimetres
 * under a control saying the app is now in a different one, still in the old.
 * It is not only the screens with a switcher on them: the locale settles in two
 * stages, the browser's guess and then `profiles.language`, so a message shown
 * inside the first second of a page load can be left behind by a redraw nobody
 * asked for.
 *
 * The rule this file holds is that these messages are kept as a key and its
 * values and translated by the render that shows them. Two halves, and the
 * second is the one that keeps the first from rotting:
 *
 *  - On a screen that keeps its messages as keys, nothing kept in state is ever
 *    handed `t`. Not the result of a call and not the function either, since
 *    `f(err, t)` is the other way a finished sentence gets back in — that is
 *    what `authErrorMessage` was, and it put the sentence into five screens'
 *    state without any of them writing `t(` at all. Every piece of state and
 *    not only the ones typed as a message, because the shape is what a reader
 *    goes by and `useState<string | null>` doesn't look like a message at all:
 *    /settings had converted four of its six and left the avatar picker's
 *    refusal and the reminders switch's failure frozen in a `string`, on the
 *    same card as the language menu.
 *  - Every one of those messages is read back through `t`. Storing the key and
 *    then printing it is the half-done version, and it puts `settings.saved` on
 *    the screen in every language at once.
 *
 * The screens are found by the type rather than listed, so the next one to hold
 * a message of its own is checked the day it is written rather than the day
 * somebody remembers this file. The retired shape is listed, because a list
 * that can only get shorter is the point of it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Comments stripped once: a scan that reads them reads examples as code. */
const CODE: [string, string][] = sources().map(([f, s]) => [f, withoutComments(s)]);

/** The state each screen keeps a message of the given shape in, and its setter. */
function holders(code: string, type: string): { name: string; setter: string }[] {
  const at = new RegExp(`\\[\\s*(\\w+)\\s*,\\s*(\\w+)\\s*\\]\\s*=\\s*useState<[^>]*\\b${type}\\b`, "g");
  return [...code.matchAll(at)].map((m) => ({ name: m[1], setter: m[2] }));
}

/**
 * Everything a screen keeps in `useState`, whatever it holds.
 *
 * The second half of the defect never had a message type on it: a refusal put
 * away in a `useState<string | null>` is a sentence in state exactly as much as
 * one in a `KeyedFieldMsg`, and it is the one a converting eye slides off. So
 * the check below reads all of it rather than the declarations that admit to
 * being messages.
 */
function states(code: string): { name: string; setter: string }[] {
  const at = /\[\s*(\w+)\s*,\s*(\w+)\s*\]\s*=\s*useState\s*[<(]/g;
  return [...code.matchAll(at)].map((m) => ({ name: m[1], setter: m[2] }));
}

/** Every screen holding one, by the types it imports rather than by name. */
const KEYED = CODE.map(([file, code]) => ({
  file,
  code,
  // Both shapes: `KeyedFieldMsg` when the sentence is a verdict on a box,
  // `KeyedMsg` when it belongs to no box in particular. `\b` keeps the second
  // from matching inside the first.
  held: [...holders(code, "KeyedFieldMsg"), ...holders(code, "KeyedMsg")],
})).filter((s) => s.held.length > 0);

/** The argument list of every call to `name`, brace- and quote-balanced. */
function args(code: string, name: string): string[] {
  const at = new RegExp(`(?<![\\w$.])${name}\\(`, "g");
  return [...code.matchAll(at)].map((m) => {
    const open = m.index + m[0].length - 1;
    return code.slice(open + 1, closeParen(code, open) - 1);
  });
}

/** `t` named on its own — the call, or the function passed somewhere else. */
const TAKES_T = /(?<![\w$.])t(?![\w$])/;

test("there are screens holding these messages to read", () => {
  // The walk is a regex over source text and the way one fails is by matching
  // nothing and passing. Both ends: the screens, and the messages on them.
  assert.ok(KEYED.length >= 3, `only ${KEYED.length} screens hold a keyed message`);
  const all = KEYED.flatMap((s) => s.held);
  assert.ok(all.length >= 6, `only ${all.length} messages found`);
  assert.ok(KEYED.some((s) => s.file === "app/settings/page.tsx"), "/settings unread");
  // And the wider walk the check below is really made of. A screen holds far
  // more state than its messages; if this stopped being true the sweep would
  // have narrowed back to the declarations that name a message type, which is
  // the narrowing that left two of /settings' six behind.
  for (const s of KEYED) {
    assert.ok(states(s.code).length > s.held.length, `${s.file}: only its messages are being read`);
  }
});

test("no screen that keeps its messages as keys keeps one as a sentence", () => {
  const frozen = KEYED.flatMap(({ file, code }) =>
    states(code).flatMap(({ setter }) =>
      args(code, setter)
        .filter((a) => TAKES_T.test(a))
        .map((a) => `${file}: ${setter}(${a.trim().slice(0, 60)}…) is given the words, not the key`),
    ),
  );
  assert.deepEqual(frozen, []);
});

test("every stored message is translated by the render that shows it", () => {
  // The other half. A key kept and never translated is not a frozen sentence —
  // it is `settings.usernameTaken` on the screen, in all ten languages.
  const raw = KEYED.flatMap(({ file, code, held }) =>
    held.flatMap(({ name }) => {
      const uses = [...code.matchAll(new RegExp(`(?<![\\w$.])${name}\\.key`, "g"))];
      if (uses.length === 0) return [`${file}: ${name} is stored and never printed`];
      return uses
        .filter((m) => !/t\(\s*$/.test(code.slice(Math.max(0, m.index - 8), m.index)))
        .map((m) => `${file}: ${name}.key at ${m.index} is printed without translating it`);
    }),
  );
  assert.deepEqual(raw, []);
});

test("the shape that holds a finished sentence is down to the last two screens", () => {
  // /auth and /reset-password are the same defect and are being moved
  // separately; another change owns those files. Listed rather than derived
  // because the only honest thing to assert about a shape being retired is
  // which screens are left — and this list is allowed to get shorter, never
  // longer. Delete the type with the last of them.
  const left = CODE.filter(([, code]) => holders(code, "FieldMsg").length > 0).map(([file]) => file);
  assert.deepEqual(left.sort(), ["app/auth/page.tsx", "app/reset-password/page.tsx"]);
});
