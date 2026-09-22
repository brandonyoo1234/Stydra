/**
 * The app has one address, and it is written down once.
 *
 * It was written down fifteen times. Every copy agreed, so nothing was visibly
 * wrong — and that is the whole shape of this failure: a domain change would
 * come to lib/public-pages.ts, because that is the file the sitemap and robots
 * tests point at, and leave the other fourteen on the old host. Two of those
 * fourteen are not links a reader clicks:
 *
 *  - `metadataBase` in app/layout.tsx is the base every `alternates.canonical`
 *    in the app resolves against. Wrong there is not one wrong canonical, it is
 *    every canonical on the property wrong at once — "Submitted URL not
 *    selected as canonical", sitewide, from a one-line miss.
 *  - the `url` on a JSON-LD node is what tells Google which page the structured
 *    data describes. A url that disagrees with the canonical Google picked is a
 *    documented reason for it to drop the rich result, which on the three
 *    search-intent pages is the entire reason they carry any.
 *
 * Neither shows up in a browser, a typecheck or a build. So the address is read
 * out of `SITE_ORIGIN` here — not spelled — and the tree is held to it.
 *
 * The exemptions below are the point of the file as much as the sweep is. Each
 * one is a place where the address is deliberately still typed out, with the
 * reason it isn't a copy, and pinned by count so a fourth one can't join the
 * three under cover of an entry written for them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { SITE_ORIGIN, canonicalUrl, PUBLIC_PAGES } from "../lib/public-pages";
import { jsonLdForUseCase, type UseCaseContent } from "../components/UseCasePage";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Derived, not typed. Changing the domain changes what this hunts for, so the
 * guard moves with the app instead of outliving it.
 */
const HOST = new URL(SITE_ORIGIN).host;

/** Where the address may still be spelled out, how often, and why. */
const EXEMPT: Record<string, { times: number; why: string }> = {
  "lib/public-pages.ts": {
    times: 1,
    why: "the declaration itself — this is the one home",
  },
  "lib/reminders.ts": {
    times: 1,
    why:
      "the From: address. A mail domain is not the site origin: it is a " +
      "separate DNS record, verified separately in Resend, and it can differ " +
      "from the site's host without either being wrong.",
  },
  "app/privacy/page.tsx": {
    times: 6,
    why:
      "Termly's legal prose. Each of the three is an href beside the same URL " +
      "written out as visible text for the reader; routing the href through " +
      "the helper and leaving the text spelled out is what would let a link " +
      "and its own label disagree. A domain change re-issues this document " +
      "rather than find-and-replacing it.",
  },
};

const occurrences = (code: string) => code.split(HOST).length - 1;

// ── the sweep ──────────────────────────────────────────────────────────────

/** Every source file that spells the host out, comments stripped, and how often. */
function spelledOut(): Map<string, number> {
  const files = sources();
  assert.ok(files.length > 100, `only ${files.length} source files — the walk is not walking`);
  const out = new Map<string, number>();
  for (const [rel, raw] of files) {
    // Comments come out first: app/api/webhooks/lemonsqueezy/route.ts documents
    // the URL to paste into the Lemon Squeezy dashboard, which is a note to a
    // person rather than a URL this app resolves.
    const n = occurrences(withoutComments(raw));
    if (n) out.set(rel, n);
  }
  return out;
}

test("the app's own address is not written down a second time", () => {
  // Set equality, in both directions at once, which is also what stops this
  // passing by looking at nothing: a stray file joins the list and fails, and a
  // sweep that read no files at all comes back missing all three exemptions.
  const found = spelledOut();
  const lines = [...found.keys()]
    .filter((rel) => !(rel in EXEMPT))
    .flatMap((rel) =>
      withoutComments(src(rel))
        .split("\n")
        .flatMap((line, i) => (line.includes(HOST) ? [`${rel}:${i + 1}  ${line.trim().slice(0, 90)}`] : []))
    );
  assert.deepEqual(
    [...found.keys()].sort(),
    Object.keys(EXEMPT).sort(),
    lines.length
      ? `${HOST} is spelled out instead of coming from SITE_ORIGIN:\n  ${lines.join("\n  ")}`
      : "an exemption below outlived the literal it was written for — delete it"
  );
});

test("every exemption spells the address out only as often as it says", () => {
  // The count is what stops a fourth copy joining the three under cover of a
  // reason written for them.
  for (const [rel, { times, why }] of Object.entries(EXEMPT)) {
    const n = occurrences(withoutComments(src(rel)));
    assert.equal(n, times, `${rel} spells out ${HOST} ${n}×, not ${times}× — ${why}`);
  }
});

// ── the base every canonical resolves against ──────────────────────────────

test("metadataBase is the origin the sitemap submits", () => {
  // The single most consequential line in the sweep. Next resolves every
  // `alternates.canonical` and every relative `openGraph.url` in the app
  // against this, so a copy here that drifted would be wrong on every page
  // simultaneously — and each page would still look right on its own.
  const layout = withoutComments(src("app/layout.tsx"));
  assert.match(layout, /metadataBase: new URL\(SITE_ORIGIN\)/);
  const others = sources().filter(
    ([rel, raw]) => rel !== "app/layout.tsx" && withoutComments(raw).includes("metadataBase")
  );
  assert.deepEqual(
    others.map(([rel]) => rel),
    [],
    "a second metadataBase would silently win for the segment under it"
  );
});

// ── the URL a page says it is, in every place it says it ───────────────────

test("the canonical, the sitemap entry and the structured data are one string", () => {
  // Not three strings that happen to match: one call, made three times. The
  // homepage is the case that used to differ — Next resolves `canonical: "/"`
  // to the bare origin while the sitemap submitted a trailing slash.
  for (const { path } of PUBLIC_PAGES) {
    const url = canonicalUrl(path);
    assert.ok(url.startsWith(SITE_ORIGIN), `${path} → ${url} is not on this site`);
    assert.doesNotMatch(url, /\/$/, `${path} → ${url} carries a trailing slash`);
  }
  assert.equal(canonicalUrl("/"), SITE_ORIGIN);
});

/** Enough of a page to build its structured data; the rest is copy. */
const sample = (path: string): UseCaseContent => ({
  path,
  input: "text",
  eyebrow: "e",
  h1: "h",
  intro: "i",
  steps: [{ title: "t", body: "b" }],
  outputs: [{ text: "o" }],
  why: { heading: "w", body: "b" },
  faqs: [{ q: "q", a: "a" }],
  cta: { heading: "c", body: "b" },
  demo: { heading: "d", label: "l", placeholder: "p", note: "n" },
});

test("the structured-data builder hands back the page's canonical, not a copy of it", () => {
  // Called, not scraped: `jsonLdForUseCase` builds the WebPage node for all three
  // search landing pages. Run over every path the site publishes so the root's
  // shape — where the canonical collapses to the bare origin — is covered too.
  for (const { path } of PUBLIC_PAGES) {
    const graph: Record<string, unknown>[] = jsonLdForUseCase(sample(path))["@graph"];
    const page = graph.find((n) => n["@type"] === "WebPage");
    assert.ok(page, `no WebPage node for ${path}`);
    assert.equal(page.url, canonicalUrl(path), `${path}: structured data claims a different URL`);
    assert.equal((page.isPartOf as { url: string }).url, SITE_ORIGIN);
  }
});

test("every page rendering the shared component declares the path it hands it", () => {
  // The canonical lives in the page's `metadata`, the structured data is built
  // from `content.path` a few lines below it, and the two are what the test
  // above assumes are the same string. Nothing but this checks that.
  let checked = 0;
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    if (!/<UseCasePage\b/.test(code)) continue;
    // The canonical is stated as the path handed to `shareMeta`, which builds
    // the `alternates` block and the `og:url` off the one string — see
    // lib/public-pages.ts. A page that still writes `alternates` out by hand is
    // read the old way.
    const canonical =
      code.match(/shareMeta\(\{\s*path:\s*"([^"]+)"/)?.[1] ??
      code.match(/alternates:\s*\{\s*canonical:\s*"([^"]+)"/)?.[1];
    // Anchored at the content object: `shareMeta({ path: … })` above it also
    // matches `path:`, and reading that one would compare the metadata's path
    // with itself.
    const content = code.slice(code.indexOf("UseCaseContent = {"));
    const path = content.match(/^\s*path:\s*"([^"]+)",/m)?.[1];
    assert.ok(canonical, `${rel} renders a use-case page without a canonical`);
    assert.equal(path, canonical, `${rel}: content.path is ${path}, the canonical is ${canonical}`);
    assert.ok(
      PUBLIC_PAGES.some((p) => p.path === canonical),
      `${rel} is a public landing page that the sitemap does not submit`
    );
    checked++;
  }
  assert.ok(checked >= 3, `only found ${checked} use-case pages — the match stopped matching`);
});
