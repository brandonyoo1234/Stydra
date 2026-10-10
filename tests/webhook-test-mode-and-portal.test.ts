/**
 * Two things the Lemon Squeezy webhook does that no test asked it to keep
 * doing: ignore a test-mode delivery (a plan for a test card), and store the
 * signed portal URL beside the plan (the only way a subscriber can cancel).
 */
import { test, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const SECRET = "whsec_test_only";
const USER = "3f0c2a52-6f0e-4a3e-9d57-0b1f6f1d2a11";
const PORTAL = "https://app.lemonsqueezy.com/p/abc";

let profilePatches: Record<string, unknown>[] = [];
let profilePosts: Record<string, unknown>[] = [];
let funnelRows: Record<string, unknown>[] = [];
/** What the sale report sent to Meta, answered here and never by Meta. */
let metaCalls: string[] = [];
/** Any other request to anywhere but the stub below. Always empty. */
let outbound: string[] = [];
let server: Server;
let realFetch: typeof fetch;
const ENV = [
  "LEMONSQUEEZY_WEBHOOK_SECRET",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "META_CAPI_ACCESS_TOKEN",
  "NEXT_PUBLIC_META_PIXEL_ID",
  "LS_ALLOW_TEST_MODE",
] as const;
const savedEnv = new Map<string, string | undefined>();

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const read = (then: (body: unknown) => void) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => then(JSON.parse(body || "null")));
    };
    if (url.startsWith("/rest/v1/funnel_events")) {
      if (req.method === "GET") return json(200, []);
      return void read((body) => {
        funnelRows.push(body as Record<string, unknown>);
        json(201, {});
      });
    }
    if (url.startsWith("/rest/v1/profiles")) {
      if (req.method === "PATCH") {
        return void read((body) => {
          profilePatches.push(body as Record<string, unknown>);
          json(200, [{ id: "p1" }]);
        });
      }
      if (req.method === "POST") {
        return void read((body) => {
          profilePosts.push(body as Record<string, unknown>);
          json(201, [{ id: "p1" }]);
        });
      }
      if (req.method === "HEAD") {
        res.writeHead(200, { "Content-Type": "application/json", "Content-Range": "0-0/1" });
        return void res.end();
      }
      return json(200, [{ id: "p1" }]);
    }
    if (url.startsWith("/auth/v1/admin/users")) return json(200, { users: [], aud: "authenticated" });
    return json(404, {});
  });
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  for (const name of ENV) savedEnv.set(name, process.env[name]);
  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  // Set so that a sale really would be reported: "a test card told Meta
  // nothing" is only worth asserting where a real card tells it something.
  process.env.META_CAPI_ACCESS_TOKEN = "capi-test-token";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "1234567890123456";

  // Nothing leaves this machine: a request to anywhere but the stub above is
  // recorded and answered here.
  realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.startsWith(`http://127.0.0.1:${port}/`)) return realFetch(input, init);
    (target.includes("graph.facebook.com") ? metaCalls : outbound).push(target);
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  for (const [name, value] of savedEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await new Promise<void>((done) => server.close(() => done()));
});

beforeEach(() => {
  profilePatches = [];
  profilePosts = [];
  funnelRows = [];
  metaCalls = [];
  outbound = [];
  delete process.env.LS_ALLOW_TEST_MODE;
});

afterEach(() => {
  assert.deepEqual(outbound, [], "a request left for a host that is neither the stub nor the stubbed Meta");
});

function delivery(event: string, o: { testMode?: boolean; portal?: string | null; updatedAt?: string } = {}): Request {
  const body = JSON.stringify({
    meta: { event_name: event, custom_data: { user_id: USER }, ...(o.testMode ? { test_mode: true } : {}) },
    data: {
      id: "sub-551",
      attributes: {
        variant_name: "Stydra Pro",
        status: "active",
        user_email: "buyer@example.com",
        updated_at: o.updatedAt ?? "2026-08-01T10:00:00.000000Z",
        ...(o.portal === null ? {} : { urls: { customer_portal: o.portal ?? PORTAL } }),
      },
    },
  });
  return new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": crypto.createHmac("sha256", SECRET).update(body).digest("hex"),
    },
    body,
  });
}

async function post(request: Request) {
  const { POST } = await import("../app/api/webhooks/lemonsqueezy/route");
  const res = await POST(request);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const writes = () => [...profilePatches, ...profilePosts];

test("a correctly signed test-mode delivery grants nothing and reports no sale", async () => {
  const res = await post(delivery("subscription_created", { testMode: true }));
  assert.equal(res.status, 200, "Lemon Squeezy retries anything else for days");
  assert.equal(res.body.ignored, "test_mode");
  assert.deepEqual(writes(), [], "a test card bought a real plan");
  assert.deepEqual(funnelRows, [], "a test card was logged as a purchase");
  assert.deepEqual(metaCalls, [], "a test card was reported to Meta as revenue");
});

test("the same delivery is applied on a deployment that exists to receive them", async () => {
  process.env.LS_ALLOW_TEST_MODE = "1";
  const res = await post(delivery("subscription_created", { testMode: true }));
  assert.equal(res.status, 200);
  assert.equal(res.body.ignored, undefined);
  assert.equal(writes().length > 0 && writes().every((w) => w.plan === "pro"), true);
  assert.equal(metaCalls.length, 1, "the sale report this file says a test card must not make was never made at all");
});

test("only the exact value \"1\" opens it", async () => {
  for (const value of ["0", "true", "", " 1"]) {
    profilePatches = [];
    profilePosts = [];
    funnelRows = [];
    process.env.LS_ALLOW_TEST_MODE = value;
    const res = await post(delivery("subscription_created", { testMode: true, updatedAt: "2026-08-02T10:00:00.000000Z" }));
    assert.equal(res.body.ignored, "test_mode", `LS_ALLOW_TEST_MODE=${JSON.stringify(value)} let a test card through`);
    assert.deepEqual(writes(), []);
    assert.deepEqual(funnelRows, []);
    assert.deepEqual(metaCalls, []);
  }
});

test("the plan write carries the subscriber's portal link", async () => {
  const res = await post(delivery("subscription_created"));
  assert.equal(res.status, 200);
  const planWrite = writes().find((w) => w.plan === "pro");
  assert.ok(planWrite, "the plan was never written");
  assert.equal(planWrite.customer_portal_url, PORTAL, "a paying subscriber has no link to manage or cancel with");
});

test("a delivery with no portal link doesn't blank the stored one", async () => {
  await post(delivery("subscription_created", { portal: null }));
  const planWrite = writes().find((w) => w.plan === "pro");
  assert.ok(planWrite, "the plan was never written");
  assert.equal("customer_portal_url" in planWrite, false, "the stored link was overwritten with nothing");
});
