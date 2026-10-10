/**
 * The crash screen says the same thing as the dictionary, in all nine languages.
 *
 * app/global-error.tsx replaces the root layout, so it runs when the layout
 * itself has thrown: no pre-hydration language script, no LanguageProvider, and
 * no guarantee that any module beyond React evaluated. It therefore carries its
 * own copy of the five strings it needs rather than importing them — the same
 * bargain it already makes with the forest palette, which tests/theme-contrast
 * checks the same way.
 *
 * A copy is only safe while something notices it drifting. This is that
 * something: the table has to cover every locale and match the dictionary word
 * for word, and the file has to stay dependency-free, because the moment it
 * imports lib/i18n the copy stops being a fallback and becomes the same single
 * point of failure it was written to avoid.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES, DEFAULT_LOCALE, STORAGE_KEY, LANG_PARAM } from "../lib/i18n/config";
import type en from "../lib/i18n/dictionaries/en";

const PAGE = "app/global-error.tsx";
const code = withoutComments(src(PAGE));

/**
 * The TEXT literal, read out of the source.
 *
 * Parsed rather than imported: importing a .tsx client component to read a
 * const it doesn't export is more machinery than reading the data, and the
 * table is plain enough to be JSON once its keys are quoted.
 */
function parseTable(): Record<string, Record<string, string>> {
  const open = code.indexOf("const TEXT = {");
  const close = code.indexOf("} as const;", open);
  assert.ok(open !== -1 && close !== -1, `${PAGE} no longer declares TEXT as a const object`);
  const json = code
    .slice(open + "const TEXT = ".length, close + 1)
    .replace(/^(\s*)([A-Za-z_]\w*):/gm, '$1"$2":') // keys → JSON keys
    .replace(/,(\s*[}\]])/g, "$1"); // trailing commas
  return JSON.parse(json);
}

const TABLE = parseTable();

/** key in TEXT → where the dictionary keeps the same sentence. */
const SOURCE_OF_TRUTH = {
  title: (d: typeof en) => d.errors.title,
  body: (d: typeof en) => d.errors.body,
  retry: (d: typeof en) => d.errors.retry,
  reference: (d: typeof en) => d.errors.reference,
  home: (d: typeof en) => d.common.backHome,
} as const;

// ── the copy ───────────────────────────────────────────────────────────────

test("the crash screen carries a translation for every locale", () => {
  assert.deepEqual(Object.keys(TABLE).sort(), [...LOCALES].sort());
});

test("every string on the crash screen is the dictionary's, word for word", async () => {
  const drift: string[] = [];
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default as typeof en;
    for (const [key, read] of Object.entries(SOURCE_OF_TRUTH)) {
      const want = read(dict);
      const got = TABLE[locale][key];
      if (got !== want) drift.push(`${locale}.${key}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
    }
  }
  assert.deepEqual(drift, [], "the copy in app/global-error.tsx no longer matches the dictionary");
});

test("the crash screen actually renders all five of them", () => {
  // A table that is complete, correct and unread is still an English screen.
  for (const key of Object.keys(SOURCE_OF_TRUTH)) {
    assert.ok(code.includes(`{t.${key}}`), `${PAGE} never renders t.${key}`);
  }
  assert.match(code, /<html lang=\{lang\}[\s>]/, "the crash screen still declares one fixed language");
});

// ── why it is a copy ───────────────────────────────────────────────────────

test("the crash screen imports nothing but React", () => {
  // The whole premise: a module that failed to evaluate is one of the reasons
  // this screen is on screen, so it may not depend on one.
  const imports = [...code.matchAll(/^import .*?from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["react"], `${PAGE} imports ${imports.join(", ")}`);
  assert.doesNotMatch(code, /useI18n|@\/lib\/i18n|loadDictionary/);
});

test("the language it reads is the language the rest of the app wrote", () => {
  // Three literals restated here rather than imported, for the same reason.
  assert.ok(code.includes(`const LANG_PARAM = "${LANG_PARAM}"`), "the ?lang param name drifted");
  assert.ok(code.includes(`const STORAGE_KEY = "${STORAGE_KEY}"`), "the storage key drifted");
  assert.ok(code.includes(`const DEFAULT: Lang = "${DEFAULT_LOCALE}"`), "the fallback locale drifted");
});

test("every way it reads the language can fail without taking the screen with it", () => {
  // location.search, localStorage and navigator.language: a storage read throws
  // outright in some privacy modes, and this screen has nothing left to fall
  // back to. Three reads, three catches, and a return outside all of them.
  const detect = code.slice(code.indexOf("function detect()"), code.indexOf("let cached"));
  assert.equal((detect.match(/\btry\s*\{/g) ?? []).length, 3, "a read in detect() is unguarded");
  assert.equal((detect.match(/\}\s*catch\s*\{\}/g) ?? []).length, 3);
  assert.match(detect, /\n  return DEFAULT;\n\}/, "detect() can fall off the end without a locale");
});

// ── the boundary one level down ────────────────────────────────────────────

test("the route error boundary survives the dictionary chunk it asks for failing", () => {
  // app/error.tsx loads the locale chunk on mount. A chunk that won't load is
  // one of the reasons that boundary is showing, so the promise needs a catch
  // or the error page throws an unhandled rejection of its own.
  const route = withoutComments(src("app/error.tsx"));
  assert.match(
    route,
    /loadDictionary\(saved\)[\s\S]{0,200}?\.catch\(/,
    "loadDictionary() in app/error.tsx has no catch",
  );
});
