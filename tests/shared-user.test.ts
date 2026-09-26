/**
 * lib/shared-user.ts: one `getUser()` for the parts of a screen that ask it at
 * the same moment — the pack page's load and the tutor chrome, on /pack/<id>.
 *
 * What it must never do is answer for a session it no longer describes, or
 * remember a failure. So these drive it against a stub client whose token and
 * answers the test controls, and count what reached the "server".
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { SHARED_USER_KEEP_MS, sharedGetUser, withSharedUser } from "../lib/shared-user";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Answer = { data: { user: { id: string } | null }; error: unknown };

const unhandled: unknown[] = [];
process.on("unhandledRejection", (reason) => { unhandled.push(reason); });

const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * A client whose token and getUser answer the test can change as it goes,
 * with every getUser call counted.
 */
function stub(opts: { token?: string | null; answer?: () => Promise<Answer>; sessionThrows?: boolean } = {}) {
  const state = {
    token: opts.token === undefined ? "t1" : opts.token,
    calls: 0,
    answer: opts.answer ?? (async (): Promise<Answer> => ({ data: { user: { id: "u1" } }, error: null })),
  };
  const client = {
    auth: {
      getSession: async () => {
        if (opts.sessionThrows) throw new Error("storage");
        return { data: { session: state.token ? { access_token: state.token } : null } };
      },
      getUser: () => {
        state.calls++;
        return state.answer();
      },
    },
  };
  return { client, state };
}

test("callers asking at the same moment with the same token share one getUser", async () => {
  let release!: (a: Answer) => void;
  const { client, state } = stub({ answer: () => new Promise<Answer>((r) => { release = r; }) });
  const a = sharedGetUser(client);
  const b = sharedGetUser(client);
  await tick();
  assert.equal(state.calls, 1, "each caller asked the auth server");
  release({ data: { user: { id: "u1" } }, error: null });
  assert.equal((await a).data.user?.id, "u1");
  assert.equal((await b).data.user?.id, "u1");
});

test("an answer that named a user is handed on for the keep window, and asked again after it", async () => {
  let now = 1_000;
  const clock = () => now;
  const { client, state } = stub();
  await sharedGetUser(client, clock);
  await tick();
  now += SHARED_USER_KEEP_MS - 1;
  await sharedGetUser(client, clock);
  assert.equal(state.calls, 1, "an answer inside the window was asked for again");
  now += 1;
  await sharedGetUser(client, clock);
  assert.equal(state.calls, 2, "an answer past the window was handed on");
});

test("an answer naming nobody, an error, or a rejection is never handed on", async () => {
  const cases: [string, () => Promise<Answer>][] = [
    ["no user", async () => ({ data: { user: null }, error: null })],
    ["an error", async () => ({ data: { user: null }, error: { name: "AuthRetryableFetchError", status: 0 } })],
    ["a user with an error", async () => ({ data: { user: { id: "u1" } }, error: { status: 500 } })],
    ["a rejection", () => Promise.reject(new Error("fetch failed"))],
  ];
  for (const [what, answer] of cases) {
    const { client, state } = stub({ answer });
    await sharedGetUser(client).catch(() => {});
    await tick();
    await sharedGetUser(client).catch(() => {});
    assert.equal(state.calls, 2, `${what} was remembered instead of asked again`);
  }
});

test("a rejection still rejects to every caller that shared it", async () => {
  let fail!: (e: Error) => void;
  const { client } = stub({ answer: () => new Promise<Answer>((_, j) => { fail = j; }) });
  const a = sharedGetUser(client);
  const b = sharedGetUser(client);
  await tick();
  fail(new Error("fetch failed"));
  await assert.rejects(a, /fetch failed/);
  await assert.rejects(b, /fetch failed/);
});

test("a different token — sign-out and back in, another account, a refresh — asks again", async () => {
  const { client, state } = stub();
  await sharedGetUser(client);
  await tick();
  state.token = "t2";
  state.answer = async () => ({ data: { user: { id: "u2" } }, error: null });
  const { data } = await sharedGetUser(client);
  assert.equal(state.calls, 2, "the answer for the old token was handed to the new one");
  assert.equal(data.user?.id, "u2");
});

test("with no token, or a session read that throws, every call goes straight through", async () => {
  const none = stub({ token: null, answer: async () => ({ data: { user: null }, error: { name: "AuthSessionMissingError" } }) });
  await sharedGetUser(none.client);
  await sharedGetUser(none.client);
  assert.equal(none.state.calls, 2);

  const broken = stub({ sessionThrows: true });
  await sharedGetUser(broken.client);
  await sharedGetUser(broken.client);
  assert.equal(broken.state.calls, 2);
});

test("two clients never answer for each other", async () => {
  const one = stub();
  const two = stub({ answer: async () => ({ data: { user: { id: "u2" } }, error: null }) });
  await sharedGetUser(one.client);
  const { data } = await sharedGetUser(two.client);
  assert.equal(data.user?.id, "u2");
  assert.equal(two.state.calls, 1);
});

test("withSharedUser hands startPackLoad the shared getUser and the client's own getSession", async () => {
  const { client, state } = stub();
  const wrapped = withSharedUser(client);
  const [a, b] = await Promise.all([wrapped.auth.getUser(), sharedGetUser(client)]);
  assert.equal(state.calls, 1, "the page's load and the chrome each asked");
  assert.equal(a.data.user?.id, b.data.user?.id);
  assert.deepEqual(await wrapped.auth.getSession(), await client.auth.getSession());
});

test("the pack page and the tutor chrome both ask through it", () => {
  // The two callers on /pack/<id>. Either going back to its own getUser() is
  // the second round trip on the wait for the first card.
  const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));
  assert.doesNotMatch(chrome, /\.auth\.getUser\(\)/, "the tutor chrome asks the auth server for itself again");
  assert.match(chrome, /await sharedGetUser\(supabase\)/);
  const page = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.doesNotMatch(page, /\.auth\.getUser\(\)/, "the pack page asks the auth server for itself again");
  assert.match(page, /startPackLoad\(\s*withSharedUser\(supabase\),/, "the load is handed the bare client");
});

test("nothing here left a rejection unhandled", async () => {
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(unhandled.map(String), []);
});
