/**
 * The rule: a document states each head fact once, and states it through the
 * Metadata API.
 *
 * Not a style preference. A head is not a list a browser accumulates. For
 * `viewport` it is one description, and each tag replaces it whole — measured
 * in Blink at 375px, a document whose first viewport tag says
 * `width=device-width, initial-scale=3` and whose second says
 * `width=device-width` renders at scale 1. The second tag never mentions
 * initial-scale and does not have to: adopting it throws away everything the
 * first tag said, and every key it leaves unstated returns to its default.
 *
 * app/layout.tsx hand-wrote `viewport-fit=cover` in <head> and exported no
 * `viewport`, so Next appended its own `width=device-width, initial-scale=1`
 * after it on all 29 pages that render the root layout. `viewport-fit`
 * defaults to `auto`. Which means env(safe-area-inset-*) — the whole of
 * --safe-top/-bottom/-left/-right in globals.css, and every rule that pads
 * itself with them — resolved to 0px on every phone in every build, while the
 * source said otherwise.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { src, sources } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { headMetas, restatedHeadFacts, effectiveViewport, coversTheSafeArea } from "./head-metas";

const ROOT = join(import.meta.dirname, "..");

/** Deterministic, so a failure is a failure anyone can reproduce. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Names a real head states — the app's own, plus enough neighbours to be a crowd. */
const NAMES = [
  "viewport",
  "theme-color",
  "description",
  "mobile-web-app-capable",
  "apple-mobile-web-app-capable",
  "apple-mobile-web-app-title",
  "apple-mobile-web-app-status-bar-style",
  "format-detection",
  "robots",
  "referrer",
];

type Case = {
  html: string;
  /** The names this document states twice. */
  restated: string[];
  /** What the browser is left with, and whether it is cover. */
  covers: boolean;
  /** The first viewport tag's own reading, which a first-wins parser would return. */
  firstViewport: Record<string, string> | null;
};

/**
 * Dozens of heads, some clean, some restating a fact — and the viewport
 * restatements deliberately drop `viewport-fit`, because that is the exact
 * shape of the bug: the second tag is not wrong about anything, it is silent,
 * and silence is what wins.
 */
function corpus(): Case[] {
  const r = rng(20260818);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const out: Case[] = [];
  for (let i = 0; i < 64; i++) {
    // Every name gets its turn at being the restated one, so no fact in a real
    // head is exercised only by luck of the seed.
    const spotlight = NAMES[i % NAMES.length];
    const names = NAMES.filter((n) => n === spotlight || r() < 0.6);
    if (!names.includes("viewport")) names.unshift("viewport");
    const content = (n: string) =>
      n === "viewport"
        ? `width=device-width, initial-scale=1, viewport-fit=cover`
        : `${pick(["yes", "no", "black-translucent", "index, follow", "telephone=no"])} ${i}`;
    const tags = names.map((n) => `<meta name="${n}" content="${content(n)}"/>`);
    const clean = r() < 0.45;
    const restated: string[] = [];
    if (!clean) {
      restated.push(spotlight);
      // Half of the dirty documents restate the viewport specifically: it is
      // the fact whose second statement costs something, so it needs a crowd
      // of its own rather than whatever the spotlight happens to land on.
      if (r() < 0.5) restated.push("viewport");
      if (r() < 0.35) restated.push(pick(names));
      for (const n of [...new Set(restated)]) {
        // A restatement that is silent rather than contradictory — Next's own
        // default viewport, and the reason this defect reads as harmless.
        tags.push(
          n === "viewport"
            ? `<meta name="viewport" content="width=device-width, initial-scale=1"/>`
            : `<meta name="${n}" content="${content(n)}"/>`,
        );
      }
    }
    out.push({
      html: `<!doctype html><html><head><meta charSet="utf-8"/><meta property="og:title" content="s ${i}"/>${tags.join("")}</head><body>${i}</body></html>`,
      restated: [...new Set(restated)].sort(),
      covers: !restated.includes("viewport"),
      firstViewport: { width: "device-width", "initial-scale": "1", "viewport-fit": "cover" },
    });
  }
  return out;
}

const CASES = corpus();

test("the corpus is dozens of distinct heads, and both classes are crowded", () => {
  assert.equal(CASES.length, 64);
  assert.equal(new Set(CASES.map((c) => c.html)).size, 64, "duplicate documents prove nothing twice");
  const dirty = CASES.filter((c) => c.restated.length > 0);
  assert.ok(dirty.length >= 20, `only ${dirty.length} documents restate anything`);
  assert.ok(CASES.length - dirty.length >= 15, "too few clean documents to catch a rule that reports everything");
  const broken = CASES.filter((c) => !c.covers);
  assert.ok(broken.length >= 15, `only ${broken.length} documents lose cover`);
  assert.ok(broken.length <= 55, "a corpus where everything is broken cannot discriminate");
  for (const n of NAMES) {
    assert.ok(CASES.some((c) => c.restated.includes(n)), `${n} is never restated anywhere in the corpus`);
  }
});

test("restatedHeadFacts names every fact stated twice, and no fact stated once", () => {
  for (const c of CASES) {
    assert.deepEqual(restatedHeadFacts(c.html), c.restated, c.html);
  }
});

test("a head is read by its last word on a name, not its first", () => {
  for (const c of CASES) {
    const eff = effectiveViewport(c.html);
    assert.ok(eff);
    if (c.restated.includes("viewport")) {
      // The discrimination that matters: neither the first tag's reading nor a
      // merge of the two. A parser doing either would report cover here, and
      // would have called the shipped bug correct.
      assert.equal(eff["viewport-fit"], undefined, "the earlier tag's viewport-fit survived");
      assert.notDeepEqual(eff, c.firstViewport);
    } else {
      assert.deepEqual(eff, c.firstViewport);
    }
    assert.equal(eff["width"], "device-width");
  }
});

test("coversTheSafeArea is true exactly when the last viewport tag says cover", () => {
  for (const c of CASES) assert.equal(coversTheSafeArea(c.html), c.covers, c.html);
  assert.equal(effectiveViewport("<head><meta name=\"robots\" content=\"noindex\"/></head>"), null);
  assert.equal(coversTheSafeArea("<head></head>"), false);
});

test("headMetas reads named metas and leaves the rest of the head alone", () => {
  const names = headMetas(CASES[0].html).map((m) => m.name);
  assert.ok(!names.includes("og:title"), "a property= tag is not a name= fact");
  assert.ok(names.every((n) => NAMES.includes(n)), names.join(","));
  assert.deepEqual(
    headMetas(`<meta name='viewport' content='width=device-width'><meta NAME="Robots" CONTENT="noindex">`),
    [{ name: "viewport", content: "width=device-width" }, { name: "robots", content: "noindex" }],
    "single quotes and shouted attributes are still statements",
  );
});

test("the root layout states its viewport through the Metadata API, in cover", () => {
  const layout = withoutComments(src("app/layout.tsx"));
  assert.match(layout, /export const viewport: Viewport = \{/, "app/layout.tsx exports no viewport");
  assert.match(layout, /viewportFit:\s*"cover"/, "the viewport export does not ask for cover");
  assert.match(layout, /width:\s*"device-width"/);
  assert.match(layout, /initialScale:\s*1/);
});

test("no file in the app hand-writes a <meta> into its JSX", () => {
  const offenders = sources()
    .filter(([rel]) => rel.endsWith(".tsx"))
    .filter(([rel, text]) => {
      const code = withoutComments(text);
      // One exception, and for one tag written one way: app/global-error.tsx
      // replaces the root layout, so Next emits no head for it to compete
      // with — and the layout's color-scheme meta is gone exactly when this
      // screen is up. Anything else it writes is an offence like any other.
      if (rel === "app/global-error.tsx") {
        return /<meta\b/.test(code.replace('<meta name="color-scheme" content="dark" />', ""));
      }
      return /<meta\b/.test(code);
    })
    .map(([rel]) => rel);
  assert.deepEqual(
    offenders,
    [],
    "a hand-written head tag does not add to what Next emits for the same name — it competes with it",
  );
});

test("cover is load-bearing: the CSS that depends on it is still there", () => {
  // Through the stripper: a rule that has been commented out is not a rule
  // this page is laid out by.
  const css = withoutCssComments(src("app/globals.css"));
  for (const v of ["--safe-top", "--safe-bottom", "--safe-left", "--safe-right"]) {
    assert.ok(css.includes(`${v}: env(safe-area-inset-`), `${v} is not an inset any more`);
  }
  const consumers = sources()
    .filter(([, text]) => /var\(--safe-bottom\)|env\(safe-area-inset-/.test(text))
    .map(([rel]) => rel);
  assert.ok(consumers.length >= 2, `only ${consumers.length} module reads the safe area: ${consumers}`);
  assert.ok(
    (css.match(/var\(--safe-bottom\)/g) ?? []).length >= 2,
    "no rule pads itself with the bottom inset any more",
  );
  assert.match(withoutComments(src("app/layout.tsx")), /statusBarStyle:\s*"black-translucent"/);
});

/**
 * The built pages, which are the only witness for anything Next merges — but
 * only when they are newer than the layout they were built from. A stale
 * .next/ is not evidence about this source tree, and failing on one would be
 * failing on the order somebody ran two commands in.
 */
const BUILT = join(ROOT, ".next/server/app");
const built = () => {
  if (!existsSync(BUILT)) return [];
  const layoutAt = statSync(join(ROOT, "app/layout.tsx")).mtimeMs;
  return readdirSync(BUILT)
    .filter((f) => f.endsWith(".html"))
    .filter((f) => statSync(join(BUILT, f)).mtimeMs > layoutAt)
    .map((f) => [f, readFileSync(join(BUILT, f), "utf8")] as [string, string]);
};

test("every built page states each head fact once, in cover", () => {
  const pages = built();
  for (const [name, html] of pages) {
    assert.deepEqual(restatedHeadFacts(html), [], `${name} states a fact twice`);
    // app/global-error.tsx renders its own <html> and never reaches the root
    // layout, so it takes Next's default viewport and cannot be in cover. What
    // it can still be is stated once.
    if (name === "_global-error.html") continue;
    assert.ok(coversTheSafeArea(html), `${name}: ${JSON.stringify(effectiveViewport(html))}`);
  }
});
