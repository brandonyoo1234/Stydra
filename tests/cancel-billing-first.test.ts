/**
 * /api/delete-account refuses a paid plan with the link that cancels it.
 *
 * tests/cancel-before-delete.test.ts is the warning above the Delete button.
 * This is the server half: a deletion that reaches the route while `plan`
 * outranks free answers 409 `cancel_billing_first` with the manage-billing link,
 * before anything is deleted — because the deletion destroys the profile row
 * holding that link, and nothing in this app can cancel a subscription itself.
 *
 * And it can be got past, deliberately. A subscription cancelled but still in
 * its paid period keeps `plan` until it ends, and no column tells it apart from
 * one that renews, so a refusal nobody could pass would lock the student who
 * cancelled first out of deleting their data for up to a month. The screen
 * sends `billingCancelled: true` only on a press made after it has shown the
 * refusal.
 *
 * Run against the real handler and a stub Supabase, so "before anything is
 * deleted" is a count of requests rather than a reading of line order.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST } from "../app/api/delete-account/route";
import { billingSettledIn, manageUrlIn } from "../lib/cancel-first";
import { MANAGE_SUBSCRIPTION } from "../lib/checkout";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const USER = "33333333-3333-4333-8333-333333333333";
const PORTAL = "https://billing.example.test/portal/abc";

type Profile = "pro" | "free" | "none" | "broken";
let profile: Profile = "pro";
/** Every request that could change something: anything but a read. */
let writes: string[] = [];
let server: Server;

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    req.resume();

    if (url.startsWith("/auth/v1/user")) {
      return json(200, { id: USER, email: "leaver@school.test", aud: "authenticated" });
    }
    if (method !== "GET" && method !== "HEAD") writes.push(`${method} ${url.split("?")[0]}`);
    if (url.startsWith("/auth/v1/admin/users")) {
      return json(200, { id: USER, aud: "authenticated" });
    }
    if (method === "GET" && url.startsWith("/rest/v1/profiles")) {
      if (profile === "broken") {
        return json(500, { message: "canceling statement due to statement timeout", code: "57014" });
      }
      if (profile === "none") return json(200, []);
      return json(200, [{ plan: profile, customer_portal_url: profile === "pro" ? PORTAL : null }]);
    }
    return json(200, []);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
});

after(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  profile = "pro";
  writes = [];
});

/** One deletion request, console captured. */
async function remove(body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const real = console.error;
  console.error = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/delete-account", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  } finally {
    console.error = real;
  }
}

const deletedUser = () => writes.some((w) => w.startsWith("DELETE /auth/v1/admin/users"));

test("a paid plan is refused with the portal link, and nothing is touched", async () => {
  for (const body of [undefined, {}, { billingCancelled: false }]) {
    writes = [];
    const { status, json } = await remove(body);
    assert.equal(status, 409, `${JSON.stringify(body)} was not refused`);
    assert.equal(json.code, "cancel_billing_first");
    assert.equal(json.manageUrl, PORTAL, "the refusal doesn't carry the link the deletion would destroy");
    assert.deepEqual(writes, [], `the refusal came after the deletion had started: ${writes.join(", ")}`);
  }
});

test("an unreadable plan is refused too, with the form as the link", async () => {
  // A failed read is unknown, not free — the direction that costs nobody money.
  profile = "broken";
  const { status, json } = await remove();
  assert.equal(status, 409);
  assert.equal(json.code, "cancel_billing_first");
  assert.equal(json.manageUrl, MANAGE_SUBSCRIPTION);
  assert.deepEqual(writes, []);
});

test("after the refusal has been shown, the student can still delete", async () => {
  const { status } = await remove({ billingCancelled: true });
  assert.equal(status, 200);
  assert.ok(deletedUser(), "the acknowledged deletion never reached the auth user");
});

test("a free account, or one with no profile row, is not asked", async () => {
  for (const shape of ["free", "none"] as const) {
    profile = shape;
    writes = [];
    const { status } = await remove();
    assert.equal(status, 200, `${shape} was refused`);
    assert.ok(deletedUser(), `${shape} never reached the auth user`);
  }
});

test("only an exact true is an acknowledgement", () => {
  assert.equal(billingSettledIn({ billingCancelled: true }), true);
  for (const body of [null, undefined, true, "true", 1, [], {}, { billingCancelled: "true" }, { billingCancelled: 1 }]) {
    assert.equal(billingSettledIn(body), false, JSON.stringify(body));
  }
});

test("the screen only links to an https address out of the refusal", () => {
  assert.equal(manageUrlIn({ manageUrl: PORTAL }), PORTAL);
  for (const body of [null, "x", {}, { manageUrl: 5 }, { manageUrl: "javascript:alert(1)" }, { manageUrl: "http://x.test" }]) {
    assert.equal(manageUrlIn(body), null, JSON.stringify(body));
  }
});

test("the settings screen acknowledges only after it has shown the refusal", () => {
  const s = withoutComments(src("app/settings/page.tsx"));
  const at = s.indexOf("async function runDeleteAccount(");
  assert.notEqual(at, -1, "runDeleteAccount moved or was renamed");
  const body = block(s, s.indexOf("{", at + "async function runDeleteAccount(".length));

  // Sent as "the link has been shown", never as a constant.
  assert.match(body, /billingCancelled:\s*billingLink\s*!==\s*null/, "the acknowledgement is not tied to the refusal");
  const refusal = body.slice(body.indexOf("if (!res.ok) {"));
  assert.match(refusal, /code\s*===\s*"cancel_billing_first"/, "the refusal isn't recognised");
  assert.match(refusal, /setBillingLink\(/, "the refusal doesn't keep the link");

  // The link is drawn beside the refusal's sentence, inside the confirmation.
  const alert = s.slice(s.indexOf("{deleteMsg && ("));
  const end = alert.indexOf("</p>");
  assert.match(alert.slice(0, end), /href=\{billingLink\}/, "the refusal is shown without its link");
  assert.match(alert.slice(0, end), /t\("settings\.deleteOnceCancelled"\)/, "nothing says how to get past it");
});
