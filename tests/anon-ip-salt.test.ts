/**
 * A production deploy without ANON_IP_SALT says so.
 *
 * The fallback salt is a string in a public-facing repository, and an IPv4
 * address is a small enough space to walk, so without the variable the demo
 * table's IP hashes are reversible. It is not refused — the default still
 * meters /try, and changing it would re-bucket every visitor into a fresh demo
 * — but it has to be visible in the logs rather than discovered in an audit.
 *
 * Its own file, so the once-per-instance flag starts clear.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hashIp } from "../lib/anon-quota";

const env = process.env as Record<string, string | undefined>;

function capturingErrors<T>(fn: () => T): { out: T; errors: string[] } {
  const errors: string[] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
  try {
    return { out: fn(), errors };
  } finally {
    console.error = real;
  }
}

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, env[k]]));
  const apply = (v: Record<string, string | undefined>) => {
    for (const [k, value] of Object.entries(v)) {
      if (value === undefined) delete env[k];
      else env[k] = value;
    }
  };
  apply(vars);
  try {
    return fn();
  } finally {
    apply(saved);
  }
}

test("outside production a missing salt is silent", () => {
  const { errors } = withEnv({ NODE_ENV: "development", ANON_IP_SALT: undefined }, () =>
    capturingErrors(() => hashIp("203.0.113.5")),
  );
  assert.deepEqual(errors, []);
});

test("in production a configured salt is silent", () => {
  const { errors } = withEnv({ NODE_ENV: "production", ANON_IP_SALT: "a-real-salt" }, () =>
    capturingErrors(() => hashIp("203.0.113.5")),
  );
  assert.deepEqual(errors, []);
});

test("in production a missing salt logs an error once, and hashes exactly as before", () => {
  const { out, errors } = withEnv({ NODE_ENV: "production", ANON_IP_SALT: undefined }, () =>
    capturingErrors(() => [hashIp("203.0.113.5"), hashIp("203.0.113.6")]),
  );
  assert.equal(errors.length, 1, `expected one error, got ${JSON.stringify(errors)}`);
  assert.match(errors[0], /ANON_IP_SALT/);
  // Unchanged buckets: a different default would hand every visitor a new demo.
  const before = createHash("sha256").update("stydra-anon-try:203.0.113.5").digest("hex");
  assert.equal(out[0], before);
});
