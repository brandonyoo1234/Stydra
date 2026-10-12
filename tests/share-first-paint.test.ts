/**
 * A shared pack is in the reader's language at first paint.
 *
 * /share/[share_id] is rendered per request, in English, for nobody in
 * particular, and it is the page a friend is sent to, nearly always in a chat
 * app's browser on a phone. On Fast 3G with a 4x slower CPU a Sinhala, Korean
 * or Hindi reader read "Sign up free", "Shared study pack", "Create free
 * account" and "Question" over every card from first paint, about 0.9 s,
 * until hydration swapped them at about 3.1 s; with the JavaScript blocked,
 * for good. lib/i18n/first-paint-script.ts now builds a table for the pack and
 * app/share/[share_id]/layout.tsx inlines /auth's script with it. This pins
 * what a type check cannot see:
 *
 *  - Every translated word in the server's HTML is marked, for a named pack,
 *    an unnamed one, a one-card pack and a read that failed; and the marked
 *    keys are exactly SHARE_FIRST_PAINT_KEYS. One render has no provider, so
 *    `t()` answers with its key and an unmarked word shows up as a key left in
 *    the markup.
 *  - Every key is in all ten dictionaries, and every locale's row is filled
 *    with this pack's card count. A count that is not known is left English.
 *  - The script, run against the page's own markup, leaves exactly what
 *    `translate` — the page's `t()` — says in that language, in every card,
 *    so React's render after hydration changes nothing on screen; and it
 *    never touches the pack's own name or its cards.
 *  - English and unknown languages are untouched, a dictionary that never
 *    arrives gets the English back, and the script is ES5.
 *  - The layout puts the script after the page, outside the shell, from the
 *    page's own read, and sends none to a dead link.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { parse } from "acorn";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { withoutComments } from "./strip-comments";
import {
  AUTH_FIRST_PAINT_KEYS,
  INVITE_FIRST_PAINT_KEYS,
  LANDING_FIRST_PAINT_KEYS,
  SHARE_FIRST_PAINT_KEYS,
  TRY_FIRST_PAINT_KEYS,
  authFirstPaintScript,
  authFirstPaintTable,
  shareFirstPaintRow,
  shareFirstPaintScript,
  shareFirstPaintStyle,
  shareFirstPaintTable,
  FP_FONT_ATTR,
} from "../lib/i18n/first-paint-script";
import { FP_GLOBAL, FP_TEXT_ATTR } from "../lib/i18n/first-paint";
import { GUESS_HIDDEN } from "../app/share/[share_id]/first-paint";
import { DEFAULT_LOCALE, LOCALES, loadDictionary, translate, type Locale } from "../lib/i18n";

const ROOT = join(import.meta.dirname, "..");
const raw = (file: string) => readFileSync(join(ROOT, file), "utf8");
const VIEW = withoutComments(raw("app/share/[share_id]/SharePackView.tsx"));
const LAYOUT = withoutComments(raw("app/share/[share_id]/layout.tsx"));
const PAGE = withoutComments(raw("app/share/[share_id]/page.tsx"));

type Initial = { title: string; flashcards: { question: string; answer: string }[] } | null;

const CARDS = [
  { question: "What is a cell?", answer: "The basic unit of life." },
  { question: "What does a ribosome do?", answer: "It builds proteins." },
  { question: "Where is DNA kept?", answer: "In the nucleus." },
];

/** Every screen the server can send words on. */
const CASES: Record<string, Initial> = {
  live: { title: "Cell biology basics", flashcards: CARDS },
  // No name of its own: the heading is ours, "Study Pack", and is marked.
  untitled: { title: "", flashcards: CARDS.slice(0, 2) },
  // One card, so the singular form of the count is on screen.
  one: { title: "One card", flashcards: CARDS.slice(0, 1) },
  // The server could not read the pack: "Loading pack…" and nothing else.
  unread: null,
};

const countsOf = (initial: Initial) => (initial ? { "share.flashcardCount": initial.flashcards.length } : {});

/**
 * The screen's HTML, as the server renders it for a reader it knows nothing
 * about. `english` wraps it in the real provider, which renders in English on
 * the server: that is the production HTML. Without it the default context's
 * `t()` answers with the key, which is how an unmarked word shows.
 */
async function render(initialPack: Initial, english: boolean): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const View = (await import("../app/share/[share_id]/SharePackView")).default as ComponentType<{ share_id: string; initialPack: Initial }>;
  const { LanguageProvider } = await import("../app/language-provider");
  const page = createElement(View, { share_id: "abc123def456", initialPack });
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/share/[share_id]", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(createElement(AppRouterContext.Provider, { value: router as never }, english ? createElement(LanguageProvider, null, page) : page)),
    ),
  );
}

const decode = (s: string) =>
  s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Just enough of an element for the script: attributes, text, children. */
class El {
  tagName: string;
  attrs: Record<string, string>;
  children: El[] = [];
  text = "";
  constructor(tag: string, attrs: Record<string, string>) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
  }
  getAttribute(name: string) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  setAttribute(name: string, value: string) {
    this.attrs[name] = String(value);
  }
  removeAttribute(name: string) {
    delete this.attrs[name];
  }
  get textContent(): string {
    return this.children.length ? this.children.map((c) => c.textContent).join("") : this.text;
  }
  set textContent(v: string) {
    this.children = [];
    this.text = String(v);
  }
}

const VOID = new Set(["input", "br", "img", "meta", "link", "hr", "path", "source", "circle", "rect", "line", "polyline"]);

/** The markup as a flat list of elements, in document order. */
function elements(markup: string): El[] {
  const clean = markup
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const all: El[] = [];
  const stack: El[] = [];
  for (const m of clean.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) {
      const top = stack[stack.length - 1];
      if (top) {
        if (top.children.length) top.children.push(Object.assign(new El("#text", {}), { text: decode(m[5]) }));
        else top.text += decode(m[5]);
      }
      continue;
    }
    const [, close, tag, rest, selfClose] = m;
    if (close) {
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of rest.matchAll(/([\w-:]+)(?:="([^"]*)")?/g)) attrs[a[1]] = decode(a[2] ?? "");
    const el = new El(tag, attrs);
    const parent = stack[stack.length - 1];
    if (parent) {
      if (parent.text && !parent.children.length) {
        parent.children.push(Object.assign(new El("#text", {}), { text: parent.text }));
        parent.text = "";
      }
      parent.children.push(el);
    }
    all.push(el);
    if (!selfClose && !VOID.has(tag)) stack.push(el);
  }
  return all;
}

function fakeDocument(els: El[], lang: string | null) {
  const root = new El("html", lang === null ? {} : { "data-lang": lang });
  return {
    documentElement: root,
    querySelectorAll(selector: string) {
      const m = /^\[([\w-]+)\]$/.exec(selector);
      assert.ok(m, `the script asked for ${selector}, which this stub does not answer`);
      return els.filter((e) => e.getAttribute(m[1]) !== null);
    },
  };
}

type Settle = { settle(locale: string): void };

const htmlOf = new Map<string, Promise<string>>();
let chain: Promise<unknown> = Promise.resolve();
function html(name: string, english: boolean): Promise<string> {
  const id = `${name}:${english}`;
  let got = htmlOf.get(id);
  if (!got) {
    got = chain.then(() => render(CASES[name], english));
    chain = got.catch(() => {});
    htmlOf.set(id, got);
  }
  return got;
}

/** The layout's script for this screen, run for a reader whose language is `lang`. */
async function run(name: string, lang: string | null, window: Record<string, unknown> = {}): Promise<El[]> {
  const els = elements(await html(name, true));
  const script = shareFirstPaintScript(await shareFirstPaintTable(countsOf(CASES[name])));
  vm.runInNewContext(script, { document: fakeDocument(els, lang), window: Object.assign(window, { addEventListener() {} }) });
  return els;
}

const marked = (els: El[]) => els.filter((e) => e.getAttribute(FP_TEXT_ATTR) !== null);

/** What the page's own `t()` shows for a marked key on this screen, in `locale`. */
function word(name: string, locale: Locale, key: string): string {
  if (key !== "share.flashcardCount") return translate(locale, key);
  const initial = CASES[name];
  assert.ok(initial, `${name} shows a count with no pack`);
  return translate(locale, key, { count: initial.flashcards.length });
}

const shown = (els: El[]) => els.map((e) => [e.tagName, e.textContent]);

test("every translated word in a shared pack's server HTML is marked, and the table has exactly those keys", async () => {
  const isKey = (s: string) => /^(share|pack|upload|common|invite|nav|growth|auth)\.[\w.]+$/.test(s.trim());
  const keys = new Set<string>();
  for (const name of Object.keys(CASES)) {
    const unmarked: string[] = [];
    for (const e of elements(await html(name, false))) {
      const k = e.getAttribute(FP_TEXT_ATTR);
      if (k) {
        keys.add(k);
        assert.equal(e.children.length, 0, `${name}: ${k} is marked on an element holding more than its word`);
        assert.equal(e.text.trim(), k, `${name}: a mark names another key than its element shows`);
        continue;
      }
      if (isKey(e.text)) unmarked.push(e.text.trim());
      for (const c of e.children) if (c.tagName === "#TEXT" && isKey(c.text)) unmarked.push(c.text.trim());
    }
    assert.deepEqual(unmarked, [], `${name}: words the first-paint script cannot reach`);
  }
  assert.deepEqual([...keys].sort(), [...SHARE_FIRST_PAINT_KEYS].sort());
});

test("each card's labels are marked in every card, so one entry writes them all", async () => {
  const els = elements(await html("live", false));
  for (const key of ["pack.question", "pack.clickToReveal", "pack.answer", "share.clickToSeeQuestion"]) {
    assert.equal(els.filter((e) => e.getAttribute(FP_TEXT_ATTR) === key).length, CARDS.length, key);
  }
});

test("the English HTML is the English it always was, under the marks", async () => {
  for (const name of Object.keys(CASES)) {
    const els = marked(elements(await html(name, true)));
    assert.ok(els.length >= 1, `${name} marks nothing`);
    for (const e of els) assert.equal(e.textContent.trim(), word(name, DEFAULT_LOCALE, e.getAttribute(FP_TEXT_ATTR)!), name);
  }
  // The pack's own name is the owner's, and is not ours to rewrite.
  const h1 = elements(await html("live", true)).find((e) => e.tagName === "H1")!;
  assert.equal(h1.textContent, "Cell biology basics");
  assert.equal(h1.getAttribute(FP_TEXT_ATTR), null, "a pack's own name is marked for rewriting");
  const untitled = elements(await html("untitled", true)).find((e) => e.tagName === "H1")!;
  assert.equal(untitled.getAttribute(FP_TEXT_ATTR), "upload.untitledPack");
});

test("the nav's guessed sign-up button, hidden for a signed-in reader, is out of the row while hidden", async () => {
  // The script writes the reader's language into it whoever is reading. At
  // 320 px "Sign up free" in Sinhala, in the fallback font the style holds
  // until load, is two lines: 12 px more nav above every card for a reader
  // who never sees the button, gone when hydration takes it away. Out of the
  // row while the head script guesses "signed in", its words cannot move
  // anything, and a signed-out reader's button is where it always was.
  for (const name of Object.keys(CASES)) {
    const els = elements(await html(name, true));
    const nav = els.find((e) => e.tagName === "NAV")!;
    const guessed = els.filter((e) => e.tagName === "A" && (e.attrs.class ?? "").split(" ").includes(GUESS_HIDDEN) && nav.children.includes(e));
    assert.equal(guessed.length, 1, `${name}: the nav's guessed button`);
    const [button] = guessed;
    assert.equal(button.getAttribute(FP_TEXT_ATTR), "share.signUpFree", `${name}: the button the script writes into`);
    assert.ok(button.attrs.class.split(" ").includes("[html[data-auth=in]_&]:absolute"), `${name}: hidden, it still takes room in the nav`);
  }
});

test("every key is in all ten dictionaries, and every locale's row has every word, filled with the pack's count", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  assert.equal(LOCALES.length, 10);
  const t = await shareFirstPaintTable({ "share.flashcardCount": 12 });
  assert.deepEqual(Object.keys(t).sort(), LOCALES.filter((l) => l !== DEFAULT_LOCALE).sort());
  for (const [locale, row] of Object.entries(t)) {
    assert.equal(row.length, SHARE_FIRST_PAINT_KEYS.length);
    row.forEach((v, i) => {
      assert.equal(typeof v, "string", `${locale} ${SHARE_FIRST_PAINT_KEYS[i]} would stay English`);
      assert.doesNotMatch(v as string, /\{\w+\}/, `${locale} ${SHARE_FIRST_PAINT_KEYS[i]} prints a raw placeholder`);
    });
    const same = row.filter((v, i) => v === translate(DEFAULT_LOCALE, SHARE_FIRST_PAINT_KEYS[i], { count: 12 }));
    assert.ok(same.length <= 2, `${locale}: ${same.length} of its words are the English ones`);
  }
  // A count nobody knows is left English, never written with a raw {count}.
  for (const locale of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const row = shareFirstPaintRow(locale, {});
    SHARE_FIRST_PAINT_KEYS.forEach((key, i) => {
      if (key === "share.flashcardCount") assert.equal(row[i], null, `${locale} ${key}`);
      else assert.equal(typeof row[i], "string", `${locale} ${key}`);
    });
  }
});

test("the script leaves each locale's words exactly as the page's own t() says them, in every card", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const name of Object.keys(CASES)) {
    const english = shown(elements(await html(name, true)));
    for (const locale of LOCALES) {
      const els = await run(name, locale);
      for (const e of marked(els)) {
        assert.equal(e.textContent, word(name, locale, e.getAttribute(FP_TEXT_ATTR)!), `${name} ${locale}`);
        assert.doesNotMatch(e.textContent, /\{\w+\}/, `${name} ${locale}`);
      }
      if (locale === DEFAULT_LOCALE) assert.deepEqual(shown(els), english, `${name}: English was rewritten`);
      else assert.notDeepEqual(shown(els), english, `${name} ${locale}: nothing was written`);
    }
  }
  // The reader's plural form for one card.
  const one = marked(await run("one", "es")).find((e) => e.getAttribute(FP_TEXT_ATTR) === "share.flashcardCount")!;
  assert.equal(one.textContent, translate("es", "share.flashcardCount", { count: 1 }));
  // The doors a friend presses at first paint are in their language.
  const si = marked(await run("live", "si"));
  for (const key of ["share.signUpFree", "share.createFreeAccount", "share.logIn", "share.ctaButton"]) {
    const e = si.find((x) => x.getAttribute(FP_TEXT_ATTR) === key);
    assert.ok(e, `${key} is not on the page`);
    assert.equal(e.textContent, translate("si", key));
  }
});

test("what only the pack's owner wrote is never rewritten", async () => {
  for (const locale of ["si", "ko", "hi"]) {
    const text = (await run("live", locale)).map((e) => e.textContent).join("\n");
    assert.match(text, /Cell biology basics/);
    for (const card of CARDS) {
      assert.ok(text.includes(card.question), `${locale}: a card's question was rewritten`);
      assert.ok(text.includes(card.answer), `${locale}: a card's answer was rewritten`);
    }
  }
});

test("a reader with no known language keeps the pack as it was", async () => {
  const before = shown(elements(await html("live", true)));
  for (const lang of [null, "", "xx", "__proto__", "constructor", DEFAULT_LOCALE]) {
    assert.deepEqual(shown(await run("live", lang)), before, `data-lang=${lang}`);
  }
});

test("a reader whose dictionary never arrives gets the pack's chrome back in English, and one whose does keeps their words", async () => {
  const english = shown(elements(await html("live", true)));
  for (const lang of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const window: Record<string, unknown> = {};
    const els = await run("live", lang, window);
    const written = shown(els);
    assert.notDeepEqual(written, english);
    (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
    assert.deepEqual(shown(els), english, `${lang}: words stayed after the page settled in English`);

    const kept: Record<string, unknown> = {};
    const again = await run("live", lang, kept);
    (kept[FP_GLOBAL] as Settle).settle(lang);
    assert.deepEqual(shown(again), written);
  }
  // The screen calls it, once the provider knows the page's language.
  assert.match(VIEW, /const \{ t, locale, ready \} = useI18n\(\);/);
  assert.match(VIEW, /useEffect\(\(\) => \{\s*if \(ready\) settleFirstPaint\(locale\);\s*\}, \[ready, locale\]\);/);
});

test("the shared pack's script is ES5 and cannot end its own script element", async () => {
  const script = shareFirstPaintScript(await shareFirstPaintTable({ "share.flashcardCount": 12 }));
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  assert.doesNotMatch(script, /<\/|<!--/);
  const nasty = "</script><script>alert(1)</script><!-- " + String.fromCharCode(0x2028, 0x2029);
  const hostile = shareFirstPaintScript({ si: SHARE_FIRST_PAINT_KEYS.map(() => nasty) });
  assert.doesNotMatch(hostile, new RegExp("</|<!--|[" + String.fromCharCode(0x2028, 0x2029) + "]"));
  assert.doesNotThrow(() => parse(hostile, { ecmaVersion: 5 }));
});

test("the layout sends the script after the page, outside the shell, from the page's own read, and none to a dead link", () => {
  // After `children`, so the words exist when it runs; in a Suspense boundary
  // of its own, so its bytes are not in the HTML's shell (app/auth/layout.tsx)
  // and the page does not wait on it.
  assert.match(LAYOUT, /\{children\}\s*<Suspense fallback=\{null\}>\s*<ShareFirstPaint params=\{params\} \/>\s*<\/Suspense>/);
  assert.match(
    LAYOUT,
    /<style dangerouslySetInnerHTML=\{\{ __html: shareFirstPaintStyle\(\) \}\} \/>\s*<script dangerouslySetInnerHTML=\{\{ __html: shareFirstPaintScript\(table\) \}\} \/>/,
  );
  // One read for the metadata, the page and the layout: the same cached
  // function, from one module.
  assert.match(LAYOUT, /import \{ readShare \} from "\.\/read-share";/);
  assert.match(PAGE, /import \{ readShare \} from "\.\/read-share";/);
  assert.doesNotMatch(PAGE, /\bcache\(/, "the page holds a second cache of its own");
  assert.match(LAYOUT, /const share = await readShare\(share_id\);/);
  assert.match(LAYOUT, /if \(share\.status === "missing"\) return null;/);
  // The count the view draws: the cards the page hands it, less the ones
  // the owner removed. `cardCount` is that number off the same read
  // (lib/shared-pack.ts), so the line painted before the scripts and the line
  // React draws are one number.
  assert.match(PAGE, /flashcards: coerceStoredCards\(share\.pack\.flashcards\)/);
  assert.match(LAYOUT, /"share\.flashcardCount": share\.pack\.cardCount \}/);
  assert.match(VIEW, /t\("share\.flashcardCount", \{ count: cardsLeft\(pack\.flashcards\) \}\)/);
});

test("while a Sinhala or Hindi reader's web font waits, the pack's name keeps its display face and no rule fetches the font", () => {
  // The heading is the pack's own name, nearly always Latin. Held in the
  // system stack, as /auth's style holds every heading, "Cell biology basics"
  // was two lines in Hindi at 390 px until `load` and one line after it, and
  // everything under it jumped 36 px (CLS 0.035 against 0.004 on main).
  const css = shareFirstPaintStyle();
  for (const lang of ["si", "hi"]) {
    const root = `html\\[${FP_FONT_ATTR}\\]\\[data-lang="${lang}"\\]`;
    const body = new RegExp(`${root} body\\{font-family:([^}]*)\\}`).exec(css);
    const display = new RegExp(`${root} \\.font-display\\{font-family:([^}]*)\\}`).exec(css);
    assert.ok(body && display, `${lang}: no rule outranks globals.css's body and .font-display rules`);
    assert.match(display[1], /^var\(--font-display\),/, `${lang}: the heading loses its display face while the font waits`);
    for (const stack of [body[1], display[1]]) assert.doesNotMatch(stack, /--font-(sinhala|devanagari)/, `${lang}: the wait names the web font it waits for`);
  }
  assert.doesNotMatch(css, /data-lang="(ko|en)"/);
});

test("no other page's inline table grew the shared pack's words", () => {
  const share = new Set<string>(SHARE_FIRST_PAINT_KEYS);
  const others = new Set<string>([...AUTH_FIRST_PAINT_KEYS, ...INVITE_FIRST_PAINT_KEYS, ...TRY_FIRST_PAINT_KEYS, ...LANDING_FIRST_PAINT_KEYS]);
  for (const key of ["share.saveIntro", "share.signUpFree", "share.ctaBody", "pack.question"]) {
    assert.ok(share.has(key));
    assert.ok(!others.has(key), `${key} is in another page's table`);
  }
  assert.ok(!authFirstPaintScript(authFirstPaintTable()).includes(translate("ko", "share.saveIntro")));
});
