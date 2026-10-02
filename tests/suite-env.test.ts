/**
 * The suite gives the same answer on any machine, and none of it reaches the
 * real backend because of what that machine exported.
 *
 * Two route tests used to assert `NEXT_PUBLIC_SUPABASE_URL` was unset — "this
 * suite runs in the repo's own unconfigured state" — and failed on a machine
 * where it was set; a third, in the same state, wrote a demo claim to the
 * project the env named; four more set the URL with `??=`, which keeps the
 * machine's when there is one. A test that needs a backend variable unset or
 * set makes it so: it assigns the variable itself (a stub server's URL, a
 * stub's key), or it imports ./unconfigured, first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const BACKEND = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"];
const SELF = new Set(["suite-env.test.ts", "unconfigured.ts"]);
const FILES = readdirSync(new URL("./", import.meta.url))
  .filter((f) => f.endsWith(".ts") && !SELF.has(f))
  .map((f) => [f, withoutComments(src(`tests/${f}`))] as const);

const IMPORTS_UNCONFIGURED = /^import\s+(?:[^"';]*\sfrom\s+)?["']\.\/unconfigured["'];/m;

/** The backend variables a file reads without having set them itself. */
function readsUnpinned(code: string): string[] {
  return BACKEND.filter((name) => {
    const at = new RegExp(`process\\.env\\.${name}\\b(?!\\s*=[^=])`, "g");
    const reads = [...code.matchAll(at)].filter((m) => !/delete\s+$/.test(code.slice(Math.max(0, m.index - 10), m.index)));
    if (reads.length === 0) return false;
    const pins = new RegExp(`process\\.env\\.${name}\\s*=[^=]|process\\.env\\[["']${name}["']\\]\\s*=[^=]`);
    return !pins.test(code);
  });
}

test("the rule reads a precondition on the machine's env, and lets a pin or a save-and-restore pass", () => {
  assert.deepEqual(readsUnpinned(`assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, undefined);`), ["NEXT_PUBLIC_SUPABASE_URL"]);
  assert.deepEqual(readsUnpinned(`if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;`), ["SUPABASE_SERVICE_ROLE_KEY"]);
  // A default is a read: on a machine that exported the real URL it keeps it.
  assert.deepEqual(readsUnpinned(`process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";`), ["NEXT_PUBLIC_SUPABASE_URL"]);
  assert.deepEqual(readsUnpinned(`process.env.NEXT_PUBLIC_SUPABASE_URL = url;`), []);
  assert.deepEqual(readsUnpinned(`const k = process.env.SUPABASE_SERVICE_ROLE_KEY; process.env.SUPABASE_SERVICE_ROLE_KEY = k;`), []);
  assert.deepEqual(readsUnpinned(`delete process.env.ANTHROPIC_API_KEY;`), []);
});

test("no test file relies on the machine leaving a backend variable unset", () => {
  const offenders = FILES.flatMap(([file, code]) =>
    IMPORTS_UNCONFIGURED.test(code) ? [] : readsUnpinned(code).map((name) => `${file}: ${name}`),
  );
  assert.deepEqual(offenders, [], "reads the machine's env as a precondition; import ./unconfigured first, or set the variable");
});

test("./unconfigured comes before anything from the app, wherever it is imported", () => {
  const importing = FILES.filter(([, code]) => IMPORTS_UNCONFIGURED.test(code));
  assert.ok(importing.length >= 2, "the two demo route tests no longer import ./unconfigured");
  for (const [file, code] of importing) {
    const own = code.search(IMPORTS_UNCONFIGURED);
    const app = code.search(/^import[^;]*["']\.\.\/(?:app|lib|components)\//m);
    assert.ok(app === -1 || own < app, `${file} loads app code before ./unconfigured empties the env`);
  }
});

test("the demo's two route tests are among them: they answer through the meter failing closed", () => {
  const names = new Set(FILES.filter(([, code]) => IMPORTS_UNCONFIGURED.test(code)).map(([f]) => f));
  for (const file of ["try-photo.test.ts", "funnel-try-body-cap.test.ts"]) assert.ok(names.has(file), `${file} reads the machine's state`);
});
