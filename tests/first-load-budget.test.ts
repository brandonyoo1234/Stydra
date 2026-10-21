/**
 * The rule: the four pages a stranger lands on do not ship, in front of their
 * first paint, code they only use after it.
 *
 * `/`, `/try`, `/auth` and `/upgrade` are where adverts, shares and mail put a
 * reader who has never been here, most of them on a phone. Three things were
 * in those pages' first scripts for no first-paint reason:
 *
 *  - `/upgrade` imported the Supabase client at the top of the page and of
 *    the buy button, for a session read in an effect and one in a click
 *    handler: the auth SDK (`GoTrueClient` and the rest, about 60 kB over the
 *    wire) on the one page that names a price, for readers who mostly have no
 *    session. It was 294.5 kB of script against 243.9 for `/`.
 *  - `components/NavLogo.tsx` was the only `next/image` in the app, which put
 *    the image component (`getImgProps`, about 5 kB) on every route, to ask
 *    the optimiser to shrink an 80-142 KB PNG into a 26-56 px box. There is a
 *    6-9 KB WebP of each mark in public/ already.
 *  - `/auth` imported `lib/pending-pack` to read one number in an effect, and
 *    with it the pack-shape validator and the LaTeX cleaner (about 9 kB).
 *
 * The first half of this file reads the source and always runs. The second
 * half reads the build, the way tests/auth-streaming-headroom.test.ts does and
 * on the same terms: under the gate (`STYDRA_GATE=1`, or any CI) a missing or
 * stale build FAILS; anywhere else it skips and leaves a `✖ not run:` line on
 * stderr that the gate's grep keeps.
 *
 * The budgets are what was measured after the fix plus room for an ordinary
 * change, not a target. A page that goes over has usually gained a static
 * import of something it reads in an effect; the failure names the page and
 * the bytes, and `initialScripts` is the list to diff.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

import { sources, src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { THEMES } from "../lib/themes";
import { PENDING_PACK_KEY } from "../lib/webview-prepaint";

const ROOT = join(import.meta.dirname, "..");

// ---- The source ----

/** Modules a file loads when it is itself loaded: `import … from "x"`, `import "x"`, `export … from "x"`; never `import type`. */
function staticImports(source: string): string[] {
  const code = withoutComments(source);
  const out: string[] = [];
  for (const m of code.matchAll(/^\s*(?:import|export)\b(?!\s+type\b)[^;'"`]*?\bfrom\s*["']([^"']+)["']/gm)) out.push(m[1]);
  for (const m of code.matchAll(/^\s*import\s*["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}

/** Modules a file asks for later: `import("x")`. */
function dynamicImports(source: string): string[] {
  return [...withoutComments(source).matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
}

test("the import reader tells a static import from a type, a dynamic one and a comment", () => {
  const sample = [
    'import a from "one";',
    'import { b,\n  c } from "two";',
    'import type { T } from "three";',
    'import "four";',
    'export { d } from "five";',
    '// import e from "six";',
    'const later = () => import("seven");',
    'import { type U, f } from "eight";',
  ].join("\n");
  assert.deepEqual(staticImports(sample), ["one", "two", "five", "eight", "four"]);
  assert.deepEqual(dynamicImports(sample), ["seven"]);
});

test("nothing the app is built from imports next/image", () => {
  const users = sources()
    .filter(([, text]) => [...staticImports(text), ...dynamicImports(text)].some((m) => m === "next/image" || m === "next/legacy/image"))
    .map(([rel]) => rel);
  assert.deepEqual(users, [], "next/image puts its component in every route's first scripts; draw a file from public/ with a plain <img>");
});

test("the nav logo is the theme's 224 px WebP drawn from --logo, with its box and its name", () => {
  const LOGO = withoutComments(src("components/NavLogo.tsx"));
  const box = /<span\b[\s\S]*?\/>/.exec(LOGO)?.[0] ?? "";
  assert.match(box, /backgroundImage: "var\(--logo\)"/, "the logo is not drawn from --logo");
  // The five files --logo names are the themes' logo224, and nothing else.
  const css = withoutCssComments(src("app/globals.css"));
  const named = [...css.matchAll(/--logo:\s*url\('\/([^']+)'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(named, Object.values(THEMES).map((t) => t.logo224).sort(), "--logo and logo224 name different files");
  assert.match(box, /role="img"/);
  assert.match(box, /aria-label="Stydra"/);
  // Both, and on the element itself, so the box is held before the file lands and nothing moves.
  assert.match(box, /width: size,/);
  assert.match(box, /height: size,/);
  assert.match(box, /backgroundSize: "cover"/);
  assert.match(box, /backgroundRepeat: "no-repeat"/);
  assert.match(box, /className="inline-block shrink-0 rounded-md"/);
  assert.doesNotMatch(LOGO, /<img\b|_next\/image|\.logo\b|\.png\b/, "the nav went back to an <img> or the full-size PNG");
});

test("every theme names a 224 px WebP that is on disk and small", () => {
  for (const [name, t] of Object.entries(THEMES)) {
    assert.equal(t.logo224, `${t.logo.replace(/\.png$/, "")}-224.webp`, `${name}: logo224 is not the WebP of its own logo`);
    const file = join(ROOT, "public", t.logo224);
    assert.ok(existsSync(file), `public/${t.logo224} is missing: the ${name} nav would draw a broken image`);
    const head = readFileSync(file);
    assert.equal(head.subarray(0, 4).toString("latin1") + head.subarray(8, 12).toString("latin1"), "RIFFWEBP", `public/${t.logo224} is not a WebP`);
    assert.ok(head.length < 16_000, `public/${t.logo224} is ${head.length} bytes; the nav draws it at 26-56 px`);
  }
});

test("/upgrade and the buy button ask for the Supabase client after paint, never at the top of the file", () => {
  for (const rel of ["app/upgrade/page.tsx", "components/CheckoutLink.tsx"]) {
    const text = src(rel);
    assert.ok(!staticImports(text).includes("@/lib/supabase"), `${rel} imports @/lib/supabase statically: the auth SDK is back in /upgrade's first scripts`);
    assert.ok(staticImports(text).includes("@/lib/supabase-lazy"), `${rel} no longer reads the client through lib/supabase-lazy`);
    assert.ok(!staticImports(text).includes("@supabase/supabase-js"), `${rel} imports the SDK itself`);
  }
});

test("a client that cannot be fetched is an unread session on /upgrade, not a signed-out reader", () => {
  const PAGE = withoutComments(src("app/upgrade/page.tsx"));
  const at = PAGE.indexOf("await loadSupabase()");
  assert.ok(at > 0, "/upgrade no longer awaits loadSupabase()");
  const effect = PAGE.slice(PAGE.lastIndexOf("useEffect(", at), PAGE.indexOf("}, [reloadKey]);", at));
  assert.ok(effect.length > 0, "the load is no longer inside the effect that re-runs on Try again");
  // The catch: the retry screen, never the offer.
  const caught = /try\s*\{\s*supabase = await loadSupabase\(\);\s*\}\s*catch\s*\(\w+\)\s*\{([\s\S]*?)\n {6}\}/.exec(effect)?.[1] ?? "";
  assert.match(caught, /setPlanFailed\(true\)/, "a failed chunk does not put up the retry");
  assert.doesNotMatch(caught, /setSignedOut|setPlan\(/, "a failed chunk is read as an answer about the reader");
  assert.match(caught, /if \(!alive\) return;[\s\S]*setPlanFailed/, "state is set after the page was left");
  // And after the await, before the session is read.
  const after = effect.slice(effect.indexOf(caught) + caught.length);
  assert.match(after, /^\s*\}\s*if \(!alive\) return;\s*const \{ data: userData, error: userError \} = await sharedGetUser\(supabase\);/, "the cancelled guard after the load is gone");
});

test("a buy press with no client goes where a press with no session goes", () => {
  const LINK = withoutComments(src("components/CheckoutLink.tsx"));
  const at = LINK.indexOf("loadSupabase()");
  const handler = LINK.slice(LINK.lastIndexOf("useSingleFlight(", at), LINK.indexOf("} finally {", at));
  assert.match(handler, /const supabase = await loadSupabase\(\)\.catch\(\(\) => null\);/, "a failed chunk throws out of the press and the button does nothing");
  assert.match(handler, /const user = supabase \? \(await supabase\.auth\.getSession\(\)\)\.data\.session\?\.user : undefined;/);
  // One exit for a session, one for none, in that order.
  const paid = handler.indexOf("window.location.href = checkoutUrl(");
  const signIn = handler.indexOf("window.location.href = signInHref(hereNow());");
  assert.ok(paid > 0 && signIn > paid, "the press lost one of its two destinations");
  assert.match(handler.slice(handler.indexOf("if (user) {"), paid), /markUpgradeStarted\(\);[\s\S]*recordCheckout\(/);
});

test("/auth fetches the stash reader in its effect and draws nothing when the fetch fails", () => {
  const text = src("app/auth/page.tsx");
  const chain = ["@/lib/pending-pack", "@/lib/pack-shape", "@/lib/model-json", "@/lib/math-plain"];
  assert.deepEqual(staticImports(text).filter((m) => chain.includes(m)), [], "/auth's first scripts carry the pack validator and the LaTeX cleaner again");
  const AUTH = withoutComments(text);
  const at = AUTH.indexOf('import("@/lib/pending-pack")');
  assert.ok(at > 0, "/auth no longer reads the stash at all");
  const effect = AUTH.slice(AUTH.lastIndexOf("useEffect(", at), AUTH.indexOf("}, []);", at));
  assert.match(effect, /let cancelled = false;/);
  assert.match(effect, /\.then\(\(\{ readStashedPack \}\) => \{\s*if \(cancelled\) return;\s*const stash = readStashedPack\(\);\s*if \(stash\) setStashedCards\(stash\.flashcards\.length\);/);
  assert.match(effect, /\.catch\(\(\) => \{\s*\}\)/, "a failed fetch is an unhandled rejection");
  assert.match(effect, /return \(\) => \{ cancelled = true; \};/);
  // The module it fetches is still the reader that has no account-age rule.
  assert.match(src("lib/pending-pack.ts"), /export function readStashedPack\(/);
});

/**
 * /auth's stash effect and the line under it, run rather than read: the
 * effect's own source with its setters, its storage and its fetch handed in.
 * `land` is the fetch arriving; until it is called the reader has not run.
 */
function stashEffect(stored: string | null, opts: { throws?: boolean; reader?: () => { flashcards: unknown[] } | null } = {}) {
  const AUTH = withoutComments(src("app/auth/page.tsx"));
  const at = AUTH.indexOf('import("@/lib/pending-pack")');
  const from = AUTH.lastIndexOf("useEffect(() => {", at);
  const body = AUTH.slice(from + "useEffect(() => {".length, AUTH.indexOf("}, []);", at));
  assert.equal(body.split('import("@/lib/pending-pack")').length, 2);
  const verdict = /const holdsStash = ([^;]+);/.exec(AUTH)?.[1] ?? "";
  assert.ok(verdict, "/auth no longer says what holding a stash is");

  const state = { stashKey: false, stashRead: false, stashedCards: null as number | null };
  let land: () => void = () => {};
  const load = () => new Promise<{ readStashedPack: () => { flashcards: unknown[] } | null }>((resolve) => {
    land = () => resolve({ readStashedPack: opts.reader ?? (() => null) });
  });
  const localStorage = {
    getItem(key: string) {
      if (opts.throws) throw new Error("SecurityError");
      return key === PENDING_PACK_KEY ? stored : null;
    },
  };
  new Function("localStorage", "PENDING_PACK_KEY", "setStashKey", "setStashRead", "setStashedCards", "load",
    body.replace('import("@/lib/pending-pack")', "load()"))(
    localStorage, PENDING_PACK_KEY,
    (v: boolean) => { state.stashKey = v; },
    (v: boolean) => { state.stashRead = v; },
    (v: number | null) => { state.stashedCards = v; },
    load,
  );
  const holds = () => new Function("stashKey", "stashRead", "stashedCards", `return (${verdict});`)(
    state.stashKey, state.stashRead, state.stashedCards) as boolean;
  const landed = async () => { land(); await new Promise((r) => setImmediate(r)); };
  return { holds, landed };
}

test("/auth withholds the open-in-your-browser line from a stash holder before the reader has been fetched", async () => {
  // The reviewer's case: a pack in storage, the chunk still on the wire. The
  // line is drawn on `!holdsStash`, so this is what must already be true when
  // the effect returns — the flush BrowserHint learns it is in a webview in.
  const pack = stashEffect('{"title":"Cells","flashcards":[{}],"savedAt":1}', { reader: () => ({ flashcards: [{}, {}, {}, {}] }) });
  assert.equal(pack.holds(), true, "the line is drawn to a stash holder until the chunk arrives");
  await pack.landed();
  assert.equal(pack.holds(), true);

  // No stash: the line is not held back, before or after.
  const none = stashEffect(null);
  assert.equal(none.holds(), false);
  await none.landed();
  assert.equal(none.holds(), false);

  // Something under the key the reader refuses (stale, malformed): withheld
  // for the fetch, and then the reader's answer stands, as it did on main.
  const stale = stashEffect("not json", { reader: () => null });
  assert.equal(stale.holds(), true);
  await stale.landed();
  assert.equal(stale.holds(), false, "a pack the reader refused is still hiding the line");

  // Storage that throws: nothing to lose, and the fetch is still made.
  const refused = stashEffect(null, { throws: true });
  assert.equal(refused.holds(), false);
  await refused.landed();
  assert.equal(refused.holds(), false);

  // And the line is drawn on that verdict, with the key the rest of the app writes.
  const AUTH = withoutComments(src("app/auth/page.tsx"));
  assert.match(AUTH, /\{!midClaim && !holdsStash && <BrowserHint variant="line" prepaint \/>\}/);
  assert.equal(/\bconst KEY = "([^"]+)";/.exec(withoutComments(src("lib/pending-pack.ts")))?.[1], PENDING_PACK_KEY);
});

// ---- The build ----

/** The script files a prerendered page asks for before anything runs, without the nomodule polyfill. */
export function initialScripts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b[^>]*>/g)) {
    if (/\bnomodule\b/i.test(m[0])) continue;
    const from = /\bsrc="([^"]+)"/.exec(m[0])?.[1];
    if (from && !out.includes(from)) out.push(from);
  }
  return out;
}

test("the script list is every src once, in order, without the polyfill or inline scripts", () => {
  const html =
    '<head><script src="/_next/static/chunks/a.js" async=""></script><script>var x=1</script>' +
    '<script src="/_next/static/chunks/p.js" noModule=""></script></head>' +
    '<body><script src="/_next/static/chunks/b.js?dpl=1" id="_R_" async=""></script><script src="/_next/static/chunks/a.js"></script></body>';
  assert.deepEqual(initialScripts(html), ["/_next/static/chunks/a.js", "/_next/static/chunks/b.js?dpl=1"]);
});

/**
 * Each page, the most its first scripts may weigh (gzip -9, bytes), and what
 * they must not contain. Measured on the build of this fix: / 238,544, /try
 * 250,816, /auth 231,028, /upgrade 228,471. On main before it: 243,904,
 * 256,844, 246,778 and 294,505. Each budget is about 3 kB over the measure.
 *
 * /try's was 253,800 until w59, when the cards it draws began reading an
 * aside's em dash as a comma (`lib/prose-dashes.ts`, 1,964 bytes minified and
 * gzipped, reached through `proseLinesOf`). The reader is part of what the
 * page draws, so it cannot arrive later: /try measured 252,521 before it and
 * 254,843 with it, and the budget moved by that much and no more room.
 *
 * /upgrade's was 231,500 until w61, when the Buy link began asking the
 * receipt's record again on the press and on the page being shown, and the
 * record moved to where every tab of the browser reads it
 * (`components/CheckoutLink.tsx`, `lib/paid-arrival.ts`). Both are read before
 * a checkout address may be drawn or followed, so neither can arrive later:
 * /upgrade measured 231,228 before the two and 232,402 with them, and the
 * budget moved by that much and no more room.
 *
 * /upgrade's was 232,700 until w66, when the tutor's whiteboard added eight
 * `whiteboard.*` strings to en.ts. The English dictionary is in every page's
 * first scripts, so each key added is paid on all four; no board code is (the
 * board is mounted on no route). The eight cost 105 bytes gzipped: /upgrade
 * measured 232,599 without them and 232,704 with them, and the budget moved
 * by that much and no more room.
 */
const PAGES: { route: string; html: string; budget: number; absent: [string, string][] }[] = [
  { route: "/", html: "index.html", budget: 241_500, absent: [["getImgProps", "next/image"]] },
  { route: "/try", html: "try.html", budget: 256_200, absent: [["getImgProps", "next/image"]] },
  {
    route: "/auth", html: "auth.html", budget: 234_000,
    absent: [["getImgProps", "next/image"], ["rightleftharpoons", "lib/math-plain (the LaTeX cleaner)"]],
  },
  {
    route: "/upgrade", html: "upgrade.html", budget: 232_805,
    absent: [["getImgProps", "next/image"], ["GoTrueClient", "@supabase/supabase-js"]],
  },
];

const built = (html: string) => join(ROOT, ".next/server/app", html);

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

/** Why the build cannot be read as evidence about this tree, or null when it can. */
function unreadableBuild(): string | null {
  const newest = newestSource();
  for (const { route, html } of PAGES) {
    if (!existsSync(built(html))) return `there is no build of ${route}`;
    if (statSync(built(html)).mtimeMs < newest) return `the build of ${route} is older than the source`;
  }
  return null;
}

/** The gate, or CI: somewhere a skip would be read as a pass. */
function isGate(env: Record<string, string | undefined> = process.env): boolean {
  const on = (v: string | undefined) => v !== undefined && v !== "" && v !== "0" && v.toLowerCase() !== "false";
  return env.STYDRA_GATE === "1" || on(env.CI);
}

/** The line a skip leaves on stderr: it starts with ✖ so the gate's grep keeps it. */
function skipLine(why: string): string {
  return `✖ not run: the built pages' first-load budget (tests/first-load-budget.test.ts): ${why}. ` +
    "Run `npm run build`, then `STYDRA_GATE=1 npm test`.\n";
}

test("a skipped budget check leaves one line the gate's grep keeps", () => {
  for (const env of [{ STYDRA_GATE: "1" }, { CI: "true" }]) assert.equal(isGate(env), true, JSON.stringify(env));
  for (const env of [{}, { STYDRA_GATE: "0" }, { CI: "false" }, { CI: "" }]) assert.equal(isGate(env), false, JSON.stringify(env));
  const line = skipLine("there is no build of /upgrade");
  assert.match(line, /^(✖|ℹ (pass|fail))/, "the gate's grep would hide the skip");
  assert.equal(line.trimEnd().split("\n").length, 1, "one line");
});

/** A page's first scripts, read off disk. */
function firstLoad(html: string): { files: { src: string; text: string; gz: number }[]; total: number } {
  const files = initialScripts(readFileSync(built(html), "utf8")).map((from) => {
    assert.match(from, /^\/_next\/static\//, `${from} is not one of the build's own files`);
    const buf = readFileSync(join(ROOT, ".next", decodeURIComponent(from.slice("/_next/".length).split("?")[0])));
    return { src: from, text: buf.toString("utf8"), gz: gzipSync(buf, { level: 9 }).length };
  });
  return { files, total: files.reduce((n, f) => n + f.gz, 0) };
}

test("the built /, /try, /auth and /upgrade stay inside their first-load budgets and carry no SDK, image component or LaTeX cleaner", (t) => {
  const why = unreadableBuild();
  if (why !== null) {
    if (isGate()) assert.fail(`${why}: the gate runs \`npm run build\` before \`STYDRA_GATE=1 npm test\`, and this check reads that build`);
    process.stderr.write(skipLine(why));
    return t.skip(`${why}; run \`npm run build\` first`);
  }
  // The needles are real: each is in the build somewhere, so "absent from this
  // page" is a statement about the page and not about a renamed symbol.
  const chunks = join(ROOT, ".next/static/chunks");
  const everything = (readdirSync(chunks, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".js"))
    .map((f) => readFileSync(join(chunks, f), "utf8"));
  for (const needle of ["GoTrueClient", "rightleftharpoons"]) {
    assert.ok(everything.some((text) => text.includes(needle)), `no chunk in the build contains "${needle}": the marker this test looks for has gone, so its absence proves nothing`);
  }

  const over: string[] = [];
  const found: string[] = [];
  for (const { route, html, budget, absent } of PAGES) {
    const load = firstLoad(html);
    assert.ok(load.files.length >= 5, `${route}: only ${load.files.length} scripts were read from the HTML; the reader is looking in the wrong place`);
    t.diagnostic(`${route}: ${load.files.length} scripts, ${load.total} bytes gzipped, budget ${budget}`);
    if (load.total > budget) over.push(`${route} ships ${load.total} bytes of first scripts, over its ${budget}`);
    for (const [needle, what] of absent) {
      const hit = load.files.find((f) => f.text.includes(needle));
      if (hit) found.push(`${route} ships ${what} before paint ("${needle}" in ${hit.src.split("/").pop()})`);
    }
  }
  assert.deepEqual([...found, ...over], []);
});
