/**
 * Reading the session: the race, and the four chains that dropped their errors.
 *
 * Every screen in the app starts by asking who is signed in, and there are two
 * ways to ask. `getUser()` is a network round-trip that validates the token
 * against the server; `getSession()` reads it out of local storage. The
 * difference matters most on /onboarding, which is the first screen a brand-new
 * account sees and has an autoFocused input on it.
 *
 * The username save used to be gated on a `userId` that a mount effect filled
 * in one `getUser()` round-trip later:
 *
 *     if (!userId) { setError(t("onboarding.saveFailed")); return; }
 *
 * A student who typed a name and pressed Enter inside that first second beat
 * the effect and was told "couldn't save your username" — about a save that had
 * never been attempted, on a name that was fine, in an account that was fine,
 * one second before the same press would have worked. The fix is not a longer
 * wait or a disabled button; it is asking storage, which has the answer
 * already, at the moment the answer is needed.
 *
 * The same effect had no `.catch()`, and neither did the three other session
 * reads written as promise chains. An `await` that rejects inside an async
 * function at least stops there; a `.then()` that rejects with nothing after it
 * is an unhandled rejection and a screen frozen in whatever state it had
 * reached. On /onboarding that state was the one above — the form standing,
 * looking fine, answering every press with the same lie for as long as the tab
 * stayed open.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { block, closeParen, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ONBOARDING = "app/onboarding/page.tsx";

/** A named function's body, comments already gone. */
function bodyOf(source: string, name: string): string {
  const m = new RegExp(`function ${name}\\s*\\([^)]*\\)\\s*\\{`).exec(source);
  assert.ok(m, `${name} is gone — this file's guards are about its body`);
  return block(source, m.index + m[0].length - 1);
}

test("a session read written as a chain always says when it failed", () => {
  const offenders: string[] = [];
  let chains = 0;
  for (const [rel, code] of sources()) {
    const bare = withoutComments(code);
    // `.then(` directly on the read. The awaited form stops at the await and is
    // the calling function's problem; this form has nothing after it at all.
    // `sharedGetUser(client)` is the same read (lib/shared-user.ts) and
    // rejects exactly as getUser() does.
    for (const m of bare.matchAll(/(?:auth\.get(?:User|Session)\(\)|sharedGetUser\(\w+\))\s*\.then\s*\(/g)) {
      chains++;
      const after = bare.slice(closeParen(bare, m.index + m[0].length - 1));
      if (!/^\s*\.catch\s*\(/.test(after)) offenders.push(`${rel} (chain ${chains})`);
    }
  }
  assert.deepEqual(offenders, [],
    "an unhandled rejection here freezes the screen in whatever state it reached");
  assert.equal(chains, 4, "a session read was added or removed without a decision here");
});

test("the username save asks storage who is signed in rather than waiting to be told", () => {
  const body = bodyOf(withoutComments(src(ONBOARDING)), "runSaveUsername");

  assert.doesNotMatch(body, /if\s*\(\s*!userId\s*\)/,
    "this is the race: `userId` lands a round-trip after mount, the input is autoFocused");
  assert.match(body, /auth\.getSession\(\)/,
    "getSession reads local storage; getUser is the round-trip that loses the race");
  assert.ok(body.indexOf("getSession") < body.indexOf("isUsernameTaken"),
    "resolving after the availability check would leave the write with nothing to write to");
  assert.match(body, /saveProfile(?:WithOptional)?\(\s*supabase,\s*uid,/,
    "the resolved id, not the state that may not have arrived");
});

test("a student whose session is really gone is sent to sign in, not shown an error", () => {
  const body = bodyOf(withoutComments(src(ONBOARDING)), "runSaveUsername");
  const m = /if\s*\(\s*!uid\s*\)\s*\{/.exec(body);
  assert.ok(m, "the one branch where there is genuinely nobody to save a username for");
  // With where they were. It used to be a bare "/auth", and this screen's query
  // string is the pack /claim just saved — see tests/sign-in-return.test.ts.
  assert.match(block(body, m.index + m[0].length - 1), /router\.push\(signInHref\(hereNow\(\)\)\)/,
    "a save error would be untrue and unfixable — there is no account to fix it in");
});

test("nothing can leave the username button spinning with no way back", () => {
  const body = bodyOf(withoutComments(src(ONBOARDING)), "runSaveUsername");
  const m = /\}\s*finally\s*\{/.exec(body);
  assert.ok(m, "a throw anywhere above used to leave `saving` true, and it disables the button");
  assert.match(block(body, m.index + m[0].length - 1), /setSaving\(false\)/);
  assert.equal(body.match(/setSaving\(false\)/g)?.length, 1,
    "one place clears it, so a branch added later can't forget to");
});
