/**
 * The VAPID identity, which nobody pastes.
 *
 * Every subscription a student's browser makes is bound to the public key it
 * was made with, for life. If these keys are not the same on every deploy,
 * every subscription already stored stops being deliverable — silently, since
 * the push service simply refuses a token signed by the wrong key and the cron
 * counts a failure. So the properties worth a test are: deterministic from one
 * input, different for a different input, and shaped the way a browser will
 * accept.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resetVapidKeys, vapidKeys } from "../lib/push-keys";
import { withoutComments } from "./strip-comments";

/** Each case owns the environment, so each puts it back. */
function withEnv(vars: Record<string, string | undefined>, run: () => void) {
  const before = { ...process.env };
  try {
    for (const [key, value] of Object.entries(vars)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetVapidKeys();
    run();
  } finally {
    process.env = before;
    resetVapidKeys();
  }
}

const NONE = {
  VAPID_PUBLIC_KEY: undefined,
  VAPID_PRIVATE_KEY: undefined,
  VAPID_SUBJECT: undefined,
};

test("the derived pair is the same pair every time", () => {
  let first = "";
  withEnv({ ...NONE, CRON_SECRET: "a-production-secret" }, () => {
    first = vapidKeys()!.publicKey;
  });
  withEnv({ ...NONE, CRON_SECRET: "a-production-secret" }, () => {
    // Not a cache hit — `resetVapidKeys` ran in between. A deploy is a new
    // process and this is the property every stored subscription depends on.
    assert.equal(vapidKeys()!.publicKey, first);
  });
});

test("a different secret is a different identity", () => {
  let first = "";
  withEnv({ ...NONE, CRON_SECRET: "one" }, () => {
    first = vapidKeys()!.publicKey;
  });
  withEnv({ ...NONE, CRON_SECRET: "two" }, () => {
    assert.notEqual(vapidKeys()!.publicKey, first);
  });
});

test("the public key is the 65 uncompressed bytes a browser wants", () => {
  withEnv({ ...NONE, CRON_SECRET: "a-production-secret" }, () => {
    const keys = vapidKeys()!;
    const pub = Buffer.from(keys.publicKey, "base64url");
    assert.equal(pub.length, 65, "P-256 uncompressed is 65 bytes");
    assert.equal(pub[0], 0x04, "without the 0x04 prefix, subscribe() throws on the device");
    assert.equal(Buffer.from(keys.privateKey, "base64url").length, 32);

    // And the two halves belong to each other: the scalar regenerates the
    // point. A pair that doesn't match fails at send time, on the push
    // service, where the only symptom is a 403 in a cron log.
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(keys.privateKey, "base64url"));
    assert.equal(ecdh.getPublicKey("base64url"), keys.publicKey);
  });
});

test("an explicit key pair wins over the derived one", () => {
  withEnv(
    { CRON_SECRET: "a-production-secret", VAPID_PUBLIC_KEY: "pasted-public", VAPID_PRIVATE_KEY: "pasted-private", VAPID_SUBJECT: "mailto:hi@stydra.xyz" },
    () => {
      const keys = vapidKeys()!;
      assert.equal(keys.publicKey, "pasted-public");
      assert.equal(keys.privateKey, "pasted-private");
      assert.equal(keys.subject, "mailto:hi@stydra.xyz");
    },
  );
});

test("half a pasted pair turns push off rather than guessing", () => {
  // Falling back to the derived pair here would quietly ignore what somebody
  // typed, and sign every send with a key no stored subscription was made
  // with. Off is the honest state, and /api/push/key reports it as `null`.
  withEnv({ CRON_SECRET: "a-production-secret", VAPID_PUBLIC_KEY: "pasted-public", VAPID_PRIVATE_KEY: undefined }, () => {
    assert.equal(vapidKeys(), null);
  });
});

test("no secret at all is no push, not a crash", () => {
  withEnv({ ...NONE, CRON_SECRET: undefined }, () => {
    assert.equal(vapidKeys(), null);
  });
});

test("a junk subject falls back to the site origin", () => {
  // Push services check the shape of `sub` and reject a token without a
  // `mailto:` or https one — a 400 on every send, for a typo in an env var.
  withEnv({ ...NONE, CRON_SECRET: "a-production-secret", VAPID_SUBJECT: "support@stydra.xyz" }, () => {
    assert.match(vapidKeys()!.subject, /^https:\/\//);
  });
});

test("the service-role key is not a key-derivation input", () => {
  // lib/reminders.ts dropped this reuse on purpose; a database master key
  // deriving a signing key is the same mistake in a new place.
  // Comments stripped: this file says the words in order to explain why it
  // does not read them.
  const source = withoutComments(readFileSync(join(import.meta.dirname, "..", "lib/push-keys.ts"), "utf8"));
  assert.ok(!source.includes("SUPABASE_SERVICE_ROLE_KEY"), "push-keys reads the service-role key");
});
