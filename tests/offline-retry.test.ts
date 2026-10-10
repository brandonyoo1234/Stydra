/**
 * "Try again" has to try again at the page that failed.
 *
 * There is one cached offline document and it answers every navigation the
 * network refused. The service worker serves it in place — `respondWith` on the
 * request it could not fetch, no redirect — so the address in the bar is still
 * the page the student asked for: /pack/42, /review, /quiz/9?tab=cards. That
 * address is the only surviving record of what they wanted; the body they are
 * looking at knows nothing about it.
 *
 * So a retry control on that body cannot name a path. Any path it names is the
 * right page for exactly one of the addresses it is served under and the wrong
 * page for all the others — and it overwrites the address bar on its way, which
 * is where the failed URL was being kept. The href has to be resolved by the
 * browser at click time against the document's own address, which is what an
 * empty reference does.
 *
 * Two ways to get this wrong, and the rule below rejects both:
 *
 *  - landing somewhere else: `/`, `/dashboard`, `./`, `?retry=1` — the student
 *    pressed "try again" and got a different page, or the same page asked for
 *    differently.
 *  - landing here and fetching nothing: `#`. Per the HTML navigation algorithm
 *    a same-document target whose fragment is non-null is a scroll, so the one
 *    control on the screen would do nothing at all while looking like a retry.
 *
 * Written as a rule over generated addresses rather than as a value check,
 * because the defect is not "the href says /" — it is that a fixed address
 * cannot be the address of a page it was cached before anyone asked for.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { runInNewContext } from "node:vm";
import { Fragment, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DEFAULT_LOCALE, loadDictionary, translate } from "../lib/i18n";
import { LOCALES, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import ko from "../lib/i18n/dictionaries/ko";
import { hookHost } from "./hook-host";
import { OFFLINE_MARKER, reloadWhenOnlineScript } from "../lib/offline-reload";
import { routesOnDisk, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const page = withoutComments(src("app/offline/page.tsx"));
const component = withoutComments(src("components/OfflineRetry.tsx"));
const worker = withoutComments(src("public/sw.js"));

const ORIGIN = "https://stydra.com";

/** Deterministic, so the corpus below is the same corpus on every machine. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Click = {
  /** Where the click lands, ignoring the fragment. */
  address: string;
  /** Whether following it issues a request at all. */
  requests: boolean;
};

/**
 * Following `href` from a document currently at `documentUrl`.
 *
 * `requests` is false only for a same-document target carrying a fragment: a
 * relative reference never inherits the base's fragment, so it has one exactly
 * when it is written with one.
 */
function follow(href: string, documentUrl: string): Click {
  const here = new URL(documentUrl);
  const target = new URL(href, here);
  const address = target.origin + target.pathname + target.search;
  const sameDocument = address === here.origin + here.pathname + here.search;
  return { address, requests: !(sameDocument && href.includes("#")) };
}

/** Whether `href` is a retry of `documentUrl` — lands there, and asks for it. */
function retries(href: string, documentUrl: string): boolean {
  const click = follow(href, documentUrl);
  const here = new URL(documentUrl);
  return click.requests && click.address === here.origin + here.pathname + here.search;
}

/** Concrete addresses the worker can serve the offline document under. */
function corpus(): string[] {
  const r = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const QUERIES = ["", "", "?tab=cards", "?next=%2Fpack%2F7", "?lang=si", "?a=1&b=2"] as const;
  const HASHES = ["", "", "", "#main", "#card-3"] as const;

  const out: string[] = [];
  for (const route of routesOnDisk()) {
    for (let i = 0; i < 3; i++) {
      // A dynamic segment is a real value by the time a browser asks for it.
      const path = route.replace(/\[[^\]]+\]/g, () =>
        r() < 0.5 ? String(1 + Math.floor(r() * 9000)) : Math.floor(r() * 1e12).toString(36),
      );
      out.push(ORIGIN + path + pick(QUERIES) + pick(HASHES));
    }
  }
  return out;
}

const ADDRESSES = corpus();

/** The href of the one control on the fallback, as written in the source. */
function retryHref(): string {
  const hrefs = [...page.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(
    hrefs.length,
    1,
    `app/offline/page.tsx has ${hrefs.length} links; this rule is about the one control on it`,
  );
  return hrefs[0];
}

test("the corpus is the shape the rule is about", () => {
  assert.ok(ADDRESSES.length >= 40, `only ${ADDRESSES.length} addresses generated`);

  const paths = new Set(ADDRESSES.map((u) => new URL(u).pathname));
  assert.ok(paths.size >= 20, `only ${paths.size} distinct paths`);
  assert.ok(paths.has("/"), "the corpus never includes the site root");
  assert.ok([...paths].filter((p) => p !== "/").length >= 19, "the corpus is nearly all root");
  assert.ok(
    [...paths].some((p) => p.split("/").length > 2),
    "the corpus has no nested path, which is where a directory-relative href goes wrong",
  );
  assert.ok(
    ADDRESSES.filter((u) => new URL(u).search !== "").length >= 5,
    "the corpus has no query strings, so it cannot see a retry that drops one",
  );
  assert.ok(
    ADDRESSES.filter((u) => new URL(u).hash !== "").length >= 5,
    "the corpus has no fragments, so it cannot see a retry that only scrolls",
  );
});

test("the retry control asks for the page that failed, whichever page that was", () => {
  const href = retryHref();
  const missed = ADDRESSES.filter((u) => !retries(href, u));
  assert.deepEqual(
    missed.slice(0, 5),
    [],
    `href="${href}" is not a retry of ${missed.length}/${ADDRESSES.length} of the addresses it is served under`,
  );
});

test("a control that names a path is wrong nearly everywhere it is shown", () => {
  // The discrimination guard: if the corpus could not tell the fixed hrefs
  // apart from the resolved one, the test above would pass on the defect.
  for (const fixed of ["/", "/dashboard", "/offline", "./", "..", "?retry=1", `${ORIGIN}/`]) {
    const wrong = ADDRESSES.filter((u) => !retries(fixed, u)).length;
    assert.ok(
      wrong >= ADDRESSES.length - 3,
      `href="${fixed}" retried ${ADDRESSES.length - wrong} addresses; the corpus is not discriminating`,
    );
  }
  // And the other failure: lands in the right place, asks for nothing.
  for (const scroll of ["#", "#main"]) {
    assert.equal(
      ADDRESSES.filter((u) => retries(scroll, u)).length,
      0,
      `href="${scroll}" counted as a retry somewhere; a fragment click issues no request`,
    );
    assert.ok(
      ADDRESSES.every((u) => follow(scroll, u).address === new URL(u).origin + new URL(u).pathname + new URL(u).search),
      `href="${scroll}" was rejected for the wrong reason — it does land on this document`,
    );
  }
});

test("the failed address survives, because the worker answers in place", () => {
  // The rule above only holds while the document's address is the one the
  // student asked for. A redirect to /offline would make every retry a retry of
  // the fallback, forever, and nothing on the page would look any different.
  const branch = worker.match(/if \(request\.mode === "navigate"\) \{[\s\S]*?\n  \}/)?.[0];
  assert.ok(branch, "public/sw.js no longer has a navigation branch to answer with");
  assert.match(
    branch,
    /caches\.match\(OFFLINE_URL\)[\s\S]*?return cached \?\? Response\.error\(\)/,
    "the navigation fallback no longer returns the cached body itself",
  );
  assert.doesNotMatch(branch, /redirect/i, "a redirect would move the address the retry resolves against");
});

test("the retry is a document navigation, not something the app has to be running to do", () => {
  // Nothing on this page can rely on the app's JavaScript: it is shown because
  // a fetch failed, which is also how the chunks fail to arrive.
  assert.doesNotMatch(page, /next\/link/, "the fallback imports the client router");
  assert.doesNotMatch(page, /"use client"/, "the fallback became a client component");
  assert.match(page, /<a\s+[\s\S]*?href="/, "the retry control is no longer an anchor");
  assert.doesNotMatch(page, /target=/, "a retry that opens a second tab leaves the first one on this page");
});

// ── w52: the page asks again by itself, and speaks the reader's language ────
//
// Two things the page above did not do. It waited for a press after the
// connection came back, and it was the one English screen a Korean reader had,
// drawn inside a Korean tab bar with the Korean dictionary in the worker's
// cache. The first is an inline script (lib/offline-reload.ts), run here in a
// window made of the four things it touches. The second is
// components/OfflineRetry.tsx, held to the two keys every dictionary has and
// to leaving the server's English alone until the reader's words are loaded.

/** A window with just what the script reaches for, and a count of reloads. */
function fakeWindow(options: { marker?: boolean } = {}) {
  const target = new EventTarget();
  const state = { reloads: 0, marker: options.marker ?? true, selectors: [] as string[] };
  const sandbox = {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    document: {
      querySelector: (selector: string) => {
        state.selectors.push(selector);
        return state.marker ? {} : null;
      },
    },
    location: { reload: () => void state.reloads++ },
  };
  return { state, sandbox, online: () => target.dispatchEvent(new Event("online")) };
}

function boot(win: ReturnType<typeof fakeWindow>) {
  runInNewContext(reloadWhenOnlineScript(), win.sandbox);
}

test("the offline page reloads when the connection returns, and not before", () => {
  const win = fakeWindow();
  boot(win);
  assert.equal(win.state.reloads, 0, "the page reloaded as it was drawn — that is a loop with the worker");
  win.online();
  assert.equal(win.state.reloads, 1, "the connection came back and the page went on waiting for a press");
});

test("a connection that flaps asks once", () => {
  const win = fakeWindow();
  boot(win);
  for (let i = 0; i < 5; i++) win.online();
  assert.equal(win.state.reloads, 1, "one document reloaded itself more than once");
});

test("the listener does not outlive the page it was written for", () => {
  // A tap on the tab bar that succeeds is a navigation inside this document:
  // the offline words are gone and the student is on a review. The next blip
  // must not reload that.
  const win = fakeWindow({ marker: false });
  boot(win);
  win.online();
  assert.equal(win.state.reloads, 0, "a page that is no longer the offline page was reloaded");
  assert.deepEqual(win.state.selectors, [`[${OFFLINE_MARKER}]`], "the script looked for something other than the page's marker");
  // And it has stopped listening, not merely declined once.
  win.state.marker = true;
  win.online();
  assert.equal(win.state.reloads, 0);
});

test("the script cannot throw into a page that has nothing to catch it", () => {
  assert.doesNotThrow(() => runInNewContext(reloadWhenOnlineScript(), {}));
});

test("the page carries the script and the marker the script looks for", () => {
  assert.match(
    page,
    /<script dangerouslySetInnerHTML=\{\{ __html: reloadWhenOnlineScript\(\) \}\} \/>/,
    "app/offline/page.tsx no longer writes the reload script into its HTML",
  );
  const main = page.match(/<main\b[^>]*>/)?.[0] ?? "";
  assert.ok(main.includes(`${OFFLINE_MARKER}=""`), `<main> does not carry ${OFFLINE_MARKER}: ${main}`);
  // Inline for a reason: a component's effect is a chunk that has to arrive.
  assert.doesNotMatch(component, /addEventListener|location\.reload/, "the reload moved into a component that may not load");
});

test("the reader's words are the two keys every dictionary has", () => {
  assert.match(component, /^\s*"use client";/, "the words can only be swapped by a component that runs in the browser");
  const keys = [...component.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(keys, ["common.retry", "errors.offline"]);
  assert.equal(typeof en.errors.offline, "string");
  assert.equal(typeof en.common.retry, "string");
  // The translated line makes the claim tests/offline-claim.test.ts allows the
  // English one: how it looks, not what is so.
  assert.doesNotMatch(en.errors.offline, /(?:You['’]re|device is|internet is) offline/i);
});

test("the server's English is the page until a dictionary is in memory", async () => {
  // Rendered the way the server renders it and the way the first client
  // render repeats it: the provider's language is English and nothing is
  // loaded. The children must come back untouched — `errors.offline` in
  // English is a different sentence, and it would replace the one that says
  // saved work is still on the server.
  const { LanguageProvider } = await import("../app/language-provider");
  const { OfflineCopy, OfflineRetryLabel } = await import("../components/OfflineRetry");
  const html = renderToStaticMarkup(
    createElement(
      LanguageProvider,
      null,
      createElement(OfflineCopy, null, createElement("p", { id: "server" }, "We couldn’t reach Stydra.")),
      createElement("a", { href: "" }, createElement(OfflineRetryLabel, null, "Try again")),
    ),
  );
  assert.ok(html.includes('<p id="server">We couldn’t reach Stydra.</p>'), html);
  assert.ok(html.includes('<a href="">Try again</a>'), html);
  assert.ok(!html.includes(en.errors.offline), "the English dictionary's line replaced the server's");
  assert.doesNotMatch(html, /errors\.offline|common\.retry/, "a raw key reached the page");
});

/**
 * The language context, answered by its shape: app/language-provider does not
 * export it, and it is the one context whose default carries `setLocale`
 * (tests/home-locale-links.test.ts reads it the same way).
 */
class Reader extends Map<unknown, unknown> {
  constructor(private readonly value: unknown) { super(); }
  private isLanguage(ctx: unknown) {
    return typeof (ctx as { _currentValue?: { setLocale?: unknown } })?._currentValue?.setLocale === "function";
  }
  override has(ctx: unknown) { return this.isLanguage(ctx) || super.has(ctx); }
  override get(ctx: unknown) { return this.isLanguage(ctx) ? this.value : super.get(ctx); }
}

const SERVER_HEADING = "Stydra couldn’t load this page.";
const SERVER_LINE = "We couldn’t reach Stydra.";
const SERVER_LABEL = "Try again";

/**
 * The offline page's words as the two components draw them for a reader whose
 * provider answers `reader`: the server's English goes in as children, exactly
 * as app/offline/page.tsx hands it over, and what comes back is the HTML.
 */
async function offlineWordsFor(reader: { locale: Locale; ready: boolean; t: (key: string) => string }) {
  const { OfflineCopy, OfflineRetryLabel } = await import("../components/OfflineRetry");
  const ctx = new Reader({ wanted: reader.locale, setLocale: () => {}, ...reader });
  const html = (node: ReactNode) => renderToStaticMarkup(createElement(Fragment, null, node));
  const copy = html(
    hookHost(OfflineCopy, ctx).render({
      children: [
        createElement("h1", { key: "h" }, SERVER_HEADING),
        createElement("p", { key: "p" }, SERVER_LINE),
      ],
    }),
  );
  const label = html(hookHost(OfflineRetryLabel, ctx).render({ children: SERVER_LABEL }));
  return { copy, label };
}

const SERVER_COPY = `<h1>${SERVER_HEADING}</h1><p>${SERVER_LINE}</p>`;

test("a Korean reader whose dictionary is in memory reads the offline page in Korean", async () => {
  await loadDictionary("ko");
  const { copy, label } = await offlineWordsFor({ locale: "ko", ready: true, t: (key) => translate("ko", key) });
  assert.equal(copy.match(/<h1\b/g)?.length, 1, `one heading, found: ${copy}`);
  assert.match(copy, /^<h1\b[^>]*>[^<]+<\/h1>$/, `the heading is not the whole of the copy: ${copy}`);
  assert.ok(copy.includes(`>${ko.errors.offline}</h1>`), `the heading is not the Korean line: ${copy}`);
  assert.ok(!copy.includes(SERVER_HEADING) && !copy.includes(SERVER_LINE), `the server's English stayed beside it: ${copy}`);
  assert.equal(label, ko.common.retry, "the retry link still reads in English");
  assert.notEqual(ko.errors.offline, en.errors.offline);
  assert.notEqual(ko.common.retry, SERVER_LABEL);
});

test("every translated language gets its own two lines, and none of them the English", async () => {
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    await loadDictionary(locale);
    const { copy, label } = await offlineWordsFor({ locale, ready: true, t: (key) => translate(locale, key) });
    const line = translate(locale, "errors.offline");
    assert.notEqual(line, en.errors.offline, `${locale} has no offline line of its own`);
    assert.equal(copy.replace(/<h1\b[^>]*>|<\/h1>/g, ""), renderToStaticMarkup(createElement(Fragment, null, line)), locale);
    assert.equal(label, renderToStaticMarkup(createElement(Fragment, null, translate(locale, "common.retry"))), locale);
    assert.notEqual(label, SERVER_LABEL, `${locale}'s retry link reads in English`);
  }
});

test("a ready provider with no words for the key leaves the server's English", async () => {
  // The dictionary chunk 404ed, or the key is not in it: `t` hands back the
  // key, or nothing. Neither is a line to put in front of a reader.
  for (const t of [(key: string) => key, () => ""]) {
    const { copy, label } = await offlineWordsFor({ locale: "ko", ready: true, t });
    assert.equal(copy, SERVER_COPY);
    assert.equal(label, SERVER_LABEL);
  }
});

test("Korean words in memory do not replace the server's before the provider is ready, nor English ones ever", async () => {
  await loadDictionary("ko");
  // Not ready: this is the render hydration compares with the server's HTML.
  const early = await offlineWordsFor({ locale: "ko", ready: false, t: (key) => translate("ko", key) });
  assert.equal(early.copy, SERVER_COPY);
  assert.equal(early.label, SERVER_LABEL);
  // English: `errors.offline` in English is a different sentence from the
  // page's own, and the page's is the one that says saved work is safe.
  const english = await offlineWordsFor({ locale: DEFAULT_LOCALE, ready: true, t: (key) => translate(DEFAULT_LOCALE, key) });
  assert.equal(english.copy, SERVER_COPY);
  assert.equal(english.label, SERVER_LABEL);
});

test("the swap waits for the provider to say the words are loaded, and is never English", () => {
  const hook = component.match(/function useReaderWords[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(hook, /if \(!ready \|\| locale === DEFAULT_LOCALE\) return null;/);
  assert.match(hook, /words && words !== key \? words : null/, "a key or an empty line can reach the page");
});

test("the page wraps its own words rather than handing them away", () => {
  // The fallback sentence, the link and its empty href stay in the server
  // component, so the page reads whole with no script.
  assert.match(
    page,
    /<OfflineCopy>\s*<h1[\s\S]*?Stydra couldn&rsquo;t load this page\.[\s\S]*?<p[\s\S]*?We couldn&rsquo;t reach Stydra\.[\s\S]*?<\/p>\s*<\/OfflineCopy>/,
  );
  assert.match(page, /<a\s+href=""[^>]*>\s*<OfflineRetryLabel>Try again<\/OfflineRetryLabel>\s*<\/a>/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
});
