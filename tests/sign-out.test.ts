/**
 * The Sign out button that left the account on the machine.
 *
 * `supabase.auth.signOut()` revokes the refresh token on the server before it
 * clears anything locally, and on a failure that isn't a 404/401/403 it returns
 * the error and stops — the session stays in storage. All three buttons in this
 * app awaited it, ignored what came back, and showed the signed-out page. On a
 * personal phone that is a nuisance; on the shared school computer this app is
 * built for, the next person opens the browser and finds an account.
 *
 * So the cases here are the failures, not the happy path: an error returned, a
 * throw, a request that never answers at all, and the chunk that holds the SDK
 * never arriving. Each one has to end the same way — the session off this
 * device, and the page reloaded so the client holding it in memory goes with
 * it. Plus the two things a device-clear must not do: take a key that isn't a
 * Supabase session, and give up because the browser refused storage.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { signOutOfThisDevice, SIGN_OUT_DEADLINE_MS, type SignsOut } from "../lib/sign-out";
import { forgetSupabaseSession } from "../lib/store-sweep";
import { authHintFromKeys } from "../lib/auth-hint";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * What the console said, so a test can assert on it without printing it.
 *
 * The failure path is deliberately silent to the student — there is nothing
 * useful to tell someone on their way out of a library — which makes this log
 * the only trace it leaves, and worth pinning.
 */
function captureErrors(): { lines: string[]; restore: () => void } {
  const real = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  return { lines, restore: () => void (console.error = real) };
}

/** A client whose `signOut` answers however the test says. */
function client(answer: "ok" | "error" | "throw" | "hang"): SignsOut & { calls: () => number } {
  let calls = 0;
  return {
    calls: () => calls,
    auth: {
      signOut: async () => {
        calls++;
        if (answer === "throw") throw new Error("network down");
        if (answer === "hang") return await new Promise<never>(() => {});
        return { error: answer === "error" ? { message: "server said no" } : null };
      },
    },
  };
}

/** The two things the real function does that a test must not actually do. */
function spies() {
  let forgot = 0;
  let left = 0;
  return {
    forget: () => void forgot++,
    leave: () => void left++,
    forgot: () => forgot,
    left: () => left,
  };
}

test("a sign-out the server confirms leaves storage alone", async () => {
  const s = spies();
  await signOutOfThisDevice(client("ok"), { forget: s.forget, leave: s.leave });
  assert.equal(s.forgot(), 0, "the SDK already cleared it; a second sweep would only hide a regression");
  assert.equal(s.left(), 1);
});

test("an error the SDK returns takes the session off the device", async () => {
  // The defect exactly: `{ error }` was the return value nobody read, and it is
  // also the case where `_removeSession()` was never reached.
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(client("error"), { forget: s.forget, leave: s.leave });
  } finally {
    log.restore();
  }
  assert.equal(s.forgot(), 1, "the session is still in storage and nothing else is going to remove it");
  assert.equal(s.left(), 1, "and storage is not the only copy — the client in memory has to go too");
  assert.match(log.lines.join("\n"), /\[sign-out\]/);
});

test("a throw is the same failure as a returned error", async () => {
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(client("throw"), { forget: s.forget, leave: s.leave });
  } finally {
    log.restore();
  }
  assert.equal(s.forgot(), 1);
  assert.equal(s.left(), 1);
});

// The runner's own timeout, because without the deadline this test does not
// fail — it hangs, exactly as the button did, and a suite that hangs reports
// nothing at all. Twenty times the deadline it is given, so it can only be
// reached by the deadline being gone rather than by a slow machine.
test("a request that never answers still ends in a sign-out", { timeout: 400 }, async () => {
  // No total request timeout exists anywhere below this: a socket that is
  // accepted and never answered leaves that promise pending for the life of the
  // tab.
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(client("hang"), { deadlineMs: 20, forget: s.forget, leave: s.leave });
  } finally {
    log.restore();
  }
  assert.equal(s.forgot(), 1);
  assert.equal(s.left(), 1);
  assert.match(log.lines.join("\n"), /no answer in 20ms/);
});

test("the deadline is a real number of milliseconds", () => {
  assert.ok(
    SIGN_OUT_DEADLINE_MS >= 2000 && SIGN_OUT_DEADLINE_MS <= 15000,
    "below a working sign-out it cuts off healthy requests; above it, the student has already walked away",
  );
});

test("a client that never arrives is a failure like any other", async () => {
  // The signed-in home reaches the SDK through `loadSupabase()`, which is a
  // chunk fetched over the network — a tab left open across a deploy is enough.
  // A Sign out that does nothing because the download failed is the same button
  // doing nothing.
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(Promise.reject(new Error("chunk load failed")), {
      forget: s.forget,
      leave: s.leave,
    });
  } finally {
    log.restore();
  }
  assert.equal(s.forgot(), 1);
  assert.equal(s.left(), 1);
});

test("a client behind a promise that does arrive is used", async () => {
  const c = client("ok");
  const s = spies();
  await signOutOfThisDevice(Promise.resolve(c), { forget: s.forget, leave: s.leave });
  assert.equal(c.calls(), 1, "awaited, not ignored");
  assert.equal(s.forgot(), 0);
});

test("it never throws, whatever happens on the way", async () => {
  // Two of the three callers are click handlers with nothing to catch, and the
  // third is inside a try whose catch tells the student their account deletion
  // failed — after the account has already been deleted.
  const log = captureErrors();
  try {
    await assert.doesNotReject(
      signOutOfThisDevice(client("error"), {
        forget: () => {
          throw new Error("storage blocked");
        },
        leave: () => {},
      }),
    );
  } finally {
    log.restore();
  }
  assert.match(log.lines.join("\n"), /couldn't clear the stored session/);
});

test("storage the browser refuses does not stop the page load", async () => {
  // Safari's private mode. The reload is the half that still works, and it is
  // the half that empties the client holding the session in memory.
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(client("error"), {
      forget: () => {
        throw new Error("storage blocked");
      },
      leave: s.leave,
    });
  } finally {
    log.restore();
  }
  assert.equal(s.left(), 1);
});

// ── what gets taken off the device ──────────────────────────────────────────

/** Node has no Web Storage. Same fake as tests/store-sweep.test.ts. */
function installStorage(blocked = false): Map<string, string> {
  const store = new Map<string, string>();
  const check = () => {
    if (blocked) throw new DOMException("blocked", "SecurityError");
  };
  const fake = {
    get length() {
      check();
      return store.size;
    },
    key: (i: number) => (check(), [...store.keys()][i] ?? null),
    getItem: (k: string) => (check(), store.get(k) ?? null),
    setItem: (k: string, v: string) => void (check(), store.set(k, String(v))),
    removeItem: (k: string) => void (check(), store.delete(k)),
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return store;
}

let store = installStorage();
beforeEach(() => {
  store = installStorage();
});

test("every name the SDK keeps a session under goes", () => {
  // Read from the installed @supabase/auth-js: the session lives at the storage
  // key, and it hangs `-code-verifier` (a sign-in mid-flight) and `-user` off
  // the same stem. supabase-js derives the stem from the project URL.
  for (const k of [
    "sb-abcdefghijklm-auth-token",
    "sb-abcdefghijklm-auth-token-code-verifier",
    "sb-abcdefghijklm-auth-token-user",
    "sb-abcdefghijklm-auth-token.0",
  ]) {
    store.set(k, "session");
  }
  forgetSupabaseSession();
  assert.deepEqual([...store.keys()], [], "a session left under any of these is a session left behind");
});

test("the homepage's own guess agrees that the sign-out happened", () => {
  // app/layout.tsx runs `isAuthTokenKey` over localStorage before React
  // hydrates, and CSS hides the marketing shell while it answers "in". So a key
  // this sweep leaves behind that the hint still counts is a student who just
  // signed out looking at a blank homepage until an effect catches up. The two
  // are one question, and this is where that is enforced.
  for (const k of [
    "sb-abcdefghijklm-auth-token",
    "sb-abcdefghijklm-auth-token.0",
    "sb-abcdefghijklm-auth-token.1",
    "sb-abcdefghijklm-auth-token-code-verifier",
  ]) {
    store.set(k, "session");
  }
  store.set("theme", "dark");
  assert.equal(authHintFromKeys([...store.keys()]), "in", "the fixture has to start signed in");
  forgetSupabaseSession();
  assert.equal(authHintFromKeys([...store.keys()]), "out");
});

test("nothing else on the origin is touched", () => {
  // A sign-out is not a deletion. The lecture transcript in localStorage is
  // fifty minutes that cannot be recorded again, and it belongs to a student
  // who is coming back — lib/user-scope.ts exists so that signing out does not
  // have to touch it.
  const keep = ["theme", "lang", "notes-draft::11111111-1111-4111-8111-111111111111", "sb-something-else"];
  for (const k of keep) store.set(k, "mine");
  store.set("sb-abcdefghijklm-auth-token", "session");
  forgetSupabaseSession();
  assert.deepEqual([...store.keys()].sort(), [...keep].sort());
});

test("the sweep survives a browser that refuses storage", () => {
  installStorage(true);
  assert.doesNotThrow(() => forgetSupabaseSession());
});

// ── no way back round it ────────────────────────────────────────────────────

test("nothing signs out by calling the SDK directly", () => {
  // The whole unit is that `auth.signOut()` is not a sign-out on its own. A
  // fourth button written the obvious way would be the same bug again, and
  // nothing about it would look wrong.
  const direct: string[] = [];
  for (const [rel, raw] of sources()) {
    if (rel === "lib/sign-out.ts") continue;
    if (/\.signOut\(/.test(withoutComments(raw))) direct.push(rel);
  }
  assert.deepEqual(direct, [], "sign out through signOutOfThisDevice — see lib/sign-out.ts for why");
});

test("the failure path does more than log", () => {
  const code = withoutComments(src("lib/sign-out.ts"));
  assert.match(code, /forget\(\)/, "logging a session that is still on a shared machine is not a fix");
  assert.match(code, /leave\(\)/, "and clearing storage leaves the client in memory holding it");
});
