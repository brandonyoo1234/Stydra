/**
 * The way in that isn't a signup form.
 *
 * `/try` is the whole argument against TurboLearn: you can watch this thing
 * work on your own notes before you tell it your email. That only counts if a
 * stranger can find it, and the homepage — the one page most of them arrive on
 * — had 28 links, 7 of them to `/auth` and exactly one to `/try`, 8,080 pixels
 * down a 12,706-pixel page. The hero's second button, the slot that exists for
 * somebody not ready to hand over an email, pointed at `#how`: three paragraphs
 * about the product, three inches under a nav link that already said "How it
 * works".
 *
 * What makes that a bug rather than a preference is that every other public
 * entry point already knew better. `components/UseCasePage.tsx` puts `/try` in
 * the hero of all three search pages and in the nav above them; `/vs/turbolearn`
 * carries the same nav. The homepage was the odd one out, and it is the one
 * with the traffic.
 *
 * So, the rule: **a page a stranger can land on offers the demo.** Read off
 * `PUBLIC_PAGES` rather than a list kept here, so a page written next month is
 * in scope the day it is submitted to the sitemap.
 *
 * Not "offers it instead of signup" — both buttons stay in the hero. Which one
 * leads is a product decision and has moved: signup led once, on the grounds
 * that an anonymous run spends tokens against no account, and the demo leads
 * now (MILLION-PLAN activation#0), because paid visitors met the signup button
 * first and built nothing. The rule here is only that the demo exists and can
 * be found without scrolling past the whole page to reach it, and that the
 * signup is still one button beside it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { withoutComments } from "./strip-comments";
import { src, block } from "./source-scan";
import { PUBLIC_PAGES } from "../lib/public-pages";

/**
 * A link to the demo, in either of the two spellings this codebase writes one:
 * a JSX attribute, and the `href:` field of the `HERO` table that
 * `components/UseCasePage.tsx` renders its two buttons from. Matching only the
 * first would read the three search pages as offering nothing, on the strength
 * of a hero built out of data instead of markup.
 */
const DEMO = /href[=:]\s*"\/try"/;
const demoLinks = (code: string) => code.match(new RegExp(DEMO, "g")) ?? [];

/**
 * The pages exempt from the rule, and why.
 *
 * Both are reached from a footer by somebody who already decided to read the
 * small print. Neither uses `MarketingNav` — they draw their own header from
 * `NavLogo` — and a "Try it free" button beside a privacy policy is the kind of
 * thing that makes the policy less believable, not the demo more findable.
 */
const NOT_A_LANDING_PAGE = new Set(["/privacy", "/terms"]);

/**
 * Every source file a route's markup is actually made of.
 *
 * One level of local imports, which is exactly the depth that matters here:
 * `app/page.tsx` is a metadata shell around `./landing-page`, and all four of
 * the other marketing routes hand their chrome to `@/components/UseCasePage`.
 * A link that lives in a shared nav is still a link on the page, and reading
 * only the route file would miss it.
 */
function filesFor(path: string): string[] {
  const entry = path === "/" ? "app/page.tsx" : `app${path}/page.tsx`;
  const out = [entry];
  for (const m of withoutComments(src(entry)).matchAll(/\bfrom\s+"(@\/[^"]+|\.[^"]+)"/g)) {
    const spec = m[1];
    const base = spec.startsWith("@/") ? spec.slice(2) : normalize(join(dirname(entry), spec));
    for (const ext of [".tsx", ".ts"]) {
      if (existsSync(join(import.meta.dirname, "..", base + ext))) out.push(base + ext);
    }
  }
  return out;
}

test("every public page a stranger lands on offers the demo", () => {
  const offenders: string[] = [];
  for (const { path } of PUBLIC_PAGES) {
    if (path === "/try" || NOT_A_LANDING_PAGE.has(path)) continue;
    const files = filesFor(path);
    if (!files.some((f) => DEMO.test(src(f)))) {
      offenders.push(`${path} (${files.join(", ")}) never links to /try`);
    }
  }
  assert.deepEqual(offenders, [],
    "a visitor who isn't ready to hand over an email has nothing to press on this page");
});

test("the homepage offers the demo before it explains itself", () => {
  const code = withoutComments(src("app/landing-page.tsx"));
  const demo = code.search(DEMO);
  const explainer = code.indexOf('id="how"');

  assert.ok(demo >= 0, "the landing page stopped linking to /try entirely");
  assert.ok(explainer >= 0, "the #how section moved — this test measures against it");
  // The hero, in the only terms a file of text can express it: above the
  // section that explains the product. Somebody who needs convincing is
  // deciding in the first screenful, and prose is not what convinces them.
  assert.ok(demo < explainer,
    "the first /try link is below the explainer — that is where it was when nobody found it");

  // Both roads out of the hero, and they go to different places. The bug was a
  // second button that led back into the same page.
  const hero = code.slice(0, explainer);
  // `signupPath()`, not a bare `/auth`. This read `href="/auth"` once, and the
  // link that satisfied it was the nav's *Log in* — so the assertion held
  // while saying nothing at all about the button it was named for.
  assert.ok(hero.includes("href={signupPath()}"), "the hero stopped asking for the signup");
  assert.ok(DEMO.test(hero), "the hero stopped offering the demo");
});

test("the use-case heroes still point at the demo", () => {
  // The precedent the homepage was held to. Every one of the three search pages
  // offers `/try` as one of its two hero buttons — which one depends on what
  // the page's headline promised you can hand over (a PDF page can't lead with
  // a demo that only takes pasted text), so either slot counts.
  const source = withoutComments(src("components/UseCasePage.tsx"));
  // Each entry bounded by its own braces rather than by a character count: the
  // three of them are ~200 characters each, and a window wide enough for one
  // reads into the next, which is a test that passes on its neighbour's link.
  const table = block(source, source.indexOf("= {", source.indexOf("const HERO")) + 2);
  for (const input of ["text", "pdf", "youtube"]) {
    const at = table.indexOf(`${input}: {`);
    assert.ok(at >= 0, `the HERO table lost its ${input} entry`);
    assert.ok(DEMO.test(block(table, table.indexOf("{", at))),
      `${input} offers neither of its hero buttons to the demo`);
  }
  // Two spellings, and the nav's is the one the coverage test above reads on
  // the three pages whose heroes are a table rather than markup.
  assert.ok(source.includes('href="/try"'), "MarketingNav stopped carrying the demo link");
});

test("the homepage offers the demo more than once", () => {
  // Not a target to hit: four is what was there when the rule was written —
  // hero, the honest-proof section, the closing CTA, the footer. A page this
  // long has more than one moment where somebody decides they've read enough,
  // and the count is here so that deleting three of the four is a failure
  // rather than a diff nobody reads.
  const n = demoLinks(withoutComments(src("app/landing-page.tsx"))).length;
  assert.ok(n >= 4, `only ${n} /try links on the homepage — it had 1 before task #158`);
});

test("the homepage's glowing buttons open the demo, and signup is the quieter one", () => {
  // activation#0: the demo leads. Emphasis read as markup, which is what a file
  // of text can say about it: every link written as a `btn-glow` goes to /try —
  // the nav, the hero and the closing call to action — and since w69 the hero
  // and the closing section hold that one button and no second signup button
  // beside it (signup is at the demo's end, and in the nav). The pricing cards
  // pick their class from `p.highlight`, so the regex does not reach them: the
  // highlighted plan's button glows by design, and sells a plan, not the demo.
  const code = withoutComments(src("app/landing-page.tsx"));
  const glows = [...code.matchAll(/<Link\s+href=(\{[^}]*\}|"[^"]*")\s+className="btn-glow/g)];
  assert.ok(glows.length >= 3, `only ${glows.length} glowing links — the nav, hero and closing CTA each had one`);
  for (const m of glows) {
    assert.equal(m[1], '"/try"', `a glowing button leads somewhere other than the demo: ${m[1]}`);
  }
  const ghosts = code.match(/<Link\s+href=\{signupPath\(\)\}\s+className="btn-ghost/g) ?? [];
  assert.equal(ghosts.length, 0, "a second signup button is back beside the hero's or the closing section's one button");
});

test("the paid plans' buttons remember the plan through signup", () => {
  // monetization#3: "Get Pro" used to drop the buyer at onboarding, with no way
  // back to the price they had just chosen.
  const code = withoutComments(src("app/landing-page.tsx"));
  // With the period: the cards quote the month, as the translated ones do below.
  assert.match(code, /href: signupPath\("\/upgrade\?plan=pro&billing=monthly"\)/, "the Pro card forgot the plan or the month");
  assert.match(code, /href: signupPath\("\/upgrade\?plan=max&billing=monthly"\)/, "the Max card forgot the plan or the month");
  // And the nine translated homepages, whose cards are markup rather than a table.
  const localized = withoutComments(src("components/LocalizedLanding.tsx"));
  // They carry the period too — these cards quote the month, and /upgrade opens
  // on the year unless told otherwise (tests/billing-through-signup.test.ts).
  assert.match(localized, /href=\{signupPath\("\/upgrade\?plan=pro&billing=monthly"\)\}/, "a translated Pro card forgot the plan");
  assert.match(localized, /href=\{signupPath\("\/upgrade\?plan=max&billing=monthly"\)\}/, "a translated Max card forgot the plan");
});
