/**
 * `/` links to each of the nine translated landings, with hreflang, in the
 * HTML the server sends.
 *
 * The homepage holds nearly all of the site's link equity, and on main its
 * served HTML named none of /es … /si: the language selector's options are
 * buttons that exist only while it is open. A crawler following links from `/`
 * found the guides and the comparisons but not one translated page; only the
 * nine locale pages linked to each other (w43, home-locale-links: a curl of
 * every sitemap <loc> on a local build counted 0 locale links on `/`).
 *
 * This renders app/page.tsx the way tests/landing-first-paint.test.ts does, so
 * it reads the markup a crawler would, not the source.
 *
 * w44, footer-prefetch. Two things the first version could not see:
 *
 * - It rendered only `/`. A row that appeared on the English page alone, or a
 *   `<nav hidden>`, passed. The nine translated landings are rendered here too,
 *   each through the same component, and the nav is held to being shown.
 * - A `<Link>` left at its default fetches its route when it scrolls into view.
 *   On a local build, reading `/` to the end at 390x800 sent 36 `?_rsc=`
 *   requests for /es … /si and 12 for /privacy, /terms and /feedback; /es sent
 *   36 and 15. `prefetch` is a prop, not an attribute, so no markup shows it:
 *   the checks below read the element tree the components return.
 *
 * w49, english-link. Nine of the row's ten links carry their language in the
 * path. English's is `/`, which is drawn in the reader's own language, so on a
 * build of main with the browser set to ko-KR and nothing stored, /ko then
 * "English" gave `/` with the h1 "다시 읽지 마세요. 이제 기억하세요." and /try
 * and /auth in Korean after it. Nothing here could see that: the row was held
 * to its hrefs, and the href was right. The last block holds the English
 * entry to the address it gives a reader of another language (`/?lang=en`,
 * loaded as a document; the bare root and no handler for everyone else and
 * in the served HTML), walks a reader
 * to English and back through the real `followLinkLanguage`, and holds the
 * other nine to being the plain links they were.
 */
import "./async-local-storage";
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { LOCALES, LOCALE_NAMES, bcp47, localeFromSearch, localeHomePath, type Locale } from "../lib/i18n/config";
import { followLinkLanguage, type LinkLanguageDoors } from "../lib/i18n/follow-link";
import { DEFAULT_LOCALE, getDictionary, loadDictionary } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import { LocaleLinks } from "../components/LocaleLinks";
import { LocaleChoiceLink } from "../components/LocaleChoiceLink";
import { elements, hookHost } from "./hook-host";
import { LegalLinks, PublicFooter, SupportContact } from "../components/PublicFooter";
import LocalizedLanding from "../components/LocalizedLanding";
import { S } from "../lib/theme-tokens";

async function prerenderHome(): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const Page = (await import("../app/page")).default as ComponentType;
  const { LanguageProvider } = await import("../app/language-provider");
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(
        createElement(AppRouterContext.Provider, { value: router as never }, createElement(LanguageProvider, null, createElement(Page))),
      ),
    ),
  );
}

const html = prerenderHome();

/** Every <a …>text</a> whose href is a locale landing, as attributes and text. */
function localeAnchors(markup: string) {
  const homes = new Set(LOCALES.map(localeHomePath));
  const out: { attrs: Record<string, string>; text: string }[] = [];
  for (const m of markup.matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)) {
    const attrs: Record<string, string> = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1].toLowerCase()] = a[2];
    if (homes.has(attrs.href) && attrs.href !== "/") out.push({ attrs, text: m[2] });
  }
  return out;
}

const others = LOCALES.filter((l) => l !== "en");

test("the home's server render links to all nine translated landings, once each", async () => {
  const anchors = localeAnchors(await html);
  assert.deepEqual(
    anchors.map((a) => a.attrs.href).sort(),
    others.map(localeHomePath).sort(),
    "every /es … /si exactly once, and nothing else counted",
  );
});

test("each of those links says its language with hreflang and lang, and names it in its own script", async () => {
  for (const a of localeAnchors(await html)) {
    const l = others.find((x) => localeHomePath(x) === a.attrs.href) as Locale;
    assert.equal(a.attrs.hreflang, bcp47(l), `${a.attrs.href} hreflang`);
    assert.equal(a.attrs.lang, bcp47(l), `${a.attrs.href} lang`);
    assert.equal(a.text, LOCALE_NAMES[l], `${a.attrs.href} text`);
    assert.equal(a.attrs.rel, undefined, `${a.attrs.href} must be followed`);
    assert.match(a.attrs.class ?? "", /\bmin-h-11\b/, `${a.attrs.href} is a 44 px tap target`);
    assert.match(a.attrs.class ?? "", /\bmin-w-11\b/, `${a.attrs.href} is a 44 px tap target`);
  }
});

test("the links sit in a nav labelled by the dictionary's Language, inside the footer", async () => {
  const markup = await html;
  const footer = markup.slice(markup.lastIndexOf("<footer"), markup.lastIndexOf("</footer>"));
  assert.ok(footer.length > 0, "the home has a footer");
  const nav = footer.match(/<nav aria-label="([^"]*)"[^>]*>(?:(?!<\/nav>)[^])*?href="\/es"/);
  assert.ok(nav, "/es is linked from a nav inside the footer");
  assert.equal(nav[1], en.nav.language);
});

test("LocaleLinks leaves out the page it sits on and links English to the root", () => {
  const markup = renderToStaticMarkup(createElement(LocaleLinks, { current: "si", label: "Language" }));
  const hrefs = [...markup.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, LOCALES.filter((l) => l !== "si").map(localeHomePath));
  assert.ok(hrefs.includes("/"), "English is the root, not /en");
  assert.ok(!hrefs.includes("/si"), "no link to the page itself");
});

// ── the nine translated landings carry the same row ────────────────────────

const TRANSLATED = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

/** `<LocalizedLanding locale>` as the element tree the server component returns. */
async function landingTree(locale: Locale): Promise<ReactElement> {
  return (await LocalizedLanding({ locale })) as ReactElement;
}

/** That tree as HTML. Its client children need the router the app gives them. */
async function landingHtml(locale: Locale): Promise<string> {
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router as never }, await landingTree(locale)));
}

/** Anchors with hreflang whose href is any locale landing, `/` included. */
function localeAnchorsWithRoot(markup: string) {
  const homes = new Set<string>(LOCALES.map(localeHomePath));
  const out: { attrs: Record<string, string>; text: string }[] = [];
  for (const m of markup.matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)) {
    const attrs: Record<string, string> = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1].toLowerCase()] = a[2];
    if (homes.has(attrs.href) && attrs.hreflang) out.push({ attrs, text: m[2] });
  }
  return out;
}

/** The opening tag of the `<nav>` that holds the link to `href`, inside the last footer. */
function navAround(markup: string, href: string): { tag: string; label: string } {
  const footer = markup.slice(markup.lastIndexOf("<footer"), markup.lastIndexOf("</footer>"));
  assert.ok(footer.length > 0, "the page has a footer");
  const anchor = [...footer.matchAll(/<a\s[^>]*>/g)].find((m) => m[0].includes(`href="${href}"`) && /\shreflang=/i.test(m[0]));
  assert.ok(anchor, `${href} is linked, with hreflang, from the footer`);
  const at = anchor.index;
  const open = footer.lastIndexOf("<nav", at);
  assert.ok(open >= 0 && footer.indexOf("</nav>", open) > at, `${href} sits inside a nav`);
  const tag = footer.slice(open, footer.indexOf(">", open) + 1);
  return { tag, label: tag.match(/aria-label="([^"]*)"/)?.[1] ?? "" };
}

/** A nav a reader can see: not `hidden`, not a class or a style that takes it off the page. */
function assertShown(tag: string, where: string) {
  assert.doesNotMatch(tag, /\shidden(?=[\s=>])/, `${where}: the nav carries the hidden attribute`);
  assert.doesNotMatch(tag, /aria-hidden="true"/, `${where}: the nav is hidden from a screen reader`);
  assert.doesNotMatch(tag, /class="[^"]*\b(hidden|sr-only|invisible)\b/, `${where}: the nav is styled off the page`);
  assert.doesNotMatch(tag, /display:\s*none|visibility:\s*hidden/, `${where}: the nav is styled off the page`);
}

test("the home's language nav is one a reader can see", async () => {
  assertShown(navAround(await html, "/es").tag, "/");
});

test("each translated landing links the other nine, shown, at 44 px, under its own word for Language", async () => {
  for (const locale of TRANSLATED) {
    const path = localeHomePath(locale);
    await loadDictionary(locale);
    const markup = await landingHtml(locale);
    const footer = markup.slice(markup.lastIndexOf("<footer"), markup.lastIndexOf("</footer>"));
    const anchors = localeAnchorsWithRoot(footer);
    const want = LOCALES.filter((l) => l !== locale);
    assert.deepEqual(anchors.map((a) => a.attrs.href), want.map(localeHomePath), `${path}: the other nine, in LOCALES order, once each`);
    for (const a of anchors) {
      const l = want.find((x) => localeHomePath(x) === a.attrs.href) as Locale;
      assert.equal(a.attrs.hreflang, bcp47(l), `${path} → ${a.attrs.href} hreflang`);
      assert.equal(a.attrs.lang, bcp47(l), `${path} → ${a.attrs.href} lang`);
      assert.equal(a.text, LOCALE_NAMES[l], `${path} → ${a.attrs.href} text`);
      assert.equal(a.attrs.rel, undefined, `${path} → ${a.attrs.href} must be followed`);
      assert.match(a.attrs.class ?? "", /\bmin-h-11\b/, `${path} → ${a.attrs.href} is a 44 px tap target`);
      assert.match(a.attrs.class ?? "", /\bmin-w-11\b/, `${path} → ${a.attrs.href} is a 44 px tap target`);
    }
    const nav = navAround(markup, localeHomePath(want[0]));
    assertShown(nav.tag, path);
    assert.notEqual(nav.label, "", `${path}: the nav has a name`);
    assert.equal(nav.label, getDictionary(locale).nav.language, `${path}: the nav is named in the page's language`);
  }
});

// ── nothing in the footer is fetched for being scrolled past ───────────────

type LinkProps = { href: string; prefetch?: unknown; hrefLang?: string; style?: { color?: string } };

/**
 * Every `<Link>` in a tree, with the components between here and it called.
 *
 * `prefetch` never reaches the markup, so this reads props. A component that
 * needs a renderer (it calls a hook) throws when called bare and is left
 * unopened; the footer's own components are plain functions and open. The
 * row's English entry reads the language context, so it is opened on
 * tests/hook-host.ts, which answers that context with its default.
 */
function linksIn(node: ReactNode, out: LinkProps[] = []): LinkProps[] {
  if (Array.isArray(node)) {
    for (const n of node) linksIn(n, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as ReactElement<Record<string, unknown>>;
  if (el.type === Link) {
    out.push(el.props as unknown as LinkProps);
    return out;
  }
  if (el.type === LocaleChoiceLink) {
    return linksIn(hookHost(LocaleChoiceLink).render(el.props as never), out);
  }
  if (typeof el.type === "function") {
    let inner: ReactNode = null;
    try {
      inner = (el.type as (p: unknown) => ReactNode)(el.props);
    } catch {
      inner = null;
    }
    if (inner && typeof (inner as { then?: unknown }).then !== "function") linksIn(inner, out);
    return out;
  }
  for (const value of Object.values(el.props)) linksIn(value as ReactNode, out);
  return out;
}

const pathOf = (href: string) => href.split(/[?#]/)[0];
const LEGAL = ["/feedback", "/privacy", "/terms"];
const t = (key: string) => key;

test("no language link is prefetched, whichever landing the row sits on", () => {
  for (const current of LOCALES) {
    const links = linksIn(createElement(LocaleLinks, { current, label: "Language" }));
    assert.equal(links.length, LOCALES.length - 1, `on ${current}: nine links`);
    for (const link of links) {
      assert.equal(link.prefetch, false, `on ${current}: ${link.href} is fetched when the footer scrolls into view`);
    }
  }
});

test("no legal row and no contact link is prefetched", () => {
  const rows = linksIn(createElement(LegalLinks, { t }));
  assert.deepEqual(rows.map((l) => l.href), ["/feedback", "/privacy", "/terms", "/privacy#choices"]);
  for (const link of rows) assert.equal(link.prefetch, false, `${link.href} is fetched when the footer scrolls into view`);

  const mapped = linksIn(createElement(LegalLinks, { t, href: (h: string) => `${h}?lang=si` }));
  assert.equal(mapped.length, 4);
  for (const link of mapped) assert.equal(link.prefetch, false, `${link.href} (translated page) is prefetched`);

  const contact = linksIn(createElement(SupportContact, { t }));
  assert.deepEqual(contact.map((l) => l.href), ["/feedback"]);
  assert.equal(contact[0].prefetch, false, "the contact line's /feedback is prefetched");

  const footer = linksIn(createElement(PublicFooter, { t, href: (h: string) => h, languageNav: null }));
  assert.equal(footer.length, 4, "the translated footer is those four rows");
  for (const link of footer) assert.equal(link.prefetch, false, `${link.href} is prefetched from the translated footer`);
});

test("a translated landing prefetches no other language and no legal page, and still prefetches its two doors", async () => {
  for (const locale of TRANSLATED) {
    const path = localeHomePath(locale);
    const links = linksIn(await landingTree(locale));

    const languages = links.filter((l) => l.hrefLang);
    assert.deepEqual(
      languages.map((l) => l.href),
      LOCALES.filter((l) => l !== locale).map(localeHomePath),
      `${path}: the language row is the other nine`,
    );
    for (const link of languages) {
      assert.equal(link.prefetch, false, `${path}: ${link.href} is fetched on scroll`);
      assert.equal(link.style?.color, S.primary, `${path}: ${link.href} keeps the landing's accent`);
    }

    const legal = links.filter((l) => LEGAL.includes(pathOf(l.href)));
    assert.ok(legal.length >= 6, `${path}: four legal rows, the contact link and the terms under the prices, found ${legal.length}`);
    for (const link of legal) assert.equal(link.prefetch, false, `${path}: ${link.href} is fetched on scroll`);

    // The reader's next page is still warm: nothing here switched off /try or /auth.
    const doors = links.filter((l) => ["/try", "/auth"].includes(pathOf(l.href)));
    assert.ok(doors.length >= 2, `${path}: the demo and the account links are in the tree, found ${doors.length}`);
    for (const link of doors) assert.notEqual(link.prefetch, false, `${path}: ${link.href} lost its prefetch`);
  }
});

/**
 * The home page's own links (review of footer-prefetch). app/landing-page.tsx
 * writes three links to the legal pages itself, outside PublicFooter: the terms
 * line under the prices, "ask us" beside the questions, and Feedback in the
 * footer's Product column. With the footer's rows fixed and these three left at
 * the default, `/` at 390x800 still sent 4 `?_rsc=` requests to /terms and 4 to
 * /feedback on the way to the footer, while /es, /si and /ko sent none.
 *
 * The page is a client component full of hooks, so its tree cannot be read the
 * way the components above are. This reads each `<Link …>` opening tag in the
 * source, walking braces so an arrow function's `>` does not end the tag early.
 */
function linkTagsIn(source: string): string[] {
  const tags: string[] = [];
  for (let at = source.indexOf("<Link"); at !== -1; at = source.indexOf("<Link", at + 1)) {
    if (/[\w.]/.test(source[at + 5] ?? "")) continue; // <LinkSomething
    if (/^\s*(\/\/|\*|\{?\/\*)/.test(source.slice(source.lastIndexOf("\n", at) + 1, at))) continue; // named in a comment
    let depth = 0;
    let end = at + 5;
    for (; end < source.length; end++) {
      const ch = source[end];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    tags.push(source.slice(at, end + 1));
  }
  return tags;
}

test("the home page's own links to the legal pages are not prefetched either, and its doors still are", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../app/landing-page.tsx", import.meta.url), "utf8");
  const tags = linkTagsIn(source).map((tag) => ({ tag, href: /\bhref=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag) }));
  assert.ok(tags.length >= 25, `read ${tags.length} links from the home page; the reader lost the file's shape`);
  for (const { tag, href } of tags) assert.ok(href, `a link with no readable href: ${tag}`);

  const literal = tags.filter((l) => l.href![1] !== undefined).map((l) => ({ tag: l.tag, href: l.href![1] }));
  const legal = literal.filter((l) => LEGAL.includes(pathOf(l.href)));
  assert.deepEqual(
    legal.map((l) => l.href),
    ["/terms#fair-use", "/feedback", "/feedback"],
    "the terms line under the prices, the questions' ask-us link, and the footer's Feedback",
  );
  for (const link of legal) {
    assert.match(link.tag, /\sprefetch=\{false\}/, `/: ${link.href} is fetched when it scrolls into view: ${link.tag}`);
  }

  // No other spelling of a legal page slips past the list above.
  for (const { tag, href } of tags) {
    const expr = href![2];
    if (expr !== undefined) assert.doesNotMatch(expr, /privacy|terms|feedback/, `a computed legal href the list cannot see: ${tag}`);
  }

  // The reader's next page is still warm.
  const doors = tags.filter((l) => (l.href![1] !== undefined ? pathOf(l.href![1]) === "/try" : /signupPath|loginPath|signInHref/.test(l.href![2])));
  assert.ok(doors.length >= 8, `the demo and the account links, found ${doors.length}`);
  for (const door of doors) assert.doesNotMatch(door.tag, /\bprefetch=/, `a door lost its prefetch: ${door.tag}`);
});

// ── "English" leads to English ─────────────────────────────────────────────

/**
 * The language context, answered by its shape: app/language-provider does not
 * export it, and it is the one context whose default carries `setLocale`
 * (tests/yearly-alt-on.test.ts reads it the same way).
 */
class Reader extends Map<unknown, unknown> {
  constructor(private readonly value: unknown) { super(); }
  private isLanguage(ctx: unknown) {
    return typeof (ctx as { _currentValue?: { setLocale?: unknown } })?._currentValue?.setLocale === "function";
  }
  override has(ctx: unknown) { return this.isLanguage(ctx) || super.has(ctx); }
  override get(ctx: unknown) { return this.isLanguage(ctx) ? this.value : super.get(ctx); }
}

type Pressable = LinkProps & { onClick?: (e?: unknown) => void; lang?: string; className?: string; children?: unknown };

/**
 * The row on `current`, with its English entry rendered for a reader whose
 * page is in `locale` and who asked for `wanted`. `picks` is every language
 * handed to the provider's `setLocale`, the call the language selector makes
 * and a link must not: `onPick` is what that call does to the app.
 */
function rowFor(
  current: Locale,
  reader: { locale: Locale; wanted: Locale | null },
  color?: string,
  onPick: (l: Locale) => void = () => {},
) {
  const picks: Locale[] = [];
  const setLocale = (l: Locale) => { picks.push(l); onPick(l); };
  const ctx = new Reader({ ...reader, setLocale, t, ready: true });
  const row = LocaleLinks({ current, label: "Language", color });
  const entries = [...elements(row)].filter((e) => e.type === Link || e.type === LocaleChoiceLink);
  const english = entries.filter((e) => e.type === LocaleChoiceLink);
  const plain = entries.filter((e) => e.type === Link).map((e) => e.props as unknown as Pressable);
  const link =
    english.length === 1
      ? (hookHost(LocaleChoiceLink, ctx).render(english[0].props as never) as unknown as { type: unknown; props: Pressable })
      : null;
  return { picks, order: entries.map((e) => (e.props as { href: string }).href), english, link, plain };
}

/**
 * One press on a link. `prevented` is whether the handler took the click from
 * next/link, which then starts no navigation of its own; `loaded` is every
 * address the handler asked the browser to load as a document.
 */
function pressOn(link: Pressable, keys: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> & { button?: number } = {}) {
  const loaded: string[] = [];
  const event = {
    defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...keys,
    preventDefault() { this.defaultPrevented = true; },
  };
  const g = globalThis as { window?: unknown };
  const had = "window" in g, was = g.window;
  g.window = { location: { assign: (url: string) => { loaded.push(url); } } };
  try {
    link.onClick?.(event);
  } finally {
    if (had) g.window = was; else delete g.window;
  }
  return { prevented: event.defaultPrevented, loaded };
}

/** The language an href asks the app for, read the way the provider reads the address. */
const asksFor = (href: string) => localeFromSearch(href.includes("?") ? href.slice(href.indexOf("?")) : "");

test("on every translated landing, English leads its reader to the root asking for English", () => {
  for (const current of TRANSLATED) {
    const { picks, english, link, order } = rowFor(current, { locale: current, wanted: current });
    assert.equal(english.length, 1, `on ${current}: one entry has to say its language`);
    assert.equal(english[0].props.locale, DEFAULT_LOCALE, `on ${current}: that entry is English`);
    assert.equal(english[0].props.href, "/", `on ${current}: the row hands English the bare root`);
    assert.deepEqual(order, LOCALES.filter((l) => l !== current).map(localeHomePath), `on ${current}: the row's order moved`);
    assert.ok(link, `on ${current}: the English entry renders`);
    assert.equal(link.type, Link, `on ${current}: English is still a next/link`);
    assert.equal(link.props.href, "/?lang=en", `on ${current}: English leads a ${current} reader to a root drawn in ${current}`);
    assert.equal(asksFor(link.props.href), "en", `on ${current}: the provider does not read English out of ${link.props.href}`);
    // A plain press loads that address as a document: the head's script
    // reads it before `/` is drawn, where a client-side navigation drew `/`
    // in the old language first.
    assert.deepEqual(pressOn(link.props), { prevented: true, loaded: ["/?lang=en"] }, `on ${current}: a plain press`);
    // The browser's own presses are left to it, and open the same address.
    for (const keys of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      assert.deepEqual(pressOn(link.props, keys), { prevented: false, loaded: [] }, `on ${current}: ${JSON.stringify(keys)} was taken from the browser`);
    }
    assert.deepEqual(picks, [], `on ${current}: English was recorded as the reader picking in the selector`);
  }
});

test("a reader of another language who opened someone else's landing is led to English too", () => {
  // Stored Korean, reading /es: `/` would be Korean for them.
  const { link } = rowFor("es", { locale: "ko", wanted: "ko" });
  assert.equal(link!.props.href, "/?lang=en");
});

test("a reader whose language failed to load is shown English and is still led there by name", () => {
  // The page says en because the si chunk never came; storage still says si,
  // and the next load of `/` would try Sinhala again.
  const { link } = rowFor("si", { locale: "en", wanted: "si" });
  assert.equal(link!.props.href, "/?lang=en", "judged by the words on screen, not by what the reader asked for");
});

test("a reader already in English, a crawler and the hydrating render all get the bare root", () => {
  for (const reader of [
    { locale: "en" as Locale, wanted: "en" as Locale },
    // Before the provider's effect has run, which is every server render and
    // the render that hydrates it: nobody's language is known, and the anchor
    // has to be the one in the served HTML.
    { locale: "en" as Locale, wanted: null },
  ]) {
    const { picks, link } = rowFor("ko", reader);
    assert.equal(link!.props.href, "/", `wanted ${reader.wanted}: a second address for the root`);
    assert.equal(link!.props.onClick, undefined);
    assert.deepEqual(picks, []);
  }
  // And what is actually served, with no provider above it at all.
  const markup = renderToStaticMarkup(createElement(LocaleLinks, { current: "ko", label: "Language" }));
  assert.match(markup, /<a\s[^>]*href="\/"/, "the served row has no anchor to the bare root");
  assert.doesNotMatch(markup, /lang=en/, "the served HTML names /?lang=en, a second URL for the root");
});

test("English and back again: the row never stops the reader's own landing from speaking their language", async () => {
  // The walk the first version of this link broke. A Korean reader on /ko
  // presses English, reads `/`, presses 한국어 to go back, and then presses a
  // button on /ko, every one of which is a `?lang=ko` link. The app here is
  // the provider's side of that, shaped as app/language-provider.tsx shapes
  // it: a pick sets a flag for the life of the document, and the real
  // `followLinkLanguage` is what every address followed inside one goes
  // through.
  const app = { picked: false, followed: null as Locale | null, stored: "ko" as Locale, shown: "ko" as Locale };
  const doors: LinkLanguageDoors = {
    picked: () => app.picked,
    claim: (l) => { app.followed = l; },
    latest: () => app.followed,
    store: (l) => { app.stored = l; },
    adopt: async (l) => l,
    show: (l) => { app.shown = l; },
  };
  /** A navigation to `href`: what HtmlLanguage does with the address it finds. */
  const arrive = async (href: string) => {
    const asked = asksFor(href);
    if (asked) await followLinkLanguage(asked, doors);
  };
  /**
   * A new document at `href`: the pick flag and the followed link die with
   * the old one, and the address's language is stored and shown by the head's
   * script and the provider's mount (tests/lang-link.test.ts runs both).
   */
  const load = (href: string) => {
    app.picked = false;
    app.followed = null;
    const asked = asksFor(href);
    if (asked) { app.stored = asked; app.shown = asked; } else app.shown = app.stored;
  };
  /** A press: the link's own handler, then whichever navigation it left to happen. */
  const press = async (link: Pressable) => {
    const { prevented, loaded } = pressOn(link);
    if (loaded.length) load(loaded[0]);
    else if (!prevented) await arrive(link.href);
  };
  const pick = (l: Locale) => { app.picked = true; app.stored = l; app.shown = l; };

  // /ko, in Korean. Press English.
  const onKo = rowFor("ko", { locale: app.shown, wanted: app.stored }, undefined, pick);
  await press(onKo.link!.props);
  assert.deepEqual({ shown: app.shown, stored: app.stored }, { shown: "en", stored: "en" }, "English did nothing");
  assert.equal(app.picked, false, "following a link was recorded as the reader picking, which shuts out every later link");

  // `/`, in English. Press 한국어: a plain link to /ko, as it always was.
  const korean = rowFor("en", { locale: app.shown, wanted: app.stored }, undefined, pick).plain.find((l) => l.href === "/ko");
  assert.ok(korean, "the root's row lost its way back to /ko");
  await press(korean);

  // /ko again. Its buttons: "/try?lang=ko", "/auth?mode=signup&lang=ko".
  for (const cta of ["/try?lang=ko", "/auth?mode=signup&lang=ko"]) {
    await arrive(cta);
    assert.deepEqual(
      { shown: app.shown, stored: app.stored },
      { shown: "ko", stored: "ko" },
      `${cta} opened in English for a Korean reader who had pressed English and come back: the signup is filed as English`,
    );
  }

  // And English again from there still works: the newest link wins both ways.
  const again = rowFor("ko", { locale: app.shown, wanted: app.stored }, undefined, pick);
  await press(again.link!.props);
  assert.deepEqual({ shown: app.shown, stored: app.stored }, { shown: "en", stored: "en" });
});

test("the other nine are the plain links they were, and `/` has no entry that chooses", () => {
  for (const current of LOCALES) {
    const { plain, english } = rowFor(current, { locale: current, wanted: current });
    const want = LOCALES.filter((l) => l !== current && l !== DEFAULT_LOCALE);
    assert.deepEqual(plain.map((l) => l.href), want.map(localeHomePath), `on ${current}: the translated landings' hrefs`);
    for (const link of plain) {
      assert.equal(link.onClick, undefined, `on ${current}: ${link.href} grew a handler; its path already says its language`);
    }
    assert.equal(english.length, current === DEFAULT_LOCALE ? 0 : 1, `on ${current}`);
  }
});

test("the English link carries what its neighbours carry: hreflang, lang, no prefetch, the tap target and the page's colour", () => {
  // An English reader's row, which is also the served one: the comparison
  // with the neighbour below is of the anchors a crawler reads.
  const { link, plain } = rowFor("si", { locale: "en", wanted: null }, S.primary);
  const p = link!.props;
  assert.equal(p.hrefLang, bcp47("en"));
  assert.equal(p.lang, bcp47("en"));
  assert.equal(p.prefetch, false, "/ is fetched when the footer scrolls into view");
  assert.equal(p.children, LOCALE_NAMES.en);
  assert.equal(p.style?.color, S.primary);
  assert.equal(p.className, plain[0].className, "one tap target for the row");
  assert.match(p.className ?? "", /\bmin-h-11\b.*\bmin-w-11\b/);

  // And the HTML a crawler is served: the same attributes as the link beside it.
  const markup = renderToStaticMarkup(createElement(LocaleLinks, { current: "si", label: "Language", color: S.primary }));
  const tags = [...markup.matchAll(/<a\s([^>]*)>/g)].map((m) => m[1]);
  const served = tags.find((tag) => /href="\/"/.test(tag));
  const beside = tags.find((tag) => /href="\/es"/.test(tag));
  assert.ok(served && beside, "the row serves both anchors");
  assert.equal(
    served,
    beside.replace('href="/es"', 'href="/"').replaceAll(bcp47("es"), bcp47("en")),
    "apart from its path and its language, the English anchor is its neighbour's",
  );
});
