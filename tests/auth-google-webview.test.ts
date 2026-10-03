/**
 * A Google-made account, signing in from inside Instagram.
 *
 * Google refuses an embedded browser, so /auth hides its button there. The
 * email form is then the whole screen, and for an account that was made with
 * Google it answers Log in with "doesn't match an account — create one below"
 * and Sign up with "already an account — log in instead". The two point at
 * each other and neither says Google, so a returning student opening a Stydra
 * link in Instagram (most of the traffic) could not get to their cards.
 *
 * Under exactly those two answers, inside an app's browser, with Google
 * offered at all, the page now says what the way in is. Not under any other
 * answer, not in a real browser (where the Google button is on screen), and
 * not when Google sign-in is switched off.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { AUTH_CODE_KEYS } from "../lib/auth-errors";
import { googleInWebviewHint } from "../lib/auth-way-back";

const ROOT = join(import.meta.dirname, "..");
const AUTH = readFileSync(join(ROOT, "app/auth/page.tsx"), "utf8");

const err = (code: string) => Object.assign(new Error("x"), { code });
const WEBVIEW = { googleEnabled: true, inAppBrowser: true };

test("the line shows for the two answers that loop, inside an app's browser", () => {
  assert.equal(googleInWebviewHint(err("invalid_credentials"), WEBVIEW), true);
  assert.equal(googleInWebviewHint(err("user_already_exists"), WEBVIEW), true);
  // The same event from the other endpoint, and the same sentence above it.
  assert.equal(googleInWebviewHint(err("email_exists"), WEBVIEW), true);
});

test("and for nothing else", () => {
  for (const code of Object.keys(AUTH_CODE_KEYS)) {
    if (["invalid_credentials", "user_already_exists", "email_exists"].includes(code)) continue;
    assert.equal(googleInWebviewHint(err(code), WEBVIEW), false, code);
  }
  assert.equal(googleInWebviewHint(new Error("network"), WEBVIEW), false);
  assert.equal(googleInWebviewHint(null, WEBVIEW), false);
});

test("not in a real browser, and not when Google sign-in is off", () => {
  for (const code of ["invalid_credentials", "user_already_exists"]) {
    // The Google button is on screen in a real browser; it says it already.
    assert.equal(googleInWebviewHint(err(code), { googleEnabled: true, inAppBrowser: false }), false);
    // No Google sign-in at all: telling anyone to use it would be false.
    assert.equal(googleInWebviewHint(err(code), { googleEnabled: false, inAppBrowser: true }), false);
    assert.equal(googleInWebviewHint(err(code), { googleEnabled: false, inAppBrowser: false }), false);
  }
});

test("/auth asks with its own flag and its own webview check, on a failed sign-in", () => {
  const body = AUTH.slice(AUTH.indexOf("async function handleAuth"), AUTH.indexOf("// One run at a time."));
  assert.ok(body.length > 0);
  assert.match(
    body,
    /if \(googleInWebviewHint\(err, \{ googleEnabled: GOOGLE_AUTH_ENABLED, inAppBrowser \}\)\) setGoogleHintFor\(failure\);/,
    "a failed sign-in inside Instagram no longer mentions Google",
  );
  assert.match(body, /const failure = authFieldError\(err\);\s*setError\(failure\);/);
});

test("the line sits under the error it belongs to, and goes when that error does", () => {
  // Inside the alert, so a screen reader hears it with the sentence above.
  const alert = AUTH.slice(AUTH.indexOf('<p id="auth-error"'), AUTH.indexOf("{message && ("));
  assert.match(alert, /role="alert"/);
  assert.match(alert, /\{googleHintFor === error && \([\s\S]*?\{t\("auth\.googleInWebview"\)\}/);
  // By identity: any later setError is a different object.
  assert.doesNotMatch(AUTH, /setGoogleHintFor\(true\)/);
});

test("the line is translated in every language, and names that language's Forgot password", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  const english = translate("en", "auth.googleInWebview");
  assert.match(english, /Google/);
  for (const locale of LOCALES) {
    const line = translate(locale, "auth.googleInWebview");
    assert.notEqual(line, "auth.googleInWebview", `${locale} renders the key path`);
    assert.match(line, /Google/, `${locale} doesn't say Google`);
    assert.match(line, /Safari/, `${locale} doesn't name a real browser`);
    if (locale !== "en") assert.notEqual(line, english, `${locale} was left in English`);
    // It sends them to a control by its label, so the label has to be the one
    // on their screen.
    assert.ok(line.includes(translate(locale, "auth.forgotPassword")), `${locale} names a Forgot password button that isn't there`);
  }
});
