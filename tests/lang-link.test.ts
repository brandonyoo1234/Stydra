/**
 * The language a link opens in.
 *
 * Auto-detection reads `navigator.language`, which is the language of the
 * phone rather than of the person holding it. For the audience these
 * translations were actually written for that gets it backwards: a phone set
 * to English is the norm among people who read Sinhala or Hindi, so the
 * readers the work was done for were the ones least likely to be shown it.
 * They'd have to already be inside the app to find the picker that reveals it
 * speaks their language — and a visitor who bounces off an English landing
 * page never gets that far.
 *
 * `?lang=si` lets the link say. Which means two things now decide the
 * language: the script in the head that runs before the first paint, and the
 * provider that runs after hydration. Where they disagree, the page is drawn
 * in one language and then re-drawn in another — so the tests below run the
 * real script against a stub and hold it to the same answers as the module the
 * provider uses.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DEFAULT_LOCALE, LOCALES, STORAGE_KEY, localeFromParam, localeFromSearch } from "../lib/i18n/config";
import { preHydrationLanguageScript } from "../lib/i18n/pre-hydration";

const ROOT = join(import.meta.dirname, "..");

// ── What a `?lang=` value means ────────────────────────────────────────────

test("every language the app has can be asked for by name", () => {
  for (const l of LOCALES) assert.equal(localeFromParam(l), l);
});

test("a pasted BCP-47 tag works, and so does the wrong case", () => {
  // What someone gets by copying navigator.language, or by typing it out.
  assert.equal(localeFromParam("si-LK"), "si");
  assert.equal(localeFromParam("pt_BR"), "pt");
  assert.equal(localeFromParam("zh-Hans-CN"), "zh");
  assert.equal(localeFromParam("SI"), "si");
  assert.equal(localeFromParam("  hi  "), "hi");
  // Truncated, but it still says English.
  assert.equal(localeFromParam("en-"), "en");
});

test("a value that names no language is ignored, not treated as English", () => {
  // The difference matters: answering DEFAULT_LOCALE here would mean one typo
  // in a shared link forces every visitor who follows it into English, over
  // the top of the browser language that would have been right.
  for (const junk of ["", "  ", "xx", "sinhala", "si!", "../en", "e", null, undefined]) {
    assert.equal(localeFromParam(junk), null, JSON.stringify(junk));
  }
});

test("the parameter is read out of a real query string", () => {
  assert.equal(localeFromSearch("?lang=si"), "si");
  assert.equal(localeFromSearch("?utm_source=tiktok&lang=hi&ref=bio"), "hi");
  assert.equal(localeFromSearch("?nolang=si"), null);
  assert.equal(localeFromSearch("?lang="), null);
  assert.equal(localeFromSearch(""), null);
  assert.equal(localeFromSearch(null), null);
});

// ── The script that runs before the first paint ────────────────────────────

type Run = { lang: string | null; stored: string | null };

/**
 * Execute the real pre-hydration script against a stub browser.
 *
 * The script is ES5 running as free-standing source in a page's head, so its
 * globals can simply be passed in as parameters — no DOM and no vm needed.
 *
 * @param blocked Storage that throws on every access, like Safari's private mode.
 */
function runScript(opts: {
  search?: string;
  stored?: string | null;
  navLang?: string;
  blocked?: boolean;
}): Run {
  const attrs: Record<string, string> = {};
  let stored = opts.stored ?? null;
  const localStorage = {
    getItem() {
      if (opts.blocked) throw new Error("SecurityError");
      return stored;
    },
    setItem(_k: string, v: string) {
      if (opts.blocked) throw new Error("QuotaExceededError");
      stored = v;
    },
  };
  const document = { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } };
  const location = { search: opts.search ?? "" };
  const navigator = { language: opts.navLang ?? "en-US" };

  new Function("document", "localStorage", "location", "navigator", preHydrationLanguageScript())(
    document,
    localStorage,
    location,
    navigator,
  );
  return { lang: attrs["data-lang"] ?? null, stored };
}

test("the script sets both attributes the CSS and screen readers key on", () => {
  const attrs: Record<string, string> = {};
  new Function("document", "localStorage", "location", "navigator", preHydrationLanguageScript())(
    { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } },
    { getItem: () => "si", setItem: () => {} },
    { search: "" },
    { language: "en-US" },
  );
  // `lang` is what a screen reader picks a voice from; `data-lang` is what the
  // font rules in globals.css key on. Both, every time.
  assert.deepEqual(attrs, { lang: "si", "data-lang": "si" });
});

test("a link that names a language beats the phone it's opened on", () => {
  // The case this exists for: a Sinhala reader whose Android is in English.
  assert.equal(runScript({ search: "?lang=si", navLang: "en-US" }).lang, "si");
});

test("a link that names a language beats a language chosen earlier", () => {
  // Following a link is a choice made now; the stored value is a choice made
  // once. The picker is still there if they disagree.
  assert.equal(runScript({ search: "?lang=hi", stored: "en" }).lang, "hi");
});

test("the language a link asked for is kept for the next page", () => {
  // Otherwise it lasts exactly one page — and the click off the landing page
  // is the click that matters.
  assert.equal(runScript({ search: "?lang=si", stored: "en" }).stored, "si");
});

test("a link with no language leaves the stored choice alone", () => {
  const run = runScript({ search: "?utm_source=x", stored: "ja", navLang: "en-US" });
  assert.equal(run.lang, "ja");
  assert.equal(run.stored, "ja");
});

test("a phone's own language is used when nothing else says otherwise", () => {
  assert.equal(runScript({ navLang: "si-LK" }).lang, "si");
  assert.equal(runScript({ navLang: "pt-BR" }).lang, "pt");
  assert.equal(runScript({ navLang: "en-GB" }).lang, "en");
  assert.equal(runScript({ navLang: "nl-NL" }).lang, DEFAULT_LOCALE);
  assert.equal(runScript({ navLang: "" }).lang, DEFAULT_LOCALE);
});

test("blocked storage still gets the right script on the first paint", () => {
  // A read that throws used to take the whole script with it, so neither
  // attribute was set and a Sinhala reader in a private window was drawn in
  // the fallback font for their entire first paint.
  assert.equal(runScript({ blocked: true, navLang: "si-LK" }).lang, "si");
  assert.equal(runScript({ blocked: true, search: "?lang=hi" }).lang, "hi");
});

test("the script survives a page with no query string at all", () => {
  assert.equal(runScript({ search: "", stored: "de" }).lang, "de");
});

// ── The two deciders agree ─────────────────────────────────────────────────

test("the head script and the provider pick the same language, every time", () => {
  // The whole reason the script is a module: these two are separate
  // implementations of one decision, and a disagreement is a page that paints
  // in one language and hydrates into another.
  const searches = ["", "?lang=si", "?lang=SI", "?lang=si-LK", "?lang=xx", "?lang=", "?a=b&lang=ja&c=d"];
  const stores = [null, "en", "hi"];
  for (const search of searches) {
    for (const stored of stores) {
      const script = runScript({ search, stored, navLang: "en-US" });
      const provider = localeFromSearch(search) ?? (stored as string | null) ?? "en";
      assert.equal(script.lang, provider, `search=${search || "(none)"} stored=${stored}`);
    }
  }
});

test("the provider reads the query string rather than only storage", () => {
  // A source guard, because the failure is invisible in a passing build: the
  // head would set data-lang="si" and the provider would render English over
  // the top of it.
  const src = readFileSync(join(ROOT, "app/language-provider.tsx"), "utf8");
  assert.match(src, /localeFromSearch\(/, "the provider ignores ?lang=");
  assert.match(src, new RegExp(`setItem\\(${STORAGE_KEY.replace(/-/g, "-")}|setItem\\(STORAGE_KEY`),
    "the provider doesn't keep the language the link asked for");
});

test("a saved profile preference doesn't undo the language the link asked for", () => {
  // The provider refines the language from profiles.language a moment after
  // the first render. Without an exit, a reader who just followed `?lang=si`
  // would watch the page flip back to whatever they last used on their laptop
  // — which reads as the app overruling them.
  const src = readFileSync(join(ROOT, "app/language-provider.tsx"), "utf8");
  const refinement = src.indexOf("readProfile<");
  assert.ok(refinement > 0, "the profile refinement moved; this guard now checks nothing");
  assert.match(src.slice(0, refinement), /if \(asked\) return;/);
});

test("the head script is the one from the module, not a second copy", () => {
  const src = readFileSync(join(ROOT, "app/layout.tsx"), "utf8");
  assert.match(src, /preHydrationLanguageScript\(\)/);
  // The theme and auth pre-hydration scripts still live inline here, so this
  // looks for language logic specifically rather than for storage access.
  assert.ok(
    !/data-lang|navigator\.language/.test(src),
    "layout.tsx decides the language itself again — the tests above check the module, not this",
  );
});
