/**
 * Unsubscribe tokens.
 *
 * This is the one place in the app where an unauthenticated request changes a
 * user's settings — anyone on the internet can hit the endpoint, and the token
 * is the entire check. A forgeable token would let a stranger switch off the
 * reminders that bring students back.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeUnsubToken, sendActivationEmail, sendReminderEmail, verifyUnsubToken } from "../lib/reminders";

// The import is hoisted above this, which is fine: signingKey() reads the
// environment when it's called, not when the module loads. That's also what
// makes the key-rotation test below possible.
process.env.CRON_SECRET = "test-signing-key";

const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-8888-7777-6666-555555555555";

test("a token round-trips to the user it was made for", () => {
  assert.equal(verifyUnsubToken(makeUnsubToken(USER)), USER);
});

test("two users get different tokens", () => {
  assert.notEqual(makeUnsubToken(USER), makeUnsubToken(OTHER));
});

test("swapping in someone else's id is rejected", () => {
  // The attack the signature exists for: take your own unsubscribe link,
  // change the user id, and turn off a stranger's reminders.
  const mine = Buffer.from(makeUnsubToken(USER), "base64url").toString("utf8");
  const mac = mine.slice(mine.lastIndexOf(".") + 1);
  const forged = Buffer.from(`${OTHER}.${mac}`).toString("base64url");

  assert.equal(verifyUnsubToken(forged), null);
});

test("a tampered signature is rejected", () => {
  const decoded = Buffer.from(makeUnsubToken(USER), "base64url").toString("utf8");
  const idx = decoded.lastIndexOf(".");
  const mac = decoded.slice(idx + 1);
  // Flip one hex digit, keeping the length identical so the cheap length
  // check isn't what catches it.
  const flipped = (mac[0] === "0" ? "1" : "0") + mac.slice(1);
  const tampered = Buffer.from(`${USER}.${flipped}`).toString("base64url");

  assert.equal(verifyUnsubToken(tampered), null);
});

test("a token signed with a different key is rejected", () => {
  const token = makeUnsubToken(USER);
  process.env.CRON_SECRET = "rotated-key";
  try {
    assert.equal(verifyUnsubToken(token), null, "rotating the secret must invalidate old links");
  } finally {
    process.env.CRON_SECRET = "test-signing-key";
  }
});

test("garbage never throws — it just doesn't verify", () => {
  // The endpoint is public, so every one of these is a request someone will
  // send. An exception here is a 500 instead of the "invalid link" page.
  for (const bad of ["", ".", "....", "not-base64!!", "🙂", USER, `${USER}.`, `.${USER}`, "a".repeat(5000)]) {
    assert.equal(verifyUnsubToken(bad), null, `should reject ${JSON.stringify(bad.slice(0, 20))}`);
  }
});

test("a signature of the wrong length is rejected without throwing", () => {
  // timingSafeEqual throws on mismatched lengths, so the length check has to
  // come first — otherwise a short token crashes the route.
  const short = Buffer.from(`${USER}.abc`).toString("base64url");
  const long = Buffer.from(`${USER}.${"a".repeat(64)}`).toString("base64url");

  assert.equal(verifyUnsubToken(short), null);
  assert.equal(verifyUnsubToken(long), null);
});

/** Run `fn` with exactly these signing keys in the environment. */
function withKeys(keys: { UNSUB_SECRET?: string; CRON_SECRET?: string; SUPABASE_SERVICE_ROLE_KEY?: string }, fn: () => void | Promise<void>) {
  const names = ["UNSUB_SECRET", "CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY"] as const;
  const saved = names.map((k) => process.env[k]);
  for (const k of names) {
    if (keys[k] === undefined) delete process.env[k];
    else process.env[k] = keys[k];
  }
  const restore = () =>
    names.forEach((k, i) => {
      if (saved[i] === undefined) delete process.env[k];
      else process.env[k] = saved[i];
    });
  let out: void | Promise<void>;
  try {
    out = fn();
  } catch (e) {
    restore();
    throw e;
  }
  return Promise.resolve(out).finally(restore);
}

/** A token as a given key would have signed it, independent of the module. */
function signedWith(key: string, userId: string): string {
  const mac = createHmac("sha256", key).update(userId).digest("hex").slice(0, 32);
  return Buffer.from(`${userId}.${mac}`).toString("base64url");
}

test("UNSUB_SECRET signs new links once it is set", () =>
  withKeys({ UNSUB_SECRET: "unsub-key", CRON_SECRET: "cron-key" }, () => {
    assert.equal(makeUnsubToken(USER), signedWith("unsub-key", USER));
    assert.equal(verifyUnsubToken(makeUnsubToken(USER)), USER);
  }));

test("a link signed with CRON_SECRET before UNSUB_SECRET existed still unsubscribes", () =>
  // Every reminder already sitting in an inbox was signed this way. Breaking
  // those links is answered with the Spam button, not a second try.
  withKeys({ UNSUB_SECRET: "unsub-key", CRON_SECRET: "cron-key" }, () => {
    assert.equal(verifyUnsubToken(signedWith("cron-key", USER)), USER);
  }));

test("with no signing key, no link is made and nothing verifies", () =>
  withKeys({ SUPABASE_SERVICE_ROLE_KEY: "service-role" }, async () => {
    assert.throws(() => makeUnsubToken(USER), /UNSUB_SECRET/);
    // Neither the old hardcoded fallback nor the database master key is a key.
    assert.equal(verifyUnsubToken(signedWith("insecure-dev-key", USER)), null);
    assert.equal(verifyUnsubToken(signedWith("service-role", USER)), null);
    // And the senders refuse rather than mail a footer link that cannot work.
    const common = { to: "ana@school.test", userId: USER, subject: "s", locale: "en" as const, username: null };
    assert.match(await sendReminderEmail({ ...common, due: 3, streak: 0 }), /^error:.*UNSUB_SECRET/);
    assert.match(await sendActivationEmail({ ...common, packTitle: "Cells" }), /^error:.*UNSUB_SECRET/);
  }));

test("no signing key is written into the source", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "lib", "reminders.ts"), "utf8");
  assert.doesNotMatch(src, /["'`]insecure-dev-key["'`]/);
  assert.doesNotMatch(src, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
});
