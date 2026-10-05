/**
 * A dictionary that failed to download says so, and offers the reload that
 * fixes it.
 *
 * Nine of the ten dictionaries are code-split, and `loadDictionary` resolves
 * rather than rejects on a failed chunk so a flaky network leaves the page in
 * English instead of breaking it. That much is right. What was wrong is that
 * nothing remembered the failure: the bundler hands every later `import()` of
 * a chunk that failed the same rejected promise, so one lost download on a
 * train left a Sinhala student's whole tab in English — dashboard, review,
 * upload errors, paywall — with nothing on screen saying why, and a language
 * picker that could not bring it back. Only a reload could.
 *
 * So the library records a failed locale (`dictionaryFailed`, cleared by a
 * later arrival, still resolving either way), and the provider draws one line
 * — the language's own name and a button that reloads — only when the language
 * the reader wants is the one that failed. Never for English, never for a
 * reader whose words arrived, and never a reload on its own.
 *
 * A failed download is made here the way it happens in the browser: the
 * module load of one dictionary throws. Each locale is used once in this file,
 * because what loaded stays loaded for the life of the process.
 */
// Before React and lib/supabase: see tests/language-live.ts.
import { local, mountProvider, openAt, settle, signOut, until } from "./language-live";

import { test, after } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";

import { adoptLocale, dictionaryFailed, isDictionaryLoaded, loadDictionary, type Locale } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import type { FakeElement, FakeNode, FakeWindow } from "./share-page-dom";

after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

const STORAGE_KEY = "stydra-lang";

// ---------------------------------------------------------------------------
// The failed download: the next load of these dictionaries throws, once each.
type Loader = (request: string, parent: unknown, isMain: boolean) => unknown;
const M = Module as unknown as { _load: Loader };
const realLoad = M._load;
const failNext = new Set<Locale>();
const attempts: Locale[] = [];
M._load = function (request, parent, isMain) {
  const m = /dictionaries[\\/](\w\w)(?:\.ts)?$/.exec(request);
  if (m) {
    attempts.push(m[1] as Locale);
    if (failNext.delete(m[1] as Locale)) throw new Error(`Loading chunk ${m[1]} failed.`);
  }
  return realLoad.call(this, request, parent, isMain);
};
after(() => { M._load = realLoad; });

test("a failed download resolves, is recorded, and a later arrival clears it", async () => {
  failNext.add("si");
  assert.equal(dictionaryFailed("si"), false, "nothing has been asked for yet");
  // Resolves rather than rejects: LocalizedLanding, the reminder mails, /unsub
  // and error.tsx all await it on the server and rely on that.
  await assert.doesNotReject(loadDictionary("si"));
  assert.ok(attempts.includes("si"), "the stand-in never saw the dictionary load");
  assert.equal(isDictionaryLoaded("si"), false);
  assert.equal(dictionaryFailed("si"), true, "a dictionary that never arrived was not recorded as failed");
  // What the page may claim is still English: the existing contract.
  assert.equal(await adoptLocale("si"), "en");
  assert.equal(dictionaryFailed("si"), true);

  // A second `import()` of the same failed module is the same rejection, here
  // as in the browser — which is why the provider offers a reload rather than
  // a retry. So the arrival is staged with a stand-in chunk.
  await loadDictionary("si");
  assert.equal(dictionaryFailed("si"), true, "the same failed import() was taken as an arrival");
  await loadDictionary("si", async () => ({ default: en }));
  assert.equal(isDictionaryLoaded("si"), true);
  assert.equal(dictionaryFailed("si"), false, "a dictionary that arrived is still marked as failed");
});

test("English is never failed, and a locale nobody asked for is not either", async () => {
  await loadDictionary("en");
  assert.equal(dictionaryFailed("en"), false);
  assert.equal(dictionaryFailed("de"), false);
});

// ---------------------------------------------------------------------------
// The provider, mounted.

/** Every element under `root`, depth first. */
function walk(root: FakeNode, into: FakeElement[] = []): FakeElement[] {
  for (const c of root.childNodes) {
    if (c.nodeType === 1) into.push(c as FakeElement);
    walk(c, into);
  }
  return into;
}

const notice = (win: FakeWindow) => walk(win.document.body as unknown as FakeNode).find((e) => e.hasAttribute("data-dictionary-failed")) ?? null;
/**
 * Which language the line on screen names, or null for no line. Asserted on
 * instead of the element: a failing `assert.equal(element, null)` would try to
 * print an element React has hung its whole fiber tree on, and never finish.
 */
const shown = (win: FakeWindow) => notice(win)?.getAttribute("data-dictionary-failed") ?? null;

/** The props React gave an element, which is where its click handler lives. */
function press(el: FakeElement): void {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  assert.ok(key, "the button was not rendered by React");
  ((el as unknown as Record<string, { onClick: () => void }>)[key]).onClick();
}

/** A signed-out reader whose device stored `stored`, with reloads counted. */
function openWith(stored: Locale | null): { win: FakeWindow; reloads: () => number } {
  signOut();
  local.clear();
  if (stored) local.setItem(STORAGE_KEY, stored);
  const win = openAt("/dashboard");
  let n = 0;
  (win.location as { reload: () => void }).reload = () => { n++; };
  return { win, reloads: () => n };
}

test("the provider: the reader's language failed to download — one line naming it, and a reload on press", async () => {
  failNext.add("ko");
  const { win, reloads } = openWith("ko");
  const page = await mountProvider(win);
  await until("the provider settled", () => page.i18n().ready);
  assert.equal(page.i18n().locale, "en", "the page claimed a language it has no words for");
  assert.equal(page.i18n().wanted, "ko");
  await until("the line saying Korean did not load", () => notice(win) !== null);

  const line = notice(win)!;
  assert.equal(line.getAttribute("role"), "status", "a status line, not a modal or an alert");
  assert.equal(line.getAttribute("data-dictionary-failed"), "ko");
  // In English, since Korean is what failed — but naming Korean in Korean.
  assert.match(line.textContent, /^Couldn’t load 한국어\.Try again$/);
  const name = walk(line).find((e) => e.getAttribute("lang") === "ko");
  assert.equal(name?.textContent, "한국어", "the language's name is not marked as being in that language");

  await settle(200);
  assert.equal(reloads(), 0, "the page reloaded on its own — offline, that is a loop");
  const button = walk(line).find((e) => e.tagName.toLowerCase() === "button");
  assert.ok(button, "no button to reload with");
  press(button!);
  assert.equal(reloads(), 1, "pressing the button did not reload the page");
  page.leave();
});

test("the provider, control: a dictionary that arrived draws nothing", async () => {
  const { win } = openWith("ja");
  const page = await mountProvider(win);
  await until("Japanese arrived", () => page.i18n().locale === "ja");
  await settle(200);
  assert.equal(shown(win), null, "a reader whose words loaded was shown the failure line");
  page.leave();
});

/**
 * A download held open: the next `loadDictionary(locale)` — the provider's own,
 * through `adoptLocale` — joins this one, which settles only when told to.
 * `loadDictionary` dedupes concurrent calls, so this is the chunk still on the
 * wire as far as the provider can tell.
 */
function hold(locale: Locale): { arrive: () => void; fail: () => void } {
  let arrive!: () => void;
  let fail!: () => void;
  void loadDictionary(locale, () => new Promise<{ default: typeof en }>((resolve, reject) => {
    arrive = () => resolve({ default: en });
    fail = () => reject(new Error(`Loading chunk ${locale} failed.`));
  }));
  return { arrive: () => arrive(), fail: () => fail() };
}

test("the provider, while the reader's words are still downloading: no line — and then one, only if they failed", async () => {
  // Every non-English reader on a hard load spends a moment wanting a language
  // whose dictionary has not arrived yet. That is not a failure, and drawing
  // the line then would push the page down for every one of them, on every load.
  const chunk = hold("de");
  const { win } = openWith("de");
  const page = await mountProvider(win);
  try {
    await until("the provider asked for German", () => page.i18n().wanted === "de");
    await settle(200);
    assert.equal(page.i18n().locale, "en", "German was claimed before it arrived");
    assert.equal(shown(win), null, "the failure line was drawn while German was still downloading");

    chunk.fail();
    await until("the line saying German did not load", () => notice(win) !== null);
    assert.equal(shown(win), "de");
  } finally {
    chunk.fail();
    page.leave();
  }
});

test("the provider, while a picked language is still downloading: no line, and none once it arrives", async () => {
  const { win } = openWith("en");
  const page = await mountProvider(win);
  await until("ready", () => page.i18n().ready);
  const chunk = hold("pt");
  try {
    page.i18n().setLocale("pt" as never);
    await until("the pick was taken", () => page.i18n().wanted === "pt");
    await settle(200);
    assert.equal(page.i18n().locale, "en");
    assert.equal(shown(win), null, "the failure line was drawn while Portuguese was still downloading");

    chunk.arrive();
    await until("Portuguese arrived", () => page.i18n().locale === "pt");
    await settle(200);
    assert.equal(shown(win), null, "a reader whose words arrived was shown the failure line");
  } finally {
    chunk.arrive();
    page.leave();
  }
});

test("the provider, control: an English reader never sees it", async () => {
  const { win } = openWith("en");
  const page = await mountProvider(win);
  await until("ready", () => page.i18n().ready);
  await settle(200);
  assert.equal(page.i18n().locale, "en");
  assert.equal(shown(win), null);
  page.leave();
});

test("the provider: a pick whose download fails says so, and picking another language takes the line away", async () => {
  const { win } = openWith("en");
  const page = await mountProvider(win);
  await until("ready", () => page.i18n().ready);
  failNext.add("fr");
  page.i18n().setLocale("fr" as never);
  await until("the line saying French did not load", () => notice(win) !== null);
  assert.equal(shown(win), "fr");
  assert.equal(page.i18n().locale, "en");

  // Back to English, which needs no download: the failure is no longer about
  // the language this reader wants, so nothing is said about it.
  page.i18n().setLocale("en" as never);
  await until("the line went away", () => notice(win) === null);
  page.leave();
});
