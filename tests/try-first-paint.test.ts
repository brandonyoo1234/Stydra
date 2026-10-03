/**
 * /try's prerendered first screen is in the advert's language at first paint.
 *
 * Every Meta advert lands on /try?lang=CODE, and the HTML is English. On
 * 1.6 Mbps a Spanish, Portuguese, Hindi or Sinhala reader read that English
 * from about 0.7 s to about 3.2 s, until their dictionary arrived, and the
 * swap was the page's only layout shift (CLS 0.18 in Sinhala, where the box
 * and the button under it moved 50 px). app/try/layout.tsx now inlines /auth's
 * first-paint script with a table of its own. This pins what a type check
 * cannot see, the way tests/auth-first-paint.test.ts does for /auth:
 *
 *  - Every translated word the prerendered page shows above the footer is
 *    marked, and the table has exactly the marked keys. One render has no
 *    provider, so `t()` answers with its key and an unmarked word shows up as
 *    a key left in the markup; the other is the English HTML production serves.
 *  - A mark names the word its element shows.
 *  - The script, run against the page's own markup, leaves exactly what each
 *    locale's dictionary says, both split sentences included with their links
 *    in place, and puts the English back when the page settles in English.
 *  - The layout puts it after the page, in a Suspense boundary of its own.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { parse } from "acorn";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import {
  AUTH_FIRST_PAINT_KEYS,
  TRY_FIRST_PAINT_KEYS,
  TRY_SPLIT_PATTERN,
  authFirstPaintStyle,
  authFirstPaintTable,
  tryFirstPaintRow,
  tryFirstPaintScript,
  tryFirstPaintTable,
  tryFirstPaintWord,
} from "../lib/i18n/first-paint-script";
import { FP_GLOBAL, FP_LABEL_ATTR, FP_LANG_ATTR, FP_PLACEHOLDER_ATTR, FP_SPLIT_ATTR, FP_TEXT_ATTR } from "../lib/i18n/first-paint";
import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, loadDictionary, translate, type Locale } from "../lib/i18n";

const ROOT = join(__dirname, "..");
const PAGE = readFileSync(join(ROOT, "app/try/page.tsx"), "utf8");

/** The page's HTML, as /auth's test renders /auth's. */
async function prerenderTry(english: boolean): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const TryPage = (await import("../app/try/page")).default as ComponentType;
  const { LanguageProvider } = await import("../app/language-provider");
  const page = createElement(TryPage);
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/try", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(createElement(AppRouterContext.Provider, { value: router as never }, english ? createElement(LanguageProvider, null, page) : page)),
    ),
  );
}

const keysHtml = prerenderTry(false);
const html = keysHtml.then(() => prerenderTry(true));
const table = html.then(() => tryFirstPaintTable());

/** The page above its footer: the first screen of a phone and then some. */
const firstScreen = (markup: string) => {
  const end = markup.indexOf("<footer");
  assert.ok(end > 0, "the page has no footer to stop at");
  return markup.slice(0, end);
};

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

const VOID = new Set(["input", "br", "img", "meta", "link", "hr", "path", "source"]);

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

async function run(lang: string | null, window: Record<string, unknown> = {}): Promise<El[]> {
  const els = elements(await html);
  vm.runInNewContext(tryFirstPaintScript(await table), { document: fakeDocument(els, lang), window: Object.assign(window, { addEventListener() {} }) });
  return els;
}

const marked = (els: El[], attr: string) => els.filter((e) => e.getAttribute(attr) !== null);
const markOf = (e: El) =>
  e.getAttribute(FP_TEXT_ATTR) ?? e.getAttribute(FP_PLACEHOLDER_ATTR) ?? e.getAttribute(FP_SPLIT_ATTR) ?? e.getAttribute(FP_LABEL_ATTR);

const word = (locale: Locale, key: string) => tryFirstPaintWord(key, translate(locale, key), locale);

/** A split sentence as the reader sees it, its links in brackets. */
const sentence = (e: El) =>
  e.children
    .map((c) => {
      if (c.tagName !== "A") return c.textContent;
      // The link's word, without the sr-only "opens in a new tab" after it.
      const own = c.getAttribute(FP_TEXT_ATTR) ? c : c.children.find((x) => x.getAttribute(FP_TEXT_ATTR));
      assert.ok(own, "a link in a split sentence has no marked word");
      return `[${own.textContent}]`;
    })
    .join("");

test("every mark names the word its element shows", async () => {
  const els = elements(await html);
  const text = marked(els, FP_TEXT_ATTR);
  assert.ok(text.length >= 10, "the page marks almost nothing");
  for (const e of text) assert.equal(e.textContent.trim(), word(DEFAULT_LOCALE, e.getAttribute(FP_TEXT_ATTR)!), `<${e.tagName.toLowerCase()}> shows another word than its mark`);
  const ph = marked(els, FP_PLACEHOLDER_ATTR);
  assert.equal(ph.length, 1, "the notes box's placeholder is not marked");
  assert.equal(ph[0].getAttribute("placeholder"), word(DEFAULT_LOCALE, "growth.try.placeholder"));
  const labels = marked(els, FP_LABEL_ATTR);
  assert.equal(labels.length, 1, "the language button's name is not marked");
  assert.equal(labels[0].getAttribute("aria-label"), word(DEFAULT_LOCALE, "nav.language"));
  const splits = marked(els, FP_SPLIT_ATTR);
  assert.deepEqual(splits.map((e) => e.getAttribute(FP_SPLIT_ATTR)).sort(), ["growth.try.trustLine", "growth.try.uploadNudge"]);
  for (const e of splits) {
    assert.ok(e.children.every((c) => c.tagName === "SPAN" || c.tagName === "A"), `${e.getAttribute(FP_SPLIT_ATTR)} is not only spans and links`);
    assert.equal(e.children.filter((c) => c.tagName === "A").length, 1, `${e.getAttribute(FP_SPLIT_ATTR)} has no link`);
  }
});

test("every translated word above the footer is marked, and the table has exactly those keys", async () => {
  const region = elements(firstScreen(await keysHtml));
  const keys = new Set<string>();
  const unmarked: string[] = [];
  const KEY = /^(auth|common|growth|nav|uploads|landing)\.[\w.]+/;
  const isKey = (s: string) => new RegExp(`${KEY.source}$`).test(s.trim());
  const splitParts = new Set<El>();
  for (const e of region) if (e.getAttribute(FP_SPLIT_ATTR)) for (const c of e.children) if (c.tagName === "SPAN") splitParts.add(c);
  for (const e of region) {
    const k = markOf(e);
    if (k) keys.add(k);
    const placeholder = e.getAttribute("placeholder");
    if (placeholder && isKey(placeholder) && !e.getAttribute(FP_PLACEHOLDER_ATTR)) unmarked.push(`placeholder ${placeholder}`);
    const name = e.getAttribute("aria-label");
    if (name && KEY.test(name.trim()) && !e.getAttribute(FP_LABEL_ATTR)) unmarked.push(`aria-label ${name}`);
    const own = e.getAttribute(FP_TEXT_ATTR);
    if (!own && !splitParts.has(e) && isKey(e.text)) unmarked.push(e.text.trim());
    for (const c of e.children) if (c.tagName === "#TEXT" && isKey(c.text) && !own) unmarked.push(c.text.trim());
  }
  // The sr-only "opens in a new tab" under the privacy link is not /try's to
  // translate early: it is read, not seen, and React writes it at hydration.
  assert.deepEqual(unmarked.filter((u) => u !== "common.opensNewTab"), [], "words the first-paint script cannot reach");
  for (const e of elements(firstScreen(await html))) {
    const k = markOf(e);
    if (k) keys.add(k);
  }
  assert.deepEqual([...keys].sort(), [...TRY_FIRST_PAINT_KEYS].sort());
});

test("nothing below the first screen is marked, so the table carries no word nobody sees first", async () => {
  const all = elements(await html);
  const above = new Set(elements(firstScreen(await html)).map(markOf).filter(Boolean));
  for (const e of all) {
    const k = markOf(e);
    if (k) assert.ok(above.has(k), `${k} is marked below the footer`);
  }
});

test("every locale has every word", async () => {
  const t = await table;
  assert.deepEqual(Object.keys(t).sort(), LOCALES.filter((l) => l !== DEFAULT_LOCALE).sort());
  for (const [locale, row] of Object.entries(t)) {
    assert.equal(row.length, TRY_FIRST_PAINT_KEYS.length);
    row.forEach((v, i) => assert.equal(typeof v, "string", `${locale} ${TRY_FIRST_PAINT_KEYS[i]} would stay English`));
  }
});

test("the script leaves each locale's words, exactly as its dictionary says them", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES as readonly Locale[]) {
    const els = await run(locale);
    for (const e of marked(els, FP_TEXT_ATTR)) assert.equal(e.textContent.trim(), word(locale, e.getAttribute(FP_TEXT_ATTR)!), locale);
    for (const e of marked(els, FP_PLACEHOLDER_ATTR)) assert.equal(e.getAttribute("placeholder"), word(locale, e.getAttribute(FP_PLACEHOLDER_ATTR)!), locale);
    for (const e of marked(els, FP_LABEL_ATTR)) assert.equal(e.getAttribute("aria-label"), word(locale, e.getAttribute(FP_LABEL_ATTR)!), locale);
    const langs = marked(els, FP_LANG_ATTR);
    assert.equal(langs.length, 1);
    assert.equal(langs[0].getAttribute("lang"), locale === DEFAULT_LOCALE ? null : locale, `${locale}'s page language`);
    const split = (key: string) => marked(els, FP_SPLIT_ATTR).find((e) => e.getAttribute(FP_SPLIT_ATTR) === key)!;
    assert.equal(
      sentence(split("growth.try.trustLine")).replace(/\s*$/, ""),
      translate(locale, "growth.try.trustLine").replace("{privacy}", `[${translate(locale, "landing.footer.privacy")}]`),
      `${locale}'s trust line`,
    );
    assert.equal(
      sentence(split("growth.try.uploadNudge")),
      translate(locale, "growth.try.uploadNudge").replace("{signup}", `[${translate(locale, "growth.try.uploadNudgeCta")}]`),
      `${locale}'s upload line`,
    );
  }
});

test("a reader with no known language keeps the page as it was", async () => {
  const before = elements(await html).map((e) => [e.textContent, e.getAttribute("placeholder")]);
  for (const lang of [null, "", "xx", "__proto__", "constructor", DEFAULT_LOCALE]) {
    const after = (await run(lang)).map((e) => [e.textContent, e.getAttribute("placeholder")]);
    assert.deepEqual(after, before, `data-lang=${lang}`);
  }
});

const shown = (els: El[]) => els.map((e) => [e.tagName, e.textContent, e.getAttribute("placeholder"), e.getAttribute("aria-label"), e.getAttribute("lang")]);

test("a reader whose dictionary never arrives gets the whole page back in English", async () => {
  const english = shown(elements(await html));
  for (const lang of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const window: Record<string, unknown> = {};
    const els = await run(lang, window);
    assert.notDeepEqual(shown(els), english, `${lang}: the script wrote nothing, so this test proves nothing`);
    (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
    assert.deepEqual(shown(els), english, `${lang}: words stayed after the page settled in English`);
  }
});

test("the script is ES5, cannot end its own script element, and cuts on /try's holes", async () => {
  const script = tryFirstPaintScript(await table);
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  assert.doesNotMatch(script, /<\/|<!--/);
  assert.ok(script.includes(String(/\{privacy\}|\{signup\}/)), "the script does not cut on {signup}");
});

test("the page splits each marked sentence on a hole the script cuts on", () => {
  for (const key of ["growth.try.trustLine", "growth.try.uploadNudge"]) {
    const re = new RegExp(`t\\("${key.replace(/\./g, "\\.")}"\\)\\s*\\.split\\((/.*?/)\\)`);
    const m = re.exec(PAGE);
    assert.ok(m, `${key} is not split straight after its t() call`);
    for (const hole of m[1].match(/\\\{\w+\\\}/g) ?? []) {
      assert.ok(TRY_SPLIT_PATTERN.source.includes(hole), `${key} is split on ${hole}, which the script does not cut on`);
    }
  }
});

test("a translation whose split holes differ, or that names a hole nobody fills, stays English", () => {
  const at = (row: Array<string | null>, key: string) => row[(TRY_FIRST_PAINT_KEYS as readonly string[]).indexOf(key)];
  const english = {
    nav: { language: "Language" },
    growth: { try: { trustLine: "We keep nothing. {privacy}", heading: "Paste your notes", eyebrow: "Free" } },
  };
  const row = tryFirstPaintRow(
    { nav: { language: "Idioma" }, growth: { try: { trustLine: "Nada.", heading: "Pega {count} apuntes", eyebrow: { one: "x" } } } },
    english,
    "es",
  );
  assert.equal(at(row, "growth.try.trustLine"), null, "a sentence that lost its link would leave a span with nowhere to go");
  assert.equal(at(row, "growth.try.heading"), null, "a raw {count} would be printed");
  assert.equal(at(row, "growth.try.eyebrow"), null);
  assert.equal(at(row, "growth.try.label"), null, "a missing key stays English");
  assert.equal(at(row, "nav.language"), `Idioma: ${LOCALE_NAMES.es}`);
  const kept = tryFirstPaintRow({ growth: { try: { trustLine: "Nada. {privacy}" } } }, english, "es");
  assert.equal(at(kept, "growth.try.trustLine"), "Nada. {privacy}");
});

test("the layout puts the script and its font rule after the page, in a Suspense boundary of their own", async () => {
  const { default: TryLayout, metadata } = await import("../app/try/layout");
  const element = TryLayout({ children: createElement("main", { id: "page" }) as ReactNode });
  assert.ok(!(element instanceof Promise), "the layout is async");
  const out = renderToString(element as never);
  const main = out.indexOf('<main id="page">');
  const script = out.indexOf(`<script>${tryFirstPaintScript(await table)}</script>`);
  const style = out.indexOf(`<style>${authFirstPaintStyle()}</style>`);
  assert.ok(main >= 0 && script > main && style > main, "the script is missing, changed, or ahead of the page it rewrites");
  // The JSON-LD is still there, ahead of the page, and the metadata is /try's.
  assert.ok(out.indexOf('<script type="application/ld+json">') >= 0 && out.indexOf('<script type="application/ld+json">') < main);
  assert.match(String(metadata.title), /no signup/);
  const src = readFileSync(join(ROOT, "app/try/layout.tsx"), "utf8");
  assert.match(src, /\{children\}\s*<Suspense fallback=\{null\}>\s*<style[^]*?<script dangerouslySetInnerHTML=\{\{ __html: script \}\} \/>\s*<\/Suspense>/);
});

test("the page settles the script's words once the provider is ready", () => {
  assert.match(PAGE, /if \(ready\) settleFirstPaint\(locale\);\s*\}, \[ready, locale\]\);/);
  assert.doesNotMatch(PAGE, /data-fp/, "the page writes a mark by hand, without suppressHydrationWarning");
  assert.match(PAGE, /<LanguageSelector firstPaint \/>/);
  // The CTA's streaming label is never in the HTML, so it is never marked.
  assert.match(PAGE, /\.\.\.\(streaming \? \{\} : fpText\("growth\.try\.cta"\)\)/);
});

test("/try's table leaves /auth's alone", () => {
  // Inlined into every /auth HTML: no /try word is added to it.
  for (const k of TRY_FIRST_PAINT_KEYS) if (k !== "nav.language") assert.ok(!(AUTH_FIRST_PAINT_KEYS as readonly string[]).includes(k), k);
  assert.equal(Object.values(authFirstPaintTable())[0].length, AUTH_FIRST_PAINT_KEYS.length);
});
