/**
 * Whose data the browser is holding.
 *
 * Signing out of this app clears the Supabase session and nothing else. Every
 * key the app writes itself — the daily review count, the streak milestones
 * already claimed, the upgrade nudge someone dismissed, the lecture transcript
 * autosave — survived it, so on a school computer, a family laptop or a
 * borrowed tablet the next person to sign in inherited all of it. The worst of
 * them restored the previous student's lecture into their editor, verbatim,
 * under a banner offering to carry on where they left off.
 *
 * lib/user-scope.ts puts the account in the key instead. The guard at the
 * bottom of this file is the part that matters in a year: a tenth key is going
 * to get added by someone who has never read any of this, and it has to be
 * classified before it ships.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { SCOPE, ownsKey, scopedKey } from "../lib/user-scope";

const ROOT = join(import.meta.dirname, "..");
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

// ── The key builder ────────────────────────────────────────────────────────

test("two accounts never share a key", () => {
  assert.notEqual(scopedKey("stydra-thing", ALICE), scopedKey("stydra-thing", BOB));
});

test("no account means no key, rather than a key everyone shares", () => {
  // A shared fallback is the bug this module exists to prevent, so the absence
  // of a user has to be unrepresentable rather than merely discouraged.
  for (const nobody of [null, undefined, ""]) {
    assert.equal(scopedKey("stydra-thing", nobody), null);
  }
});

test("the separator can't appear in the parts it separates", () => {
  // A UUID is hex and hyphens and a date key is hyphen-separated, so nothing
  // being joined here can smuggle a separator in and land on another account's
  // key. Both halves of `stydra-reviewed-2026-07-01::<uuid>` are unambiguous.
  assert.ok(!/[0-9a-f-]/.test(SCOPE), `${SCOPE} collides with a uuid or a date`);
  assert.equal(scopedKey("stydra-reviewed-2026-07-01", ALICE)?.split(SCOPE).length, 2);
});

test("ownsKey recognises this account's key and no other", () => {
  const mine = scopedKey("stydra-thing", ALICE)!;
  assert.equal(ownsKey(mine, "stydra-thing", ALICE), true);
  assert.equal(ownsKey(mine, "stydra-thing", BOB), false);
  assert.equal(ownsKey(mine, "stydra-other", ALICE), false);
  // The unscoped key from before this existed belongs to nobody.
  assert.equal(ownsKey("stydra-thing", "stydra-thing", ALICE), false);
});

// ── The guard ──────────────────────────────────────────────────────────────

/**
 * Every storage key the app writes, and whose it is.
 *
 * PER_USER: holds one student's own work or choices. Must be scoped, or the
 * next person on this browser gets it.
 *
 * DEVICE: genuinely belongs to the browser rather than to a person, and
 * scoping it would break it — a theme has to apply before anyone signs in, and
 * the pack a visitor generates on /try has to survive the sign-up that creates
 * their account, which is the one moment there is no account to key it to.
 */
const CLASSIFIED: Record<string, "PER_USER" | "DEVICE" | "NOT_STORAGE"> = {
  // One student's own state.
  "stydra-reviewed-": "PER_USER",
  "stydra-milestone-": "PER_USER",
  "stydra-live-transcript": "PER_USER",
  stydra_upgrade_nudge_dismissed_at: "PER_USER",

  // The browser's, the tab's, or the not-yet-signed-up visitor's.
  "stydra-theme": "DEVICE",
  "stydra-lang": "DEVICE",
  "stydra-install-dismissed": "DEVICE",
  "stydra-pending-pack": "DEVICE",
  "stydra-sample-notes": "DEVICE",
  "stydra-upgrade-started": "DEVICE",

  // Not a key at all: the fallback salt for hashing an anonymous visitor's IP.
  "stydra-anon-try": "NOT_STORAGE",
  // Nor these: the name a downloaded file lands under, and the tag inside it
  // that says what kind of file it is. Nothing is stored in this browser.
  "stydra-cards": "NOT_STORAGE",
  "stydra-account-export": "NOT_STORAGE",
};

/** Every .ts/.tsx under app/, components/ and lib/, as { file, src }. */
function sources(): { file: string; src: string }[] {
  const out: { file: string; src: string }[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(e.name)) out.push({ file: rel, src: readFileSync(join(ROOT, rel), "utf8") });
    }
  };
  for (const d of ["app", "components", "lib"]) walk(d);
  return out;
}

/** Every `"stydra…"` literal in the app, with the files it appears in. */
function keyLiterals(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const { file, src } of sources()) {
    for (const m of src.matchAll(/["'`](stydra[-_][A-Za-z0-9_-]*)["'`]/g)) {
      const at = found.get(m[1]) ?? [];
      if (!at.includes(file)) at.push(file);
      found.set(m[1], at);
    }
  }
  return found;
}

test("every storage key in the app is classified as one student's or the browser's", () => {
  const unknown = [...keyLiterals().keys()].filter((k) => !(k in CLASSIFIED));
  assert.deepEqual(
    unknown,
    [],
    "New key(s) above. Decide whose they are and add them to CLASSIFIED — a key " +
      "holding one student's state must go through scopedKey(), or the next person " +
      "to sign in on a shared computer reads it as their own.",
  );
});

test("no key is classified that the app no longer has", () => {
  // A key that has been deleted or renamed leaves a stale line here, and a
  // stale line is how the guard above gets quietly satisfied by nothing.
  const live = keyLiterals();
  assert.deepEqual([...Object.keys(CLASSIFIED)].filter((k) => !live.has(k)), []);
});

test("every per-user key is built through scopedKey", () => {
  const literals = keyLiterals();
  const unscoped: string[] = [];
  for (const [key, cls] of Object.entries(CLASSIFIED)) {
    if (cls !== "PER_USER") continue;
    for (const file of literals.get(key) ?? []) {
      const src = readFileSync(join(ROOT, file), "utf8");
      if (!src.includes("scopedKey(")) unscoped.push(`${key} in ${file}`);
    }
  }
  assert.deepEqual(unscoped, [], "reads or writes a per-student key without the account in it");
});

test("signing out doesn't reach for the keys a lecture recording depends on", () => {
  // The other way to fix this was to clear everything on sign-out. It is worse:
  // supabase-js fires SIGNED_OUT when a refresh token expires in a tab that has
  // been open all afternoon, which on /notes is a tab in the middle of
  // recording. Scoping costs nothing and can't destroy fifty minutes of audio
  // that can't be recorded again.
  for (const { file, src } of sources()) {
    if (!src.includes("SIGNED_OUT")) continue;
    assert.ok(
      !/localStorage\.(clear|removeItem)/.test(src),
      `${file} clears app storage on sign-out — see the comment on this test`,
    );
  }
});
