/**
 * One "who is this" per load: every screen asks through `sharedGetUser`.
 *
 * The root layout's language provider asks the auth server who is reading on
 * every signed-in load, through `sharedGetUser` (lib/shared-user.ts). Fifteen
 * screens then asked again on mount with their own bare `getUser()`, at the
 * same moment and with the same token: two `GET /auth/v1/user` per hard load
 * of /settings, /upgrade, /upload and the rest (measured in a browser against
 * a fake auth server, before and after), and two answers to one question —
 * one of which could read "outage" while the other read "user".
 *
 * `sharedGetUser` hands a caller the read already in flight for the same
 * token, and resolves and rejects exactly as `getUser()` does, so each screen's
 * error branch is unchanged. This file keeps a sixteenth screen from coming
 * back with its own read.
 *
 * Three stay bare, on purpose:
 * - app/auth/page.tsx — the sign-in screen's redirect decision gets its own
 *   answer (tests/signup-last-mile.test.ts pins it); rarely mounted signed in.
 * - app/notes/page.tsx — `savePack`, a write long after mount, where a fresh
 *   token check right before the insert is the point.
 * - app/landing-page.tsx — the home's read, already shared through
 *   `startHomeSession` on the "in" hint.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** The only files allowed a bare `auth.getUser()`, each for the reason above. */
const BARE_ALLOWED = ["app/auth/page.tsx", "app/notes/page.tsx", "app/landing-page.tsx"];

/** The fifteen screens the sweep moved, each of which asks on mount. */
const SWEPT = [
  "app/deepdive/page.tsx",
  "app/feedback/page.tsx",
  "app/friends/page.tsx",
  "app/knowledge/page.tsx",
  "app/leaderboard/page.tsx",
  "app/onboarding/page.tsx",
  "app/podcast/page.tsx",
  "app/profile/page.tsx",
  "app/quiz/[id]/page.tsx",
  "app/quiz/page.tsx",
  "app/settings/page.tsx",
  "app/upgrade/page.tsx",
  "app/upload/page.tsx",
  "app/voice-tutor/page.tsx",
  "app/weak-spots/page.tsx",
];

/** A bare read on any client, however it is spaced. */
const BARE_READ = /\bauth\s*\.\s*getUser\s*\(\s*\)/;

/** Every .tsx under app/ and every source file under components/, comments gone. */
function screens(): [string, string][] {
  const out: [string, string][] = [];
  for (const [dir, ok] of [
    ["app", (rel: string) => rel.endsWith(".tsx")],
    ["components", (rel: string) => rel.endsWith(".tsx") || rel.endsWith(".ts")],
  ] as const) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      const path = `${dir}/${rel.split("\\").join("/")}`;
      if (ok(path)) out.push([path, withoutComments(src(path))]);
    }
  }
  return out;
}

test("no screen asks the auth server who is reading with a getUser() of its own", () => {
  const files = screens();
  // A scan that finds nothing to read passes for the wrong reason.
  assert.ok(files.length >= 60, `only ${files.length} files scanned — the walk lost the tree`);
  for (const rel of SWEPT) {
    assert.ok(files.some(([path]) => path === rel), `${rel} is not in the scan`);
  }
  const offenders = files
    .filter(([path, code]) => !BARE_ALLOWED.includes(path) && BARE_READ.test(code))
    .map(([path]) => path);
  assert.deepEqual(
    offenders, [],
    `${offenders.join(", ")}: a bare auth.getUser() beside the language provider's sharedGetUser is a second ` +
      "GET /auth/v1/user on every signed-in load — ask through sharedGetUser(supabase) (lib/shared-user.ts)",
  );
});

test("the comment stripper leaves a real read standing, so the scan above can see one", () => {
  // The allowed bare read on /auth is code, not commentary: if stripping ate
  // it, every offender would be invisible too.
  assert.match(withoutComments(src("app/auth/page.tsx")), BARE_READ);
});

test("each swept screen asks through sharedGetUser, on the page's own client", () => {
  for (const rel of SWEPT) {
    const code = withoutComments(src(rel));
    assert.match(code, /import \{ sharedGetUser \} from "@\/lib\/shared-user";/, `${rel}: sharedGetUser is not imported`);
    assert.equal(
      code.split("sharedGetUser(supabase)").length - 1, 1,
      `${rel}: the mount's read should be exactly one sharedGetUser(supabase)`,
    );
  }
});
