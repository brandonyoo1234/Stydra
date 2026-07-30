/**
 * The sentences shown at the one gate every customer passes through.
 *
 * /auth is where the funnel is narrowest: everybody who ever pays reaches it,
 * and everybody who fails to get through it was already convinced. What it used
 * to show was Supabase's own text — written for whoever integrated the SDK,
 * shipped in English on a screen that ships in nine languages. Now a handful of
 * `AuthError.code` values get sentences of our own.
 *
 * That mapping is data, so nothing in the type system checks it. A code
 * misspelled here fails in the quietest way this codebase has: it simply never
 * matches, and every student keeps getting the generic message, with no error
 * anywhere to say the feature isn't working. So the codes are checked against
 * Supabase's own list, and the keys against every dictionary.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AUTH_CODE_KEYS, authErrorMessage } from "../lib/auth-errors";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const ROOT = join(import.meta.dirname, "..");
const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };

function lookup(dict: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
}

/** Stands in for the real `t` — resolves against a dictionary, or throws. */
function translator(dict: unknown) {
  return (key: string) => {
    const value = lookup(dict, key);
    assert.equal(typeof value, "string", `${key} does not resolve`);
    return value as string;
  };
}

/** How Supabase hands us a failure: a real Error carrying a `code`. */
function authError(code: string, message = "Some upstream sentence") {
  return Object.assign(new Error(message), { code, status: 400 });
}

// ── the mapping is real ───────────────────────────────────────────────────
test("every mapped code is one Supabase actually sends", () => {
  // Read from the installed SDK rather than copied here, so a version that
  // renames a code is a failing test instead of a message that silently stops
  // appearing. If this path moves, update it — don't delete the check.
  const decl = join(ROOT, "node_modules/@supabase/auth-js/dist/module/lib/error-codes.d.ts");
  const src = readFileSync(decl, "utf8");
  const known = new Set([...src.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]));
  assert.ok(known.size > 50, "the ErrorCode union didn't parse — check the path above");

  const unknown = Object.keys(AUTH_CODE_KEYS).filter((c) => !known.has(c));
  assert.deepEqual(unknown, [], "misspelled, or gone from this version of the SDK");
});

test("every code resolves in every language", () => {
  const problems: string[] = [];
  for (const [name, dict] of Object.entries(LOCALES)) {
    for (const [code, key] of Object.entries(AUTH_CODE_KEYS)) {
      if (typeof lookup(dict, key) !== "string") problems.push(`${name}: ${code} → ${key}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("no message reaches for a value nothing supplies", () => {
  // authErrorMessage takes no vars, so a {placeholder} in any of these renders
  // as literal braces mid-sentence to someone trying to sign in.
  const problems: string[] = [];
  for (const [name, dict] of Object.entries(LOCALES)) {
    for (const key of new Set(Object.values(AUTH_CODE_KEYS))) {
      const value = lookup(dict, key);
      if (typeof value === "string" && /\{\w+\}/.test(value)) problems.push(`${name}: ${key}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("the failures with different answers get different sentences", () => {
  // The entire value of this mapping is that these four lead somewhere
  // different: check the password, check your inbox, log in instead, pick a
  // better password. Collapsing any two of them back together — by a
  // copy-paste, or by someone tidying up "duplicate" strings — puts us back
  // where we started with extra steps.
  const distinct = ["invalid_credentials", "email_not_confirmed", "user_already_exists", "weak_password"];
  const keys = distinct.map((c) => AUTH_CODE_KEYS[c]);
  assert.equal(new Set(keys).size, distinct.length, `${keys.join(", ")}`);

  const t = translator(en);
  const shown = distinct.map((c) => authErrorMessage(authError(c), t));
  assert.equal(new Set(shown).size, distinct.length, "two of them say the same thing in English");
});

// ── what the screen shows ─────────────────────────────────────────────────
test("a known code shows our sentence, not the upstream one", () => {
  const shown = authErrorMessage(authError("invalid_credentials", "Invalid login credentials"), translator(en));
  assert.equal(shown, en.auth.errInvalidLogin);
  assert.doesNotMatch(shown, /Invalid login credentials/);
});

test("a code we haven't written for falls back rather than leaking", () => {
  // The important half. `apiErrorMessage` prefers a specific English sentence
  // to a vague translated one, because those sentences are ours. These aren't:
  // "Database error saving new user" names our schema to a stranger.
  const t = translator(en);
  assert.equal(authErrorMessage(authError("unexpected_failure", "Database error saving new user"), t), en.auth.genericError);
  assert.equal(authErrorMessage(authError("mfa_challenge_expired"), t), en.auth.genericError);
});

test("an error with no code at all is handled", () => {
  // `signInWithPassword` rejects with a plain TypeError when the connection
  // drops, and a catch also sees whatever a stray `throw` produced.
  const t = translator(en);
  for (const thrown of [new TypeError("Failed to fetch"), new Error("boom"), null, undefined, "a string", {}, { code: 42 }]) {
    assert.equal(authErrorMessage(thrown, t), en.auth.genericError);
  }
});

test("it translates — the whole point of not showing the upstream string", () => {
  assert.equal(
    authErrorMessage(authError("invalid_credentials"), translator(ja)),
    ja.auth.errInvalidLogin,
  );
  assert.notEqual(ja.auth.errInvalidLogin, en.auth.errInvalidLogin);
});
