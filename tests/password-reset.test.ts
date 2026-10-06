/**
 * Getting back into an account whose password is gone.
 *
 * Before /reset-password existed there was no way to do it. The app's only
 * call to `resetPasswordForEmail` was in /settings, which redirects a
 * signed-out visitor to /auth before it renders — so asking for a reset link
 * required being signed in. And the link it sent pointed back at /settings,
 * whose change-password form stays disabled until you type your *current*
 * password and then verifies it with a sign-in. The one exit from a forgotten
 * password needed the password.
 *
 * /auth had a second, quieter version of the same problem: no submit button
 * and two fields that block implicit submission, which per the HTML spec means
 * pressing Enter did nothing at all. `required` and `type="email"` never ran
 * either, because nothing ever submitted.
 *
 * There is no DOM here, so the wiring is checked by reading it. What each of
 * these guards is really protecting is a person who cannot get in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import { loadDictionary, translate } from "../lib/i18n";
import { MIN_PASSWORD } from "../lib/password";
import { afterResetPath, resetAskAgainHref, resetLandingPath, resetReturnsSomewhere } from "../lib/auth-way-back";
import { withReadersLanguage } from "../lib/i18n/account-language";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const AUTH = "app/auth/page.tsx";
const RESET = "app/reset-password/page.tsx";
const SETTINGS = "app/settings/page.tsx";

// ── The loop is closed ─────────────────────────────────────────────────────

test("the sign-in page can send a reset link", () => {
  const code = src(AUTH);
  assert.match(code, /resetPasswordForEmail\(/, "/auth still has no way to ask for a reset");
  // `loginWord` is `t` once the reader's dictionary has loaded, and before
  // that the same sentence as the first-paint script holds it.
  assert.match(code, /(?:t|loginWord)\("auth\.forgotPassword"\)/, "nothing on the page offers it");
});

test("both reset links land somewhere that doesn't ask for the old password", () => {
  // The destination is the whole fix. /settings was the old value and it is
  // the wall this exists to get around, so each is pinned to the call rather
  // than to the file — the word "/reset-password" also appears in the comment
  // above each one.
  for (const file of [AUTH, SETTINGS]) {
    const code = src(file);
    assert.match(
      code,
      // /auth wraps it in withReadersLanguage, which only appends ?lang=, and
      // builds the path with resetLandingPath, which is /reset-password plus
      // the destination (pinned below).
      /resetPasswordForEmail\([\s\S]{0,800}?redirectTo: (?:withReadersLanguage\()?`\$\{window\.location\.origin\}(?:\/reset-password|\$\{resetLandingPath\(redirect\)\})`/,
      `${file} sends the reset link somewhere else`,
    );
    assert.doesNotMatch(
      code,
      /redirectTo: `\$\{window\.location\.origin\}\/settings`/,
      `${file} points the reset link back at the page that needs the old password`,
    );
  }
});

test("the page the link lands on asks only for the new password", () => {
  const code = src(RESET);
  assert.match(code, /supabase\.auth\.updateUser\(\{ password \}\)/, "it never sets the password");
  // Matched as a call, not as a word: the page's own header comment names
  // `signInWithPassword` while explaining why it doesn't use one.
  assert.doesNotMatch(
    code,
    /supabase\.auth\.signInWithPassword\(/,
    "it makes the student prove the password they're here because they forgot",
  );
  assert.doesNotMatch(code, /currentPassword/, "it has a field for the old password");
});

test("an expired link says so instead of showing a form that will fail", () => {
  // Recovery links are single-use, and mail scanners open them before the
  // student does — so this is a normal arrival, not an edge case.
  const code = src(RESET);
  assert.match(code, /useState<Phase>\("checking"\)/, "the form shows before the link is checked");
  // A session used to be the whole test — `data.session ? "ready" : "expired"`
  // — which is why anyone already signed in got the form. See
  // tests/recovery-link.test.ts for the rest of that decision, and
  // tests/recovery-unchecked.test.ts for what happens when the lookup never
  // answers at all. What this one still owns is that the answer the lookup did
  // give reaches the decision, so that *no* session lands on the screen saying so.
  assert.match(
    code,
    /\.then\(\(\{ data \}\)[\s\S]{0,900}?recoveryPhase\(!!data\.session, CAME_FROM_RESET_LINK\)/,
    "the session the lookup found never reaches the decision",
  );
  assert.match(code, /t\("reset\.expired"\)/);
  assert.match(code, /phase === "expired"[\s\S]{0,900}href=\{resetAskAgainHref\(search\)\}/, "the dead end has no way out of it");
});

// ── Enter works ────────────────────────────────────────────────────────────

test("the form submits", () => {
  // The form once had no submit path at all: a student who typed their
  // password and pressed Enter watched nothing happen, with no error to
  // explain it. Which of the two jobs Enter runs is `intent`'s business — that
  // it runs one of them is this test's.
  const code = src(AUTH);
  const form = code.slice(code.indexOf("<form ref={formRef}"), code.indexOf("</form>"));
  assert.notEqual(form.length, 0, "the form lost its ref");

  const submitters = form.match(/type="submit"/g) ?? [];
  assert.equal(submitters.length, 1, "the form needs exactly one submit button — the one Enter fires");

  // One guard between the two, since the form is prerendered: before the page
  // has read the query it is the sign-up form, and the visit may be a login.
  assert.match(
    code,
    /function handleSubmit\(event: FormEvent<HTMLFormElement>\) \{\s*event\.preventDefault\(\);(?:\s*\/\/[^\n]*)*\s*if \(!showsAuthForm\(sessionState\)\) return;\s*void auth\(intent\);/,
    "submitting the form doesn't sign anyone in",
  );
});

test("the button that isn't the form's default runs the same checks the browser runs", () => {
  // It isn't the form's default action, so it has to ask. Without this the
  // required/email checks apply to one button and not the other.
  const code = src(AUTH);
  assert.match(code, /function handleOtherClick\(\) \{[\s\S]*?reportValidity\(\)/);
  assert.match(code, /onClick=\{handleOtherClick\}/);
});

test("one click is one attempt on every button", () => {
  // `loading` is state and reads null for a frame after the click. A double
  // tap used to send two signups, the second answering "there's already an
  // account with that email" on top of the one that had just worked.
  const auth = src(AUTH);
  assert.match(auth, /const auth = useSingleFlight\(handleAuth\)/);
  assert.match(auth, /const forgot = useSingleFlight\(handleForgot\)/);
  assert.doesNotMatch(auth, /void handleAuth\(/, "a call still bypasses the single-flight wrapper");
  assert.doesNotMatch(auth, /void handleForgot\(/, "a call still bypasses the single-flight wrapper");
  assert.match(src(RESET), /const save = useSingleFlight\(runSave\)/);
});

test("a throw still gives the reset button back", () => {
  const code = src(RESET);
  const body = code.slice(code.indexOf("async function runSave"), code.indexOf("const save ="));
  assert.match(body, /\btry\s*\{/);
  assert.match(body, /\}\s*catch\b/);
  assert.match(body, /\}\s*finally\s*\{[\s\S]*?setSaving\(false\)/);
});

// ── The address ────────────────────────────────────────────────────────────

test("a stray space on the email doesn't read as a wrong password", () => {
  // Phone keyboards and password managers both leave one, and Supabase answers
  // an address with a trailing space with "invalid login credentials".
  //
  // Checked per function rather than per file. Two of these read the address,
  // and a file-wide match stays green while one of them regresses.
  const code = src(AUTH);
  const bodies = {
    handleForgot: code.slice(code.indexOf("async function handleForgot"), code.indexOf("async function handleAuth")),
    handleAuth: code.slice(code.indexOf("async function handleAuth"), code.indexOf("const auth = useSingleFlight")),
  };
  for (const [name, body] of Object.entries(bodies)) {
    assert.notEqual(body.length, 0, `${name} moved`);
    assert.match(body, /const address = email\.trim\(\);/, `${name} uses the address as typed`);
    assert.doesNotMatch(body, /\bemail,\n/, `${name} still passes the raw field to Supabase`);
  }
  assert.match(code, /signInWithPassword\(\{ email: address, password \}\)/);
  assert.match(code, /signUp\(\{\s*email: address,/);
  assert.match(code, /resetPasswordForEmail\(address,/);
});

// ── What a screen reader gets ──────────────────────────────────────────────

test("a failed sign-in is announced, not just drawn", () => {
  // Nothing moves focus when these appear. `alert` for the failure, `status`
  // for "check your email" — the second is not an emergency and shouldn't
  // interrupt what is being read.
  //
  // `[^>]*` because these paragraphs also carry the `id` the fields point at
  // with aria-describedby, and it is written first. Announced once as it
  // appears, and still readable from the field afterwards — see
  // tests/error-describes-field.test.ts.
  const code = src(AUTH);
  assert.match(code, /\{error && \(\s*\n?\s*<p\b[^>]*\srole="alert"/);
  assert.match(code, /\{message && \(\s*\n?\s*<p\b[^>]*\srole="status"/);
  assert.match(src(RESET), /<p\b[^>]*\srole="alert"/);
});

test("the reset page moves focus to what just changed", () => {
  const code = src(RESET);
  assert.match(code, /if \(phase === "ready"\) passwordRef\.current\?\.focus\(\)/);
  assert.match(code, /if \(phase === "done"\) doneRef\.current\?\.focus\(\)/);
  assert.match(code, /ref=\{doneRef\} tabIndex=\{-1\}/);
});

// ── The strings ────────────────────────────────────────────────────────────

test("every new string is translated, not left in English", () => {
  // Typed against en.ts, so a missing key is already a compile error for the
  // other eight. What nothing else catches is one copied across untranslated.
  const keys = [
    "auth.forgotNeedsEmail",
    "auth.resetSending",
    // Every string on the reset screen, derived rather than listed. A state
    // added later is a sentence somebody has to translate, and a hand-written
    // list is exactly the thing that wouldn't mention it.
    ...Object.keys(en.reset).map((k) => `reset.${k}`),
  ];
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const key of keys) {
      const english = translate("en", key);
      assert.ok(english.trim().length > 0, `en ${key} is blank`);
      for (const locale of LOCALES) {
        const out = translate(locale, key);
        assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
        assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
        if (locale !== "en") assert.notEqual(out, english, `${locale} ${key} was left in English`);
      }
    }
  });
});

test("the minimum length in the field is the one the sentence promises", () => {
  // Both password screens reject a short one before spending a round-trip on
  // it, and the sentence they show writes the number out. Raising the constant
  // without rewriting nine sentences tells students the wrong number.
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const locale of LOCALES) {
      assert.match(
        translate(locale, "settings.passwordMin"),
        new RegExp(String(MIN_PASSWORD)),
        `${locale} settings.passwordMin doesn't name ${MIN_PASSWORD}`,
      );
    }
  });
});

test("both password screens enforce the same minimum", () => {
  const code = src(RESET);
  // Per field. There are two, and a file-wide match stays green while one of
  // them loses its attribute.
  const fields = (code.match(/<input[\s\S]*?\/>/g) ?? []).filter((i) => /autoComplete="new-password"/.test(i));
  assert.equal(fields.length, 2, "the new password and its confirmation");
  for (const field of fields) {
    assert.match(field, /minLength=\{MIN_PASSWORD\}/, "a password field doesn't tell the browser the minimum");
    assert.match(field, /\brequired\b/, "a password field can be submitted empty");
  }
  assert.match(code, /password\.length < MIN_PASSWORD/, "a paste past the field skips the check");
  assert.match(
    src(SETTINGS),
    /newPassword\.length < MIN_PASSWORD/,
    "/settings still hardcodes its own number",
  );
});

// ── Nobody learns which addresses have accounts ────────────────────────────

test("the reset form says the same thing whether or not the account exists", () => {
  // Supabase answers identically by design. Branching on the result here would
  // hand an address-checker exactly what it came for.
  const code = src(AUTH);
  const body = code.slice(code.indexOf("async function handleForgot"), code.indexOf("async function handleAuth"));
  assert.notEqual(body.length, 0);
  assert.match(body, /setMessage\(t\("auth\.resetSent"\)\)/);
  assert.doesNotMatch(body, /user_not_found|no account|doesn't exist/i);
});

// ── The reset ends where the student was going ─────────────────────────────

/**
 * w42 auth-way-back. Every other door into an account carries the vetted
 * `?redirect=`; "Forgot password?" sent the email to a bare /reset-password and
 * that page's done link was a hard-coded /dashboard. A student who pressed Buy
 * signed out and couldn't remember the password ended on the dashboard with
 * the purchase forgotten.
 */
test("the reset email's link carries the destination, and the language still merges in", () => {
  assert.equal(resetLandingPath("/upgrade"), "/reset-password?redirect=%2Fupgrade");
  assert.equal(resetLandingPath("/pack/101?tab=quiz"), "/reset-password?redirect=%2Fpack%2F101%3Ftab%3Dquiz");
  assert.equal(resetLandingPath(null), "/reset-password");
  // Vetted on the way into the email too: an absolute or protocol-relative
  // value is dropped, not mailed.
  assert.equal(resetLandingPath("https://evil.example"), "/reset-password");
  assert.equal(resetLandingPath("//evil.example"), "/reset-password");

  // The exact string /auth hands Supabase: ?lang= joins the query rather than
  // starting a second one.
  const url = new URL(withReadersLanguage(`https://stydra.xyz${resetLandingPath("/upgrade")}`, "si"));
  assert.equal(url.pathname, "/reset-password");
  assert.equal(url.searchParams.get("redirect"), "/upgrade");
  assert.equal(url.searchParams.get("lang"), "si");
  assert.equal(url.href.split("?").length, 2, "two query strings on one URL");
});

test("/auth builds the reset link from the vetted redirect, not the raw param", () => {
  const code = src(AUTH);
  const body = code.slice(code.indexOf("async function handleForgot"), code.indexOf("async function handleAuth"));
  assert.match(
    body,
    /redirectTo: withReadersLanguage\(`\$\{window\.location\.origin\}\$\{resetLandingPath\(redirect\)\}`, wanted\)/,
    "the reset email forgets where the student was going",
  );
  // `redirect` is the one already through safeInternalPath.
  assert.match(code, /const redirect = safeInternalPath\(searchParams\.get\("redirect"\)\);/);
});

test("the done link goes to the vetted destination, else the dashboard", () => {
  assert.equal(afterResetPath("?redirect=%2Fpack%2F101"), "/pack/101");
  assert.equal(afterResetPath("?redirect=%2Fupgrade&lang=si"), "/upgrade");
  assert.equal(afterResetPath(""), "/dashboard");
  assert.equal(afterResetPath("?lang=si"), "/dashboard");
  for (const evil of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/\tx"]) {
    assert.equal(afterResetPath(`?redirect=${encodeURIComponent(evil)}`), "/dashboard", evil);
  }
  // The label follows: "Go to my dashboard" over a link to a pack is a lie.
  assert.equal(resetReturnsSomewhere("?redirect=%2Fpack%2F101"), true);
  assert.equal(resetReturnsSomewhere("?redirect=%2Fdashboard"), false);
  assert.equal(resetReturnsSomewhere("?redirect=%2F%2Fevil.example"), false);
  assert.equal(resetReturnsSomewhere(""), false);

  const code = src(RESET);
  const done = code.slice(code.indexOf('{phase === "done" && ('), code.indexOf('{phase === "ready" && ('));
  assert.ok(done.length > 0, "the done panel moved");
  assert.match(done, /href=\{afterResetPath\(search\)\}/, "the done link is hard-coded again");
  assert.doesNotMatch(done, /href="\/dashboard"/);
  assert.match(done, /resetReturnsSomewhere\(search\) \? t\("home\.backToWhereYouWere"\) : t\("reset\.toDashboard"\)/);
  // Read from the address the page was opened on.
  assert.match(code, /useState\(\(\) => \(typeof window === "undefined" \? "" : window\.location\.search\)\)/);
});

test("an expired link's way out still carries the destination", () => {
  assert.equal(resetAskAgainHref("?redirect=%2Fpack%2F101"), "/auth?redirect=%2Fpack%2F101");
  assert.equal(resetAskAgainHref(""), "/auth");
  assert.equal(resetAskAgainHref("?redirect=https%3A%2F%2Fevil.example"), "/auth");
});
