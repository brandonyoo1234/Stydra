/**
 * Every route this app writes down is a page that exists.
 *
 * Nothing checked that. A URL is a string, so a typo, a renamed directory or a
 * page that was planned and never built all typecheck, lint, build and deploy,
 * and the first report is a student on a 404.
 *
 * One had been shipping for months. `NAV_ITEMS` in app/loading-wrapper.tsx put
 * a "Quiz" tab in the mobile bottom bar pointing at `/quiz`, and `app/quiz`
 * holds only `[id]/` — a quiz is always a quiz *of a pack*. So one of the four
 * tabs every signed-in student sees on a phone opened a 404, from the day the
 * bar shipped. `/quiz` was in PROTECTED_ROUTES the whole time, and the guard on
 * that list passed it: the gate matches a route's children, which is right for
 * a gate and useless for a link.
 *
 * Two hand-written lists carry the same risk with no UI to notice it in.
 * PUBLIC_PAGES is submitted to Google, where a 404 is an error against the
 * property rather than a page. SIBLINGS in components/UseCasePage.tsx is the
 * cross-link between the search landing pages, whose entire job is catching a
 * stranger who has never heard of Stydra.
 *
 * And four links are `#fragment`s whose target `id` lives in a different file
 * from the CTA — `/#pricing` is written on `/vs/turbolearn` and both use-case
 * CTAs, and the section it scrolls to is in app/landing-page.tsx. Renaming that
 * section silently turns the conversion links on the funnel's landing pages
 * into links that go nowhere.
 *
 * Only literal paths are checked. `/pack/${id}` is a template and its shape is
 * the route's; what this catches is the half that was written by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { sources, src, routesOnDisk, skipString, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { PUBLIC_PAGES } from "../lib/public-pages";

const ROOT = join(import.meta.dirname, "..");
const ROUTES = routesOnDisk();

/** Does `path` name a page? `[id]` matches one segment, as Next resolves it. */
function resolves(path: string): boolean {
  return ROUTES.some((route) =>
    route === path ||
    (route.includes("[") &&
      new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(path))
  );
}

/**
 * Every absolute path written as a literal, as [path, the files writing it].
 *
 * `href: "…"` is in here for the two arrays — SIBLINGS and NAV_ITEMS — that
 * hold their links as data rather than as JSX, which is exactly why a grep for
 * `href="/quiz"` found nothing while the tab was broken.
 */
function writtenPaths(): Map<string, Set<string>> {
  const patterns = [
    /href="(\/[^"]*)"/g,
    /href=\{"(\/[^"]*)"\}/g,
    /href: "(\/[^"]*)"/g,
    /\.(?:push|replace)\("(\/[^"]*)"/g,
    /redirect\("(\/[^"]*)"/g,
  ];
  const found = new Map<string, Set<string>>();
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const pattern of patterns) {
      for (const m of code.matchAll(pattern)) {
        // A query or a fragment is not part of the route: /auth?redirect=/claim
        // and /#pricing both resolve to a page named by what comes first.
        const path = m[1].split(/[?#]/)[0] || "/";
        if (!found.has(path)) found.set(path, new Set());
        found.get(path)!.add(rel);
      }
    }
  }
  return found;
}

const WRITTEN = writtenPaths();

// ── the links ──────────────────────────────────────────────────────────────

test("every path written by hand is a page or a file that exists", () => {
  const dead: string[] = [];
  for (const [path, files] of WRITTEN) {
    // Anything with an extension is a file served out of public/, not a route:
    // the favicon and the apple-touch icon are both written this way, and a
    // missing one is a 404 on every page in the app rather than on one.
    const asset = /\.[a-z0-9]+$/i.test(path);
    const ok = asset ? existsSync(join(ROOT, "public", path.slice(1))) : resolves(path);
    if (!ok) dead.push(`${path} ← ${[...files].sort().join(", ")}`);
  }
  assert.deepEqual(dead.sort(), [], "these links go nowhere");
});

test("the sweep for those links actually finds them", () => {
  // A guard that scans nothing passes. These are the counts at the time it was
  // written; the floor is what stops a broken pattern from going quiet.
  assert.ok(WRITTEN.size >= 25, `only found ${WRITTEN.size} distinct paths`);
  assert.ok(WRITTEN.has("/try"), "the demo link is the one every public page carries");
  assert.ok(WRITTEN.has("/quiz"), "the nav tab that was a 404 is written as data, not JSX");
});

test("the bottom nav's tabs all open a page", () => {
  // Stated on its own because this is the one that shipped broken, and because
  // the failure above would name a path without naming the bar it is in.
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  const items = [...code.matchAll(/\{ href: "(\/[^"]*)", icon:/g)].map((m) => m[1]);
  assert.ok(items.length >= 5, `only parsed ${items.length} nav items`);
  for (const href of items) assert.ok(resolves(href), `the bottom nav's ${href} tab is a 404`);
});

// ── the two lists nothing renders a 404 for ────────────────────────────────

test("every page submitted to Google is a page", () => {
  for (const { path } of PUBLIC_PAGES) {
    assert.ok(resolves(path), `${path} is in the sitemap and has no page`);
    // And a concrete one. `/pack/[id]` would resolve, and submitting a route
    // pattern as a URL is a 404 the moment a crawler asks for it literally.
    assert.ok(!path.includes("["), `${path} is a route pattern, not a URL`);
  }
});

test("every cross-link between the landing pages is a page", () => {
  const code = withoutComments(src("components/UseCasePage.tsx"));
  const list = code.match(/const SIBLINGS = \[[\s\S]*?\n\];/);
  assert.ok(list, "SIBLINGS moved — the cross-links are no longer where this reads them");
  const hrefs = [...list[0].matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 5, `only parsed ${hrefs.length} siblings`);
  for (const href of hrefs) assert.ok(resolves(href), `SIBLINGS links ${href}, which has no page`);
});

// ── the fragments ──────────────────────────────────────────────────────────

/**
 * Where a fragment can land, which is not the same question as "is that string
 * in the file".
 *
 * This is the guard that should have caught the footer's "How it works" and
 * didn't. Both halves of that link were written down — `href="#how"` in the
 * footer, `id="how"` twelve hundred lines up — and a scan comparing the two
 * sets said the link resolved. It didn't. The `id` sat on the scroll-scrubbed
 * story, which is `hidden lg:block`: below 1024px that element has
 * `display:none`, no box, and nothing for the browser to scroll to. The visible
 * copy of the same content took `id={reduced ? "how" : "how-mobile"}` — an id
 * built by a ternary, which a search for `id="…"` cannot see at all. So a
 * visitor on a phone tapped the footer link, the URL bar gained `#how`, and the
 * page did not move; `scroll-behavior: smooth` meant there wasn't even a jump
 * to explain it, and the numbered steps they were reaching for were on screen
 * the whole time under a different name.
 *
 * A link with no target at the width its reader is holding is a dead link. So
 * an id only counts here if it is written as a literal — a conditional one is a
 * target only at whichever setting it happens to take — and if nothing between
 * it and the page hides it at a breakpoint. Tailwind spells that `hidden`,
 * `lg:hidden`, `hidden xl:flex`: each of them is `display:none` at some width,
 * and each of those widths is somebody.
 */
type Target = {
  id: string;
  line: number;
  /** The `hidden` classes on this element or any element containing it. */
  hiddenBy: string[];
  /** `id="how"`, not `id={…}`. */
  literal: boolean;
};

/**
 * Every id in `code`, with what hides it, by walking the JSX with a stack.
 *
 * A stack rather than a regex because the class that hides an element is
 * usually on an ancestor rather than on the element carrying the id — the
 * landing page's desktop story is one `hidden lg:block` div wrapping several
 * sections. Strings are stepped over so a `<` inside one can't unbalance the
 * walk, and `balanced` reports whether it stayed in step: a walk that lost the
 * thread would otherwise quietly hand back the wrong ancestors and pass.
 */
function targetsIn(code: string): { targets: Target[]; balanced: boolean; strings: [number, number][] } {
  const stack: string[][] = [];
  const targets: Target[] = [];
  const strings: [number, number][] = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(code, i);
      strings.push([i, end]);
      i = end;
      continue;
    }
    if (c !== "<") continue;
    const next = code[i + 1] ?? "";
    // `Record<string, x>` and `useState<Foo>` are type arguments, not tags. A
    // closing tag is exempt from that check: JSX text ends in a letter or a
    // digit as often as not, and `4</p>` would read as a generic.
    if (next !== "/" && /[A-Za-z0-9_$)\]]/.test(code[i - 1] ?? " ")) continue;
    if (next === "/") {
      stack.pop();
      i = code.indexOf(">", i);
      continue;
    }
    if (next === ">") { stack.push([]); i++; continue; } // <>…</>
    if (!/[A-Za-z]/.test(next)) continue;
    const end = tagEnd(code, i);
    const text = code.slice(i, end);
    // `hidden`, `lg:hidden`, `max-sm:hidden` — including the ones inside a
    // template literal's `${…}`, which is where the responsive half of this
    // page's classes are written.
    const hidden = [...text.matchAll(/(?:^|[\s"'`{])((?:[a-z0-9-]+:)*hidden)(?=[\s"'`}])/g)].map((m) => m[1]);
    const line = code.slice(0, i).split("\n").length;
    const above = stack.flat();
    const literal = /\sid="([^"]+)"/.exec(text);
    if (literal) targets.push({ id: literal[1], line, hiddenBy: [...above, ...hidden], literal: true });
    else if (/\sid=\{/.test(text)) {
      // Every string the expression could evaluate to, so the failure can name
      // the id somebody meant to link to rather than only its absence.
      for (const m of text.slice(text.indexOf("id={")).matchAll(/"([^"]+)"/g)) {
        targets.push({ id: m[1], line, hiddenBy: [...above, ...hidden], literal: false });
      }
    }
    if (!text.endsWith("/>")) stack.push(hidden);
    i = end - 1;
  }
  return { targets, balanced: stack.length === 0, strings };
}

/** Cached, because two of the tests below ask the same files the same question. */
const scanned = new Map<string, ReturnType<typeof targetsIn> & { code: string; html: Set<string> }>();

function scan(rel: string, raw?: string) {
  const hit = scanned.get(rel);
  if (hit) return hit;
  const code = withoutComments(raw ?? src(rel));
  const out = targetsIn(code);
  // /privacy and /terms are a policy document pasted in as HTML and handed to
  // `dangerouslySetInnerHTML`, so their forty section ids live inside a
  // template literal the walk above steps over. That document has no
  // breakpoints in it — the assertion below this one is what keeps that true —
  // so an id inside a string is a target, and the walk is only asked about the
  // markup it can actually see.
  const html = new Set<string>();
  for (const m of code.matchAll(/id="([^"]+)"/g)) {
    if (out.strings.some(([a, b]) => m.index > a && m.index < b)) html.add(m[1]);
  }
  const full = { ...out, code, html };
  scanned.set(rel, full);
  return full;
}

/** The ids in a file a fragment can actually land on, at every width. */
function liveIds(rel: string, raw?: string): Set<string> {
  const { targets, html } = scan(rel, raw);
  const live = targets.filter((t) => t.literal && t.hiddenBy.length === 0).map((t) => t.id);
  return new Set([...live, ...html]);
}

/** Why a fragment is dead, for the failure message. */
function whyDead(rel: string, id: string): string {
  const { targets } = scan(rel);
  const near = targets.filter((t) => t.id === id);
  if (near.length === 0) return `${rel}: #${id} — nothing here carries that id`;
  return near
    .map((t) => `${rel}:${t.line}: #${id} — ${t.literal ? `hidden by ${t.hiddenBy.join(" ")}` : "the id is built by a condition"}`)
    .join("; ");
}

test("every link to a section on the homepage lands on one", () => {
  // `/#pricing` is written on /vs/turbolearn and twice on every use-case page.
  // The section is in app/landing-page.tsx, which renders `/`, so renaming it
  // there breaks the conversion link on all four pages and nowhere else.
  const home = liveIds("app/landing-page.tsx");
  const dead: string[] = [];
  for (const [rel, raw] of sources()) {
    for (const m of withoutComments(raw).matchAll(/href="\/#([^"]+)"/g)) {
      if (!home.has(m[1])) dead.push(`${rel}: /#${m[1]} — ${whyDead("app/landing-page.tsx", m[1])}`);
    }
  }
  assert.deepEqual(dead.sort(), [], "no section a visitor can reach on the homepage carries that id");
});

test("every link to a section of the page you're on lands on one", () => {
  const dead: string[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const ids = liveIds(rel, raw);
    for (const m of withoutComments(raw).matchAll(/href="#([^"]+)"/g)) {
      // The skip link is the exception, and deliberately: it targets the
      // `id="main"` that every screen's own <main> carries, not the wrapper's.
      if (m[1] === "main") continue;
      if (!ids.has(m[1])) dead.push(whyDead(rel, m[1]));
    }
  }
  assert.deepEqual(dead.sort(), [], "at some width this link has nowhere to go");
});

test("the walk that decides that is reading the markup, not guessing at it", () => {
  // Three ways this guard could pass by not looking: a walk that fell out of
  // step with the tags and reported the wrong ancestors, a file whose ids it
  // stopped finding, and a rule that no longer recognises what hiding looks
  // like. The last one is checked on fixtures, because the tree is supposed
  // not to contain the shape.
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    assert.ok(scan(rel, raw).balanced, `${rel}: the JSX walk ended mid-element, so its ancestors are guesses`);
  }
  const home = liveIds("app/landing-page.tsx");
  for (const id of ["how", "toolkit", "pricing", "faq"]) {
    assert.ok(home.has(id), `the landing page's #${id} stopped being somewhere a visitor can land`);
  }
  assert.ok(liveIds("app/privacy/page.tsx").size >= 15, "the policy's section ids stopped being found");

  const hiddenTarget = '<div id="how" className="hidden lg:block"><section id="rows">x</section></div>';
  assert.deepEqual([...liveIds("fixture:hidden", hiddenTarget)], [],
    "an id inside a `hidden lg:block` wrapper is being counted as somewhere a visitor can land");
  const conditional = '<section id={reduced ? "how" : "how-mobile"} className="scroll-mt-20">x</section>';
  assert.deepEqual([...liveIds("fixture:ternary", conditional)], [],
    "an id built by a ternary is being counted as a target");
  const plain = '<div id="how" className="scroll-mt-20"><div className="lg:hidden">x</div></div>';
  assert.deepEqual([...liveIds("fixture:plain", plain)], ["how"],
    "an anchor on an element that is always in the layout is a real target");
});

test("the fragment sweep finds the nav and the policy contents", () => {
  const nav = [...withoutComments(src("app/landing-page.tsx")).matchAll(/href="#([^"]+)"/g)];
  assert.ok(nav.length >= 8, `only found ${nav.length} anchors on the landing page`);
  const policy = [...withoutComments(src("app/privacy/page.tsx")).matchAll(/href="#([^"]+)"/g)];
  assert.ok(policy.length >= 15, `only found ${policy.length} anchors in the privacy contents`);
});

// ── the picker that closed the 404 ─────────────────────────────────────────

test("the quiz picker does not offer a quiz on a pack with no cards", () => {
  // The quiz prompt is every card joined into one string, so an empty pack asks
  // the model about nothing — a request that spends the student's quota and can
  // only come back with no questions. Both places offering a quiz check first.
  const picker = withoutComments(src("app/quiz/page.tsx"));
  assert.match(picker, /count === 0 \?/, "the picker links every pack again, empty or not");
  assert.match(picker, /href=\{`\/quiz\/\$\{pack\.id\}`\}/);
  const pack = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.match(
    pack,
    /flashcards\.length > 0 && \(\s*<Link href=\{`\/quiz\/\$\{id\}`\}/,
    "the pack screen's quiz button no longer checks it has cards to quiz on",
  );
});
