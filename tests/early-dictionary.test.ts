/**
 * A reader's dictionary is asked for when the provider's module is evaluated,
 * not after the page has hydrated.
 *
 * Nine of the ten dictionaries are code-split, and the only place that asked
 * for one was the mount effect in app/language-provider.tsx. An effect runs
 * after every first-wave script has arrived and React has hydrated, so on a
 * slow phone a Korean or Sinhala reader's 33 kB of words left about five
 * seconds into a cold open, with the splash waiting on them; an English reader
 * never paid it. The module now asks as it is evaluated, for the language the
 * effect is about to decide on, and the effect's own call finds that download
 * instead of starting one.
 *
 * What must not move is everything else. Which language is asked for is the
 * address's `?lang=` and then this device's stored choice, in that order, and
 * nobody else's: a reader with nothing stored, a reader whose storage throws
 * and a reader who chose English ask for nothing here and get what they got
 * before. Nothing is stored and nothing is claimed by asking. And a download
 * that fails this early still ends on the English page with the line that
 * offers a reload.
 *
 * A dictionary load is seen here the way tests/dictionary-load-failure.test.ts
 * sees one: the module load of that dictionary. Each locale is used by one
 * test, because what loaded stays loaded for the life of the process.
 */
// Before React and lib/supabase: see tests/language-live.ts.
import { local, mountProvider, openAt, settle, signOut, until } from "./language-live";

import { test, after } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";

import { LOCALES, dictionaryFailed, isDictionaryLoaded, type Locale } from "../lib/i18n";
import { dictionaryToRequestEarly } from "../lib/i18n/early-dictionary";
import { installWindow, type FakeElement, type FakeNode, type FakeWindow } from "./share-page-dom";

after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

const STORAGE_KEY = "stydra-lang";

// ---------------------------------------------------------------------------
// Every dictionary load, counted; the ones in `failing` throw, every time, as
// a chunk the bundler remembers as failed does.
type Loader = (request: string, parent: unknown, isMain: boolean) => unknown;
const M = Module as unknown as { _load: Loader };
const realLoad = M._load;
const failing = new Set<Locale>();
const asked: Locale[] = [];
M._load = function (request, parent, isMain) {
  const m = /dictionaries[\\/](\w\w)(?:\.ts)?$/.exec(request);
  if (m && m[1] !== "en") {
    asked.push(m[1] as Locale);
    if (failing.has(m[1] as Locale)) throw new Error(`Loading chunk ${m[1]} failed.`);
  }
  return realLoad.call(this, request, parent, isMain);
};
after(() => { M._load = realLoad; });

const times = (l: Locale) => asked.filter((a) => a === l).length;

/**
 * The provider's module, evaluated as a new document evaluates it: its top
 * level runs again, against whatever window is installed now. Nothing is
 * mounted. The turn of the event loop afterwards is for the dictionary's own
 * `import()`, which is a promise even when the module is on disk.
 *
 * Through `require`, with the module dropped from its cache first: an
 * `import()` of a module this process has already imported hands back the
 * first evaluation and runs nothing. The provider `mountProvider` mounts is
 * that first one; both ask the same lib/i18n, which is where a download lives.
 */
const load = Module.createRequire(__filename);
async function evaluateProvider(): Promise<void> {
  const file = load.resolve("../app/language-provider");
  delete load.cache[file];
  load(file);
  await settle(20);
}

/** A signed-out reader's new document at `url`, with `stored` on the device. */
function open(url: string, stored: string | null, browser = "en-US"): FakeWindow {
  signOut();
  local.clear();
  if (stored !== null) local.setItem(STORAGE_KEY, stored);
  const win = openAt(url);
  Object.defineProperty(globalThis, "navigator", { value: { language: browser, userAgent: "node" }, configurable: true, writable: true });
  return win;
}

/** Everything in this device's storage, to show that asking wrote nothing. */
const stored = () => JSON.stringify(Object.keys(local).sort().map((k) => [k, local.getItem(k)]));

function walk(root: FakeNode, into: FakeElement[] = []): FakeElement[] {
  for (const c of root.childNodes) {
    if (c.nodeType === 1) into.push(c as FakeElement);
    walk(c, into);
  }
  return into;
}
const failedLine = (win: FakeWindow) =>
  walk(win.document.body as unknown as FakeNode).find((e) => e.hasAttribute("data-dictionary-failed"))?.getAttribute("data-dictionary-failed") ?? null;

// ---------------------------------------------------------------------------
// The choice.

test("the choice: the address, then this device's storage, and never English", () => {
  const none = () => null;
  const has = (v: string) => () => v;
  for (const l of LOCALES) {
    const want = l === "en" ? null : l;
    assert.equal(dictionaryToRequestEarly("", has(l)), want, `stored ${l}`);
    assert.equal(dictionaryToRequestEarly(`?lang=${l}`, none), want, `?lang=${l}`);
    assert.equal(dictionaryToRequestEarly(null, has(l)), want, `stored ${l}, no address`);
  }
  // Nobody has named a language: the browser's is the effect's to guess from.
  assert.equal(dictionaryToRequestEarly("", none), null);
  assert.equal(dictionaryToRequestEarly(undefined, none), null);
  assert.equal(dictionaryToRequestEarly("?utm_source=ig", none), null);
  // Something stored that is not a language this app has.
  assert.equal(dictionaryToRequestEarly("", has("xx")), null);
  assert.equal(dictionaryToRequestEarly("", has("")), null);
  assert.equal(dictionaryToRequestEarly("", has("KO")), null, "storage is matched exactly, as the effect matches it");
});

test("the choice: a link that names a language beats what is stored, English included", () => {
  assert.equal(dictionaryToRequestEarly("?lang=ko", () => "es"), "ko");
  assert.equal(dictionaryToRequestEarly("?utm_source=ig&lang=si", () => "es"), "si");
  // The `?lang=` forms the effect accepts, through the same reader.
  assert.equal(dictionaryToRequestEarly("?lang=KO", () => "es"), "ko");
  assert.equal(dictionaryToRequestEarly("?lang=pt-BR", () => "es"), "pt");
  // Pressing "English" in the language row leads to `?lang=en`: a Korean
  // device following it must not be sent Korean's 33 kB on the way.
  assert.equal(dictionaryToRequestEarly("?lang=en", () => "ko"), null);
  // A `?lang=` that names nothing is no link at all, so storage answers.
  assert.equal(dictionaryToRequestEarly("?lang=xx", () => "ko"), "ko");
  assert.equal(dictionaryToRequestEarly("?lang=", () => "ko"), "ko");
});

test("the choice: storage is not read when the address answered, and a storage that throws asks for nothing", () => {
  let reads = 0;
  assert.equal(dictionaryToRequestEarly("?lang=ja", () => { reads++; return "es"; }), "ja");
  assert.equal(reads, 0, "storage was read for a reader the address had already answered");
  assert.doesNotThrow(() => {
    assert.equal(dictionaryToRequestEarly("", () => { throw new Error("SecurityError"); }), null);
  });
});

// ---------------------------------------------------------------------------
// The module, evaluated.

test("a stored Korean is asked for as the module is evaluated, with nothing mounted, and the provider's own call reuses it", async () => {
  const win = open("/upload", "ko");
  const before = stored();
  assert.equal(times("ko"), 0);
  await evaluateProvider();
  assert.equal(times("ko"), 1, "the reader's dictionary was not asked for when the provider module was evaluated");
  assert.equal(isDictionaryLoaded("ko"), true);
  assert.equal(stored(), before, "asking for the dictionary wrote to storage");

  const page = await mountProvider(win);
  await until("the page turned Korean", () => page.i18n().locale === "ko");
  assert.equal(page.i18n().wanted, "ko");
  await settle(150);
  assert.equal(times("ko"), 1, "the provider fetched the dictionary a second time");
  assert.equal(failedLine(win), null);
  assert.deepEqual(asked, ["ko"], "a dictionary nobody named was asked for");
  page.leave();
});

test("a reader who stored English, and a link to English over a stored French, ask for nothing", async () => {
  const from = asked.length;
  open("/upload", "en");
  await evaluateProvider();
  open("/?lang=en", "fr");
  await evaluateProvider();
  assert.deepEqual(asked.slice(from), [], "a reader of English was sent a dictionary chunk");
});

test("nothing stored: nothing is asked for early, and the provider still finds the browser's German as it did", async () => {
  const from = asked.length;
  const win = open("/", null, "de-DE");
  const before = stored();
  await evaluateProvider();
  assert.deepEqual(asked.slice(from), [], "a language nobody named was asked for at evaluation");
  assert.equal(stored(), before);

  const page = await mountProvider(win);
  await until("the page turned German", () => page.i18n().locale === "de");
  assert.equal(page.i18n().wanted, "de");
  assert.equal(times("de"), 1);
  page.leave();
});

test("a link's language is asked for over the stored one, which is never fetched", async () => {
  const from = asked.length;
  const win = open("/?lang=ja", "es");
  await evaluateProvider();
  assert.deepEqual(asked.slice(from), ["ja"]);

  const page = await mountProvider(win);
  await until("the page turned Japanese", () => page.i18n().locale === "ja");
  await settle(150);
  assert.deepEqual(asked.slice(from), ["ja"], "the provider fetched something the early request had not");
  assert.equal(times("es"), 0);
  page.leave();
});

test("a storage that throws: evaluating the module neither throws nor asks", async () => {
  const from = asked.length;
  signOut();
  local.clear();
  const throwing = new Proxy({} as Storage, { get: () => () => { throw new Error("SecurityError"); } });
  installWindow("/upload", { local: throwing });
  Object.defineProperty(globalThis, "navigator", { value: { language: "en-US", userAgent: "node" }, configurable: true, writable: true });
  await assert.doesNotReject(evaluateProvider());
  assert.deepEqual(asked.slice(from), []);
});

test("on the server, where there is no window, nothing is asked for", async () => {
  const from = asked.length;
  open("/?lang=hi", "hi");
  const g = globalThis as { window?: unknown };
  const win = g.window;
  delete g.window;
  try {
    await evaluateProvider();
  } finally {
    Object.defineProperty(g, "window", { value: win, configurable: true, writable: true });
  }
  assert.deepEqual(asked.slice(from), []);
});

test("a dictionary that fails this early still ends on the English page, with the line that offers a reload", async () => {
  failing.add("si");
  const win = open("/review", "si");
  await evaluateProvider();
  assert.equal(times("si"), 1, "Sinhala was not asked for at evaluation");
  assert.equal(dictionaryFailed("si"), true, "the early failure was not recorded");

  const page = await mountProvider(win);
  await until("the provider settled", () => page.i18n().ready);
  assert.equal(page.i18n().locale, "en", "the page claimed a language it has no words for");
  assert.equal(page.i18n().wanted, "si", "the reader's own language was forgotten");
  await until("the line saying Sinhala did not load", () => failedLine(win) !== null);
  assert.equal(failedLine(win), "si");
  assert.equal(local.getItem(STORAGE_KEY), "si", "the stored choice was replaced by the fallback");
  page.leave();
});
