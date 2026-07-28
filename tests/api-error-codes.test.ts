/**
 * Every failure a route sends the browser has to be named, not just described.
 *
 * apiErrorMessage prefers a recognised `code` over the server's `error`
 * sentence — but when there is no code it falls straight to that sentence,
 * ahead of both the status string and the caller's fallback. So an uncoded
 * response isn't a slightly-worse message: it is guaranteed English, in an app
 * that ships in nine languages and was built for a Sinhala-speaking audience,
 * and it looks completely fine in review because the English reads well.
 *
 * That is how `lib/auth-api.ts` — reached by every authenticated route — and
 * every refusal in `lib/input-limits.ts`, including the size cap at the top of
 * the upload funnel, stayed English through a whole translation pass.
 *
 * These tests read the routes rather than calling them: the defect is a missing
 * property, which no amount of exercising a coded route will ever surface.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/**
 * Routes that answer with an `error` and no `code`, on purpose.
 *
 * Each needs a reason that isn't "we didn't get to it", because that is exactly
 * what this test exists to catch.
 */
const UNCODED: Record<string, string> = {
  // Machine callers. Nobody reads these; Vercel's cron runner and Lemon
  // Squeezy's webhook retry logic read the status.
  "app/api/cron/reminders/route.ts": "cron runner, not a student",
  "app/api/webhooks/lemonsqueezy/route.ts": "webhook sender, not a student",
  // These send the code AS the error string, and their pages branch on it.
  // Odd, but deliberate and load-bearing — see the pages themselves.
  "app/api/invite/[token]/route.ts": "the error string is the code",
  "app/api/share/[share_id]/route.ts": "the error string is the code",
  // The page shows LoadFailed with a retry and never prints the sentence.
  "app/api/leaderboard/route.ts": "the sentence never reaches the screen",
};

/** Files that build responses for the routes, so they need the same guarantee. */
const SHARED = ["lib/auth-api.ts", "lib/input-limits.ts", "lib/ai-error.ts"];

// ── Reading TypeScript well enough to find object literals ─────────────────

/** Index just past the string starting at `start`, stepping over `${…}` code. */
function skipString(src: string, start: number): number {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "\\") {
      i += 2;
      continue;
    }
    if (src[i] === quote) return i + 1;
    if (quote === "`" && src[i] === "$" && src[i + 1] === "{") {
      // A substitution is real code: brace-match through it so a `}` inside
      // `${approx(n)}` doesn't close the literal we're standing in.
      let depth = 1;
      i += 2;
      while (i < src.length && depth > 0) {
        const c = src[i];
        if (c === '"' || c === "'" || c === "`") {
          i = skipString(src, i);
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") depth--;
        i++;
      }
      continue;
    }
    i++;
  }
  return i;
}

type Scan = {
  /** [open, close] of every brace pair, innermost pairs first at equal depth. */
  braces: [number, number][];
  /** [start, end) of every string literal and comment — matches in here are text. */
  quoted: [number, number][];
};

function scan(src: string): Scan {
  const braces: [number, number][] = [];
  const quoted: [number, number][] = [];
  const open: number[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      quoted.push([i, nl < 0 ? src.length : nl]);
      if (nl < 0) break;
      i = nl;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i);
      quoted.push([i, end < 0 ? src.length : end + 2]);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(src, i);
      quoted.push([i, end]);
      i = end;
      continue;
    }
    if (c === "{") open.push(i);
    else if (c === "}") {
      const start = open.pop();
      if (start !== undefined) braces.push([start, i]);
    }
    i++;
  }
  return { braces, quoted };
}

/** The object literal an `error:` property sits in, or null if we lost it. */
function enclosing(scanned: Scan, at: number): [number, number] | null {
  let best: [number, number] | null = null;
  for (const span of scanned.braces) {
    if (span[0] < at && at < span[1] && (!best || span[0] > best[0])) best = span;
  }
  return best;
}

/** Every `error: "…"` property in `src` that is code rather than prose. */
function errorProps(src: string, scanned: Scan): number[] {
  const out: number[] = [];
  for (const m of src.matchAll(/(?:^|[{,\s(])error:\s*[`"]/gm)) {
    const at = m.index! + m[0].length - 1;
    // `"[youtube] supadata error:"` is a log message, not a response field.
    if (scanned.quoted.some(([s, e]) => s < at && at < e)) continue;
    out.push(at);
  }
  return out;
}

function tsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) tsFiles(p, out);
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

const SOURCES = [
  ...tsFiles(join(ROOT, "app", "api")),
  ...SHARED.map((f) => join(ROOT, f)),
];

// ── The guarantee ──────────────────────────────────────────────────────────

test("the scanner finds error properties and ignores the word in a log line", () => {
  const src = `
    console.error("[youtube] supadata error:", e);
    return NextResponse.json({ error: \`No \${label} received.\`, code: "text_missing" }, { status: 400 });
    return NextResponse.json({ error: "nope" }, { status: 400 });
  `;
  const scanned = scan(src);
  const found = errorProps(src, scanned);
  assert.equal(found.length, 2, "a quoted 'error:' was counted, or a real one missed");
  const objects = found.map((at) => src.slice(...(enclosing(scanned, at) ?? [0, 0])));
  assert.ok(/code: "text_missing"/.test(objects[0]), "the template literal broke brace matching");
  assert.ok(!/code:/.test(objects[1]), "the uncoded response was read as coded");
});

test("every route that talks to a student names its failure with a code", () => {
  const uncoded: string[] = [];
  for (const file of SOURCES) {
    const rel = relative(ROOT, file);
    if (rel in UNCODED) continue;
    const src = readFileSync(file, "utf8");
    const scanned = scan(src);
    for (const at of errorProps(src, scanned)) {
      const span = enclosing(scanned, at);
      assert.ok(span, `${rel}: could not find the object literal around an error property`);
      if (/\bcode:\s*"/.test(src.slice(span[0], span[1] + 1))) continue;
      uncoded.push(`${rel}:${src.slice(0, at).split("\n").length}`);
    }
  }
  assert.deepEqual(uncoded, [], "these answer every student in English whatever language they chose");
});

test("the uncoded allowlist is all real files, so a rename can't quietly widen it", () => {
  for (const [file, why] of Object.entries(UNCODED)) {
    assert.ok(statSync(join(ROOT, file)).isFile(), `${file} no longer exists`);
    assert.ok(why.length > 10, `${file}: no reason given`);
  }
});

test("every code a route sends is one apiErrorMessage can translate", () => {
  const api = readFileSync(join(ROOT, "lib", "api-response.ts"), "utf8");
  const start = api.indexOf("const CODE_KEYS");
  const mapped = new Set(
    [...api.slice(start, api.indexOf("};", start)).matchAll(/(\w+):\s*"([^"]+)"/g)].map((m) => m[1]),
  );

  const sent = new Map<string, string>();
  for (const file of SOURCES) {
    const src = readFileSync(file, "utf8");
    const scanned = scan(src);
    for (const at of errorProps(src, scanned)) {
      const span = enclosing(scanned, at);
      const code = /\bcode:\s*"([^"]+)"/.exec(src.slice(span![0], span![1] + 1))?.[1];
      if (code) sent.set(code, relative(ROOT, file));
    }
  }

  assert.ok(sent.size > 20, `only found ${sent.size} codes — the scan is broken, not the routes`);
  const unmapped = [...sent].filter(([code]) => !mapped.has(code)).map(([c, f]) => `${c} (${f})`);
  // An unmapped code is silent: apiErrorMessage falls through to the English
  // sentence, which is exactly the state the code was added to get out of.
  assert.deepEqual(unmapped, [], "sent by a route, missing from CODE_KEYS");
});

test("the two failures every authenticated screen can hit are coded", () => {
  const src = readFileSync(join(ROOT, "lib", "auth-api.ts"), "utf8");
  const coded = [...src.matchAll(/code:\s*"unauthenticated"/g)];
  assert.equal(coded.length, 2, "requireAuth has two 401s; both are read by a student");
});
