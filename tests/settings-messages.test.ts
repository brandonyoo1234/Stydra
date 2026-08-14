/**
 * The settings screen, and the four things it told students that weren't true.
 *
 * Three of its forms — change email, change password, send a reset link —
 * printed `error.message` straight from Supabase. That text is written for
 * whoever integrated the SDK and it is English on a page that ships in nine
 * languages, which is the exact failure lib/auth-errors.ts exists to end. It
 * had been fixed at /auth and missed here.
 *
 * The fourth was worse than untranslated, it was wrong: every failure of the
 * current-password check reported "that password is incorrect", including the
 * rate limit. Someone who mistyped twice was then told their correct password
 * was wrong, and went off to reset a password that was fine.
 *
 * And the reminders switch reverted in silence — the one control in the app
 * where failing quietly means the emails someone just turned off keep arriving.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AUTH_CODE_KEYS, authErrorKey } from "../lib/auth-errors";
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
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const settings = readFileSync(join(ROOT, "app/settings/page.tsx"), "utf8");

function screens(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) screens(path, found);
    else if (entry.name.endsWith(".tsx")) found.push(path);
  }
  return found;
}

// ── nobody's words but ours ───────────────────────────────────────────────
test("no screen puts an upstream error message on the page", () => {
  // The class, not the instance. Every `.message` here is a sentence written
  // by Supabase, PostgREST or the browser: English in all nine locales, and
  // free to name our tables and policies. Logging one is fine — that's for us.
  const offenders: string[] = [];
  for (const path of [...screens("app"), ...screens("components")]) {
    const src = withoutComments(readFileSync(join(ROOT, path), "utf8"));
    src.split("\n").forEach((line, i) => {
      if (line.includes("console.")) return;
      if (/\b(error|err|e|uploadError|signInError|checkError)\.message\b/.test(line)) {
        offenders.push(`${path}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(offenders, [], "show a translated sentence and log the real one");
});

test("the settings forms translate their failures", () => {
  // Three forms, one helper. Without this, a fourth form added later reaches
  // for `error.message` again because that is what the SDK hands it.
  const calls = settings.match(/authErrorKey\(/g) ?? [];
  assert.ok(calls.length >= 4, `email, password, reset and the sign-in check — found ${calls.length}`);
});

// ── the wrong-password lie ────────────────────────────────────────────────
test("only a rejected password is reported as a wrong password", () => {
  assert.match(
    settings,
    /invalid_credentials/,
    "every failure of the re-auth check used to read as 'incorrect password'",
  );
});

test("the codes that check can produce all say something different", () => {
  // Re-authenticating with the current password can fail four ways, and three
  // of them are not "you typed it wrong". If any two collapse to the same
  // sentence, the branch above stops earning its keep.
  const t = (key: string) => {
    const value = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en);
    assert.equal(typeof value, "string", `${key} does not resolve`);
    return value as string;
  };
  const codes = ["invalid_credentials", "over_request_rate_limit", "user_banned", "request_timeout"];
  const shown = codes.map((c) => t(authErrorKey(Object.assign(new Error("upstream"), { code: c }))));
  assert.equal(new Set(shown).size, codes.length, shown.join(" / "));
  // And none of them is the shrug, which would put us back where we started.
  for (const s of shown) assert.notEqual(s, en.auth.genericError);
});

test("a session that expired while the page sat open says so", () => {
  // Settings is a screen people leave open. "Something went wrong" sends them
  // to look for a bug; the truth is one click from fixed.
  for (const code of ["session_expired", "session_not_found"]) {
    assert.equal(AUTH_CODE_KEYS[code], "auth.errSignedOut", code);
  }
  assert.notEqual(en.auth.errSignedOut, en.auth.genericError);
});

// ── the switch that lied ──────────────────────────────────────────────────
test("a reminder setting that didn't save says so instead of springing back", () => {
  const toggle = settings.slice(settings.indexOf("async function toggleReminders"));
  const body = toggle.slice(0, toggle.indexOf("\n  }"));
  assert.match(body, /setRemindersEnabled\(!next\)/, "it must still revert");
  // The key rather than the sentence: the switch and the language menu are on
  // the same screen, so a sentence stored here is one a student can watch stop
  // matching the page around it. tests/frozen-sentence.test.ts holds that rule;
  // what this line still cares about is that the revert says something at all.
  assert.match(body, /setRemindersMsg\(\{ key: "settings\.remindersFailed" \}\)/, "and say why");
});

test("every language has the sentence, and it isn't a placeholder", () => {
  for (const [name, dict] of Object.entries(LOCALES)) {
    const text = (dict.settings as Record<string, string>).remindersFailed;
    assert.equal(typeof text, "string", `${name} is missing settings.remindersFailed`);
    assert.ok(text.length > 10, `${name}: too short to explain anything`);
    assert.doesNotMatch(text, /\{\w+\}/, `${name}: nothing supplies a variable here`);
  }
});

// ── and one press is one request ──────────────────────────────────────────
test("the write actions on this screen run one at a time", () => {
  // `savingEmail` and friends are state, so the button stays live for a frame
  // after the click. The reset link had no guard at all, and two presses spend
  // the per-address email limit on one message the student then can't resend.
  for (const action of ["runUpdateEmail", "runUpdatePassword", "runForgotPassword", "runUpdateUsername"]) {
    assert.match(settings, new RegExp(`useSingleFlight\\(${action}\\)`), action);
  }
});
