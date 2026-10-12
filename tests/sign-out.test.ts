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

// lib/push-client.ts is reached by `import()` on the way out and builds the
// Supabase client when it loads; nothing here reaches it.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";

import { signOutOfThisDevice, PUSH_END_DEADLINE_MS, SIGN_OUT_DEADLINE_MS, type SignsOut } from "../lib/sign-out";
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
  let ended = 0;
  return {
    forget: () => void forgot++,
    leave: () => void left++,
    endPush: async () => void ended++,
    forgot: () => forgot,
    left: () => left,
    ended: () => ended,
  };
}

test("a sign-out the server confirms leaves storage alone", async () => {
  const s = spies();
  await signOutOfThisDevice(client("ok"), { forget: s.forget, endPush: s.endPush, leave: s.leave });
  assert.equal(s.forgot(), 0, "the SDK already cleared it; a second sweep would only hide a regression");
  assert.equal(s.left(), 1);
});

test("an error the SDK returns takes the session off the device", async () => {
  // The defect exactly: `{ error }` was the return value nobody read, and it is
  // also the case where `_removeSession()` was never reached.
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(client("error"), { forget: s.forget, endPush: s.endPush, leave: s.leave });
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
    await signOutOfThisDevice(client("throw"), { forget: s.forget, endPush: s.endPush, leave: s.leave });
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
    await signOutOfThisDevice(client("hang"), { deadlineMs: 20, forget: s.forget, endPush: s.endPush, leave: s.leave });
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
  await signOutOfThisDevice(Promise.resolve(c), { forget: s.forget, endPush: s.endPush, leave: s.leave });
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
        endPush: async () => {},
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
      endPush: s.endPush,
      leave: s.leave,
    });
  } finally {
    log.restore();
  }
  assert.equal(s.left(), 1);
});

// ── the browser's push subscription goes too ────────────────────────────────

/**
 * A push subscription is the browser's, not the session's. Signing out left it
 * live, so the library computer went on showing a student's "cards due" and
 * "your streak ends tonight" to whoever sat down next, and the next account to
 * sign in was handed it (tests/push-client.test.ts has that half).
 *
 * The cases are again the failures. Ending push is a courtesy to the next
 * person at the machine; the sign-out is what the student pressed, and nothing
 * the push service does — reject, throw, or never answer — may be the reason
 * the page did not leave.
 */
test("the push subscription is ended when the server confirms the sign-out", async () => {
  const s = spies();
  await signOutOfThisDevice(client("ok"), { forget: s.forget, endPush: s.endPush, leave: s.leave });
  assert.equal(s.ended(), 1, "signed out, and still subscribed on a machine they are walking away from");
  assert.equal(s.left(), 1);
});

test("and when it does not: an error, a throw, no answer, no SDK", { timeout: 2000 }, async () => {
  // Made when its turn comes: a rejection built up front sits unhandled while
  // the cases before it are awaited.
  const ways: [string, () => SignsOut | Promise<SignsOut>][] = [
    ["an error returned", () => client("error")],
    ["a throw", () => client("throw")],
    ["a request that never answers", () => client("hang")],
    ["a client that never arrives", () => Promise.reject(new Error("chunk load failed"))],
  ];
  const log = captureErrors();
  try {
    for (const [name, c] of ways) {
      const s = spies();
      await signOutOfThisDevice(c(), { deadlineMs: 20, forget: s.forget, endPush: s.endPush, leave: s.leave });
      assert.equal(s.ended(), 1, `${name}: the subscription outlived a sign-out that cleared the session`);
      assert.equal(s.forgot(), 1, name);
      assert.equal(s.left(), 1, name);
    }
  } finally {
    log.restore();
  }
});

test("the page does not leave until the subscription has been ended", async () => {
  // A page load abandons whatever the page was in the middle of. Asked for and
  // not waited on, the unsubscribe is a request racing its own navigation.
  let ended = false;
  let endedWhenLeaving: boolean | null = null;
  await signOutOfThisDevice(client("ok"), {
    endPush: async () => {
      await new Promise((r) => setTimeout(r, 30));
      ended = true;
    },
    leave: () => void (endedWhenLeaving = ended),
  });
  assert.equal(endedWhenLeaving, true);
});

test("it is asked for beside the sign-out, not after it", { timeout: 400 }, async () => {
  // One wait, shared. In sequence a hung sign-out followed by a hung push
  // service is two deadlines end to end, at a machine somebody wants to leave.
  const order: string[] = [];
  const log = captureErrors();
  try {
    await signOutOfThisDevice(
      {
        auth: {
          signOut: async () => {
            order.push("sign-out asked");
            return await new Promise<never>(() => {});
          },
        },
      },
      {
        deadlineMs: 40,
        forget: () => void order.push("forgot"),
        endPush: async () => {
          order.push("push asked");
          return await new Promise<never>(() => {});
        },
        leave: () => void order.push("left"),
      },
    );
  } finally {
    log.restore();
  }
  assert.deepEqual(order.slice(0, 2).sort(), ["push asked", "sign-out asked"], "both are in flight before either answers");
  assert.deepEqual(order.slice(2), ["forgot", "left"]);
});

for (const [name, endPush, said] of [
  ["rejects", async () => Promise.reject(new Error("push service said no")), /push service said no/],
  [
    "throws before it returns anything",
    (() => {
      throw new Error("no service worker here");
    }) as () => Promise<unknown>,
    /no service worker here/,
  ],
  ["never answers", async () => await new Promise<never>(() => {}), /no answer in 20ms/],
] as [string, () => Promise<unknown>, RegExp][]) {
  // The runner's timeout for the same reason as the hang above: without the
  // deadline the last of these does not fail, it never ends.
  test(`a push service that ${name} does not keep the student on the page`, { timeout: 400 }, async () => {
    for (const answer of ["ok", "error"] as const) {
      const s = spies();
      const log = captureErrors();
      try {
        await assert.doesNotReject(
          signOutOfThisDevice(client(answer), { deadlineMs: 20, forget: s.forget, endPush, leave: s.leave }),
        );
      } finally {
        log.restore();
      }
      assert.equal(s.left(), 1, `sign-out ${answer}: the page never left`);
      assert.equal(s.forgot(), answer === "error" ? 1 : 0, "and the session's own handling is as it was");
      assert.match(log.lines.join("\n"), /\[sign-out\] couldn't end this browser's push subscription/);
      assert.match(log.lines.join("\n"), said);
    }
  });
}

test("the wait for the push service is the shorter of the two", () => {
  assert.ok(PUSH_END_DEADLINE_MS > 0 && PUSH_END_DEADLINE_MS <= SIGN_OUT_DEADLINE_MS);
  // And is really applied: a hung push service under a sign-out that answered
  // at once is over in this long, not in the sign-out's six seconds.
  assert.match(withoutComments(src("lib/sign-out.ts")), /Math\.min\(deadlineMs, PUSH_END_DEADLINE_MS\)/);
});

test("with nothing injected, the real browser subscription is what gets ended", async () => {
  // The three call sites pass no `endPush`, so the default is the behaviour.
  // A browser made of what lib/push-client.ts reads on the way out.
  const g = globalThis as Record<string, unknown>;
  const saved = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let ended = 0;
  const held = { endpoint: "https://push.example/student-a", unsubscribe: async () => (ended++, true) };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: {
      serviceWorker: {
        ready: new Promise(() => {}),
        getRegistration: async () => ({ pushManager: { getSubscription: async () => held } }),
      },
    },
  });
  const mine = {
    "stydra-push-key::11111111-1111-4111-8111-111111111111": "BPublicKey",
    "stydra-push-endpoint::11111111-1111-4111-8111-111111111111": held.endpoint,
  };
  for (const [k, v] of Object.entries(mine)) store.set(k, v);
  const s = spies();
  try {
    await signOutOfThisDevice(client("ok"), { forget: s.forget, leave: s.leave });
  } finally {
    if (saved) Object.defineProperty(globalThis, "navigator", saved);
    else delete g.navigator;
  }
  assert.equal(ended, 1);
  assert.equal(s.left(), 1);
  // Not cleared: the pair is what lets `syncPush` give this student their
  // reminders back on the next sign-in and give the next student nothing.
  assert.deepEqual(Object.fromEntries(store), mine);
});

test("the push module is reached by import(), so the home's first chunk has no SDK in it", () => {
  // lib/push-client.ts imports the Supabase client. The signed-in home imports
  // this file statically and reaches the SDK through `loadSupabase()` so that
  // it is not in front of first paint — tests/push-sync-runs-on-every-open
  // holds the shell to the same rule.
  const code = withoutComments(src("lib/sign-out.ts"));
  assert.match(code, /await import\("@\/lib\/push-client"\)/);
  assert.ok(!/from "@\/lib\/(push-client|supabase)"/.test(code), "a static import puts the SDK in the home's first chunk");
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

// ── the tutor's conversation ────────────────────────────────────────────────

/**
 * The typed tutor keeps its conversation in sessionStorage so a reload does not
 * lose it (lib/tutor-store.ts). A sign-out does not touch sessionStorage and
 * the page load after it does not empty it, so on the library computer the
 * last student's questions would have stayed in the tab.
 */
test("the tutor's conversation is forgotten before the page leaves, however the sign-out went", { timeout: 2000 }, async () => {
  for (const answer of ["ok", "error", "throw", "hang"] as const) {
    const order: string[] = [];
    const log = captureErrors();
    try {
      await signOutOfThisDevice(client(answer), {
        deadlineMs: 20,
        forget: () => void order.push("session"),
        endPush: async () => void order.push("push"),
        forgetThread: () => void order.push("thread"),
        leave: () => void order.push("leave"),
      });
    } finally {
      log.restore();
    }
    assert.equal(order.filter((o) => o === "thread").length, 1, `${answer}: forgotten once`);
    assert.deepEqual(order.slice(-2), ["thread", "leave"], `${answer}: and last, so nothing writes it back during the waits`);
  }
});

test("a store that refuses the forgetting does not keep the student on the page", async () => {
  const s = spies();
  const log = captureErrors();
  try {
    await signOutOfThisDevice(client("ok"), {
      forget: s.forget,
      endPush: s.endPush,
      leave: s.leave,
      forgetThread: () => {
        throw new Error("SecurityError");
      },
    });
  } finally {
    log.restore();
  }
  assert.equal(s.left(), 1);
  assert.match(log.lines.join("\n"), /\[sign-out\].*tutor/);
});

test("with nothing injected, it is the real store that is emptied, on both paths", async () => {
  const { saveTutor, readTutor } = await import("../lib/tutor-store");
  const turns = [{ role: "user" as const, content: "What is ATP?" }, { role: "assistant" as const, content: "The cell's currency." }];
  const real = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  try {
    for (const answer of ["ok", "error"] as const) {
      const kept = new Map<string, string>();
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        value: {
          get length() { return kept.size; },
          key: (i: number) => [...kept.keys()][i] ?? null,
          getItem: (k: string) => kept.get(k) ?? null,
          setItem: (k: string, v: string) => void kept.set(k, v),
          removeItem: (k: string) => void kept.delete(k),
        },
      });
      // Two accounts: a sign-out has no id to hand over, and nothing of either
      // should be left. Written by hand in the shape the store reads, because
      // the store stops writing once a sign-out has been through the page and
      // this loop goes through it twice.
      for (const id of ["user-a", "user-b"]) kept.set(`stydra-tutor-thread::${id}`, JSON.stringify({ at: Date.now(), turns }));
      kept.set("stydra-something-else", "kept");
      assert.deepEqual(readTutor("user-a"), turns, "the hand-written thread is one the store reads");
      const s = spies();
      const log = captureErrors();
      try {
        await signOutOfThisDevice(client(answer), { forget: s.forget, endPush: s.endPush, leave: s.leave });
      } finally {
        log.restore();
      }
      assert.deepEqual([...kept.keys()], ["stydra-something-else"], `${answer}: a thread was left in the tab`);
      assert.equal(s.left(), 1);
      saveTutor("user-a", turns);
      assert.deepEqual([...kept.keys()], ["stydra-something-else"], `${answer}: and a turn settling on the way out wrote it back`);
    }
  } finally {
    if (real) Object.defineProperty(globalThis, "sessionStorage", real);
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  }
});
