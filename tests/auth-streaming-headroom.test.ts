/**
 * The rule: /auth's email field is sent inside React's first progressive
 * chunk, in place, in the prerendered HTML.
 *
 * w25 made /auth's form prerender so a Slow 4G reader could type at ~2 s
 * instead of at hydration, ~10 s. That only holds while the page's Suspense
 * boundary goes out inline. The count React keeps for that decision is
 * 12,800 bytes (tests/streaming-headroom.ts has the lines), and the page is
 * one boundary — so a few more first-paint strings, a bigger hint, a longer
 * inline script in the layout's <head>, and the whole form moves into a
 * hidden `<div id="S:0">` at the end of the document, where it waits for a
 * script. Nothing in a type check, a lint, or the page's own tests notices;
 * the HTML still contains every word.
 *
 * This reads the real build, so it is a check on the build this tree just
 * made: it runs when .next/server/app/auth.html is newer than every source it
 * could have been built from, and says it skipped otherwise. `npm run build`
 * comes before `npm test` in the checks. The pieces it reads the build with
 * are tested here on documents written by hand, so they run every time.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  PROGRESSIVE_CHUNK_SIZE,
  OUTLINE_ELIGIBLE_OVER,
  boundaries,
  countedBytes,
  enclosing,
  shellEnd,
  type Boundary,
} from "./streaming-headroom";

const ROOT = join(import.meta.dirname, "..");
const BUILT = join(ROOT, ".next/server/app/auth.html");
const EMAIL = 'id="email"';
const bytes = (s: string) => Buffer.byteLength(s, "utf8");

/**
 * The page's fallback is `AuthLoading` in app/auth/page.tsx: the same
 * `AuthChrome` the page renders, around one "Loading…" paragraph. It is never
 * sent when the page goes out inline, but React rendered and counted it, so
 * it is sized from the chrome the page did send — everything up to and
 * including `<main …>` — plus the closing tags and an allowance for the
 * paragraph, which is 80 bytes in English. The 48 bytes of slack are what make
 * the count err high.
 */
const FALLBACK_BODY_ALLOWANCE = 128;
function authFallback(html: string, b: Boundary): number | null {
  const content = html.slice(b.contentStart, b.contentEnd);
  const chrome = /^<div class="min-h-screen[^>]*>[\s\S]*?<main id="main"[^>]*>/.exec(content);
  if (!chrome) return null;
  return bytes(chrome[0]) + FALLBACK_BODY_ALLOWANCE + bytes("</main></div>");
}

type Reading = {
  count: ReturnType<typeof countedBytes>;
  /** Boundaries around the email field, innermost first. */
  around: Boundary[];
  email: number;
  outlinedAt: number;
  end: number;
};

function read(html: string): Reading {
  const email = html.indexOf(EMAIL);
  const bodyStart = html.indexOf("<body");
  const end = shellEnd(html, bodyStart);
  const list = boundaries(html, bodyStart, end);
  const around = email >= 0 && email < end ? enclosing(list, email) : [];
  const page = around[around.length - 1];
  const count = countedBytes(html, (b) => (page && b.start === page.start ? authFallback(html, b) : null));
  return { count, around, email, outlinedAt: html.indexOf('<div hidden id="S:'), end };
}

/** Where the email field went, in words a failure can use. */
function placement(r: Reading): string | null {
  if (r.email < 0) return "the HTML has no email field at all";
  if (r.outlinedAt >= 0 && r.email > r.outlinedAt) return "the email field is in the outlined content at the end of the document";
  if (r.email >= r.end) return "the email field is after the shell";
  const held = r.around.find((b) => b.kind !== "$");
  if (held) return `the email field is inside a boundary sent as ${held.kind === "$?" ? "pending" : "client-rendered"} (<!--${held.kind}-->)`;
  if (r.around.length === 0) return "the email field is outside every boundary — the page is not where this test thinks it is";
  return null;
}

// ---- The pieces, on documents written by hand ----

const HEAD =
  '<head><meta charSet="utf-8"/><link rel="stylesheet" href="/a.css"/>' +
  '<script src="/a.js" async=""></script><script>var a=1;</script>' +
  '<script src="/p.js" noModule=""></script></head>';
const doc = (body: string, tail = "") =>
  `<!DOCTYPE html><html><head>${HEAD.slice(6)}<body class="x">${body}` +
  '<script>requestAnimationFrame(function(){$RT=performance.now()});</script>' +
  `<script src="/m.js" id="_R_" async=""></script>${tail}</body></html>`;
const CHROME = '<div class="min-h-screen p"><nav>n</nav><main id="main" class="m">';
const pad = (n: number) => "x".repeat(n);

test("the head counts its inline scripts and nothing Next or React hoists", () => {
  const c = countedBytes(doc("<p>hi</p>"), () => null);
  assert.equal(c.head, bytes("<script>var a=1;</script>"));
  assert.equal(c.body, bytes("<p>hi</p>"));
  assert.equal(c.total, c.head + c.body);
});

test("markers and flush templates are not content; a shown fallback is", () => {
  const body =
    '<!--$--><p>in</p><!--/$--><!--$?--><template id="B:0"></template><i>fb</i><!--/$-->' +
    '<!--$!--><template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template><!--/$-->';
  const c = countedBytes(doc(body), () => null);
  assert.equal(c.body, bytes("<p>in</p><i>fb</i>"));
});

test("a boundary owns its content minus the inline boundaries inside it", () => {
  const html = doc(`<!--$-->${CHROME}a<!--$-->bb<!--/$--><!--$?--><template id="B:1"></template>c<!--/$--></main></div><!--/$-->`);
  const list = boundaries(html, html.indexOf("<body"), shellEnd(html, html.indexOf("<body")));
  assert.deepEqual(list.map((b) => [b.kind, b.parent]), [["$", null], ["$", 0], ["$?", 0]]);
  assert.equal(list[0].ownBytes, bytes(`${CHROME}ac</main></div>`));
  assert.equal(list[1].ownBytes, 2);
});

test("the shell ends where React's own scripts or the outlined content begin", () => {
  const html = doc("<p>a</p>", '<div hidden id="S:0"><p>late</p></div>');
  assert.equal(html.slice(shellEnd(html, html.indexOf("<body")), shellEnd(html, html.indexOf("<body")) + 8), "<script>");
  assert.equal(countedBytes(html, () => null).body, bytes("<p>a</p>"));
});

test("a big inline boundary's unsent fallback is counted, and an unknown one is flagged", () => {
  const big = `<!--$-->${CHROME}${pad(OUTLINE_ELIGIBLE_OVER + 1)}<input ${EMAIL}/></main></div><!--/$-->`;
  const r = read(doc(big));
  assert.equal(placement(r), null);
  assert.equal(r.count.fallbacks, bytes(CHROME) + FALLBACK_BODY_ALLOWANCE + bytes("</main></div>"));
  assert.deepEqual(r.count.unsized, []);
  // A second eligible boundary the test cannot size is reported, not ignored.
  const other = read(doc(`<!--$--><section>${pad(OUTLINE_ELIGIBLE_OVER + 1)}</section><!--/$-->${big}`));
  assert.equal(other.count.unsized.length, 1);
  // At or under the threshold React never renders the fallback, so nothing is added.
  const small = read(doc(`<!--$-->${CHROME}<input ${EMAIL}/></main></div><!--/$-->`));
  assert.equal(small.count.fallbacks, 0);
});

test("an outlined page is caught however the markers fall", () => {
  const outlined = doc(
    '<!--$?--><template id="B:0"></template><p>Loading…</p><!--/$-->',
    `<div hidden id="S:0">${CHROME}<input ${EMAIL}/></main></div></div>`,
  );
  assert.match(placement(read(outlined)) ?? "", /outlined content/);
  const pending = doc(`<!--$?--><template id="B:0"></template><input ${EMAIL}/><!--/$-->`);
  assert.match(placement(read(pending)) ?? "", /pending/);
  const loose = doc(`<input ${EMAIL}/>`);
  assert.match(placement(read(loose)) ?? "", /outside every boundary/);
  assert.match(placement(read(doc("<p>no form</p>"))) ?? "", /no email field/);
});

// ---- The figures, read from the React this tree installs ----

const NEXT = join(ROOT, "node_modules/next/dist");
const FIZZ = join(NEXT, "compiled/react-dom/cjs/react-dom-server.node.production.js");
const RUNTIME = join(NEXT, "compiled/next-server/app-page-turbo.runtime.prod.js");

test("12,800 bytes and the 500-byte bar are what the installed React and Next say", () => {
  const fizz = readFileSync(FIZZ, "utf8");
  const size = /this\.progressiveChunkSize\s*=\s*void 0 === progressiveChunkSize \? (\d+) : progressiveChunkSize/.exec(fizz);
  assert.ok(size, "react-dom's request no longer defaults progressiveChunkSize the way tests/streaming-headroom.ts reads it");
  assert.equal(Number(size[1]), PROGRESSIVE_CHUNK_SIZE);
  assert.match(fizz, /flushedByteSize \+ boundary\.byteSize > request\.progressiveChunkSize/);
  assert.equal(Number(/\((\d+) < boundary\.byteSize \|\|/.exec(fizz)?.[1]), OUTLINE_ELIGIBLE_OVER);
  // What the build actually runs is Next's bundled copy; it has to agree.
  const runtime = readFileSync(RUNTIME, "utf8");
  const bundled = [...runtime.matchAll(/this\.progressiveChunkSize=void 0===\w\?(\d+):\w/g)].map((m) => Number(m[1]));
  assert.ok(bundled.length > 0, "Next's page runtime no longer defaults progressiveChunkSize in a form this test can read");
  assert.deepEqual([...new Set(bundled)], [PROGRESSIVE_CHUNK_SIZE]);
  // And Next never hands the page render a size of its own.
  const passing = readdirSync(join(NEXT, "server/app-render"))
    .filter((f) => f.endsWith(".js"))
    .filter((f) => /progressiveChunkSize\s*:/.test(readFileSync(join(NEXT, "server/app-render", f), "utf8")));
  assert.deepEqual(passing, ["make-get-server-inserted-html.js"]);
});

// ---- The build ----

/** The newest source the build could have read. A build older than it is not evidence about this tree. */
function newestSource(): number {
  let newest = 0;
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.(tsx?|css|json)$/.test(name)) newest = Math.max(newest, s.mtimeMs);
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(join(ROOT, dir));
  for (const f of ["next.config.ts", "package.json"]) if (existsSync(join(ROOT, f))) newest = Math.max(newest, statSync(join(ROOT, f)).mtimeMs);
  return newest;
}

test("the built /auth sends its email field inline, inside React's first chunk", (t) => {
  if (!existsSync(BUILT)) return t.skip("no build: run `npm run build` first");
  if (statSync(BUILT).mtimeMs < newestSource()) return t.skip("the build is older than the source; run `npm run build` first");
  const html = readFileSync(BUILT, "utf8");
  const r = read(html);
  const where = placement(r);
  assert.equal(where, null, `/auth's form left the first chunk: ${where}`);
  assert.deepEqual(
    r.count.unsized.map((b) => `${b.kind} at ${b.start}, ${b.ownBytes} bytes`),
    [],
    "an inline boundary big enough to have a rendered fallback that this test cannot size — extend authFallback",
  );
  assert.ok(r.count.fallbacks > 0, "the page's own fallback was not sized: its chrome no longer opens with the min-h-screen div and <main id=\"main\">");
  const headroom = PROGRESSIVE_CHUNK_SIZE - r.count.total;
  t.diagnostic(
    `counted ${r.count.total} of ${PROGRESSIVE_CHUNK_SIZE} bytes (head ${r.count.head}, body ${r.count.body}, unsent fallback ${r.count.fallbacks}); headroom ${headroom}`,
  );
  assert.ok(
    headroom >= 0,
    `/auth counts ${r.count.total} bytes against React's ${PROGRESSIVE_CHUNK_SIZE}: the form is at most ` +
      `${FALLBACK_BODY_ALLOWANCE - 80} bytes from being outlined, and any more puts it there`,
  );
});
