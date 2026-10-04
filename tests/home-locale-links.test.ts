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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { LOCALES, LOCALE_NAMES, bcp47, localeHomePath, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import { LocaleLinks } from "../components/LocaleLinks";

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
