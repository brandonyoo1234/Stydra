/**
 * A screen that asks someone to choose a password has to say how long it has
 * to be.
 *
 * There are three of them. /settings changes a password for someone who knows
 * the old one, /reset-password sets one for someone who doesn't, and /auth —
 * the front door — creates the first one every account ever has. The first two
 * refused a short password against `MIN_PASSWORD` and showed
 * `settings.passwordMin`, which writes the number out. The third refused
 * nothing: it sent whatever was typed, and what came back was Supabase's
 * `weak_password`, which this app words as "That password is too easy to
 * guess. Try a longer one."
 *
 * Two claims and neither is the rule. It names no number, so a student who
 * tried four characters tries five and is refused again with the same
 * sentence; and it describes a *guessability* rule, when what actually
 * refused them was a length. The one screen where every customer chooses a
 * password was the one that never told them the rule it was enforcing.
 *
 * So the rule this file checks is derived from the calls rather than from a
 * list of screens: **wherever the app hands Supabase a password to store, the
 * value it hands over is refused below `MIN_PASSWORD` first, the refusal shows
 * the sentence that writes the number out, and that sentence names the number
 * in all ten languages.** A fourth screen that sets a password is checked the
 * day it is written, without anybody remembering this file exists.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sources, block, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { MIN_PASSWORD } from "../lib/password";

/**
 * The sentence that writes the number out, spelled once.
 *
 * Two spellings name it, and both are correct. A screen that prints the
 * refusal on the spot renders it now — `text: t("settings.passwordMin")`. A
 * screen that puts the refusal away in state to be printed by something else
 * stores the key — `key: "settings.passwordMin"` — because a sentence held
 * over travels as a `KeyedMsg` and is translated where it is shown, not where
 * it is raised. Matching only the first spelling would be a rule about which
 * screens happen to render inline today, so what's required is the sentence's
 * name, quoted, however the screen carries it.
 */
const STATES_THE_RULE = /"settings\.passwordMin"/;

/**
 * The name of the variable a `signUp`/`updateUser` argument object hands over
 * as the password, or null when the call isn't setting one.
 *
 * `updateUser` is also how the email is changed — `{ email: newEmail }` — and
 * that call has no business being held to a password rule. Shorthand
 * (`{ password }`) names the variable `password`; a written-out property
 * (`{ password: newPassword }`) names its value.
 */
function passwordArg(args: string): string | null {
  const m = args.match(/[{,]\s*password\s*(?::\s*([A-Za-z_$][\w$]*))?\s*[,}]/);
  return m ? (m[1] ?? "password") : null;
}

type Site = { rel: string; line: number; name: string; at: number; code: string };

/** Every call in the app that stores a password, and the value it stores. */
function passwordWrites(): Site[] {
  const out: Site[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\bauth\.(?:signUp|updateUser)\s*\(/g)) {
      // The `(` the match ends on, walked to its partner so an argument object
      // holding parens of its own — `${window.location.origin}${f(x)}` — is
      // read whole rather than cut at the first `)`.
      const open = m.index + m[0].length - 1;
      const name = passwordArg(code.slice(open, closeParen(code, open)));
      if (!name) continue;
      out.push({ rel, line: code.slice(0, m.index).split("\n").length, name, at: m.index, code });
    }
  }
  return out;
}

const SITES = passwordWrites();

test("the scan finds the screens that set a password", () => {
  // Named individually, because "all of them pass" is also what an empty list
  // reports. These three are the ones that exist; the rules below are written
  // against whatever the scan finds, so a fourth is covered on the day it lands.
  const files = new Set(SITES.map((s) => s.rel));
  for (const rel of ["app/auth/page.tsx", "app/reset-password/page.tsx", "app/settings/page.tsx"]) {
    assert.ok(files.has(rel), `${rel} no longer reads as a screen that sets a password`);
  }
});

test("a password the app stores is refused below the minimum before it is sent", () => {
  for (const site of SITES) {
    const guard = new RegExp(`\\b${site.name}\\.length\\s*<\\s*MIN_PASSWORD`);
    const found = site.code.search(guard);
    assert.notEqual(
      found,
      -1,
      `${site.rel}:${site.line} sends "${site.name}" to Supabase without checking its length against MIN_PASSWORD — ` +
        "the student spends a round trip to be told a rule this app already knows",
    );
    assert.match(
      site.code,
      /import \{[^}]*\bMIN_PASSWORD\b[^}]*\} from "@\/lib\/password"/,
      `${site.rel} names MIN_PASSWORD without importing the one everything else reads`,
    );
  }
});

test("the refusal says what the rule is, and stops", () => {
  // A check that computes the verdict and carries on is the same round trip
  // with an extra branch; a check whose sentence doesn't name the number leaves
  // the student guessing in exactly the way the server's answer already did.
  for (const site of SITES) {
    const at = site.code.search(new RegExp(`\\b${site.name}\\.length\\s*<\\s*MIN_PASSWORD`));
    const body = block(site.code, site.code.indexOf("{", at));
    assert.match(
      body,
      STATES_THE_RULE,
      `${site.rel}:${site.line} refuses a short password without showing settings.passwordMin — ` +
        "the one sentence that writes the number out",
    );
    assert.match(
      body,
      /\breturn\b/,
      `${site.rel}:${site.line} refuses a short password and sends it anyway`,
    );
  }
});

test("the sentence names the number in every language the app ships", () => {
  // The other half. A guard that fires and a sentence that names a different
  // number is the same student, refused twice, told the wrong rule the second
  // time — and Sinhala readers would be the last to find out.
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    assert.ok(LOCALES.length === 10, `LOCALES is ${LOCALES.length} — this rule covers all of them`);
    for (const locale of LOCALES) {
      const sentence = translate(locale, "settings.passwordMin");
      assert.match(
        sentence,
        new RegExp(`(?<!\\d)${MIN_PASSWORD}(?!\\d)`),
        `${locale} settings.passwordMin doesn't name ${MIN_PASSWORD}: ${sentence}`,
      );
    }
  });
});

test("signing in is not held to the rule for choosing a password", () => {
  // The box on /auth is the login box as well. An account made when the
  // project minimum was lower can hold a shorter password than this, and
  // refusing to *send* it would lock its owner out of their own account to
  // enforce a rule about new accounts. So the field carries no `minLength`,
  // and the check names the action it belongs to.
  const auth = withoutComments(
    SITES.find((s) => s.rel === "app/auth/page.tsx")?.code ?? "",
  );
  assert.notEqual(auth, "", "the sign-in page no longer signs anyone up");
  assert.match(
    auth,
    /action === "signup" && password\.length < MIN_PASSWORD/,
    "the minimum for a new password is being applied to signing in as well",
  );
  const field = auth.slice(auth.indexOf('id="password"'), auth.indexOf('id="password"') + 700);
  assert.doesNotMatch(field, /minLength=/, "the shared password box refuses to submit a short existing password");
});
