/**
 * The one screen that changes a password without asking for the old one.
 *
 * /settings does the same job behind a current-password check it verifies with
 * `signInWithPassword`. /reset-password has to skip that check — the whole
 * point is that the student doesn't know the password — so what stands in its
 * place is proof that this page load came from a link in their own inbox.
 * These tests are about that proof, and about the screens on either side of it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasRecoveryCredentials } from "../lib/recovery-link";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function withoutComments(s: string) {
  return s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const PAGE = "app/reset-password/page.tsx";

// ── The proof ──────────────────────────────────────────────────────────────

test("a real reset link is recognised by its own fragment", () => {
  // What Supabase actually redirects to, in the order it writes it.
  assert.equal(
    hasRecoveryCredentials(
      "#access_token=eyJhbGciOiJIUzI1NiJ9.e30.sig&expires_at=1900000000&expires_in=3600" +
        "&refresh_token=v1lk3Qm&token_type=bearer&type=recovery",
    ),
    true,
  );
});

test("saying recovery is not the same as proving it", () => {
  // The bypass this whole file exists for: anyone standing at a signed-in
  // browser can type a fragment. Without a token it proves nothing.
  assert.equal(hasRecoveryCredentials("#type=recovery"), false);
  assert.equal(hasRecoveryCredentials("#type=recovery&access_token="), false);
});

test("an ordinary sign-in callback is not a reset link", () => {
  // Magic links and email confirmations land with a token too, and neither of
  // them is somebody proving they can read the inbox for a password change.
  assert.equal(hasRecoveryCredentials("#access_token=abc&type=magiclink"), false);
  assert.equal(hasRecoveryCredentials("#access_token=abc&type=signup"), false);
  assert.equal(hasRecoveryCredentials("#access_token=abc"), false);
});

test("a page with no fragment at all proves nothing", () => {
  for (const hash of ["", "#", "#/", "#section"]) {
    assert.equal(hasRecoveryCredentials(hash), false, `accepted ${hash || "(empty)"}`);
  }
});

test("a dead link's error fragment is not credentials", () => {
  // Recovery links are single-use and webmail scanners open them first, so this
  // is the fragment students hit most often after the real one.
  assert.equal(
    hasRecoveryCredentials(
      "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    ),
    false,
  );
});

test("the leading hash is the browser's, not the parser's", () => {
  assert.equal(hasRecoveryCredentials("access_token=abc&type=recovery"), true);
});

// ── The screens ────────────────────────────────────────────────────────────

test("a session on its own no longer opens the form", () => {
  // The bug: `data.session ? "ready" : "expired"`. Every signed-in visitor has
  // a session, so typing this URL on a laptop somebody left open was enough to
  // set a new password and keep the account.
  const code = withoutComments(src(PAGE));
  assert.doesNotMatch(code, /data\.session \? "ready"/, "any session still opens the form");
  assert.match(code, /CAME_FROM_RESET_LINK/, "nothing checks where the visitor came from");
});

test("an ordinary sign-in event no longer opens the form", () => {
  // Same hole through the listener: SIGNED_IN fires for every sign-in there is.
  const code = withoutComments(src(PAGE));
  assert.doesNotMatch(code, /event === "SIGNED_IN"/, "SIGNED_IN still opens the form");
  assert.match(code, /event === "PASSWORD_RECOVERY"/, "the recovery event is no longer heard");
});

test("the fragment is read before the client can strip it", () => {
  // supabase-js removes the tokens from the URL once it has consumed them, so
  // this has to happen at module scope. An effect runs too late, and a test
  // that only asks whether the file mentions the fragment would pass either way.
  const code = withoutComments(src(PAGE));
  const capture = code.indexOf("hasRecoveryCredentials(window.location.hash)");
  assert.notEqual(capture, -1, "the fragment is never read");
  assert.ok(capture < code.indexOf("export default function"), "read inside the component");
  assert.ok(capture < code.indexOf("useEffect("), "read inside an effect");
});

test("a signed-in visitor is sent to the screen that asks for the old password", () => {
  const code = withoutComments(src(PAGE));
  assert.match(code, /"signedIn"/, "there is no screen for an ordinary signed-in visitor");
  assert.match(code, /href="\/settings"/, "the signed-in screen leads nowhere");
  // /auth would be a dead end: it redirects anyone already signed in.
  assert.doesNotMatch(code, /reset\.alreadySignedIn[\s\S]{0,400}href="\/auth"/);
});

test("the screen that does ask for the old password still asks", () => {
  // The other half of the pair. If /settings ever drops its check, closing this
  // page's door achieves nothing.
  const settings = withoutComments(src("app/settings/page.tsx"));
  assert.match(settings, /signInWithPassword/, "/settings no longer verifies the current password");
  assert.match(settings, /resetPasswordForEmail/, "/settings can no longer email a fresh link");
});

test("every state the reset screen can show has words for it", () => {
  const code = src(PAGE);
  for (const key of Object.keys(en.reset)) {
    assert.match(code, new RegExp(`t\\("reset\\.${key}"\\)`), `reset.${key} is never shown`);
  }
});
