/**
 * A student on /dashboard whose session is gone is sent to sign in, with the
 * way back: `/auth?redirect=%2Fdashboard`. A student whose session is fine but
 * whose auth server answered with a failure is not — they keep the dashboard's
 * "couldn't load… Try again".
 *
 * Until this file that bounce was checked only by reading the wrapper's source
 * (tests/lazy-module, tests/sign-in-return) and by hand in a browser. Here it
 * is run: the shell's mount effect and its signed-out gate, both lifted out of
 * app/loading-wrapper.tsx as written, with the real session read
 * (lib/shell-session), the real hint (lib/auth-hint, over the same storage the
 * client writes), the real destination builder, and a real supabase-js client
 * over a stub fetch — the same client the dashboard's own `loadAll` then reads
 * with. Only React is ours: a state cell per setter, and the gate re-run, once
 * per batch, when one of its dependencies changed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { world, dashboard } from "./dashboard-harness";
import { readShellSession, authEventVerdict, signedInSettle } from "../lib/shell-session";
import { needsSession } from "../lib/protected-routes";
import { signInHref } from "../lib/safe-path";
import { sinceNavigation, splashTimers } from "../lib/splash-timer";

const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));

/** The body of the `useEffect(() => { ... })` that contains `marker`. */
function effectBody(marker: string) {
  const at = WRAPPER.indexOf(marker);
  assert.ok(at > 0, `the wrapper no longer has ${JSON.stringify(marker)}`);
  const open = WRAPPER.lastIndexOf("useEffect(() => {", at);
  assert.ok(open > 0, `no effect around ${JSON.stringify(marker)}`);
  return block(WRAPPER, WRAPPER.indexOf("{", open));
}

const MOUNT = effectBody("readSessionRef.current = readSession;");
// Found by its question, not by its answer: a gate that lost its bounce must
// still be found, and then fail below for what it does.
const GATE = effectBody(`if (auth !== "out" || !pathname || !needsSession(pathname)) return;`);

const MOUNT_NAMES = [
  "skipSplash", "setTimeout", "clearTimeout", "setSplash", "window", "signedInSettle", "setVerified", "setAuth",
  "setUserId", "trackReturnVisit", "readPlan", "setPlan", "console", "setBuiltPack", "builtPackFor",
  "readShellSession", "loadSupabase", "authHint", "authEventVerdict", "readSessionRef", "addressCarriesSignIn",
  "subscribeAuthHint", "setCollapsed", "setMobileSheetOpen", "splashTimers", "sinceNavigation",
];
const GATE_NAMES = ["process", "needsSession", "readSessionRef", "setStrangerPack", "signInHref", "window"];
const NAMES = [...new Set([...MOUNT_NAMES, ...GATE_NAMES])];

const make = (() => {
  const js = ts.transpileModule(
    `exports.make = (${NAMES.join(", ")}) => ({
      mount: () => ${MOUNT},
      gate: (auth, pathname, router, verified) => ${GATE},
    });`,
    {
      fileName: "loading-wrapper-effects.tsx",
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
    },
  ).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "the wrapper's effects didn't compile");
  return exported.make as (...v: unknown[]) => { mount: () => () => void; gate: (...deps: unknown[]) => void };
})();

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, done: () => boolean, ms = 3000) {
  for (let waited = 0; !done(); waited += 5) {
    if (waited > ms) assert.fail(`never happened: ${what}`);
    await tick();
  }
}

/** The shell over `w`'s browser, mounted on `pathname`. */
function shell(w: ReturnType<typeof world>, pathname = "/dashboard") {
  const state = { auth: "unknown" as string, verified: false, userId: null as string | null, plan: "free" };
  const replaced: string[] = [];
  const errors: unknown[][] = [];
  const router = { replace: (href: string) => { replaced.push(href); }, push: () => {}, prefetch: () => {} };
  let ran: unknown[] | null = null;
  let queued = false;
  // React's commit, as far as the gate can see it: after a batch of setters,
  // the effect runs again if [auth, pathname, router, verified] moved.
  const commit = () => {
    queued = false;
    const deps = [state.auth, pathname, router, state.verified];
    if (ran && deps.every((v, k) => Object.is(v, ran![k]))) return;
    ran = deps;
    effects.gate(...deps);
  };
  const setter = (key: keyof typeof state) => (v: unknown) => {
    (state as Record<string, unknown>)[key] = v;
    if (!queued) { queued = true; queueMicrotask(commit); }
  };
  const noop = () => {};
  const win = { location: { search: "", hash: "" }, addEventListener: noop, removeEventListener: noop };
  const values: Record<string, unknown> = {
    skipSplash: true, setTimeout, clearTimeout, setSplash: noop, window: win, splashTimers, sinceNavigation,
    signedInSettle, setVerified: setter("verified"), setAuth: setter("auth"), setUserId: setter("userId"),
    trackReturnVisit: noop, readPlan: async () => "free", setPlan: setter("plan"),
    console: { error: (...a: unknown[]) => { errors.push(a); } },
    setBuiltPack: noop, builtPackFor: { current: null },
    readShellSession, loadSupabase: async () => w.client, authHint: () => w.hint(), authEventVerdict,
    readSessionRef: { current: noop }, addressCarriesSignIn: () => false, subscribeAuthHint: () => noop,
    setCollapsed: noop, setMobileSheetOpen: noop,
    process: { env: { NODE_ENV: "test" } }, needsSession, setStrangerPack: noop, signInHref,
  };
  for (const n of NAMES) assert.ok(n in values, `nothing supplied for ${n}`);
  const effects = make(...NAMES.map((n) => values[n]));
  // First commit: the mount effect, then the gate, in the order they are declared.
  const unmount = effects.mount();
  commit();
  return { state, replaced, errors, unmount };
}

const TO_AUTH = "/auth?redirect=%2Fdashboard";

test("the destination is the one the brief names", () => {
  assert.equal(signInHref("/dashboard"), TO_AUTH);
});

test("an expired session the auth server won't refresh sends /dashboard to sign in, with the way back", async () => {
  const w = world({ stored: "expired", refresh: "refused" });
  assert.equal(w.hint(), "in", "the browser holds a token, so the shell asks rather than guessing");
  const s = shell(w);
  await until("the gate bounced", () => s.replaced.length > 0);
  await tick(30);
  assert.deepEqual(s.replaced, [TO_AUTH], "one bounce, to sign-in, carrying /dashboard back");
  assert.equal(s.state.auth, "out");
  assert.ok(w.sent.some((r) => r.path === "/auth/v1/token"), "the verdict came from a refresh that was refused");
  s.unmount();
});

test("a browser holding no session at all is sent to sign in too, once the read has said so", async () => {
  const w = world({ stored: "none" });
  assert.equal(w.hint(), "out");
  const s = shell(w);
  await until("the gate bounced", () => s.replaced.length > 0);
  await tick(30);
  assert.deepEqual(s.replaced, [TO_AUTH]);
  assert.equal(s.state.verified, true, "it bounced on an answer, not on the storage guess");
  s.unmount();
});

test("a session revoked mid-visit ends the dashboard quietly and the shell sends it to sign in", async () => {
  const w = world({ reply: "session_not_found" });
  const s = shell(w);
  await until("the shell settled signed in", () => s.state.auth === "in");
  assert.deepEqual(s.replaced, [], "a stored, unexpired session is not bounced on its own");
  // The dashboard's own read is what finds out: 403 session_not_found, and
  // supabase-js drops the session and says SIGNED_OUT to the shell's listener.
  const d = await dashboard(w.client);
  assert.notEqual(d.last("setLoadError"), "loadFailed", "a missing session is not an outage");
  await until("the gate bounced", () => s.replaced.length > 0);
  await tick(30);
  assert.deepEqual(s.replaced, [TO_AUTH]);
  s.unmount();
});

test("a 401 from the auth server keeps the dashboard's Try again and sends nobody anywhere", async () => {
  const w = world({ reply: "bad_jwt" });
  const s = shell(w);
  await until("the shell settled signed in", () => s.state.auth === "in");
  const d = await dashboard(w.client);
  await tick(60);
  assert.equal(d.last("setLoadError"), "loadFailed", "the dashboard says it couldn't load, with Try again");
  assert.equal(d.last("setLoading"), false);
  assert.equal(s.state.auth, "in", "a rejected token is not a signed-out student");
  assert.deepEqual(s.replaced, [], "nothing was bounced");
  assert.ok(w.hint() === "in", "the session is still held, so Try again has something to try with");
  s.unmount();
});
