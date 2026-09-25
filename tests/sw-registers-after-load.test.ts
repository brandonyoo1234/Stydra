/**
 * The service worker registers after the page has loaded and gone quiet.
 *
 * app/loading-wrapper.tsx registered /sw.js at hydration, and the install that
 * follows fetches the offline page — on a first visit, beside the page's own
 * downloads, for a cache that visit has no use for. On Slow 4G hydration lands
 * near the window's load event, so that was the tail of the page's own
 * bytes for every visitor an advert sends.
 *
 * The effect is compiled out of the wrapper's source with the real TypeScript
 * transpiler and run against a window it cannot tell from a browser's, so a
 * change that keeps the spelling and moves the moment fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));
const CALL = WRAPPER.indexOf('navigator.serviceWorker.register("/sw.js")');
const EFFECT = WRAPPER.lastIndexOf("useEffect(() => {", CALL);

type Effect = (window: unknown, document: unknown, navigator: unknown, process: unknown) => () => (() => void) | void;

/** The effect's body as a function of the globals it reads. */
function effect(): Effect {
  assert.ok(CALL > 0 && EFFECT > 0, "the registration moved");
  const body = block(WRAPPER, WRAPPER.indexOf("{", EFFECT));
  const js = ts.transpileModule(`exports.make = (window, document, navigator, process) => () => ${body};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "the effect didn't compile to a function");
  return exported.make as Effect;
}

type Page = {
  readyState: "loading" | "interactive" | "complete";
  idle?: boolean;
  env?: string;
  worker?: boolean;
};

/** Mounts the effect on a page in `state` and hands back the levers. */
function mount(state: Page) {
  const registered: string[] = [];
  const listeners = new Map<string, () => void>();
  const idles: { cb: () => void; timeout?: number; id: number }[] = [];
  const timers: { cb: () => void; ms: number; id: number }[] = [];
  const cancelled: number[] = [];
  let next = 1;
  const window: Record<string, unknown> = {
    addEventListener: (type: string, fn: () => void, opts?: { once?: boolean }) => {
      assert.equal(opts?.once, true, "the load listener outlives the load");
      listeners.set(type, fn);
    },
    removeEventListener: (type: string, fn: () => void) => {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
    setTimeout: (cb: () => void, ms: number) => { const id = next++; timers.push({ cb, ms, id }); return id; },
    clearTimeout: (id: number) => { cancelled.push(id); },
  };
  if (state.idle !== false) {
    window.requestIdleCallback = (cb: () => void, opts?: { timeout?: number }) => {
      const id = next++;
      idles.push({ cb, timeout: opts?.timeout, id });
      return id;
    };
    window.cancelIdleCallback = (id: number) => { cancelled.push(id); };
  }
  const document = { readyState: state.readyState };
  const navigator: Record<string, unknown> = {};
  if (state.worker !== false) {
    navigator.serviceWorker = {
      register: (url: string) => { registered.push(url); return Promise.resolve({}); },
    };
  }
  const process = { env: { NODE_ENV: state.env ?? "production" } };
  const cleanup = effect()(window, document, navigator, process)();
  return {
    registered,
    listeners,
    idles,
    timers,
    cancelled,
    cleanup: typeof cleanup === "function" ? cleanup : () => {},
    load() { document.readyState = "complete"; listeners.get("load")?.(); },
  };
}

test("nothing is fetched for the worker while the page is still loading", () => {
  const page = mount({ readyState: "interactive" });
  assert.deepEqual(page.registered, [], "the worker registered at hydration");
  assert.equal(page.idles.length + page.timers.length, 0, "the wait started before the page loaded");
  assert.ok(page.listeners.has("load"), "nothing waits for the page to load");
});

test("after load it waits for the first idle moment, with a deadline", () => {
  const page = mount({ readyState: "loading" });
  page.load();
  assert.deepEqual(page.registered, [], "the worker registered at load, not at idle");
  assert.equal(page.idles.length, 1);
  const deadline = page.idles[0].timeout ?? 0;
  // A page that never goes quiet still gets its offline page.
  assert.ok(deadline > 0 && deadline <= 10000, `the idle wait has no sane deadline (${deadline})`);
  page.idles[0].cb();
  assert.deepEqual(page.registered, ["/sw.js"]);
});

test("a page that finished loading before it hydrated goes straight to the idle wait", () => {
  // Slow 4G: the window's load event can come before React does, and a load
  // listener added after it would wait for an event that already happened.
  const page = mount({ readyState: "complete" });
  assert.equal(page.listeners.size, 0, "it waits for a load that has already happened");
  assert.equal(page.idles.length, 1);
  page.idles[0].cb();
  assert.deepEqual(page.registered, ["/sw.js"]);
});

test("a browser with no idle callback still registers, a moment after load", () => {
  // WebKit has no requestIdleCallback.
  const page = mount({ readyState: "loading", idle: false });
  page.load();
  assert.deepEqual(page.registered, []);
  assert.equal(page.timers.length, 1, "Safari never registers the worker");
  assert.ok(page.timers[0].ms > 0 && page.timers[0].ms <= 5000, `a ${page.timers[0].ms} ms wait`);
  page.timers[0].cb();
  assert.deepEqual(page.registered, ["/sw.js"]);
});

test("an unmount before it runs leaves nothing behind", () => {
  const early = mount({ readyState: "loading" });
  early.cleanup();
  assert.equal(early.listeners.size, 0, "the load listener outlived the wrapper");

  const waiting = mount({ readyState: "complete" });
  waiting.cleanup();
  assert.deepEqual(waiting.cancelled, [waiting.idles[0].id], "the idle wait outlived the wrapper");

  const timed = mount({ readyState: "complete", idle: false });
  timed.cleanup();
  assert.deepEqual(timed.cancelled, [timed.timers[0].id], "the timer outlived the wrapper");
});

test("still production-only, and still nothing where there is no worker", () => {
  // A worker in dev serves stale HMR chunks.
  const dev = mount({ readyState: "complete", env: "development" });
  assert.equal(dev.idles.length + dev.timers.length + dev.listeners.size, 0);
  const none = mount({ readyState: "complete", worker: false });
  assert.equal(none.idles.length + none.timers.length + none.listeners.size, 0);
});
