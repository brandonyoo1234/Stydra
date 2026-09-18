/**
 * What the subscribe route accepts, and what it keeps.
 *
 * The endpoint in this body is a URL the cron will POST to, nightly, from our
 * own servers, with a service-role client in the same process. That makes it
 * the one field on this route worth being strict about: an attacker who can
 * store `http://169.254.169.254/latest/meta-data/` has a scheduled job
 * fetching a cloud metadata service on their behalf. Hence an allowlist of the
 * four push services that exist, rather than a URL sanity check.
 *
 * The rest is the storage shape: `app_metadata` rides in every access token
 * this account is issued, so what goes in there is capped and deduped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ENDPOINT_CHARS, allowedPushEndpoint, normalizeTimeZone } from "../lib/push-endpoint";
import { MAX_SUBS, mergeSubs, pushStepFrom, pushSentDayFrom, subsFrom, type PushSub } from "../lib/push-store";

const FCM = "https://fcm.googleapis.com/fcm/send/abc123";

const sub = (endpoint: string, at = "2026-09-18T00:00:00.000Z"): PushSub => ({
  endpoint,
  p256dh: "BJx".padEnd(87, "y"),
  auth: "c2VjcmV0",
  tz: "Asia/Seoul",
  at,
});

// ── the allowlist ─────────────────────────────────────────────────────────
test("the four real push services are accepted", () => {
  for (const endpoint of [
    FCM,
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://autopush.prod.push.services.mozilla.com/wpush/v2/gAAA",
    "https://web.push.apple.com/QBCD",
    "https://abc.notify.windows.com/w/?token=x",
  ]) {
    assert.equal(allowedPushEndpoint(endpoint), true, endpoint);
  }
});

test("an endpoint pointed anywhere else is refused", () => {
  for (const endpoint of [
    "http://169.254.169.254/latest/meta-data/", // the reason the allowlist exists
    "https://169.254.169.254/",
    "http://localhost:3000/admin",
    "https://stydra.xyz/api/cron/reminders",
    "https://evil.example/fcm.googleapis.com",
    "https://fcm.googleapis.com.evil.example/send",
    "https://notfcm.googleapis.com/send",
    "http://fcm.googleapis.com/fcm/send/abc", // https only
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8080/fcm/send/abc",
    "https://push.services.mozilla.com/wpush/v2/x", // the bare suffix, not a subdomain
    "not a url",
    "",
  ]) {
    assert.equal(allowedPushEndpoint(endpoint), false, endpoint);
  }
});

test("an endpoint longer than the cap is refused", () => {
  assert.equal(allowedPushEndpoint(`${FCM}${"x".repeat(MAX_ENDPOINT_CHARS)}`), false);
});

// ── the time zone ─────────────────────────────────────────────────────────
test("a time zone is kept only if the platform knows it", () => {
  assert.equal(normalizeTimeZone("Asia/Seoul"), "Asia/Seoul");
  assert.equal(normalizeTimeZone("UTC"), "UTC");
  // Stored as null rather than refused: a student whose browser reports a zone
  // Node has never heard of should still get reminders.
  assert.equal(normalizeTimeZone("Middle/Earth"), null);
  assert.equal(normalizeTimeZone(""), null);
  assert.equal(normalizeTimeZone(42), null);
  assert.equal(normalizeTimeZone("x".repeat(200)), null);
});

// ── what gets stored ──────────────────────────────────────────────────────
test("re-subscribing the same device does not evict it", () => {
  // The cap is one, and this is the common case: permission re-granted, or
  // `syncPush` after a VAPID change. Without the dedupe on endpoint, a device
  // replacing itself would push itself out of a list of one.
  const merged = mergeSubs([sub(FCM, "old")], sub(FCM, "new"));
  assert.equal(merged.length, 1);
  assert.equal(merged[0].at, "new");
});

test("a second device takes the slot, newest first", () => {
  const merged = mergeSubs([sub(FCM)], sub("https://web.push.apple.com/QBCD"));
  assert.equal(merged.length, MAX_SUBS);
  assert.equal(merged[0].endpoint, "https://web.push.apple.com/QBCD");
});

test("a malformed stored entry is skipped, not sent to", () => {
  // Whatever is in `app_metadata` was last written by this code, a future
  // version of it, or a human in the Supabase dashboard. An entry with no
  // `keys` reaches web-push as an object it throws on, inside the cron loop.
  const kept = subsFrom({
    push: [
      { endpoint: FCM, p256dh: "k", auth: "a" },
      { endpoint: FCM.replace("abc123", "def456"), p256dh: "k" },
      { p256dh: "k", auth: "a" },
      null,
      "nope",
    ],
  });
  assert.deepEqual(kept.map((s) => s.endpoint), [FCM]);
  assert.equal(kept[0].tz, null);
});

test("nothing stored reads as nothing, for every shape of nothing", () => {
  for (const meta of [null, undefined, {}, { push: null }, { push: "yes" }, { push: {} }]) {
    assert.deepEqual(subsFrom(meta), []);
  }
});

test("the nudge step is read defensively and clamped", () => {
  assert.equal(pushStepFrom({ push_step: 2 }), 2);
  assert.equal(pushStepFrom({}), 0);
  assert.equal(pushStepFrom({ push_step: -4 }), 0);
  assert.equal(pushStepFrom({ push_step: "3" }), 0);
  // Clamped rather than trusted: a stored 99 must still read as "done", and
  // `nopackStepDue` indexes NOPACK_DAYS with it.
  assert.equal(pushStepFrom({ push_step: 99 }), 3);
});

test("the day mark push keeps is its own, and a string", () => {
  assert.equal(pushSentDayFrom({ push_sent: "2026-09-18" }), "2026-09-18");
  assert.equal(pushSentDayFrom({ push_sent: 20260918 }), null);
  assert.equal(pushSentDayFrom({}), null);
});
