/**
 * What a one-click unsubscribe client is told.
 *
 * The reminder email carries `List-Unsubscribe-Post`, so Gmail and Yahoo may
 * POST the unsubscribe URL from their own servers and never open a browser.
 * That caller reads the status line and nothing else, and it reports what it
 * read to the student as "you've been unsubscribed" — then stops offering the
 * control. So a failure answered 200 is not a failure the student can retry;
 * it is a student who believes they unsubscribed and keeps getting email, whose
 * next move is the Spam button.
 *
 * These are about the status, therefore, more than the sentence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CONFIRM,
  INVALID_LINK,
  SAVE_FAILED,
  TURNED_OFF,
  UNAVAILABLE,
  renderUnsubPage,
  unsubscribe,
  type UnsubPage,
} from "../lib/unsub";
import { makeUnsubToken, verifyUnsubToken } from "../lib/reminders";
import { translate } from "../lib/i18n";

process.env.CRON_SECRET = "test-signing-key";

/** What a page says, for a test that needs to name the page it is asserting on. */
const title = (page: UnsubPage) => translate("en", page.titleKey);
const body = (page: UnsubPage) => translate("en", page.bodyKey);

const USER = "11111111-2222-3333-4444-555555555555";
const FAKE_ADMIN = {} as SupabaseClient;

/** A saver that answers however the test needs, and records that it was asked. */
function saver(error: { message: string } | null) {
  const calls: { userId: string; fields: Record<string, unknown> }[] = [];
  return {
    calls,
    save: async (_c: SupabaseClient, userId: string, fields: Record<string, unknown>) => {
      calls.push({ userId, fields });
      return { error };
    },
  };
}

// ── The write, and what each way it can go is answered with ────────────────

test("turning reminders off writes the flag for the user in the token", async () => {
  const s = saver(null);
  const page = await unsubscribe(USER, () => FAKE_ADMIN, s.save);

  assert.deepEqual(s.calls, [{ userId: USER, fields: { reminders_enabled: false } }]);
  assert.equal(page, TURNED_OFF);
});

test("a write that took is the only 2xx a POST can answer with", async () => {
  const ok = await unsubscribe(USER, () => FAKE_ADMIN, saver(null).save);
  assert.ok(ok.status >= 200 && ok.status < 300, "a completed unsubscribe is a success");

  // Every other page this endpoint can produce on a POST.
  for (const page of [INVALID_LINK, UNAVAILABLE, SAVE_FAILED] as UnsubPage[]) {
    assert.ok(
      page.status < 200 || page.status >= 300,
      `"${title(page)}" answers ${page.status}, which a one-click client reads as done`,
    );
  }
});

test("a write that failed is not reported as an unsubscribe", async () => {
  const page = await unsubscribe(USER, () => FAKE_ADMIN, saver({ message: "RLS" }).save);

  assert.notEqual(page, TURNED_OFF);
  assert.ok(page.status >= 500, `a failed write answered ${page.status}`);
});

test("a deployment with no service credentials says so, retryably", async () => {
  const s = saver(null);
  const page = await unsubscribe(USER, () => null, s.save);

  assert.equal(page, UNAVAILABLE);
  assert.deepEqual(s.calls, [], "nothing was written, so nothing may be claimed");
  // 503, not 500: nothing was attempted, and a client that comes back later may
  // well find it working.
  assert.equal(page.status, 503);
});

test("a link that doesn't verify is refused, and never reads the credentials", async () => {
  let asked = 0;
  const s = saver(null);
  const page = await unsubscribe(
    null,
    () => {
      asked++;
      return FAKE_ADMIN;
    },
    s.save,
  );

  assert.equal(page, INVALID_LINK);
  assert.equal(asked, 0, "an unverified request must not reach the service credentials");
  assert.deepEqual(s.calls, []);
  assert.ok(page.status >= 400 && page.status < 500, `a bad token answered ${page.status}`);
});

test("the four outcomes a POST can reach are all different statuses", () => {
  const seen = [INVALID_LINK, UNAVAILABLE, SAVE_FAILED, TURNED_OFF].map((p) => p.status);
  assert.equal(new Set(seen).size, seen.length, `statuses collide: ${seen.join(", ")}`);
});

// ── The page itself ────────────────────────────────────────────────────────

test("a page renders at its own status", async () => {
  for (const page of [INVALID_LINK, UNAVAILABLE, SAVE_FAILED, TURNED_OFF, CONFIRM]) {
    const res = await renderUnsubPage(page, "en");
    assert.equal(res.status, page.status, `"${title(page)}" rendered at ${res.status}`);
    const html = await res.text();
    assert.ok(html.includes(title(page)), `"${title(page)}" isn't on its own page`);
  }
});

test("a rendered page is HTML a mail client's browser will draw, and not indexed", async () => {
  const res = await renderUnsubPage(SAVE_FAILED, "en");
  assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  // A 5xx with no body is a browser error page; this one has to keep saying its
  // sentence to the person who clicked the footer link. Matched in pieces
  // because the copy is escaped on the way out — the apostrophe in "Couldn't"
  // is `&#39;` in the markup and an apostrophe on the screen.
  const html = await res.text();
  for (const word of body(SAVE_FAILED).split(" ").filter((w) => /^[\w.]+$/.test(w))) {
    assert.ok(html.includes(word), `"${word}" is missing from the page`);
  }
});

test("only the confirmation page carries the button that acts", async () => {
  const asking = await (await renderUnsubPage(CONFIRM, "en", makeUnsubToken(USER))).text();
  assert.match(asking, /<form method="post"/, "GET has to offer a POST, or nothing acts");

  for (const page of [INVALID_LINK, UNAVAILABLE, SAVE_FAILED, TURNED_OFF]) {
    const html = await (await renderUnsubPage(page, "en")).text();
    assert.doesNotMatch(html, /<form/, `"${title(page)}" has a form`);
  }
});

test("the button posts a token this endpoint will accept", async () => {
  const html = await (await renderUnsubPage(CONFIRM, "en", makeUnsubToken(USER))).text();
  const action = /action="([^"]+)"/.exec(html);
  assert.ok(action, "the form posts nowhere");

  const url = new URL(action[1], "https://stydra.xyz");
  assert.equal(url.pathname, "/api/reminders/unsubscribe");
  assert.equal(verifyUnsubToken(url.searchParams.get("token") ?? ""), USER);
});

// ── The route, over the paths reachable without a database ─────────────────

test("the route answers each verb with the page that outcome calls for", async () => {
  // No service key, so POST with a good token lands on UNAVAILABLE — which is
  // the branch that proves the route is passing the status through at all.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { GET, POST } = await import("../app/api/reminders/unsubscribe/route");
  const at = (token: string) => `https://stydra.xyz/api/reminders/unsubscribe?token=${token}`;
  const good = makeUnsubToken(USER);

  assert.equal((await GET(new Request(at(good)))).status, CONFIRM.status);
  assert.equal((await GET(new Request(at("nope")))).status, INVALID_LINK.status);
  assert.equal(
    (await POST(new Request(at("nope"), { method: "POST" }))).status,
    INVALID_LINK.status,
  );
  assert.equal(
    (await POST(new Request(at(good), { method: "POST" }))).status,
    UNAVAILABLE.status,
    "the route answered 200 for a request that changed nothing",
  );
});

test("the page a GET serves can actually be answered", async () => {
  const { GET } = await import("../app/api/reminders/unsubscribe/route");
  const html = await (
    await GET(new Request(`https://stydra.xyz/api/reminders/unsubscribe?token=${makeUnsubToken(USER)}`))
  ).text();

  // The renderer takes the token as an argument, so a route that forgets to
  // pass one still serves a page that reads correctly and does nothing. GET
  // asks and POST acts, and the form is the only thing on the human path that
  // turns one into the other: without it the footer link is a question with no
  // button, and the reminders keep coming.
  const action = /action="([^"]+)"/.exec(html);
  assert.ok(action, "the confirmation page a GET serves carries no way to answer it");
  const url = new URL(action[1], "https://stydra.xyz");
  assert.equal(verifyUnsubToken(url.searchParams.get("token") ?? ""), USER);
});

test("asking does not act", async () => {
  const { GET } = await import("../app/api/reminders/unsubscribe/route");
  // A GET is what every link scanner in corporate mail security issues, so the
  // page it returns must be the question, not the answer.
  const html = await (
    await GET(new Request(`https://stydra.xyz/api/reminders/unsubscribe?token=${makeUnsubToken(USER)}`))
  ).text();

  assert.ok(html.includes(title(CONFIRM)));
  assert.ok(!html.includes(title(TURNED_OFF)), "a scanner's fetch reads as unsubscribed");
});
