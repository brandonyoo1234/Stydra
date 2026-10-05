/**
 * One failed chunk download, and a Try again that can actually recover.
 *
 * Turbopack's browser runtime keeps one promise per chunk for the life of the
 * tab: once a chunk's `<script>` fails, every later `import()` of it gets the
 * same rejection back with no request. Measured on main with the tutor chunk
 * dropped once on a hard load of /review, /dashboard, /upload and /pack/101:
 * the whole app became app/global-error.tsx, and Try again (`unstable_retry`)
 * re-rendered into the same throw with 0 new requests. On the signed-in home,
 * dropping the Supabase SDK chunk once left LoadFailed with a Try again that
 * never asked for the chunk again — the installed app's start screen, with no
 * reload button, stuck until the app was killed.
 *
 * The fix: the tutor's import resolves to no tutor when its chunk fails, a
 * failed dynamic import is recorded tab-wide, and the retry buttons reload the
 * page (a fresh runtime) for a chunk error instead of retrying in place.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  chunkFailed,
  isChunkLoadError,
  noteChunkFailure,
  resetChunkFailureForTests,
  retryOrReload,
} from "../lib/chunk-error";
import { optionalImportFailed } from "../lib/optional-import";
import { cachedWhileItWorks } from "../lib/supabase-lazy";
import { withoutComments } from "./strip-comments";
import { src } from "./source-scan";

beforeEach(() => resetChunkFailureForTests());

function named(name: string, message: string) {
  const e = new Error(message);
  e.name = name;
  return e;
}

/** What each runtime and browser throws for a chunk or module that did not download. */
const CHUNK_ERRORS: [string, unknown][] = [
  ["Turbopack, as built", named("ChunkLoadError", "Failed to load chunk /_next/static/chunks/0hhebm3zuq22d.js from module 1234: network error")],
  ["Turbopack's message without its name", new Error("Failed to load chunk /_next/static/chunks/abc.js from runtime for chunk xyz")],
  ["the name alone", named("ChunkLoadError", "")],
  ["webpack", new Error("Loading chunk 482 failed.\n(error: http://localhost/_next/static/chunks/482.js)")],
  ["webpack CSS", new Error("Loading CSS chunk 7 failed.")],
  ["Firefox", new TypeError("error loading dynamically imported module: http://localhost/x.js")],
  ["Chromium", new TypeError("Failed to fetch dynamically imported module: http://localhost/x.js")],
  ["Safari", new TypeError("Importing a module script failed.")],
];

const OTHER_ERRORS: [string, unknown][] = [
  ["a render bug", new TypeError("Cannot read properties of undefined (reading 'map')")],
  ["a failed fetch of data", new TypeError("Failed to fetch")],
  ["a thrown string", "Failed to load chunk"],
  ["null", null],
  ["undefined", undefined],
  ["a plain object with no message", { name: "Error" }],
];

test("a failed chunk download is recognised from every runtime that ships one", () => {
  for (const [who, e] of CHUNK_ERRORS) assert.equal(isChunkLoadError(e), true, who);
});

test("an error that is not a chunk download is left to the in-place retry", () => {
  for (const [who, e] of OTHER_ERRORS) assert.equal(isChunkLoadError(e), false, who);
});

test("a tab starts with no failed chunk, and remembers one once it is noted", () => {
  assert.equal(chunkFailed(), false);
  noteChunkFailure();
  assert.equal(chunkFailed(), true);
});

function pressed(error?: unknown) {
  const calls: string[] = [];
  retryOrReload(() => calls.push("retry"), error, () => calls.push("reload"));
  return calls;
}

test("Try again retries in place when nothing failed to download", () => {
  assert.deepEqual(pressed(), ["retry"]);
  assert.deepEqual(pressed(new TypeError("Cannot read properties of null")), ["retry"]);
});

test("Try again reloads for a chunk error, and once any chunk in the tab has failed", () => {
  assert.deepEqual(pressed(named("ChunkLoadError", "Failed to load chunk x")), ["reload"], "the error itself is a chunk error");
  noteChunkFailure();
  assert.deepEqual(pressed(), ["reload"], "a chunk failed earlier in this tab, so a re-read in place gets the same rejection back");
  assert.deepEqual(pressed(new TypeError("Cannot read properties of null")), ["reload"]);
});

test("the lazy Supabase loader records a failed import, and a working one records nothing", async () => {
  const ok = cachedWhileItWorks(async () => "module");
  assert.equal(await ok(), "module");
  assert.equal(chunkFailed(), false, "a load that worked is not a chunk failure");

  let calls = 0;
  const failing = cachedWhileItWorks(async () => {
    calls++;
    throw named("ChunkLoadError", "Failed to load chunk /_next/static/chunks/3r7hp9ykan2lo.js");
  });
  await assert.rejects(failing());
  assert.equal(chunkFailed(), true, "LoadFailed's retry has to know a re-run here will not fetch the file");
  // Dropping the rejected promise is kept: under webpack it is the whole recovery.
  await assert.rejects(failing());
  assert.equal(calls, 2);
});

test("LoadFailed's retry button goes through retryOrReload, so it reloads after a failed chunk", () => {
  const banner = withoutComments(src("components/LoadFailed.tsx"));
  assert.match(banner, /import \{ retryOrReload \} from "@\/lib\/chunk-error";/);
  assert.match(banner, /<button onClick=\{\(\) => retryOrReload\(onRetry\)\}/);
  assert.doesNotMatch(banner, /onClick=\{onRetry\}/, "the button calls onRetry directly again");
  assert.doesNotMatch(banner, /useEffect|setTimeout/, "a reload is on a press only — never automatic, which offline would loop");
});

// The tutor's catch took no argument and recorded every rejection as a failed
// download. A tutor module that arrived and threw while it ran — a bug in it —
// therefore said nothing in the console, and turned every Try again in the tab
// into a full page reload. `optionalImportFailed` (lib/optional-import.ts) is
// what the catch runs now; these run it as written.

const NO_TUTOR = { default: "no tutor" };

/** The catch, with the console stood in for: what it resolved to and what it logged. */
function caught(e: unknown) {
  const logged: unknown[][] = [];
  const got = optionalImportFailed(e, "tutor", NO_TUTOR, (...args) => logged.push(args));
  return { got, logged };
}

test("a tutor chunk that failed to download: no tutor, recorded, and nothing logged", () => {
  for (const [who, e] of CHUNK_ERRORS) {
    resetChunkFailureForTests();
    const { got, logged } = caught(e);
    assert.equal(got, NO_TUTOR, who);
    assert.equal(chunkFailed(), true, `${who}: a retry in place would get the same rejection back, so Try again has to reload`);
    assert.deepEqual(logged, [], `${who}: a dropped download is the network's, not a bug to log`);
  }
});

test("a tutor module that threw while it ran: no tutor, logged by name with the error, and not recorded as a failed download", () => {
  for (const [who, e] of OTHER_ERRORS) {
    resetChunkFailureForTests();
    const { got, logged } = caught(e);
    assert.equal(got, NO_TUTOR, `${who}: the screen under the tutor still has to draw`);
    assert.equal(chunkFailed(), false, `${who}: recorded as a failed download, so every Try again in the tab reloads`);
    assert.equal(logged.length, 1, `${who}: logged once`);
    assert.equal(logged[0].length, 2);
    assert.equal(logged[0][0], "[shell] tutor failed to load:");
    assert.equal(logged[0][1], e, `${who}: the error itself, not a sentence about it`);
  }
});

test("after a tutor that threw, Try again still retries in place; after one that did not download, it reloads", () => {
  caught(new TypeError("Cannot read properties of undefined (reading 'map')"));
  assert.deepEqual(pressed(), ["retry"]);
  caught(named("ChunkLoadError", "Failed to load chunk /_next/static/chunks/360xoe6linw8j.js"));
  assert.deepEqual(pressed(), ["reload"]);
});

test("the console is where a real tutor error goes when nothing else is handed in", () => {
  const real = console.error;
  const seen: unknown[][] = [];
  console.error = (...args: unknown[]) => { seen.push(args); };
  const bug = new TypeError("x is not a function");
  try {
    optionalImportFailed(bug, "tutor", NO_TUTOR);
    optionalImportFailed(named("ChunkLoadError", ""), "tutor", NO_TUTOR);
  } finally {
    console.error = real;
  }
  assert.deepEqual(seen, [["[shell] tutor failed to load:", bug]]);
});

test("the tutor's import resolves to no tutor when it fails, through the catch that tells a download from a bug", () => {
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  const at = wrapper.indexOf("function importTutorChrome()");
  assert.ok(at > 0, "app/loading-wrapper.tsx no longer declares importTutorChrome");
  const body = wrapper.slice(at, wrapper.indexOf("\n}", at));
  assert.match(
    body,
    /\{\s*return import\("\.\/ai-tutor-chrome"\)\.catch\(\(e: unknown\) => optionalImportFailed\(e, "tutor", \{ default: NoTutor \}\)\);\s*$/,
    "the tutor's catch no longer reads its error, or no longer resolves to no tutor — a rejection out of `dynamic` takes the root layout down to global-error",
  );
  assert.match(wrapper, /import \{ optionalImportFailed \} from "@\/lib\/optional-import";/);
  // The record is the helper's to make, for a download only.
  assert.doesNotMatch(wrapper, /noteChunkFailure/, "the shell records a chunk failure itself again, whatever the error was");
  const helper = withoutComments(src("lib/optional-import.ts"));
  assert.match(helper, /if \(isChunkLoadError\(e\)\) noteChunkFailure\(\);\s*else log\(`\[shell\] \$\{name\} failed to load:`, e\);\s*return fallback;/);
  assert.match(wrapper, /function NoTutor\(\) \{\s*return null;\s*\}/);
  assert.match(wrapper, /const AITutorChrome = dynamic\(importTutorChrome, \{ ssr: false \}\);/);
  assert.equal((wrapper.match(/\bimport\("\.\/ai-tutor-chrome"\)/g) ?? []).length, 1, "still one shared import()");
});

test("the route error screen's Try again reloads for a chunk error", () => {
  const page = withoutComments(src("app/error.tsx"));
  assert.match(page, /import \{ retryOrReload \} from "@\/lib\/chunk-error";/);
  assert.match(page, /onClick=\{\(\) => retryOrReload\(unstable_retry, error\)\}/);
  assert.doesNotMatch(page, /onClick=\{\(\) => unstable_retry\(\)\}/);
});

/** The regex literal assigned to `CHUNK_MESSAGE` in a file. */
function chunkMessage(rel: string): RegExp {
  const s = src(rel);
  const m = s.match(/const CHUNK_MESSAGE =\s*\/(.+)\/([a-z]*);/);
  assert.ok(m, `${rel} no longer declares CHUNK_MESSAGE as a regex literal`);
  return new RegExp(m[1], m[2]);
}

test("global-error's inline copy of the check gives the same answers as lib/chunk-error.ts", () => {
  const page = withoutComments(src("app/global-error.tsx"));
  // It replaces the root layout, so it imports nothing but React.
  const imports = [...page.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["react"]);

  const lib = chunkMessage("lib/chunk-error.ts");
  const copy = chunkMessage("app/global-error.tsx");
  assert.equal(copy.source, lib.source, "the copy in app/global-error.tsx drifted from lib/chunk-error.ts");
  assert.equal(copy.flags, lib.flags);
  assert.match(page, /if \(name === "ChunkLoadError"\) return true;/);

  assert.match(
    page,
    /onClick=\{\(\) => \(isChunkLoadError\(error\) \? window\.location\.reload\(\) : unstable_retry\(\)\)\}/,
    "global-error's Try again re-renders into the same failed chunk",
  );
});
