/**
 * The language a link opens in — and the language the page is actually in.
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
 *
 * That settles which language the reader gets. A second question, with a
 * different answer on seven routes, is which language the page is written in:
 * the two landing pages, `/vs/turbolearn`, the legal pages and `/offline` are
 * English whatever the reader picked, and `<html lang>` is a claim about the
 * words, not a preference. The last three sections here keep the two apart.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  DEFAULT_LOCALE,
  FIXED_LANGUAGE_PATHS,
  FIXED_LANGUAGE_ROUTES,
  LOCALES,
  STORAGE_KEY,
  localeFromParam,
  localeFromSearch,
  pageLanguage,
  urlWithoutLangParam,
  type Locale,
} from "../lib/i18n/config";
import { preHydrationLanguageScript } from "../lib/i18n/pre-hydration";
import { block, routesOnDisk, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

// ── Answering the link ─────────────────────────────────────────────────────

test("a language that has been chosen removes the question from the URL", () => {
  assert.equal(urlWithoutLangParam("https://stydra.xyz/?lang=si"), "/");
  assert.equal(urlWithoutLangParam("https://stydra.xyz/try?lang=si"), "/try");
  // Whatever the link happened to spell it as. localeFromParam takes all three.
  assert.equal(urlWithoutLangParam("https://stydra.xyz/?lang=si-LK"), "/");
  assert.equal(urlWithoutLangParam("https://stydra.xyz/?lang=SI"), "/");
  // Including a value that names no language: it still overrules storage on
  // the next load — with DEFAULT_LOCALE — so it still has to go.
  assert.equal(urlWithoutLangParam("https://stydra.xyz/?lang=xx"), "/");
  assert.equal(urlWithoutLangParam("https://stydra.xyz/?lang="), "/");
});

test("nothing else in the URL is thrown away with it", () => {
  // The parameter arrives next to the ones that say where the visit came from,
  // and /auth carries the trip back in `?redirect=`. Losing either of those to
  // a language pick would be a worse bug than the one this fixes.
  assert.equal(
    urlWithoutLangParam("https://stydra.xyz/?utm_source=tiktok&lang=si&ref=bio"),
    "/?utm_source=tiktok&ref=bio",
  );
  assert.equal(
    urlWithoutLangParam("https://stydra.xyz/auth?redirect=%2Fupload&lang=si"),
    "/auth?redirect=%2Fupload",
  );
  assert.equal(urlWithoutLangParam("https://stydra.xyz/pack/abc?lang=hi#cards"), "/pack/abc#cards");
});

test("a URL with no language in it is left alone entirely", () => {
  // Null, not the same string back: the caller skips the history write on it,
  // and every visit that didn't come through a link is this case.
  for (const href of [
    "https://stydra.xyz/",
    "https://stydra.xyz/?utm_source=tiktok",
    "https://stydra.xyz/quiz#3",
    "not a url at all",
    "",
  ]) {
    assert.equal(urlWithoutLangParam(href), null, href);
  }
});

test("the picker answers the link instead of being overruled by it next reload", () => {
  // The failure without this, in full: a reader follows `?lang=si`, decides
  // they'd rather read English, picks it, and the page changes. Then they
  // refresh — or the phone restores the tab, or they come back through their
  // own history — and the parameter is still in the address bar, so it wins
  // again, and the head script writes "si" over the "en" they chose. Their
  // pick is gone, and it was gone the same way every time they tried.
  const source = withoutComments(src("app/language-provider.tsx"));
  const at = source.indexOf("const setLocale = useCallback(");
  assert.ok(at > 0, "setLocale moved or was renamed; this guard now checks nothing");
  const body = block(source, source.indexOf("{", at));

  const bound = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*urlWithoutLangParam\(/.exec(body);
  assert.ok(bound, "choosing a language leaves ?lang= in the URL to overrule it on the next load");
  const cleaned = bound[1];

  const wrote = body.indexOf("replaceState(");
  assert.ok(wrote > 0, "the cleaned URL is worked out and then never put in the address bar");
  assert.match(
    body.slice(wrote, body.indexOf(")", wrote) + 1),
    new RegExp(`\\b${cleaned}\\b`),
    "the address bar is rewritten with something other than the URL the parameter was taken out of",
  );
  assert.ok(
    !/pushState\(/.test(body),
    "a new history entry, so the reader's own Back button takes them to the language they just left",
  );
});

// ── What language the page itself is in ────────────────────────────────────

test("a page in the reader's language says so", () => {
  for (const l of LOCALES) assert.equal(pageLanguage("/", l), l);
  assert.equal(pageLanguage("/quiz", "si"), "si");
  assert.equal(pageLanguage("/settings", "ja"), "ja");
});

test("a page that is English whatever the reader picked says English", () => {
  for (const [path, fixed] of Object.entries(FIXED_LANGUAGE_PATHS)) {
    for (const l of LOCALES) {
      assert.equal(pageLanguage(path, l), fixed, `${path} for ${l}`);
    }
  }
});

test("a trailing slash doesn't turn an English page back into Sinhala", () => {
  // A link can carry one, and a wrong `lang` is exactly the failure here.
  assert.equal(pageLanguage("/privacy/", "si"), DEFAULT_LOCALE);
  assert.equal(pageLanguage("/vs/turbolearn//", "si"), DEFAULT_LOCALE);
  // But "/" is a route, not a trailing slash on the empty string.
  assert.equal(pageLanguage("/", "si"), "si");
});

test("the match is on whole paths, not prefixes", () => {
  // `/terms-of-service` and `/privacy/eu` are pages someone could add
  // tomorrow, in the app's own languages. A prefix match would quietly
  // declare both of them English.
  assert.equal(pageLanguage("/terms-of-service", "si"), "si");
  assert.equal(pageLanguage("/privacy/eu", "si"), "si");
  assert.equal(pageLanguage("/offline-packs", "si"), "si");
});

// ── The list is the pages, not a list someone maintains ────────────────────

const CODE = new Map<string, string>();
/** A file's source with comments gone, read once. */
function code(rel: string): string {
  let c = CODE.get(rel);
  if (c === undefined) CODE.set(rel, (c = withoutComments(src(rel))));
  return c;
}

/**
 * Resolve an import specifier to a repo-relative file, or null for a package.
 *
 * Nothing in node_modules calls our `t()`, so a specifier that isn't ours is
 * simply not walked.
 */
function resolveImport(spec: string, fromFile: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = join(ROOT, dirname(fromFile), spec);
  else return null;
  for (const c of [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
    if ((c.endsWith(".ts") || c.endsWith(".tsx")) && existsSync(c)) return c.slice(ROOT.length + 1);
  }
  return null;
}

/**
 * Every file of ours that `entry` pulls in, directly or not.
 *
 * A page's language isn't a property of its own file: `/privacy` is eight
 * files, and the one translated sentence that would make the claim false could
 * be in any of them.
 *
 * Only this file needs an import walker, so it lives here rather than in
 * ./source-scan — which takes a second caller before a helper moves in.
 */
function subtree(entry: string): string[] {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const rel = stack.pop()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    // Catches `from "x"`, `import "x"` and `import("x")` alike. A stray
    // `.from("packs")` matches too and resolves to nothing, which is fine.
    for (const m of code(rel).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const resolved = resolveImport(m[1], rel);
      // Not walked *into* either: an island reaches the provider, and a page
      // that imports one would otherwise inherit `useI18n` from it.
      if (resolved && !TRANSLATED_ISLANDS.includes(resolved) && !LANGUAGE_CHOICES.includes(resolved)) {
        stack.push(resolved);
      }
    }
  }
  return [...seen];
}

/**
 * Translated controls that sit inside a page written in one fixed language.
 *
 * The premise of the derivation below used to be that a page either translates
 * or it doesn't, and that asking whether anything in its subtree reached for
 * `t()` therefore answered which. That stopped being true when /privacy gained
 * its consent switch: the page is eighteen sections of English policy, and the
 * switch is the one thing on it a reader has to *act* on, so its sentence and
 * its button are translated in all ten locales while the prose around them is
 * not.
 *
 * Dropping /privacy from FIXED_LANGUAGE_PATHS is the other way to make the
 * test below green and it is the wrong one — `<html lang>` would then announce
 * eighteen sections of English as Sinhala, which is the exact failure that
 * assertion exists to catch. So the island is left out of the walk instead,
 * and the exemption is paid for rather than granted: the test straight after
 * this one requires every file named here to carry its own `lang`, which is
 * the WCAG 3.1.2 marking the page-level attribute can no longer supply for it.
 *
 * Adding a name here is therefore not a way to quiet this file. It costs a
 * `lang` on the component, and it is only honest for a control small enough
 * that the page around it is still, as a whole, written in one language.
 */
const TRANSLATED_ISLANDS: readonly string[] = ["components/PrivacyChoices.tsx"];

/**
 * Controls on a fixed-language page that reach the provider to ask what the
 * reader's language is, and take no words from it.
 *
 * The "English" link in the language row of /es … /si is the one: its URL is
 * `/`, which is drawn in the reader's language, so for a reader of another
 * language it has to become `/?lang=en` (components/LocaleChoiceLink.tsx),
 * and knowing who that is means a call to `useI18n`. The walk below would
 * read that as the Korean landing speaking the reader's language, which it
 * does not: the link's one word is the language's own name, marked by the
 * `lang` its caller passes.
 *
 * It is not a translated island, and listing it there would be claiming a
 * translation that is not made. So this exemption is paid for differently,
 * by the test after the islands' own: a file named here may not call `t(` at
 * all, which is the only way words in the reader's language get drawn. Nor
 * may it call `setLocale`: that is the reader picking, which outranks every
 * `?lang=` link for the rest of the document, and a link that did it shut
 * the reader's own landing out of its own language.
 */
const LANGUAGE_CHOICES: readonly string[] = ["components/LocaleChoiceLink.tsx"];

/**
 * Does this file put anything on screen in the reader's language?
 *
 * `useI18n` is the whole question, because it is the only place the reader's
 * own choice enters the app: `app/language-provider.tsx` exports it as the one
 * reader of `LanguageContext`, and nothing else in `app`, `components` or `lib`
 * touches that context. The other way to get words out of a dictionary —
 * `translate(locale, …)` / `getDictionary(locale)` — takes the locale it is
 * given, and on these pages that locale comes from the URL segment, which is
 * exactly what makes them fixed.
 *
 * This used to also count a bare `t(` anywhere in the file, and that was a
 * proxy for the same question rather than the question. It stopped being a
 * good one when components/PublicFooter.tsx started rendering on both the
 * English landing page and the nine translated ones: it calls `t(…)` and
 * sources nothing, because `t` is a parameter. On `/` its caller hands it the
 * reader's `useI18n`; on `/es` its caller hands it `translate("es", …)`. The
 * file speaks whichever language it is handed, and the walk is a walk over the
 * whole subtree, so whoever hands it one is in the subtree too and is counted
 * there. Reading the callee as evidence about the caller was double-counting a
 * thing the walk already sees.
 *
 * Which is to say the narrowing is not a hole: a page that renders translated
 * words has to obtain them somewhere, there is one somewhere for the reader's
 * language, and it is named here. Checked against every route on disk, this
 * predicate reproduces FIXED_LANGUAGE_PATHS exactly — it is not a rule bent
 * around one file.
 */
const speaksTheReadersLanguage = (rel: string) => /\buseI18n\b/.test(code(rel));

test("a translated control inside a fixed-language page declares its own language", () => {
  // The whole price of being in TRANSLATED_ISLANDS. Without it the exemption
  // above would be a hole in the derivation rather than a different way of
  // getting the same guarantee.
  for (const rel of TRANSLATED_ISLANDS) {
    assert.match(
      code(rel),
      /lang=\{locale\}/,
      `${rel} is exempt from the page-language walk, so it has to mark its own language`,
    );
    assert.match(
      code(rel),
      /\buseI18n\b/,
      `${rel} is listed as a translated island but doesn't translate anything`,
    );
  }
});

test("a link that only asks the provider who is reading draws none of the reader's words and picks nothing", () => {
  for (const rel of LANGUAGE_CHOICES) {
    const source = code(rel);
    assert.match(source, /\buseI18n\b/, `${rel} is listed as reaching the provider and does not`);
    assert.match(source, /\bLANG_PARAM\b/, `${rel} is listed as naming a language in its address and names none`);
    assert.doesNotMatch(source, /\bsetLocale\b/, `${rel} picks for the reader: every ?lang= link after it is ignored`);
    assert.doesNotMatch(
      source,
      /\bt\s*\(|\bt\b\s*[,}]|\btranslate\b|\bgetDictionary\b/,
      `${rel} is exempt from the page-language walk, so it may not draw translated words`,
    );
  }
});

test("FIXED_LANGUAGE_PATHS is exactly the pages that never speak the reader's language", () => {
  // The map decides `<html lang>`, and both ways of being wrong are silent. A
  // page added to it that does translate gets announced in one fixed voice
  // whatever the reader picked; a page left off it that does not translate gets
  // its prose announced in the reader's. So the map is checked against the
  // pages rather than trusted.
  //
  // "Never speaks the reader's language" is the property both kinds of entry
  // share, and it is what makes one derivation able to check them together: an
  // English-only page has no translation to offer, and `/es` has exactly one,
  // chosen by the URL rather than by the reader. Neither reaches for `t()`.
  // What the map then supplies is which language that is — the half a
  // membership test could not carry.
  //
  // The walk starts at page.tsx, never at the layout, and that is the whole
  // distinction being drawn: the chrome around the page — skip link, bottom
  // nav, tutor, install banner — is translated on every route including these,
  // which is why it carries the reader's language from <body> instead
  // (WCAG 3.1.2) and only the page itself claims a fixed one.
  const derived = routesOnDisk().filter(
    (route) => !subtree(`app${route === "/" ? "" : route}/page.tsx`).some(speaksTheReadersLanguage),
  );
  assert.deepEqual(
    derived,
    [...FIXED_LANGUAGE_ROUTES].sort(),
    "a page started or stopped translating; FIXED_LANGUAGE_PATHS in lib/i18n/config.ts is now wrong",
  );
});

// ── The script that runs before the first paint ────────────────────────────

type Run = { lang: string | null; dataLang: string | null; stored: string | null };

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
  pathname?: string;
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
  const location = { search: opts.search ?? "", pathname: opts.pathname ?? "/" };
  const navigator = { language: opts.navLang ?? "en-US" };

  new Function("document", "localStorage", "location", "navigator", preHydrationLanguageScript())(
    document,
    localStorage,
    location,
    navigator,
  );
  return { lang: attrs["lang"] ?? null, dataLang: attrs["data-lang"] ?? null, stored };
}

test("the script sets both attributes the CSS and screen readers key on", () => {
  const attrs: Record<string, string> = {};
  new Function("document", "localStorage", "location", "navigator", preHydrationLanguageScript())(
    { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } },
    { getItem: () => "si", setItem: () => {} },
    { search: "", pathname: "/" },
    { language: "en-US" },
  );
  // `lang` is what a screen reader picks a voice from; `data-lang` is what the
  // font rules in globals.css key on. Both, every time.
  assert.deepEqual(attrs, { lang: "si", "data-lang": "si" });
});

test("a link that names a language beats the phone it's opened on", () => {
  // The case this exists for: a Sinhala reader whose Android is in English.
  assert.equal(runScript({ search: "?lang=si", navLang: "en-US" }).dataLang, "si");
});

test("a link that names a language beats a language chosen earlier", () => {
  // Following a link is a choice made now; the stored value is a choice made
  // once. The picker is still there if they disagree.
  assert.equal(runScript({ search: "?lang=hi", stored: "en" }).dataLang, "hi");
});

test("the language a link asked for is kept for the next page", () => {
  // Otherwise it lasts exactly one page — and the click off the landing page
  // is the click that matters.
  assert.equal(runScript({ search: "?lang=si", stored: "en" }).stored, "si");
});

test("a link with no language leaves the stored choice alone", () => {
  const run = runScript({ search: "?utm_source=x", stored: "ja", navLang: "en-US" });
  assert.equal(run.dataLang, "ja");
  assert.equal(run.stored, "ja");
});

test("a phone's own language is used when nothing else says otherwise", () => {
  assert.equal(runScript({ navLang: "si-LK" }).dataLang, "si");
  assert.equal(runScript({ navLang: "pt-BR" }).dataLang, "pt");
  assert.equal(runScript({ navLang: "en-GB" }).dataLang, "en");
  assert.equal(runScript({ navLang: "nl-NL" }).dataLang, DEFAULT_LOCALE);
  assert.equal(runScript({ navLang: "" }).dataLang, DEFAULT_LOCALE);
});

test("blocked storage still gets the right script on the first paint", () => {
  // A read that throws used to take the whole script with it, so neither
  // attribute was set and a Sinhala reader in a private window was drawn in
  // the fallback font for their entire first paint.
  assert.equal(runScript({ blocked: true, navLang: "si-LK" }).dataLang, "si");
  assert.equal(runScript({ blocked: true, search: "?lang=hi" }).dataLang, "hi");
});

test("the script survives a page with no query string at all", () => {
  assert.equal(runScript({ search: "", stored: "de" }).dataLang, "de");
});

test("on an English-only page the first paint already says English", () => {
  // Before this, a stored preference alone was enough: `/privacy` shipped
  // `lang="es"` over an all-English page, and VoiceOver read it out through a
  // Spanish voice, phoneme by phoneme. `navigator.language` did it too, on a
  // first visit — which is the visit these pages exist for.
  for (const [path, fixed] of Object.entries(FIXED_LANGUAGE_PATHS)) {
    const run = runScript({ pathname: path, stored: "es" });
    assert.equal(run.lang, fixed, `lang on ${path}`);
    // The font stack still follows the reader, because it is not a claim about
    // the words: every stack in globals.css starts with the Latin face, so the
    // English page is drawn identically under all nine.
    assert.equal(run.dataLang, "es", `data-lang on ${path}`);
  }
  const trailing = runScript({ pathname: "/privacy/", stored: "es" });
  assert.equal(trailing.lang, DEFAULT_LOCALE);
  assert.equal(trailing.dataLang, "es");
});

test("a link naming a language doesn't make an English page claim to be in it", () => {
  // `?lang=si` on a landing page is a request for the app in Sinhala, not a
  // statement that the English sales copy on the way in is Sinhala.
  const run = runScript({ pathname: "/pdf-to-flashcards", search: "?lang=si", navLang: "en-US" });
  assert.equal(run.lang, DEFAULT_LOCALE);
  assert.equal(run.dataLang, "si");
  assert.equal(run.stored, "si", "the language asked for still has to survive the click inwards");
});

test("everywhere else, the page is in the reader's language and says so", () => {
  for (const path of ["/", "/quiz", "/settings", "/friends", "/share/abc123"]) {
    const run = runScript({ pathname: path, stored: "si" });
    assert.deepEqual({ lang: run.lang, dataLang: run.dataLang }, { lang: "si", dataLang: "si" }, path);
  }
});

// ── The two deciders agree ─────────────────────────────────────────────────

test("the head script and the provider pick the same language, every time", () => {
  // The whole reason the script is a module: these two are separate
  // implementations of one decision, and a disagreement is a page that paints
  // in one language and hydrates into another.
  const searches = ["", "?lang=si", "?lang=SI", "?lang=si-LK", "?lang=xx", "?lang=", "?a=b&lang=ja&c=d"];
  const stores = [null, "en", "hi"];
  const paths = ["/", "/quiz", "/privacy", "/vs/turbolearn", "/offline"];
  for (const search of searches) {
    for (const stored of stores) {
      for (const pathname of paths) {
        const script = runScript({ search, stored, pathname, navLang: "en-US" });
        const where = `search=${search || "(none)"} stored=${stored} path=${pathname}`;
        // What the provider settles on, by the same order of precedence.
        const locale = (localeFromSearch(search) ?? stored ?? DEFAULT_LOCALE) as Locale;
        assert.equal(script.dataLang, locale, `data-lang: ${where}`);
        assert.equal(script.lang, pageLanguage(pathname, locale), `lang: ${where}`);
      }
    }
  }
});

test("the provider reads the query string rather than only storage", () => {
  // A source guard, because the failure is invisible in a passing build: the
  // head would set data-lang="si" and the provider would render English over
  // the top of it.
  const source = readFileSync(join(ROOT, "app/language-provider.tsx"), "utf8");
  assert.match(source, /localeFromSearch\(/, "the provider ignores ?lang=");
  assert.match(source, new RegExp(`setItem\\(${STORAGE_KEY.replace(/-/g, "-")}|setItem\\(STORAGE_KEY`),
    "the provider doesn't keep the language the link asked for");
});

test("a saved profile preference doesn't undo the language the link asked for", () => {
  // The provider refines the language from profiles.language a moment after
  // the first render. Without an exit, a reader who just followed `?lang=si`
  // would watch the page flip back to whatever they last used on their laptop
  // — which reads as the app overruling them.
  const source = readFileSync(join(ROOT, "app/language-provider.tsx"), "utf8");
  const refinement = source.indexOf("readProfile<");
  assert.ok(refinement > 0, "the profile refinement moved; this guard now checks nothing");
  // `asked` as one of the exit's reasons rather than as the whole condition:
  // it has since grown a second one, for the pick made while the sync is in
  // flight — see tests/language-pick-race.test.ts. Pinning the exact text here
  // would make this guard fail for the strengthening of the rule it guards.
  assert.match(source.slice(0, refinement), /if \(asked\b[^)]*\) return;/);
});

test("the head script is the one from the module, not a second copy", () => {
  const source = readFileSync(join(ROOT, "app/layout.tsx"), "utf8");
  assert.match(source, /preHydrationLanguageScript\(\)/);
  // The theme and auth pre-hydration scripts still live inline here, so this
  // looks for language logic specifically rather than for storage access.
  assert.ok(
    !/data-lang|navigator\.language/.test(source),
    "layout.tsx decides the language itself again — the tests above check the module, not this",
  );
});

// ── The three attributes stay where they belong ────────────────────────────

test("the chrome inherits the reader's language and the page overrides it", () => {
  // The split, in three lines across three files. <html lang> is the page's
  // own language; <body lang> is the reader's, so every translated thing the
  // app draws around the page inherits it; the element holding the page puts
  // the page's language back. Drop the <body> line and the skip link on
  // /privacy — "Ir al contenido", translated on every route — gets read out in
  // English. Drop the .main-content line and the fix is undone.
  assert.match(
    src("app/layout.tsx"),
    /<body lang="en"/,
    "nothing carries the reader's language for the chrome to inherit",
  );

  // Comments out before `tag` reads it: an apostrophe in prose opens a string
  // literal as far as that walker is concerned, and `lastIndexOf("<", …)` can
  // land on a `<` in a comment just as easily as on the element.
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  const mainAt = wrapper.indexOf("className={`main-content");
  assert.ok(mainAt > 0, "the element holding the page moved; this guard now checks nothing");
  assert.match(
    tag(wrapper, wrapper.lastIndexOf("<", mainAt)),
    /lang=\{pageLanguage\(pathname, locale\)\}/,
    "the page inherits the reader's language from <body> instead of declaring its own",
  );

  // And after hydration, on every navigation — a client-side route change runs
  // no <head> script, so /privacy reached by a link used to keep whatever the
  // page before it said.
  const provider = src("app/language-provider.tsx");
  for (const line of [
    /documentElement\.setAttribute\("lang", pageLanguage\(pathname, locale\)\)/,
    /documentElement\.setAttribute\("data-lang", locale\)/,
    /document\.body\.setAttribute\("lang", locale\)/,
  ]) {
    assert.match(provider, line);
  }
  assert.match(provider, /usePathname\(\)/, "the provider can't notice a client-side navigation");
});
