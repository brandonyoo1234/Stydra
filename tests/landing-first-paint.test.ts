/**
 * `/`'s prerendered bar and hero are in the reader's language at first paint.
 *
 * Instagram's bio link, shared links and search land on `/`, and its HTML is
 * English. On Fast 3G with a 4x slower CPU a Sinhala, Hindi, Korean or
 * Spanish phone read that English from about 1.5 s until hydration swapped it
 * at about 5.2 s, and the swap was the page's layout shift (CLS 0.29 in
 * Sinhala at 360x740, 0.18 in Hindi; the hero's first button moved 30 to
 * 100 px). app/page.tsx now inlines /auth's first-paint script with a table
 * of its own. This pins what a type check cannot see, the way
 * tests/try-first-paint.test.ts does for /try:
 *
 *  - Every translated word the prerendered page shows above the subjects
 *    marquee (the bar, the hero, the demo window's first beat) is marked, and
 *    the table has exactly the marked keys. One render has no provider, so
 *    `t()` answers with its key and an unmarked word shows up as a key left in
 *    the markup; the other is the English HTML production serves.
 *  - Nothing below that is marked, so the bytes every reader pays stay bounded.
 *  - The script, run against the page's own markup, leaves exactly what each
 *    locale's dictionary says, the three-part heading included, and puts the
 *    English back when the page settles in English.
 *  - The page puts it after the landing, in a Suspense boundary of its own.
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
import {
  AUTH_FIRST_PAINT_KEYS,
  LANDING_FIRST_PAINT_KEYS,
  TRY_FIRST_PAINT_KEYS,
  authFirstPaintStyle,
  authFirstPaintTable,
  landingFirstPaintRow,
  landingFirstPaintScript,
  landingFirstPaintTable,
  landingFirstPaintWord,
  tryFirstPaintTable,
} from "../lib/i18n/first-paint-script";
import { FP_GLOBAL, FP_LABEL_ATTR, FP_LANG_ATTR, FP_PLACEHOLDER_ATTR, FP_SPLIT_ATTR, FP_TEXT_ATTR } from "../lib/i18n/first-paint";
import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, loadDictionary, translate, type Locale } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(__dirname, "..");
const LANDING = readFileSync(join(ROOT, "app/landing-page.tsx"), "utf8");
const PAGE_SRC = readFileSync(join(ROOT, "app/page.tsx"), "utf8");

/** app/page.tsx's HTML, as /try's test renders /try's. */
async function prerenderHome(english: boolean): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const Page = (await import("../app/page")).default as ComponentType;
  const { LanguageProvider } = await import("../app/language-provider");
  const page = createElement(Page);
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(createElement(AppRouterContext.Provider, { value: router as never }, english ? createElement(LanguageProvider, null, page) : page)),
    ),
  );
}

const keysHtml = prerenderHome(false);
const html = keysHtml.then(() => prerenderHome(true));
const table = html.then(() => landingFirstPaintTable());

/** The page above the subjects marquee: a phone's first screen and then some. */
const firstScreen = (markup: string) => {
  const end = markup.indexOf("marquee-mask");
  assert.ok(end > 0, "the page has no marquee to stop at");
  return markup.slice(0, markup.lastIndexOf("<", end));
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

async function run(lang: string | null, window: Record<string, unknown> = {}): Promise<El[]> {
  const els = elements(await html);
  vm.runInNewContext(landingFirstPaintScript(await table), { document: fakeDocument(els, lang), window: Object.assign(window, { addEventListener() {} }) });
  return els;
}

const marked = (els: El[], attr: string) => els.filter((e) => e.getAttribute(attr) !== null);
const markOf = (e: El) =>
  e.getAttribute(FP_TEXT_ATTR) ?? e.getAttribute(FP_PLACEHOLDER_ATTR) ?? e.getAttribute(FP_SPLIT_ATTR) ?? e.getAttribute(FP_LABEL_ATTR);

const word = (locale: Locale, key: string) => landingFirstPaintWord(key, translate(locale, key), locale);

/** Whether `s` is a key of the English dictionary, i.e. a `t()` left unrendered. */
const isKey = (s: string) => {
  const v = s.trim().split(".").reduce<unknown>((n, p) => (n && typeof n === "object" ? (n as Record<string, unknown>)[p] : undefined), en);
  return /^[a-z]\w*(\.\w+)+$/i.test(s.trim()) && v !== undefined;
};

const heading = (els: El[]) => {
  const h1 = els.find((e) => e.tagName === "H1");
  assert.ok(h1, "the landing has no h1");
  return h1.textContent;
};

test("every mark names the word its element shows", async () => {
  const els = elements(await html);
  const text = marked(els, FP_TEXT_ATTR);
  assert.ok(text.length >= 20, "the page marks almost nothing");
  for (const e of text) {
    assert.equal(e.textContent.trim(), word(DEFAULT_LOCALE, e.getAttribute(FP_TEXT_ATTR)!).trim(), `<${e.tagName.toLowerCase()}> shows another word than its mark`);
    assert.equal(e.children.filter((c) => c.tagName !== "#TEXT").length, 0, `${e.getAttribute(FP_TEXT_ATTR)}'s element has children the script would erase`);
  }
  const labels = marked(els, FP_LABEL_ATTR);
  assert.deepEqual(labels.map((e) => e.getAttribute(FP_LABEL_ATTR)).sort(), ["landing.hero.eyebrow", "nav.language"]);
  for (const e of labels) assert.equal(e.getAttribute("aria-label"), word(DEFAULT_LOCALE, e.getAttribute(FP_LABEL_ATTR)!));
  assert.equal(marked(els, FP_SPLIT_ATTR).length + marked(els, FP_PLACEHOLDER_ATTR).length, 0);
});

test("every translated word above the marquee is marked, and the table has exactly those keys", async () => {
  const region = elements(firstScreen(await keysHtml));
  assert.ok(region.some((e) => e.tagName === "H1"), "the first screen has no heading");
  const keys = new Set<string>();
  const unmarked: string[] = [];
  for (const e of region) {
    const k = markOf(e);
    if (k) keys.add(k);
    const name = e.getAttribute("aria-label");
    if (name && (isKey(name) || isKey(name.split(":")[0])) && !e.getAttribute(FP_LABEL_ATTR)) unmarked.push(`aria-label ${name}`);
    const own = e.getAttribute(FP_TEXT_ATTR);
    if (!own && isKey(e.text)) unmarked.push(e.text.trim());
    for (const c of e.children) if (c.tagName === "#TEXT" && isKey(c.text) && !own) unmarked.push(c.text.trim());
  }
  // The theme picker is not on a phone's bar (`hidden sm:block`), and its
  // name and label are components/ThemePicker.tsx's: left to hydration.
  const theme = ["aria-label themes.switchAria", "themes.label"];
  assert.deepEqual(unmarked.filter((u) => !theme.includes(u)), [], "words the first-paint script cannot reach");
  assert.match(LANDING, /<div className="hidden sm:block">\s*<ThemePicker \/>/, "the theme picker is on a phone's bar now; mark it");
  for (const e of elements(firstScreen(await html))) {
    const k = markOf(e);
    if (k) keys.add(k);
  }
  assert.deepEqual([...keys].sort(), [...LANDING_FIRST_PAINT_KEYS].sort());
});

test("nothing below the marquee is marked, so the table carries no word nobody sees first", async () => {
  const all = elements(await html);
  const above = new Set(elements(firstScreen(await html)).map(markOf).filter(Boolean));
  for (const e of all) {
    const k = markOf(e);
    if (k) assert.ok(above.has(k), `${k} is marked below the marquee`);
  }
});

test("every locale has every word", async () => {
  const t = await table;
  assert.deepEqual(Object.keys(t).sort(), LOCALES.filter((l) => l !== DEFAULT_LOCALE).sort());
  for (const [locale, row] of Object.entries(t)) {
    assert.equal(row.length, LANDING_FIRST_PAINT_KEYS.length);
    row.forEach((v, i) => assert.equal(typeof v, "string", `${locale} ${LANDING_FIRST_PAINT_KEYS[i]} would stay English`));
  }
});

test("the script turns the prerendered hero into each locale's words, exactly as its dictionary says them", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES as readonly Locale[]) {
    const els = await run(locale);
    for (const e of marked(els, FP_TEXT_ATTR)) assert.equal(e.textContent, word(locale, e.getAttribute(FP_TEXT_ATTR)!), locale);
    for (const e of marked(els, FP_LABEL_ATTR)) assert.equal(e.getAttribute("aria-label"), word(locale, e.getAttribute(FP_LABEL_ATTR)!), locale);
    assert.equal(
      heading(els),
      ["landing.hero.titleLine1", "landing.hero.titleStart", "landing.hero.titleHighlight"].map((k) => translate(locale, k)).join(""),
      `${locale}'s heading`,
    );
    const langs = marked(els, FP_LANG_ATTR);
    assert.equal(langs.length, 1);
    assert.equal(langs[0].getAttribute("lang"), locale === DEFAULT_LOCALE ? null : locale, `${locale}'s page language`);
  }
  // Spelled out once, so a broken lookup cannot pass by agreeing with itself.
  assert.match(heading(await run("si")), /^නැවත නැවත කියවීම/);
  assert.match(heading(await run("es")), /^Deja de releer/);
  const es = await run("es");
  assert.ok(es.some((e) => e.tagName === "A" && e.getAttribute("href") === "/try" && e.textContent === translate("es", "landing.hero.ctaSecondary")), "the hero's demo button is still English");
});

test("a reader with no known language keeps the page as it was", async () => {
  const before = elements(await html).map((e) => [e.textContent, e.getAttribute("aria-label"), e.getAttribute("lang")]);
  for (const lang of [null, "", "xx", "__proto__", "constructor", DEFAULT_LOCALE]) {
    const after = (await run(lang)).map((e) => [e.textContent, e.getAttribute("aria-label"), e.getAttribute("lang")]);
    assert.deepEqual(after, before, `data-lang=${lang}`);
  }
});

const shown = (els: El[]) => els.map((e) => [e.tagName, e.textContent, e.getAttribute("aria-label"), e.getAttribute("lang")]);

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

test("the script is ES5 and cannot end its own script element", async () => {
  const script = landingFirstPaintScript(await table);
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  assert.doesNotMatch(script, /<\/|<!--/);
});

test("a translation that is missing, not a string, or names a hole nobody fills stays English", () => {
  const at = (row: Array<string | null>, key: string) => row[(LANDING_FIRST_PAINT_KEYS as readonly string[]).indexOf(key)];
  const english = { nav: { language: "Language" }, landing: { hero: { titleLine1: "Stop re-reading.", eyebrow: "Notes", subtitle: "Paste" } } };
  const row = landingFirstPaintRow(
    { nav: { language: "Idioma" }, landing: { hero: { titleLine1: "Deja {count}", eyebrow: { one: "x" }, subtitle: "Pega", reassurance: "Gratis" } } },
    english,
    "es",
  );
  assert.equal(at(row, "landing.hero.titleLine1"), null, "a raw {count} would be printed");
  assert.equal(at(row, "landing.hero.eyebrow"), null);
  assert.equal(at(row, "landing.hero.titleStart"), null, "a missing key stays English");
  assert.equal(at(row, "landing.hero.reassurance"), null, "a key English lacks is not written");
  assert.equal(at(row, "landing.hero.subtitle"), "Pega");
  assert.equal(at(row, "nav.language"), `Idioma: ${LOCALE_NAMES.es}`);
});

test("app/page.tsx puts the script and its font rule after the landing, in a Suspense boundary of their own", async () => {
  const out = await html;
  const h1 = out.indexOf("<h1");
  const script = out.indexOf(`<script>${landingFirstPaintScript(await table)}</script>`);
  const style = out.indexOf(`<style>${authFirstPaintStyle()}</style>`);
  assert.ok(h1 >= 0 && script > h1 && style > h1, "the script is missing, changed, or ahead of the hero it rewrites");
  // The JSON-LD is still there, ahead of the landing.
  const ld = out.indexOf('<script type="application/ld+json">');
  assert.ok(ld >= 0 && ld < h1);
  assert.match(PAGE_SRC, /<LandingPage \/>\s*<Suspense fallback=\{null\}>\s*<style[^]*?<script dangerouslySetInnerHTML=\{\{ __html: script \}\} \/>\s*<\/Suspense>/);
  assert.doesNotMatch(PAGE_SRC, /^"use client"/m, "app/page.tsx must stay a server component: the table is server-only");
});

test("the landing settles the script's words once the provider is ready, and marks only through the helpers", () => {
  assert.match(LANDING, /if \(ready\) settleFirstPaint\(locale\);\s*\}, \[ready, locale\]\);/);
  assert.doesNotMatch(LANDING, /data-fp/, "the page writes a mark by hand, without suppressHydrationWarning");
  assert.match(LANDING, /<LanguageSelector firstPaint \/>/);
  assert.match(LANDING, /lang=\{ready \? locale : undefined\}\s*\{\.\.\.fpLang\(\)\}/);
  // The status line changes with the reel; only the first beat is in the HTML.
  assert.match(LANDING, /\.\.\.\(phase <= 0 \? fpText\("landing\.preview\.ready"\) : \{\}\)/);
  // The signed-in home is not the landing's to mark.
  assert.doesNotMatch(readFileSync(join(ROOT, "app/signed-in-home.tsx"), "utf8"), /fpText|fpLabel|fpLang/);
});

test("the landing's table leaves /auth's and /try's alone", () => {
  for (const k of LANDING_FIRST_PAINT_KEYS) {
    if (k === "nav.language") continue;
    assert.ok(!(AUTH_FIRST_PAINT_KEYS as readonly string[]).includes(k), `${k} is in /auth's table`);
    assert.ok(!(TRY_FIRST_PAINT_KEYS as readonly string[]).includes(k), `${k} is in /try's table`);
  }
  assert.equal(Object.values(authFirstPaintTable())[0].length, AUTH_FIRST_PAINT_KEYS.length);
  assert.equal(Object.values(tryFirstPaintTable())[0].length, TRY_FIRST_PAINT_KEYS.length);
});

/* ── The bar fits a small phone in every language ───────────────────────────
 *
 * The language picker, the login link and the demo button never wrap and never
 * shrink, and the words in two of them are the reader's. Beside an unshrinkable
 * "Stydra" that row was wider than the screen in five languages: the demo
 * button's right edge was 52px past a 320px phone in Spanish and 12px past a
 * 360px one, 37 in Sinhala, 30 in Japanese, 28 in French, 17 in German. Nothing
 * scrolled; the one filled button in the header was cut off.
 *
 * No test here can lay a row out, so this pins the shape that makes the word
 * give way and nothing else: the link may shrink to the mark, and the word sits
 * in a wrapping row one line tall that clips what wraps. It reads the rendered
 * markup, so a class that never reaches the HTML does not count. */
const classes = (e: El | undefined) => new Set((e?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean));
const kids = (e: El) => e.children.filter((c) => c.tagName !== "#TEXT");

async function navRow() {
  const els = elements(await html);
  const nav = els.find((e) => e.tagName === "NAV");
  assert.ok(nav, "the landing has no <nav>");
  const row = kids(nav)[0];
  assert.ok(row && classes(row).has("flex"), "the bar's row is not a flex row");
  const home = kids(row).find((e) => e.tagName === "A" && e.getAttribute("href") === "/");
  assert.ok(home, "the bar has no link home");
  return { els, row, home };
}

test("the bar's wordmark gives way before the demo button is pushed off a small phone", async () => {
  const { row, home } = await navRow();
  assert.ok(!classes(row).has("flex-wrap"), "the bar is one line: a second would grow the header and move the hero");

  // The link is what the row takes its missing pixels from.
  const link = classes(home);
  assert.ok(!link.has("shrink-0"), "the link home cannot shrink, so the row overflows instead and the demo button is clipped");
  assert.ok(link.has("shrink"), "the link home does not say it shrinks");
  assert.ok(link.has("min-w-[30px]"), "the link home shrinks to its content's longest word, not to the 30px mark");
  for (const c of link) assert.ok(!/^overflow-/.test(c), `${c} on the link clips its own ::after, the 54px hit area`);
  assert.ok(link.has("tap") && link.has("tap-tall") && link.has("relative"), "the link home lost its hit area");

  // And the word is what the link drops, whole.
  const inner = kids(home);
  assert.equal(inner.length, 1, "the mark and the word are no longer inside one clipping row");
  const box = classes(inner[0]);
  for (const c of ["flex", "flex-wrap", "content-start", "overflow-hidden", "h-[30px]", "min-w-0"])
    assert.ok(box.has(c), `the row holding the mark and the word is missing ${c}`);
  const [mark, word, ...rest] = kids(inner[0]);
  assert.equal(rest.length, 0);
  assert.ok(mark && classes(mark).has("shrink-0"), "the mark must never shrink: it is what stays");
  assert.equal(word?.textContent, "Stydra", "the word is the second item, the one that wraps away");
  for (const c of classes(word)) assert.ok(!/hidden$|^sr-only$/.test(c), `${c}: the word is hidden by a width, which cannot know the language`);

  // The wrap is decided on the word's width, and the word is 52.7px in the
  // fallback font and 57.3 in the display font. Without a reserved width the
  // word fit French at 360px (and Portuguese at 320, Spanish at 384) by under
  // a pixel, painted, and vanished when the font arrived. The reserve has to
  // cover the real font's 57.3 and stay under the 59.3 Spanish has at 390.
  const reserve = [...classes(word)].map((c) => /^min-w-\[(\d+(?:\.\d+)?)px\]$/.exec(c)).find(Boolean);
  assert.ok(reserve, "the word wraps on its own width, which changes when the display font arrives: it shows, then vanishes");
  assert.ok(+reserve[1] >= 58, `a ${reserve[1]}px reserve is narrower than the word in its real font (57.3px)`);
  assert.ok(+reserve[1] <= 59, `a ${reserve[1]}px reserve hides the word in Spanish at 390px, which has 59.3`);
  for (const c of classes(word))
    assert.ok(c === reserve[0] || !/min-w-|^w-|max-w-|^shrink|^grow|^basis-|^flex-/.test(c), `${c} sizes the word's box by something other than the one reserve`);

  // Still named, with the word clipped: it is in the markup either way.
  assert.equal(home.textContent.trim(), "Stydra");
});

test("the bar's phone controls still neither wrap nor shrink, so the word is the only thing that moves", async () => {
  const { els, row } = await navRow();
  const controls = kids(row).find((e) => classes(e).has("ml-auto"));
  assert.ok(controls, "the bar has no right-hand group");
  for (const key of ["landing.nav.login", "landing.nav.tryShort"]) {
    // By its mark, in document order: the bar is the only place either word is.
    const found = els.filter((e) => e.tagName === "A" && e.getAttribute(FP_TEXT_ATTR) === key);
    assert.equal(found.length, 1, `${key} should be one link, in the bar`);
    const el = found[0];
    assert.ok(classes(el).has("whitespace-nowrap"), `${key} may wrap to two lines inside a 56px bar`);
    assert.ok(!classes(el).has("hidden"), `${key} is hidden on a phone`);
  }
  // A group that could shrink would take the squeeze the word is there to take.
  for (const c of classes(controls)) assert.ok(!/^(min-w-0|overflow-)/.test(c), `${c} lets the controls be squeezed or clipped`);
});
