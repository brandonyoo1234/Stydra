/**
 * The theme, before React exists — and the two places that have to agree on it.
 *
 * A saved theme reaches the first paint through a script in the head. It used
 * to *edit* a `<link id="app-favicon">` and a `<meta id="app-theme-color">`
 * that the layout rendered, and that is a trap: React hoists head tags and
 * matches them on hydration by their attributes, so an element whose href has
 * already been changed matches nothing and React inserts its own — carrying
 * the default the server rendered. A production build with `ocean` saved ended
 * up with two elements sharing `app-favicon` (ocean, then forest), two
 * `theme-color` metas naming two different colours, and the forest one last in
 * both. With no saved theme there was one of each, which is why it survived:
 * it looked right to anyone who had never changed the theme.
 *
 * So the script creates both tags and the layout renders neither, and these
 * tests hold that shape: the script is run against a stub browser and checked
 * against the very functions app/theme-provider.tsx calls, and the layout is
 * read to confirm it is not rendering the two elements back.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { THEMES, type ThemeName } from "../lib/themes";
import * as themeBoot from "../lib/theme-boot";
import {
  DEFAULT_THEME,
  FAVICON_ID,
  THEME_ATTR,
  THEME_COLOR_ID,
  THEME_STORAGE_KEY,
  faviconHref,
  preHydrationThemeScript,
} from "../lib/theme-boot";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

// ── The script that runs before the first paint ────────────────────────────

type Created = { tag: string } & Record<string, string>;
type Run = { attrs: Record<string, string>; created: Created[]; keys: string[] };

/**
 * Execute the real pre-hydration script against a stub browser.
 *
 * The script is ES5 running as free-standing source in a page's head, so its
 * globals can be passed in as parameters — no DOM and no vm needed.
 *
 * `getElementById` throws on purpose. Reaching for an existing element is the
 * bug this file is about, and a stub that quietly answered `null` would let it
 * back in without a word.
 *
 * @param blocked Storage that throws on every access, like Safari's private mode.
 * @param breakDom A document that throws, standing in for anything at all going
 *   wrong in the one script that runs before the page has painted.
 */
function runScript(opts: { stored?: string | null; blocked?: boolean; breakDom?: boolean } = {}): Run {
  const attrs: Record<string, string> = {};
  const created: Created[] = [];
  const keys: string[] = [];
  const document = {
    documentElement: {
      setAttribute(k: string, v: string) {
        attrs[k] = v;
      },
    },
    getElementById() {
      throw new Error("the script must not touch an element React rendered");
    },
    createElement(tag: string) {
      if (opts.breakDom) throw new Error("no DOM today");
      return { tag };
    },
    head: {
      appendChild(el: Created) {
        created.push(el);
      },
    },
  };
  const localStorage = {
    getItem(k: string) {
      keys.push(k);
      if (opts.blocked) throw new Error("storage blocked");
      return opts.stored ?? null;
    },
  };
  new Function("document", "localStorage", preHydrationThemeScript())(document, localStorage);
  return { attrs, created, keys };
}

const iconOf = (r: Run) => r.created.find((e) => e.tag === "link");
const metaOf = (r: Run) => r.created.find((e) => e.tag === "meta");

test("a saved theme reaches the attribute, the icon and the browser chrome", () => {
  const r = runScript({ stored: "ocean" });
  // The one thing tying this script to app/theme-provider.tsx at runtime: it
  // reads back what setTheme wrote. A different key here is not an error
  // anywhere — it is a saved theme that simply never comes back.
  assert.deepEqual(r.keys, [THEME_STORAGE_KEY]);
  assert.deepEqual(r.attrs, { [THEME_ATTR]: "ocean" });
  assert.deepEqual(iconOf(r), {
    tag: "link",
    id: FAVICON_ID,
    rel: "icon",
    type: "image/png",
    href: faviconHref("ocean"),
  });
  assert.deepEqual(metaOf(r), {
    tag: "meta",
    id: THEME_COLOR_ID,
    name: "theme-color",
    content: THEMES.ocean.bg,
  });
});

test("every theme the app has survives the round trip through storage", () => {
  const seen: string[] = [];
  for (const name of Object.keys(THEMES) as ThemeName[]) {
    const r = runScript({ stored: name });
    assert.equal(r.attrs[THEME_ATTR], name, name);
    // The href the script builds and the href the provider builds are the same
    // string, cache tag and all. Two spellings of it is two icons to a browser:
    // fetched twice, and cached twice behind the service worker.
    assert.equal(iconOf(r)?.href, faviconHref(name), name);
    assert.equal(metaOf(r)?.content, THEMES[name].bg, name);
    seen.push(name);
  }
  // "every theme" is the claim in the name of this test, so it is asserted
  // rather than left to whatever the loop above happens to be walking.
  assert.deepEqual(seen, Object.keys(THEMES));
});

test("a visitor who has never picked a theme still gets a full set", () => {
  // Not "does nothing": the tags exist only because this script makes them, so
  // skipping the default would leave the tab with no themed icon at all.
  const r = runScript({ stored: null });
  assert.equal(r.attrs[THEME_ATTR], DEFAULT_THEME);
  assert.equal(iconOf(r)?.href, faviconHref(DEFAULT_THEME));
  assert.equal(metaOf(r)?.content, THEMES[DEFAULT_THEME].bg);
});

test("a stored value that names no theme falls back instead of guessing", () => {
  // "o", "f" and "oce" are here because a match has to be the whole name: a
  // comparison that accepted a prefix would read one letter of junk as ocean.
  // The last four are the reason the table is a list and not an object keyed by
  // name: `T["constructor"]` answers on any object literal, so a lookup would
  // have found a value for every one of them.
  const junkValues = ["", "  ", "purple", "Ocean", "o", "f", "oce",
    "constructor", "__proto__", "toString", "valueOf"];
  for (const junk of junkValues) {
    const r = runScript({ stored: junk });
    assert.equal(r.attrs[THEME_ATTR], DEFAULT_THEME, JSON.stringify(junk));
    assert.equal(iconOf(r)?.href, faviconHref(DEFAULT_THEME), JSON.stringify(junk));
  }
});

test("blocked storage costs the saved theme, not the whole script", () => {
  // Safari's private mode throws on read. When that took the script with it,
  // the page had no data-theme, no icon and no chrome colour — which is the
  // default theme's CSS under a tab and an address bar belonging to nothing.
  const r = runScript({ blocked: true });
  assert.equal(r.attrs[THEME_ATTR], DEFAULT_THEME);
  assert.equal(r.created.length, 2);
});

test("the script cannot throw into the page it runs in front of", () => {
  // It is the first thing in the document. An exception here is a blank page.
  assert.doesNotThrow(() => runScript({ breakDom: true }));
});

test("the script builds its tags rather than editing React's", () => {
  // The regression this file exists for. `getElementById` throws in the stub,
  // so any reach for an element the layout rendered fails here — and both tags
  // being created is what makes them React's to leave alone.
  const r = runScript({ stored: "ember" });
  assert.deepEqual(r.created.map((e) => e.tag), ["link", "meta"]);
});

// ── The layout that must not render them back ──────────────────────────────

/**
 * Which of the script's two tags a source renders itself.
 *
 * A `<link rel="icon">` or a `<meta name="theme-color">` written in JSX is
 * hoisted by React and re-inserted on hydration, next to the script's copy and
 * holding whatever value was hardcoded at the render. Either one coming back
 * is the whole bug, so the rule is a function with a fixture under it rather
 * than a regex inside an assertion that can only ever match nothing.
 */
function ownedTagsRendered(source: string): string[] {
  const code = withoutComments(source);
  return [
    ...(/<link[^>]*rel="icon"/.test(code) ? ["icon link"] : []),
    ...(/<meta[^>]*name="theme-color"/.test(code) ? ["theme-color meta"] : []),
  ];
}

// Verbatim from the layout as it stood before this change, so the rule is
// checked against the thing it was written to find rather than a paraphrase.
const LAYOUT_BEFORE = `
        <link
          id="app-favicon"
          rel="icon"
          type="image/png"
          href={\`/\${THEMES.forest.icon}?v=forest\`}
        />
        <meta id="app-theme-color" name="theme-color" content={THEME_CHROME} />
        <link rel="apple-touch-icon" href="/logo.png" />
`;

test("the rule finds both tags in the layout that had them", () => {
  assert.deepEqual(ownedTagsRendered(LAYOUT_BEFORE), ["icon link", "theme-color meta"]);
  // apple-touch-icon is a different tag with a different job — the home-screen
  // mark, displayed large — and nothing edits it, so it stays declarative and
  // must not be swept up.
  assert.deepEqual(ownedTagsRendered(`<link rel="apple-touch-icon" href="/logo.png" />`), []);
  // Commented-out JSX is not rendered, and this file quotes the old markup.
  assert.deepEqual(ownedTagsRendered(`{/* <link rel="icon" /> */}`), []);
});

test("nothing renders the two tags the script owns", () => {
  const layout = src("app/layout.tsx");
  assert.deepEqual(ownedTagsRendered(layout), []);
  assert.match(layout, /rel="apple-touch-icon"/);
});

test("the layout gets its script from the module, not a template literal", () => {
  const layout = src("app/layout.tsx");
  assert.match(layout, /import \{ preHydrationThemeScript \} from "@\/lib\/theme-boot"/);
  assert.match(layout, /__html: preHydrationThemeScript\(\)/);
});

// ── One spelling of each name ──────────────────────────────────────────────

const NAMES: [string, string][] = [
  [THEME_STORAGE_KEY, "THEME_STORAGE_KEY"],
  [THEME_ATTR, "THEME_ATTR"],
  [FAVICON_ID, "FAVICON_ID"],
  [THEME_COLOR_ID, "THEME_COLOR_ID"],
];

test("the list of shared names is the module's list", () => {
  // Off the module rather than typed out, so a fifth name added to it arrives
  // in this scan without anyone remembering to put it here — and so dropping
  // one from the list below is not a quiet way to stop checking it.
  // DEFAULT_THEME is the exception on purpose: it is a theme, not a name two
  // files have to spell the same way, and it is checked by the tests above.
  const exported = Object.entries(themeBoot)
    .filter(([name, value]) => typeof value === "string" && name !== "DEFAULT_THEME")
    .map(([, value]) => value as string);
  assert.deepEqual([...NAMES.map(([v]) => v)].sort(), exported.sort());
});

/** Which files write a name out as a literal instead of importing it. */
function filesWriting(value: string, files: [string, string][]): string[] {
  return files
    .filter(([rel]) => rel !== "lib/theme-boot.ts")
    .filter(([, code]) => withoutComments(code).includes(`"${value}"`))
    .map(([rel]) => rel);
}

test("the rule finds a retyped name, and only a retyped one", () => {
  const files: [string, string][] = [
    ["lib/theme-boot.ts", `export const K = "stydra-theme";`],
    ["app/copy.tsx", `localStorage.getItem("stydra-theme")`],
    ["app/comment.tsx", `// the key is "stydra-theme"`],
    ["app/proper.tsx", `localStorage.getItem(THEME_STORAGE_KEY)`],
  ];
  assert.deepEqual(filesWriting("stydra-theme", files), ["app/copy.tsx"]);
});

test("the four names the script and the provider share are written once", () => {
  // Each of these was in two files: a minified string in app/layout.tsx and
  // app/theme-provider.tsx next to it. Nothing checked that they matched, and
  // a mismatch is silent in both directions — a key nobody reads back, or an
  // id nobody finds.
  const files = sources();
  for (const [value, constant] of NAMES) {
    assert.deepEqual(filesWriting(value, files), [], `"${value}" should come from ${constant}`);
  }
});

test("the provider takes all four from the module the script is built from", () => {
  const provider = src("app/theme-provider.tsx");
  assert.match(provider, /from "@\/lib\/theme-boot"/);
  // Checked below the import, not across the whole file. Importing a name and
  // then building the value by hand anyway leaves the import sitting there
  // looking like agreement — which is how faviconHref could go on being
  // imported while the icon URL was spelled a second way underneath it.
  const body = provider.replace(/import\s*\{[^}]*\}\s*from\s*"@\/lib\/theme-boot";/, "");
  for (const name of ["FAVICON_ID", "THEME_ATTR", "THEME_COLOR_ID", "THEME_STORAGE_KEY", "faviconHref"]) {
    assert.match(body, new RegExp(`\\b${name}\\b`), name);
  }
});

// ── The file in the tab ────────────────────────────────────────────────────

/**
 * A favicon is painted at 16-32px. app/favicon.ico was a 500x500 PNG of the
 * display mark — 209 KB, twenty-three times the 128px icon beside it — and
 * Next injects that file into the head of every page in the app. It is the
 * icon every new visitor and every crawler gets, because it is the one that
 * needs no saved theme.
 *
 * The same mistake, in the same place, twice: see the note in lib/themes about
 * `icon` versus `logo`. The manifest icons are deliberately not in this list —
 * a home-screen icon is displayed large and is fetched once, at install.
 */
const MAX_ICON_BYTES = 32 * 1024;

test("the icon in the tab is an icon, not the display mark", () => {
  // Off THEMES, not off a listing: a new theme brings a new file, and it
  // should not be able to arrive at 200 KB by not being on anybody's list.
  const files = [
    "app/favicon.ico",
    ...Object.values(THEMES).map((t) => `public/${t.icon}`),
  ];
  const heavy = files.filter((rel) => statSync(join(ROOT, rel)).size > MAX_ICON_BYTES);
  assert.deepEqual(heavy, []);
});
