/**
 * /auth's prerendered form is in the reader's language at first paint.
 *
 * The HTML is rendered once, in English. On Slow 4G a Sinhala reader read
 * "Email" from first paint, about 2 s, until hydration and their dictionary,
 * about 11 s. lib/i18n/first-paint-script.ts writes their words into the
 * marked elements right after the form is parsed. This pins the pieces that
 * a type check cannot see:
 *
 *  - Every translated word the prerendered page shows is marked: the form,
 *    the language button's name, the in-app browser line under the form
 *    (the page's largest text), and the page's `lang`. And the
 *    table has exactly the marked keys. One render has no provider, so `t()`
 *    answers with its key, and an unmarked word shows up as a key left in the
 *    markup. The other is the English HTML production serves.
 *  - A mark names the key its element shows, so the script writes the word
 *    that was there, in the reader's language.
 *  - The script, run against the page's own markup for every locale, leaves
 *    exactly what that locale's dictionary says. It leaves English alone.
 *  - It is ES5, and nothing in it can close the script element early.
 *  - The layout puts it after the page, and outside the HTML's shell.
 *  - A Sinhala or Hindi reader's web font waits for `load`.
 *  - Every mark carries suppressHydrationWarning. Hydration runs in English
 *    and finds the reader's words; without the flag React reports a mismatch.
 *    (The browser measurement checks for hydration warnings; see the commit.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { parse } from "acorn";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import {
  AUTH_EARLY_ATTR,
  AUTH_EARLY_LOGIN,
  AUTH_FIRST_PAINT_KEYS,
  AUTH_LOGIN_ADDED,
  AUTH_LOGIN_HELD,
  AUTH_LOGIN_REMAP,
  FP_FONT_ATTR,
  authFirstPaintRow,
  authFirstPaintScript,
  authFirstPaintStyle,
  authFirstPaintTable,
  authFirstPaintWord,
  authLoginFirstPaintStyle,
  authLoginFirstPaintTable,
  inviteFirstPaintScript,
  landingFirstPaintScript,
  shareFirstPaintScript,
  shareFirstPaintStyle,
  tryFirstPaintScript,
} from "../lib/i18n/first-paint-script";
import { addressCarriesSignIn } from "../lib/auth-hint";
import { INTENT_PARAM, authIntent } from "../lib/auth-intent";
import { PREPAINT_CSS, prepaintScript } from "../lib/auth-prepaint";
import { SINHALA_FALLBACK_FAMILY, SINHALA_SYSTEM_FAMILY } from "../lib/i18n/sinhala-fonts";
import { FP_GLOBAL, FP_LABEL_ATTR, FP_LANG_ATTR, FP_PLACEHOLDER_ATTR, FP_SPLIT_ATTR, FP_SPLIT_PATTERN, FP_TEXT_ATTR, fpLabel, fpLang, fpPart, fpPlaceholder, fpText } from "../lib/i18n/first-paint";
import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, loadDictionary, translate, type Locale } from "../lib/i18n";
import { withoutCssComments } from "./strip-comments";

/**
 * The page's HTML. `english` wraps it in the real provider, which renders in
 * English on the server: that is the production HTML. Without it the default
 * context's `t()` answers with the key, which is how an unmarked word shows.
 */
async function prerenderAuth(english: boolean): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Google on, so its two words are in the render. Read when the page module
  // is evaluated, so it is set before the import.
  process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED = "true";
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const AuthPage = (await import("../app/auth/page")).default as ComponentType;
  const { LanguageProvider } = await import("../app/language-provider");
  const page = createElement(AuthPage);
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/auth", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(createElement(AppRouterContext.Provider, { value: router as never }, english ? createElement(LanguageProvider, null, page) : page)),
    ),
  );
}

const keysHtml = prerenderAuth(false);
const html = keysHtml.then(() => prerenderAuth(true));
const table = html.then(() => authFirstPaintTable());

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
      // Text before a first child element becomes a text child of its own.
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
    getElementById(id: string) {
      return els.find((e) => e.getAttribute("id") === id) ?? null;
    },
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
  vm.runInNewContext(authFirstPaintScript(await table), { document: fakeDocument(els, lang), window: Object.assign(window, { addEventListener() {} }) });
  return els;
}

const marked = (els: El[], attr: string) => els.filter((e) => e.getAttribute(attr) !== null);

/** What the page shows for `key` in `locale`: the dictionary's string, filled in as the page fills it. */
const word = (locale: Locale, key: string) => authFirstPaintWord(key, translate(locale, key), locale);

test("every mark names the word its element shows", async () => {
  const els = elements(await html);
  const text = marked(els, FP_TEXT_ATTR);
  assert.ok(text.length >= 10);
  for (const e of text) assert.equal(e.textContent.trim(), word(DEFAULT_LOCALE, e.getAttribute(FP_TEXT_ATTR)!), `<${e.tagName.toLowerCase()}> shows another word than its mark`);
  for (const e of marked(els, FP_PLACEHOLDER_ATTR)) assert.equal(e.getAttribute("placeholder"), word(DEFAULT_LOCALE, e.getAttribute(FP_PLACEHOLDER_ATTR)!));
  const labels = marked(els, FP_LABEL_ATTR);
  // The language button, the in-app browser line and its dismiss button.
  assert.equal(labels.length, 3);
  for (const e of labels) assert.equal(e.getAttribute("aria-label"), word(DEFAULT_LOCALE, e.getAttribute(FP_LABEL_ATTR)!), `<${e.tagName.toLowerCase()}>'s name is another word than its mark`);
  // The in-app browser line's sentence, with the host filled in, and its button.
  for (const k of ["growth.webview.short", "growth.webview.copyLink"]) assert.equal(text.filter((e) => e.getAttribute(FP_TEXT_ATTR) === k).length, 1, `${k} is not marked once`);
  const [split] = marked(els, FP_SPLIT_ATTR);
  assert.ok(split, "the terms sentence is not marked");
  assert.ok(split.children.every((c) => c.tagName === "SPAN" || c.tagName === "A"), "the terms sentence is not only spans and links");
  assert.equal(split.children.filter((c) => c.tagName === "A").length, 2);
});

test("every translated word in the prerendered page is marked, and the table has exactly those keys", async () => {
  // The whole page: the language button above the form, the form, and the
  // in-app browser line under it, which is the largest text on the screen.
  const region = elements(await keysHtml);
  const keys = new Set<string>();
  const unmarked: string[] = [];
  const isKey = (s: string) => /^(auth|common|growth|nav)\.[\w.]+$/.test(s.trim());
  // A name that starts with a key: the language button's is "nav.language: English".
  const namesKey = (s: string) => /^(auth|common|growth|nav)\.[\w.]+/.test(s.trim());
  const splitKey = new Map<El, string>();
  for (const e of region) {
    const k = e.getAttribute(FP_SPLIT_ATTR);
    if (k) {
      keys.add(k);
      for (const c of e.children) if (c.tagName === "SPAN") splitKey.set(c, k);
    }
  }
  for (const e of region) {
    const k = e.getAttribute(FP_TEXT_ATTR);
    if (k) keys.add(k);
    const ph = e.getAttribute(FP_PLACEHOLDER_ATTR);
    if (ph) keys.add(ph);
    const placeholder = e.getAttribute("placeholder");
    if (placeholder && isKey(placeholder) && !ph) unmarked.push(`placeholder ${placeholder}`);
    const la = e.getAttribute(FP_LABEL_ATTR);
    if (la) keys.add(la);
    const name = e.getAttribute("aria-label");
    if (name && namesKey(name) && !la) unmarked.push(`aria-label ${name}`);
    if (!k && !splitKey.has(e) && isKey(e.text)) unmarked.push(e.text.trim());
    for (const c of e.children) if (c.tagName === "#TEXT" && isKey(c.text) && !k) unmarked.push(c.text.trim());
  }
  assert.deepEqual(unmarked, [], "words the first-paint script cannot reach");
  // With keys for words the terms sentence has no {terms}, so no links: its
  // links' marks come from the English render.
  for (const e of elements(await html)) {
    const k = e.getAttribute(FP_TEXT_ATTR) ?? e.getAttribute(FP_PLACEHOLDER_ATTR) ?? e.getAttribute(FP_SPLIT_ATTR) ?? e.getAttribute(FP_LABEL_ATTR);
    if (k) keys.add(k);
  }
  assert.deepEqual([...keys].sort(), [...AUTH_FIRST_PAINT_KEYS].sort());
});

test("every locale has every word, with the terms sentence's links in English order", async () => {
  const t = await table;
  assert.deepEqual(Object.keys(t).sort(), LOCALES.filter((l) => l !== DEFAULT_LOCALE).sort());
  for (const [locale, row] of Object.entries(t)) {
    assert.equal(row.length, AUTH_FIRST_PAINT_KEYS.length);
    row.forEach((v, i) => assert.equal(typeof v, "string", `${locale} ${AUTH_FIRST_PAINT_KEYS[i]} would stay English`));
  }
});

test("the script leaves each locale's words, exactly as its dictionary says them", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const els = await run(locale);
    const expect = (key: string) => word(locale as Locale, key);
    for (const e of marked(els, FP_TEXT_ATTR)) assert.equal(e.textContent.trim(), expect(e.getAttribute(FP_TEXT_ATTR)!), `${locale}`);
    for (const e of marked(els, FP_PLACEHOLDER_ATTR)) assert.equal(e.getAttribute("placeholder"), expect(e.getAttribute(FP_PLACEHOLDER_ATTR)!), `${locale}`);
    for (const e of marked(els, FP_LABEL_ATTR)) assert.equal(e.getAttribute("aria-label"), expect(e.getAttribute(FP_LABEL_ATTR)!), `${locale}`);
    // The page's language, for a screen reader's voice and the fallback font.
    const langs = marked(els, FP_LANG_ATTR);
    assert.equal(langs.length, 1);
    assert.equal(langs[0].getAttribute("lang"), locale === DEFAULT_LOCALE ? null : locale, `${locale}'s page language`);
    const [split] = marked(els, FP_SPLIT_ATTR);
    const sentence = split.children.map((c) => (c.tagName === "A" ? `[${c.textContent}]` : c.textContent)).join("");
    const want = translate(locale as Locale, "auth.agree")
      .replace("{terms}", `[${translate(locale as Locale, "auth.termsOfService")}]`)
      .replace("{privacy}", `[${translate(locale as Locale, "auth.privacyPolicy")}]`);
    assert.equal(sentence, want, `${locale}'s terms sentence`);
  }
});

test("a reader with no known language keeps the page as it was", async () => {
  const before = elements(await html).map((e) => [e.textContent, e.getAttribute("placeholder")]);
  for (const lang of [null, "", "xx", "__proto__", "constructor", DEFAULT_LOCALE]) {
    const after = (await run(lang)).map((e) => [e.textContent, e.getAttribute("placeholder")]);
    assert.deepEqual(after, before, `data-lang=${lang}`);
  }
});

test("the script is ES5 and cannot end its own script element", async () => {
  const script = authFirstPaintScript(await table);
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  assert.doesNotMatch(script, /<\/|<!--/);
});

test("a translation holding markup or a line separator stays inside the script, as text", () => {
  const nasty = "</script><script>alert(1)</script><!-- \u2028\u2029";
  const script = authFirstPaintScript({ si: AUTH_FIRST_PAINT_KEYS.map(() => nasty) });
  assert.doesNotMatch(script, /<\/|<!--|\u2028|\u2029/);
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  // The reader gets the characters, not markup.
  const label = new El("label", { [FP_TEXT_ATTR]: "auth.email" });
  vm.runInNewContext(script, { document: fakeDocument([label], "si"), window: {} });
  assert.equal(label.textContent, nasty);
});

/** What a reader sees and hears of each element: its text, placeholder, label and language. */
const shown = (els: El[]) => els.map((e) => [e.tagName, e.textContent, e.getAttribute("placeholder"), e.getAttribute("aria-label"), e.getAttribute("lang")]);

test("a reader whose dictionary never arrives gets the whole page back in English", async () => {
  // A stale deploy's chunk 404s, the provider falls back to English, and
  // React changes nothing, because hydration took the page to be English
  // already. On main the script's Sinhala stayed under an English page.
  const english = shown(elements(await html));
  for (const lang of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const window: Record<string, unknown> = {};
    const els = await run(lang, window);
    assert.notDeepEqual(shown(els), english, `${lang}: the script wrote nothing, so this test proves nothing`);
    (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
    assert.deepEqual(shown(els), english, `${lang}: words stayed after the page settled in English`);
  }
});

test("a reader whose dictionary arrives keeps their words", async () => {
  await loadDictionary("si");
  const window: Record<string, unknown> = {};
  const els = await run("si", window);
  const written = shown(els);
  (window[FP_GLOBAL] as Settle).settle("si");
  assert.deepEqual(shown(els), written);
  // And the record is gone: a later settle in another language is React's
  // business, not the script's.
  (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
  assert.deepEqual(shown(els), written);
});

test("settling leaves alone what React has written since", async () => {
  const window: Record<string, unknown> = {};
  const els = await run("si", window);
  const [email] = marked(els, FP_PLACEHOLDER_ATTR);
  const [label] = marked(els, FP_TEXT_ATTR);
  email.setAttribute("placeholder", "written by React");
  label.textContent = "written by React";
  (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
  assert.equal(email.getAttribute("placeholder"), "written by React");
  assert.equal(label.textContent, "written by React");
});

test("settling puts English text back into React's own text node", () => {
  // After hydration the element's text node is React's. Replacing it would
  // leave React updating a node that is no longer on screen: a reader who
  // then picked Korean would keep reading English.
  const node = { nodeType: 3, nodeValue: "Email" };
  const label = {
    tagName: "LABEL",
    firstChild: node as unknown,
    lastChild: node as unknown,
    getAttribute: (n: string) => (n === FP_TEXT_ATTR ? "auth.email" : null),
    get textContent() {
      return node.nodeValue;
    },
    set textContent(v: string) {
      node.nodeValue = v;
    },
  };
  const window: Record<string, unknown> = {};
  const doc = { documentElement: new El("html", { "data-lang": "si" }), querySelectorAll: (s: string) => (s === `[${FP_TEXT_ATTR}]` ? [label] : []) };
  vm.runInNewContext(authFirstPaintScript({ si: AUTH_FIRST_PAINT_KEYS.map(() => "ඊමේල්") }), { document: doc, window });
  assert.equal(node.nodeValue, "ඊමේල්");
  // What the replaced node would look like: textContent must not be used.
  Object.defineProperty(label, "textContent", {
    get: () => node.nodeValue,
    set: () => assert.fail("settle replaced the text node"),
  });
  (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
  assert.equal(label.firstChild, node);
  assert.equal(node.nodeValue, "Email");
});

test("a translation whose links come in another order than English's stays English", () => {
  const english = { auth: { agree: "By signing up you accept our {terms} and {privacy}.", email: "Email" } };
  const at = (row: Array<string | null>, key: string) => row[(AUTH_FIRST_PAINT_KEYS as readonly string[]).indexOf(key)];
  const flipped = authFirstPaintRow({ auth: { agree: "Mit {privacy} und {terms}.", email: { one: "E-Mail" } } }, english, "de");
  // The links are fixed in English's order: the reader would read "Terms"
  // where their sentence says privacy.
  assert.equal(at(flipped, "auth.agree"), null);
  // Not a plain string, or missing: leave the English.
  assert.equal(at(flipped, "auth.email"), null);
  assert.equal(at(flipped, "auth.password"), null);
  const same = authFirstPaintRow({ auth: { agree: "Con {terms} y {privacy}." } }, english, "es");
  assert.equal(at(same, "auth.agree"), "Con {terms} y {privacy}.");
});

test("a string the page fills in is filled in the table, or stays English", () => {
  const at = (row: Array<string | null>, key: string) => row[(AUTH_FIRST_PAINT_KEYS as readonly string[]).indexOf(key)];
  const row = authFirstPaintRow(
    { nav: { language: "Idioma" }, growth: { webview: { short: "Abre {host} en tu navegador." } } },
    { growth: { webview: { short: "Open {host} in your browser." } } },
    "es",
  );
  // The language button's name says which language the page is in, in the
  // same words React renders once the dictionary is there.
  assert.equal(at(row, "nav.language"), `Idioma: ${LOCALE_NAMES.es}`);
  assert.match(at(row, "growth.webview.short") ?? "", /^Abre [\w.-]+ en tu navegador\.$/);
  // A placeholder the page does not fill would be read out as "{name}".
  const unfilled = authFirstPaintRow({ growth: { webview: { short: "Abre {name} ya." } } }, {}, "es");
  assert.equal(at(unfilled, "growth.webview.short"), null);
});

test("the layout puts the script after the page", async () => {
  const { default: AuthLayout } = await import("../app/auth/layout");
  const element = AuthLayout({ children: createElement("form", { id: "page" }) as ReactNode });
  assert.ok(!(element instanceof Promise), "the layout is async");
  const out = renderToString(element as never);
  const form = out.indexOf('<form id="page">');
  const script = out.indexOf(`<script>${authFirstPaintScript(await table)}</script>`);
  assert.ok(form >= 0 && script > form, "the script is missing, changed, or ahead of the form it rewrites");
});

test("a Sinhala or Hindi reader's web font waits for the page's load event", async () => {
  // Written at first paint, the words sent the browser for a 127 KB font at a
  // higher priority than the JavaScript: a Sinhala reader's form hydrated
  // 1.25 s later on Slow 4G. The attribute holds a system face until `load`.
  for (const lang of ["si", "hi", "ko", "en", null]) {
    const doc = fakeDocument(elements(await html), lang);
    const listeners: Record<string, Array<() => void>> = {};
    const window = { addEventListener: (type: string, fn: () => void) => (listeners[type] ??= []).push(fn) };
    vm.runInNewContext(authFirstPaintScript(await table), { document: doc, window });
    const waits = lang === "si" || lang === "hi";
    assert.equal(doc.documentElement.getAttribute(FP_FONT_ATTR) !== null, waits, `${lang}: the font wait is ${waits ? "missing" : "set"}`);
    for (const fn of listeners.load ?? []) fn();
    assert.equal(doc.documentElement.getAttribute(FP_FONT_ATTR), null, `${lang}: the font still waits after load`);
  }
  const css = authFirstPaintStyle();
  for (const lang of ["si", "hi"]) {
    const rule = new RegExp(`html\\[${FP_FONT_ATTR}\\]\\[data-lang="${lang}"\\] body,html\\[${FP_FONT_ATTR}\\]\\[data-lang="${lang}"\\] \\.font-display\\{font-family:([^}]*)\\}`).exec(css);
    assert.ok(rule, `${lang}: no rule outranks globals.css's body and .font-display rules`);
    // The stack must not name the web font, or the rule would fetch it anyway.
    assert.doesNotMatch(rule[1], /--font-(sinhala|devanagari)/);
  }
  assert.match(css, /"Sinhala Sangam MN"/);
});

test("a Sinhala reader's waiting words take the room the web font will", () => {
  // Until `load` the words are in the system face. globals.css has a copy of
  // it resized to Noto's width, and that copy is what the page falls back to
  // once the wait is over and Noto is still coming. With the plain face named
  // first here, the words were ~40% narrower while they waited: `/` at 360 px
  // re-wrapped its heading from 125 px to 208 px at `load` and the hero's
  // buttons dropped 83 px (CLS 0.13).
  const stacks = (css: string) => [...css.matchAll(/html\[data-fp-font\]\[data-lang="si"\][^{]*\{font-family:([^}]*)\}/g)].map((m) => m[1]);
  const all = [...stacks(authFirstPaintStyle()), ...stacks(shareFirstPaintStyle())];
  assert.equal(all.length, 3, "the Sinhala waiting rules are not the three this test knows");
  for (const stack of all) {
    const resized = stack.indexOf(`"${SINHALA_FALLBACK_FAMILY}"`);
    const plain = stack.indexOf(`"${SINHALA_SYSTEM_FAMILY}"`);
    assert.ok(resized >= 0, `the resized face is not in the waiting stack: ${stack}`);
    assert.ok(plain > resized, `the plain system face is ahead of its resized copy: ${stack}`);
    // Latin stays Geist's: the resized copy covers Sinhala's block only.
    const geist = stack.indexOf("var(--font-geist-sans)");
    assert.ok(geist >= 0 && geist < resized, `Geist is not ahead of the Sinhala faces: ${stack}`);
    assert.doesNotMatch(stack, /--font-sinhala/);
  }
  // The face it names is the one globals.css defines, and next/font's fallback.
  const globals = withoutCssComments(readFileSync(join(__dirname, "..", "app/globals.css"), "utf8"));
  assert.ok(globals.includes(`@font-face { font-family: "${SINHALA_FALLBACK_FAMILY}"; src: local(`), "globals.css defines no such local face");
  // Hindi's stack is as it was.
  assert.ok(authFirstPaintStyle().includes(`[data-lang="hi"] .font-display{font-family:var(--font-geist-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif}`), "the Hindi waiting stack changed");
});

test("the script adds nothing to the HTML's shell, so the form is not held back behind it", async () => {
  // React streams a finished Suspense boundary in place only while the bytes
  // sent so far plus the boundary fit its 12,800-byte chunk. Past that it
  // sends the fallback ("Loading") in place and the boundary later, hidden,
  // at the end of the HTML. /auth sits near the line: about 7 KB of root
  // layout, then the page's boundary of about 7 KB. With the script's ~5.6 KB
  // in the shell, the page went over, and on Slow 4G the form painted about
  // 0.3 s later, after the script had run and found nothing to rewrite.
  //
  // Stand-ins of the same shape, rather than the page itself: a development
  // build of React puts a stack trace in the page's bailout marker, which
  // would decide this on its own.
  const { default: AuthLayout } = await import("../app/auth/layout");
  const { prerenderToNodeStream } = await import("react-dom/static");
  const script = authFirstPaintScript(await table);
  assert.ok(script.length > 2000, "the script is too small for this test to see it");
  const page = createElement(
    Suspense,
    { fallback: createElement("p", null, "Loading") },
    createElement("form", { id: "page" }, "y".repeat(5000)),
  );
  const tree = createElement(
    "div",
    null,
    createElement("div", { id: "root-layout" }, "x".repeat(7000)),
    AuthLayout({ children: page }) as ReactNode,
  );
  const { prelude } = await prerenderToNodeStream(tree);
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  const form = out.indexOf('<form id="page">');
  assert.ok(form > 0 && out.indexOf(`<script>${script}</script>`) > form, "the script is ahead of the form it rewrites");
  assert.ok(!out.slice(0, form).includes("<!--$?-->"), "the form went into a hidden segment behind its fallback");
});


test("every mark tells React to keep the words it finds", () => {
  assert.equal(fpText("auth.email").suppressHydrationWarning, true);
  assert.equal(fpPlaceholder("auth.email").suppressHydrationWarning, true);
  assert.equal(fpPart().suppressHydrationWarning, true);
  assert.equal(fpLabel("nav.language").suppressHydrationWarning, true);
  assert.equal(fpLang().suppressHydrationWarning, true);
  // The language button and the in-app browser line mark through them too.
  for (const file of ["components/LanguageSelector.tsx", "components/BrowserHint.tsx"]) {
    const other = readFileSync(join(__dirname, "..", file), "utf8");
    assert.doesNotMatch(other, /data-fp/, `${file} writes a mark by hand`);
    assert.match(other, /fpLabel\(/, `${file} marks no name`);
  }
  // The page marks through the helpers only, which carry the flag.
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  assert.doesNotMatch(src, /data-fp/);
  const spans = src.match(/<span key=\{i\}[^>]*>/g) ?? [];
  assert.ok(spans.length === 1 && spans[0].includes("{...fpPart()}"), "the terms sentence's text parts do not keep their words");
});

test("the page settles the script's words once the provider is ready", () => {
  // The browser run with the Sinhala chunk failed is what shows the page
  // English again; this keeps the call from being dropped quietly.
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  assert.match(src, /if \(ready\) settleFirstPaint\(locale\);\s*\}, \[ready, locale\]\);/);
});

test("the page cuts the terms sentence where the script does", () => {
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  assert.ok(src.includes(`.split(${FP_SPLIT_PATTERN})`), "the page and the script split auth.agree differently");
});

// ── A login visit: the static sign-up form, made the login form ────────────
//
// A bare /auth and every /auth?redirect=… read "Loading…" until the page's
// JavaScript had run: the static form is the sign-up form, and
// lib/auth-prepaint.ts shows it only to a visit that asked for sign-up. The
// first-paint script now writes the login form's three words over the sign-up
// form's and only then says the form may be shown.

type Address = { search?: string; hash?: string };
type Shown = { value: string; words: string[]; page: ReturnType<typeof shown>; autocomplete: string | null };

const LOGIN_FROM = AUTH_LOGIN_REMAP.map(([from]) => from) as readonly string[];
const loginKey = (key: string) => AUTH_LOGIN_REMAP.find(([from]) => from === key)?.[1] ?? key;
/** Every key a login visit's row holds, in its order: the three swapped, then the two React adds. */
const LOGIN_ROW = [...AUTH_LOGIN_REMAP.map(([, to]) => to), ...AUTH_LOGIN_ADDED] as readonly string[];

/**
 * The script, run on the page's own markup at an address. `shownAs` is what
 * the page read at each moment the script said the form may be shown: the
 * three words, the whole page, and what the password box asked for.
 */
async function visit(lang: string | null, where: Address | "unreadable" = {}, login?: Record<string, Array<string | null>>, drop?: string) {
  const els = elements(await html).filter((e) => e.getAttribute(FP_TEXT_ATTR) !== drop || drop === undefined);
  const doc = fakeDocument(els, lang);
  const root = doc.documentElement;
  const three = () => LOGIN_FROM.map((from) => els.find((e) => e.getAttribute(FP_TEXT_ATTR) === from)?.textContent.trim() ?? "(none)");
  const shownAs: Shown[] = [];
  const set = root.setAttribute.bind(root);
  root.setAttribute = (name: string, value: string) => {
    if (name === AUTH_EARLY_ATTR) shownAs.push({ value, words: three(), page: shown(els), autocomplete: doc.getElementById("password")?.getAttribute("autocomplete") ?? null });
    set(name, value);
  };
  const location =
    where === "unreadable"
      ? {
          get search(): string {
            throw new Error("SecurityError");
          },
          hash: "",
        }
      : { search: where.search ?? "", hash: where.hash ?? "" };
  const window: Record<string, unknown> = { addEventListener() {} };
  vm.runInNewContext(authFirstPaintScript(await table, login), { document: doc, window, location, URLSearchParams });
  return { els, root, shownAs, three, window };
}

test("the login form's three words are in all ten locales, English included", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  const login = authLoginFirstPaintTable();
  assert.deepEqual(Object.keys(login).sort(), [...LOCALES].sort());
  for (const locale of LOCALES) {
    assert.deepEqual(login[locale], LOGIN_ROW.map((key) => translate(locale, key)), `${locale}'s login words`);
    login[locale].forEach((w, i) => assert.ok(typeof w === "string" && w !== LOGIN_ROW[i], `${locale} has no ${LOGIN_ROW[i]}`));
  }
  // Each word it replaces is in the static form once, and the page renders
  // the login key in that same place for a login visit.
  const els = elements(await html);
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  for (const [from, to] of AUTH_LOGIN_REMAP) {
    assert.equal(els.filter((e) => e.getAttribute(FP_TEXT_ATTR) === from).length, 1, `${from} is not marked once in the static form`);
    assert.ok(src.includes(`"${from}"`) && src.includes(`"${to}"`), `the page no longer renders ${from} or ${to}`);
  }
  assert.match(src, /fpText\(intent === "signup" \? "auth\.createAccount" : "auth\.welcomeBack"\)/);
  assert.match(src, /fpText\(intent !== "signup" \? "auth\.subtitle" : /);
  assert.match(src, /return action === "signup" \? "auth\.signup" : "auth\.login";/);
});

test("a login visit's form is the login form, in the reader's language, before it is shown", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const search of ["", "?redirect=/dashboard", `?${INTENT_PARAM}=login`, `?${INTENT_PARAM}=Signup`, "?redirect=%2Fpack%2F1&lang=si"]) {
    for (const lang of [...LOCALES, null, "xx"]) {
      const locale = (LOCALES as readonly string[]).includes(lang ?? "") ? (lang as Locale) : DEFAULT_LOCALE;
      const { els, shownAs } = await visit(lang, { search });
      const at = `${lang} at /auth${search}`;
      assert.equal(shownAs.length, 1, `${at}: the form was ${shownAs.length ? "shown twice" : "left behind Loading"}`);
      const [first] = shownAs;
      assert.equal(first.value, AUTH_EARLY_LOGIN);
      // At the moment it was shown: the three words, and everything else.
      assert.deepEqual(first.words, AUTH_LOGIN_REMAP.map(([, to]) => word(locale, to)), `${at}: shown with other words than the login form's`);
      assert.deepEqual(first.page, shown(els), `${at}: words were still being written after the form was shown`);
      assert.equal(first.autocomplete, "current-password", `${at}: the password box still asks a manager for a new password`);
      for (const e of marked(els, FP_TEXT_ATTR)) assert.equal(e.textContent.trim(), word(locale, loginKey(e.getAttribute(FP_TEXT_ATTR)!)), at);
      for (const e of marked(els, FP_PLACEHOLDER_ATTR)) assert.equal(e.getAttribute("placeholder"), word(locale, e.getAttribute(FP_PLACEHOLDER_ATTR)!), at);
      // No sign-up word, in English or in the reader's language, anywhere.
      const signup = new Set(LOGIN_FROM.flatMap((from) => [word(DEFAULT_LOCALE, from), word(locale, from)]));
      for (const e of els) assert.ok(!signup.has(e.text.trim()), `${at}: "${e.text.trim()}" is still on the page`);
      // An English page is not given a language it did not have.
      assert.equal(marked(els, FP_LANG_ATTR)[0].getAttribute("lang"), locale === DEFAULT_LOCALE ? null : locale, at);
    }
  }
});

test("only a login visit that carries no sign-in is shown the login form, by the page's own two tests", async () => {
  const searches = ["", "?redirect=/dashboard", `?${INTENT_PARAM}=signup`, `?${INTENT_PARAM}=login`, `?${INTENT_PARAM}=signup&redirect=/claim`, "?code=1", "?code=", `?${INTENT_PARAM}=login&code=abc`, "?redirect=/dashboard&code=abc"];
  const hashes = ["", "#access_token=x", "#access_token=x&type=recovery", "#access_token=", "#error_description=x", "#error=access_denied&error_description=", "#type=recovery", "access_token=x"];
  const untouched = { en: shown((await run("en"))), si: shown((await run("si"))) };
  let shownCount = 0;
  for (const search of searches) {
    for (const hash of hashes) {
      for (const lang of ["en", "si"] as const) {
        const { els, root, shownAs, window } = await visit(lang, { search, hash });
        const login = authIntent(new URLSearchParams(search).get(INTENT_PARAM)) === "login" && !addressCarriesSignIn({ search, hash });
        assert.equal(root.getAttribute(AUTH_EARLY_ATTR), login ? AUTH_EARLY_LOGIN : null, `${lang} at /auth${search}${hash}`);
        assert.equal(shownAs.length, login ? 1 : 0);
        // A visit that is not shown the login form keeps the page it had on
        // main: the sign-up form's words, in its language.
        if (!login) assert.deepEqual(shown(els), untouched[lang], `${lang} at /auth${search}${hash}: the page changed for a visit that is not a login`);
        else shownCount++;
        // And only a visit shown the login form leaves the page its words.
        const api = window[FP_GLOBAL] as Record<string, unknown> | undefined;
        assert.equal(api !== undefined && AUTH_LOGIN_HELD in api, login && api !== undefined, `${lang} at /auth${search}${hash}`);
      }
    }
  }
  assert.ok(shownCount >= 12, "too few login visits for this test to mean anything");
  // An address that cannot be read is a visit that waits for React, with its
  // words still written.
  const { els, root } = await visit("si", "unreadable");
  assert.equal(root.getAttribute(AUTH_EARLY_ATTR), null);
  assert.deepEqual(shown(els), untouched.si);
});

test("the login form and the sign-up form are never both claimed, and share one attribute", () => {
  // lib/auth-prepaint.ts writes "signup" on the attribute this script writes
  // "login" on, and its stylesheet reads the same one.
  assert.ok(prepaintScript().includes(`r.setAttribute("${AUTH_EARLY_ATTR}","signup")`), "the pre-paint script writes another attribute");
  assert.ok(PREPAINT_CSS.includes(`[${AUTH_EARLY_ATTR}="signup"]`), "the pre-paint stylesheet reads another attribute");
  assert.notEqual(AUTH_EARLY_LOGIN, "signup");
  // The two address tests differ in one comparison and nothing else.
  const mine = /lo=(q\.get\([^;]*);\}catch/.exec(authFirstPaintScript({}))?.[1];
  const theirs = /if\((q\.get\(.*?)\)r\.setAttribute/.exec(prepaintScript())?.[1];
  assert.ok(mine && theirs, "one of the two address tests is no longer where this test reads it");
  assert.equal(mine.replace('!=="signup"', '==="signup"').replace(/u\./g, "g."), theirs);
});

test("a login word that is missing is the English one, and with no English one the form waits for React", async () => {
  const login = authLoginFirstPaintTable();
  // Sinhala without a heading of its own: the English login heading, never
  // the sign-up one.
  const partial = await visit("si", {}, { ...login, si: [null, login.si[1], login.si[2]] });
  assert.equal(partial.shownAs.length, 1);
  assert.deepEqual(partial.three(), [login.en[0], login.si[1], login.si[2]]);
  // No English word: nothing is shown.
  for (const lang of ["en", "si"]) {
    const none = await visit(lang, {}, { ...login, en: [login.en[0], null, login.en[2]] });
    assert.equal(none.root.getAttribute(AUTH_EARLY_ATTR), null, `${lang}: shown with a word missing`);
  }
  // No table for English at all: the script fails as a whole, and shows nothing.
  const { en: _en, ...rest } = login;
  void _en;
  assert.equal((await visit("en", {}, rest)).root.getAttribute(AUTH_EARLY_ATTR), null);
  // A form with one of the three words not in it is not a form this script
  // knows how to make the login form.
  for (const from of LOGIN_FROM) {
    const missing = await visit("en", {}, undefined, from);
    assert.equal(missing.root.getAttribute(AUTH_EARLY_ATTR), null, `shown as the login form with ${from} nowhere to be swapped`);
  }
});

test("a login reader whose dictionary never arrives gets the English login form back, not the sign-up one", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  const english = await visit(DEFAULT_LOCALE);
  for (const lang of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const { els, window, three } = await visit(lang);
    (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
    assert.deepEqual(three(), AUTH_LOGIN_REMAP.map(([, to]) => word(DEFAULT_LOCALE, to)), `${lang}: settled to other words than the English login form's`);
    assert.deepEqual(shown(els), shown(english.els), `${lang}: the page is not the English login form`);
  }
  // And one whose dictionary arrives keeps their words.
  const { els, window } = await visit("ko");
  const before = shown(els);
  (window[FP_GLOBAL] as Settle).settle("ko");
  assert.deepEqual(shown(els), before);
});

test("React's own render of a login visit keeps the reader's words until their dictionary has loaded", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  // React renders the login form's heading, line and button afresh once it
  // has read the address, in English until the dictionary is in. On a phone
  // that was the Sinhala login form going English and back a second later,
  // with the Log in button moving 36 px up and down under the reader's thumb
  // as Sign up arrived below it. The script leaves its words; the page reads
  // them until the provider is ready.
  for (const lang of LOCALES) {
    const { window } = await visit(lang);
    const held = (window[FP_GLOBAL] as Record<string, unknown>)[AUTH_LOGIN_HELD];
    assert.deepEqual({ ...(held as object) }, Object.fromEntries(LOGIN_ROW.map((key) => [key, word(lang, key)])), `${lang}: the words left for the page`);
  }
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  // It reads the property the script writes…
  assert.ok(src.includes(`)[FP_GLOBAL]?.${AUTH_LOGIN_HELD}?.[key]`), "the page reads another property than the script writes");
  // …only until the provider knows the page's language, so a reader whose
  // dictionary never arrives ends on English and one whose does on `t`…
  assert.ok(src.includes("const loginWord = (key: string) => (ready ? undefined : heldLoginWord(key)) ?? t(key);"));
  // …for exactly the words the script holds, on a login visit only: the
  // heading, the line, either button, and "Forgot password?".
  assert.ok(src.includes('{intent === "signup" ? t("auth.createAccount") : loginWord("auth.welcomeBack")}'));
  assert.match(src, /\{intent !== "signup"\s*\? loginWord\("auth\.subtitle"\)/);
  assert.ok(src.includes('return intent === "login" ? loginWord(key) : t(key);'));
  assert.equal(src.split("loginWord(").length - 1, 4, "the script's words are used somewhere it did not write them");
  assert.deepEqual(AUTH_LOGIN_REMAP.map(([, to]) => to), ["auth.welcomeBack", "auth.subtitle", "auth.login"]);
});

test("Forgot password? and the second button are the reader's from React's first render of a login visit", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  // React adds these two once it has read the address: the static form is the
  // sign-up form and has neither. With the dictionary held back five seconds
  // on /auth?mode=login&lang=ko they read "Forgot password?" and "Sign up"
  // for all five, between a Korean password box and a Korean Log in.
  assert.deepEqual([...AUTH_LOGIN_ADDED], ["auth.forgotPassword", "auth.signup"]);
  const login = authLoginFirstPaintTable();
  const english = AUTH_LOGIN_ADDED.map((key) => translate(DEFAULT_LOCALE, key));
  type Held = Record<string, Record<string, unknown>>;
  for (const locale of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const added = login[locale].slice(AUTH_LOGIN_REMAP.length);
    assert.deepEqual(added, AUTH_LOGIN_ADDED.map((key) => translate(locale, key)), `${locale}'s two added words`);
    added.forEach((w, i) => assert.ok(typeof w === "string" && w !== english[i] && w !== AUTH_LOGIN_ADDED[i], `${locale} would read the English ${AUTH_LOGIN_ADDED[i]}`));
    // The script leaves them for the page on a login visit…
    const held = (await visit(locale, { search: `?${INTENT_PARAM}=login` })).window[FP_GLOBAL] as Held;
    for (const key of AUTH_LOGIN_ADDED) assert.equal(held[AUTH_LOGIN_HELD][key], translate(locale, key), `${locale}: ${key} is not held for the page`);
    // …and nothing at all on a sign-up visit, whose form has neither.
    assert.equal(AUTH_LOGIN_HELD in ((await visit(locale, { search: `?${INTENT_PARAM}=signup` })).window[FP_GLOBAL] as object), false, `${locale}: held for a sign-up visit`);
  }
  // A locale with no word of its own holds none, so the page's `t` answers
  // in English; the word beside it is still its own, under its own key.
  const at = AUTH_LOGIN_REMAP.length;
  const short = (await visit("si", {}, { ...login, si: [...login.si.slice(0, at), null, login.si[at + 1]] })).window[FP_GLOBAL] as Held;
  assert.equal(AUTH_LOGIN_ADDED[0] in short[AUTH_LOGIN_HELD], false);
  assert.equal(short[AUTH_LOGIN_HELD][AUTH_LOGIN_ADDED[1]], translate("si", AUTH_LOGIN_ADDED[1]));
  // A row of three, as the table was before these two: the form is still shown.
  const three = await visit("si", {}, Object.fromEntries(Object.entries(login).map(([l, row]) => [l, row.slice(0, at)])));
  assert.equal(three.root.getAttribute(AUTH_EARLY_ATTR), AUTH_EARLY_LOGIN);
  assert.deepEqual(Object.keys((three.window[FP_GLOBAL] as Held)[AUTH_LOGIN_HELD]).sort(), AUTH_LOGIN_REMAP.map(([, to]) => to).sort());
  // The static form does not show "Forgot password?", so the table of words
  // written into that form does not carry it.
  assert.ok(!(AUTH_FIRST_PAINT_KEYS as readonly string[]).includes("auth.forgotPassword"));

  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  // The page renders both through the held word, and marks each as the Log in
  // button is marked: with the key that render says. The sending state is
  // not held, and stays `t`'s.
  assert.ok(src.includes('{loading === "reset" ? t("auth.resetSending") : loginWord("auth.forgotPassword")}'), "Forgot password? is not the held word");
  assert.ok(src.includes('{...fpText(loading === "reset" ? "auth.resetSending" : "auth.forgotPassword")}'), "Forgot password? is not marked");
  assert.match(
    src,
    /onClick=\{handleOtherClick\}\s*className="btn-ghost[^"]*"\s*\{\.\.\.fpText\(actionKey\(other\)\)\}\s*>\s*\{actionLabel\(other\)\}/,
    "the second button is not marked, or not through actionLabel",
  );
  // On a login visit the second button is the sign-up one, and idle it says
  // the key the script holds.
  assert.match(src, /return action === "signup" \? "auth\.signup" : "auth\.login";/);
  assert.ok(src.includes("const other = otherIntent(intent);"));
});

/**
 * The login stylesheet's rules: [selector, declarations]. The one rule in a
 * media query is given as its inner rule with the query in front.
 */
const loginRules = () => {
  const css = authLoginFirstPaintStyle();
  const media = /@media \(([^)]*)\)\{([^{}]*\{[^{}]*\})\}/g;
  const inMedia = [...css.matchAll(media)].map((m) => [`@${m[1]} ${m[2].split("{")[0]}`, m[2].split("{")[1].slice(0, -1)] as [string, string]);
  const plain = css
    .replace(media, "")
    .split("}")
    .filter(Boolean)
    .map((chunk) => chunk.split("{") as [string, string]);
  return [...plain, ...inMedia];
};

test("the login stylesheet shows the form on the same terms as sign-up, and hides what only sign-up has", () => {
  const rules = loginRules();
  // Both answers, storage holds no token and the script said login, and a
  // browser that understands `:has`: the rooms below are kept with it, so
  // without it the form is not shown at all.
  const gate = `html[data-auth="out"][${AUTH_EARLY_ATTR}="${AUTH_EARLY_LOGIN}"]:has(body) `;
  assert.equal(rules.length, 6);
  for (const [selector] of rules) {
    // Every rule waits for all of that, and dies with the static form.
    assert.ok(selector.replace(/^@pointer:coarse /, "").startsWith(gate), `a rule that does not wait for both answers: ${selector}`);
    assert.ok(selector.includes("[data-auth-prepaint="), `a rule that outlives the static form: ${selector}`);
  }
  const find = (selector: string, query = "") => rules.find(([s]) => s === query + gate + selector)?.[1];
  assert.equal(find('[data-auth-prepaint="form"]'), "display:block");
  assert.equal(find('[data-auth-prepaint="wait"]'), "display:none");
  // It outranks the rule that hides the form: the same shape as sign-up's.
  assert.ok(PREPAINT_CSS.includes(`html[data-auth="out"][${AUTH_EARLY_ATTR}="signup"] [data-auth-prepaint="form"]{display:block}`));
  // "Already have an account? Log in" is the sign-up form's.
  assert.equal(find(`[data-auth-prepaint="form"] p:has(>[${FP_TEXT_ATTR}="auth.haveAccount"])`), "display:none");
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  // Room for "Forgot password?", set as the page sets that button, and gone
  // once the button is there.
  assert.equal(
    find('[data-auth-prepaint="form"] form>div:has(#password):not(:has(>button))::after'),
    'content:"\\a0";display:inline-block;margin-top:.5rem;font-size:.75rem;line-height:1rem',
    "no room is kept for the line React adds under the password box",
  );
  const forgot = /\{intent !== "signup" && \(\s*<button\s+type="button"\s+disabled=\{loading !== null\}\s+onClick=\{\(\) => void forgot\(\)\}\s+className="([^"]*)"/.exec(src);
  assert.ok(forgot, "the page's Forgot password button is no longer where this test reads it");
  assert.match(forgot[1], /(^| )mt-2( |$)/);
  assert.match(forgot[1], /(^| )text-xs( |$)/);
  // Room for the second button, sized as the page and app/globals.css size
  // it, and gone once it is there. Without it Log in is the whole row until
  // React arrives and half of it after.
  const second = '[data-auth-prepaint="form"] div:has(>button[type="submit"]):not(:has(>button[type="button"]))::after';
  assert.equal(find(second), 'content:"\\a0";flex:1 1 0%;padding:.75rem 1.25rem;border:1px solid transparent;font-size:.875rem;line-height:1.2', "no room is kept for the button React adds beside Log in");
  assert.equal(find(second, "@pointer:coarse "), "min-height:44px");
  const pair = /<div className="([^"]*)">\s*<button\s+type="submit"[\s\S]*?className="([^"]*)"[\s\S]*?\{intent === "login" && \(\s*<button\s+type="button"\s+disabled=\{loading !== null\}\s+onClick=\{handleOtherClick\}\s+className="([^"]*)"/.exec(src);
  assert.ok(pair, "the page's two buttons are no longer where this test reads them");
  assert.equal(pair[1], "flex flex-col gap-3 pt-2 sm:flex-row");
  for (const cls of ["btn-ghost", "flex-1", "px-5", "py-3", "text-sm"]) assert.ok(pair[3].split(" ").includes(cls), `the second button is no longer ${cls}`);
  const globals = withoutCssComments(readFileSync(join(__dirname, "..", "app/globals.css"), "utf8"));
  assert.match(globals, /\.btn-glow,\s*\.btn-ghost \{[^}]*line-height: 1\.2;/);
  assert.match(globals, /\.btn-ghost \{[^}]*border: 1px solid /);
  assert.match(globals, /@media \(pointer: coarse\) \{\s*\.btn-glow:not\([^{]*\.btn-ghost:not\([^{]*\{\s*min-height: 44px;/);
});

test("the login rules reach /auth only, through the layout, and the page's HTML carries none of it", async () => {
  // The stylesheet /, /try and /invite share has no login rule.
  assert.doesNotMatch(authFirstPaintStyle(), /data-auth/);
  assert.doesNotMatch(shareFirstPaintStyle(), /data-auth/);
  // Nor has any other page's script the login code.
  for (const script of [tryFirstPaintScript({}), landingFirstPaintScript({}), inviteFirstPaintScript({}), shareFirstPaintScript({})]) {
    assert.doesNotMatch(script, /data-auth|location|current-password/);
  }
  assert.match(authFirstPaintScript({}), /data-auth-early/);
  const { default: AuthLayout } = await import("../app/auth/layout");
  const out = renderToString(AuthLayout({ children: createElement("form", { id: "page" }) as ReactNode }) as never);
  const style = /<style>([\s\S]*?)<\/style>/.exec(out)?.[1] ?? "";
  assert.ok(decode(style).includes(authLoginFirstPaintStyle()), "the layout does not send the login rules");
  assert.ok(out.indexOf("<style>") > out.indexOf('<form id="page">'), "the login rules are ahead of the page, in its shell");
  // The page's boundary is what tests/auth-streaming-headroom.test.ts counts:
  // nothing of this is in the page.
  const src = readFileSync(join(__dirname, "..", "app/auth/page.tsx"), "utf8");
  assert.doesNotMatch(src, /data-auth-early|AUTH_EARLY|authLogin/);
});

test("the login script is ES5, and a login word holding markup stays text", async () => {
  const nasty = "</script><script>alert(1)</script><!-- \u2028\u2029";
  const script = authFirstPaintScript(await table, { en: [nasty, nasty, nasty] });
  assert.doesNotMatch(script, /<\/|<!--|\u2028|\u2029/);
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  const { three } = await visit("en", {}, { en: [nasty, nasty, nasty] });
  assert.deepEqual(three(), [nasty.trim(), nasty.trim(), nasty.trim()]);
});
