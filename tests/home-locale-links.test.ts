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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { LOCALES, LOCALE_NAMES, bcp47, localeHomePath, type Locale } from "../lib/i18n/config";
import { DEFAULT_LOCALE, getDictionary, loadDictionary } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import { LocaleLinks } from "../components/LocaleLinks";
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
 * unopened; the footer's own components are plain functions and open.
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
