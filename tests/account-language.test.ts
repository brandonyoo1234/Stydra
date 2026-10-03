/**
 * The reset link sent from Settings, in the reader's language.
 *
 * /auth has sent its two emailed links through `withReadersLanguage` since the
 * language work (tests/language-unset.test.ts holds that). Settings sends the
 * same reset mail from its own button and did not: a student reading Settings
 * in Sinhala pressed "email me a reset link", opened the mail on another
 * device, and met the reset form in English.
 *
 * There is no DOM in this suite, so this reads the call. The address the
 * browser actually sends is measured in the harness, not here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { withReadersLanguage } from "../lib/i18n/account-language";

const SETTINGS = withoutComments(src("app/settings/page.tsx"));
const AUTH = withoutComments(src("app/auth/page.tsx"));

/** The `redirectTo` a page hands to `resetPasswordForEmail`, as written. */
function resetRedirect(page: string): string | null {
  return /resetPasswordForEmail\([^,]+,\s*\{\s*redirectTo:\s*([^\n]*)\n/.exec(page)?.[1] ?? null;
}

test("the reset link Settings sends says the language the reader asked for", () => {
  const sent = resetRedirect(SETTINGS);
  assert.ok(sent, "the Settings reset call moved");
  assert.equal(sent, "withReadersLanguage(`${window.location.origin}/reset-password`, wanted),",
    "the Settings reset link carries no language");

  // Word for word the link /auth sends, so the two cannot drift apart — but
  // for the destination /auth also carries (w42 auth-way-back: a reset ends
  // where the student was going). Settings has no `?redirect=` to carry.
  assert.equal(
    sent.replace("/reset-password`", "${resetLandingPath(redirect)}`"),
    resetRedirect(AUTH),
    "Settings and /auth send different reset links",
  );

  // `wanted` is the provider's, and it is not `locale`: see
  // lib/i18n/account-language.ts for what `locale` got wrong.
  assert.match(SETTINGS, /import \{ withReadersLanguage \} from "@\/lib\/i18n\/account-language";/);
  assert.match(SETTINGS, /const \{ t, locale, wanted \} = useI18n\(\);/,
    "Settings reads `wanted` from somewhere other than the provider");
});

test("a reset link names the language, and a reader with none gets the bare link", () => {
  const href = "https://stydra.xyz/reset-password";
  assert.equal(withReadersLanguage(href, "si"), `${href}?lang=si`);
  assert.equal(withReadersLanguage(href, "ko"), `${href}?lang=ko`);
  assert.equal(withReadersLanguage(href, null), href);
});
