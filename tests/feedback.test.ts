/**
 * The feedback form — the one channel a student has when something breaks.
 *
 * It is the least-worked-on page in the app and the most load-bearing when
 * anything else goes wrong: a bug report, a refund request, a "the upload
 * never finished" all arrive through this box. Everything it got wrong, it got
 * wrong in a way that ends with the message not arriving:
 *
 *  - A failed insert printed PostgREST's own sentence at the student. That
 *    text is English on a page that ships in nine languages, and it names our
 *    columns and our policies.
 *  - Whether the table was missing was decided by a regex over that English
 *    sentence, so a wording change upstream silently reclassifies the error.
 *  - Nothing caught a throw. A connection dropped mid-request left the button
 *    reading "Sending…" for good, and the only way out was a reload, which
 *    took what they had written with it.
 *  - A send in the first second after load went in with no user id and no
 *    email — a bug report from nobody, with no way to reply.
 *
 * The page has no DOM here, so the wiring is checked by reading it, and the
 * strings are checked against the dictionaries.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const PAGE = "app/feedback/page.tsx";

// ── Nothing from the database reaches the student ──────────────────────────

test("the raw database error is never what the student reads", () => {
  const code = src(PAGE);
  assert.doesNotMatch(
    code,
    /setError\([^)]*(insertError|error)\.message/,
    "PostgREST's sentence is being shown as the failure message",
  );
  assert.doesNotMatch(
    code,
    /\{\s*msg:\s*\w*[Ee]rror\.message\s*\}/,
    "the raw message is being interpolated into a translated string",
  );
});

test("no screen interpolates a database message into a sentence", () => {
  // The dictionaries are the other half of it: a `{msg}` slot in a translated
  // string is an invitation to paste an upstream error into it, which is how
  // this one got there. There is no legitimate use of one in this app —
  // failures are named by code and translated, never quoted.
  const dicts = readdirSync(join(ROOT, "lib/i18n/dictionaries"));
  for (const file of dicts) {
    assert.doesNotMatch(
      src(`lib/i18n/dictionaries/${file}`),
      /\{msg\}/,
      `${file} has a string that quotes a raw error`,
    );
  }
});

test("a missing table is recognised by its code, not by English", () => {
  const code = src(PAGE);
  assert.match(code, /PGRST205/, "the PostgREST code for a missing table isn't checked");
  assert.match(code, /42P01/, "the Postgres code for a missing table isn't checked");
  assert.doesNotMatch(
    code,
    /test\(insertError\.message\)|insertError\.message\)/,
    "the error is still being classified by matching English words in it",
  );
});

// ── The button always comes back ───────────────────────────────────────────

test("a throw still clears the sending state", () => {
  // supabase-js normally reports failures in `error`, but a connection dropped
  // mid-request throws instead. Without the finally the button stays disabled
  // and reading "Sending…" until a reload.
  const code = src(PAGE);
  const body = code.slice(code.indexOf("async function runSubmit"), code.indexOf("const submit ="));
  assert.match(body, /\btry\s*\{/, "the insert isn't inside a try");
  assert.match(body, /\}\s*catch\b/, "a thrown insert isn't caught");
  assert.match(body, /\}\s*finally\s*\{[\s\S]*?setSending\(false\)/, "setSending(false) isn't in a finally");
});

test("one click sends one message", () => {
  // `sending` is state, so it still reads false for a frame after the click —
  // long enough for a phone's double tap to file the same note twice.
  const code = src(PAGE);
  assert.match(code, /useSingleFlight/, "nothing guards a double submit");
  assert.match(code, /const submit = useSingleFlight\(runSubmit\)/);
  assert.match(code, /onSubmit=\{\(e\) => \{ e\.preventDefault\(\); void submit\(\); \}\}/);
});

// ── The message arrives attached to someone ────────────────────────────────

test("a fast send waits for the auth lookup instead of filing anonymously", () => {
  const code = src(PAGE);
  assert.match(code, /const \[authChecked, setAuthChecked\] = useState\(false\)/);
  const body = code.slice(code.indexOf("async function runSubmit"), code.indexOf("const submit ="));
  assert.match(body, /if \(!authChecked\) \{[\s\S]*?whoIsSignedIn\(\)/, "a send before the lookup lands goes in with no user");
  assert.match(body, /user_id: uid/, "the insert still uses the state that may not be set yet");
  // And the lookup it waits on is still a lookup: see
  // tests/feedback-author-survives-silence.test.ts for what it does with the
  // answer.
  assert.match(
    code.slice(code.indexOf("async function whoIsSignedIn")),
    /sharedGetUser\(supabase\)/,
    "the resolution no longer asks the auth server anything",
  );
});

test("the auth lookup failing doesn't wedge the form", () => {
  // Offline, or the auth host is down. Not knowing who they are is no reason
  // to refuse the message — but an uncaught rejection leaves authChecked false
  // for ever, so every send pays for a second lookup that also fails.
  const code = src(PAGE);
  assert.match(code, /\.catch\(\(e\) => \{[\s\S]*?setAuthChecked\(true\)/);
});

// ── What a screen reader gets ──────────────────────────────────────────────

test("the type pills are real radios, not four buttons with no state", () => {
  // Styled <button>s announce nothing about which of the four is chosen, and
  // give no arrow-key movement. Native radios come with both.
  const code = src(PAGE);
  assert.match(code, /<input type="radio" name="feedback-type"/);
  assert.doesNotMatch(code, /<button[^>]*onClick=\{\(\) => setType/, "the old buttons are back");
  assert.match(code, /<legend className="sr-only">\{t\("feedback\.typeLabel"\)\}<\/legend>/);
});

test("both fields have a name that survives being typed into", () => {
  // A placeholder is not a label: it disappears at the first keystroke, and
  // some screen readers never announce it at all.
  const code = src(PAGE);
  assert.match(code, /aria-label=\{t\("feedback\.messageLabel"\)\}/);
  assert.match(code, /aria-label=\{t\("feedback\.emailLabel"\)\}/);
});

test("a failed send is announced, not just drawn", () => {
  assert.match(src(PAGE), /<p role="alert"/);
});

test("the thank-you panel takes focus with it", () => {
  // It replaces the whole form, so without this focus lands on the body and a
  // screen reader hears nothing about the message having gone.
  const code = src(PAGE);
  assert.match(code, /if \(sent\) thanksRef\.current\?\.focus\(\)/);
  assert.match(code, /ref=\{thanksRef\} tabIndex=\{-1\}/);
});

// ── The size of the thing ──────────────────────────────────────────────────

test("the message has a ceiling, and says so before it hits one", () => {
  // A box that silently stops accepting letters reads as a broken page.
  const code = src(PAGE);
  assert.match(code, /maxLength=\{MAX_MESSAGE\}/);
  assert.match(code, /const MAX_MESSAGE = 5_000/);
  assert.match(code, /nearLimit &&/, "nothing tells them they're near the limit");
  assert.match(code, /formatNumber\(locale, message\.length\)/, "the counter isn't in the reader's number format");
});

// ── The strings ────────────────────────────────────────────────────────────

test("every new label is translated, not left in English", () => {
  // Typed against en.ts, so a missing key is already a compile error for the
  // other eight. What nothing else checks is one of them being copied across
  // untranslated.
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    const keys = ["feedback.typeLabel", "feedback.messageLabel", "feedback.emailLabel", "feedback.couldntSend"];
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

test("the failure sentence tells them what to do about it", () => {
  // It replaced "Couldn't send: <postgrest>". A dead end in nine languages is
  // no better than a leak in one.
  const en = translate("en", "feedback.couldntSend");
  assert.doesNotMatch(en, /\{/, "it still has a slot for an error to be pasted into");
  assert.ok(en.length > 20, "it says nothing about what to try");
});
