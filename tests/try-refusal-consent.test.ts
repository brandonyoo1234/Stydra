/**
 * A refused demo writes no event-log row for a visitor who has not agreed.
 *
 * /privacy says that for an EEA or UK visitor who has not answered, "our own
 * event log records nothing either", and every row the browser sends is held
 * to that by app/api/events/route.ts. One writer was not: /api/try logs its own
 * `demo_refused` row from the server when a cap turns a visitor away, with a
 * hash of the cap cookie on it, and it asked nobody. A visitor in Germany who
 * had not answered, one who had said no, and one whose browser sends Global
 * Privacy Control each left a row carrying a stable per-browser identifier.
 *
 * Driven end to end: the route's own POST, a local server standing in for
 * PostgREST that already holds this visitor's one demo (so the answer is the
 * lifetime cap's refusal and the model is never asked), and a fetch stub that
 * fails anything not addressed to that server. The events route is driven
 * against the same server, because the promise is that the two agree.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { ANON_TRY_COOKIE, capIdForLog, signAnonId } from "../lib/anon-cookie";
import { CONSENT_COOKIE, CONSENT_REQUIRED_COUNTRIES } from "../lib/funnel";
import { requestConsent } from "../lib/request-consent";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SECRET = "test-cookie-secret";
const VISITOR = "7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a";
const IP = "203.0.113.7";

type Usage = { id: number; ip_hash: string; anon_id: string | null; created_at: string };
let usage: Usage[] = [];
let nextId = 1;
/** Every row either route asked `funnel_events` to keep, newest last. */
let events: Record<string, unknown>[] = [];
/** How many times anything tried to reach the model. */
let modelCalls = 0;

let server: Server;
const realFetch = globalThis.fetch;
type Post = (request: Request) => Promise<Response>;
let tryPOST: Post;
let eventsPOST: Post;
let resetCaps: () => void;

/** The rows a PostgREST query string selects from the cap's table. */
function matching(url: string): Usage[] {
  let out = usage;
  for (const [key, value] of new URL(url, "http://local").searchParams) {
    if (key === "select" || key === "columns") continue;
    const dot = value.indexOf(".");
    const op = value.slice(0, dot);
    const operand = value.slice(dot + 1);
    const field = key as keyof Usage;
    if (op === "eq") out = out.filter((row) => String(row[field]) === operand);
    else if (op === "gte") out = out.filter((row) => String(row[field]) >= operand);
    else throw new Error(`test: the fake does not read ${key}=${value}`);
  }
  return out;
}

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", Connection: "close", ...headers });
        res.end(status === 204 ? undefined : JSON.stringify(body));
      };
      if (url.startsWith("/rest/v1/funnel_events")) {
        if (method === "POST") {
          const body = JSON.parse(raw || "[]");
          for (const row of Array.isArray(body) ? body : [body]) events.push(row);
          return json(201, []);
        }
        return json(200, []);
      }
      if (!url.startsWith("/rest/v1/anon_try_usage")) return json(200, []);
      if (method === "HEAD") {
        const n = matching(url).length;
        return json(200, [], { "Content-Range": `${n === 0 ? "*" : `0-${n - 1}`}/${n}` });
      }
      if (method === "POST") {
        const sent = JSON.parse(raw) as { ip_hash: string; anon_id?: string };
        const row: Usage = {
          id: nextId++,
          ip_hash: sent.ip_hash,
          anon_id: sent.anon_id ?? null,
          created_at: new Date().toISOString(),
        };
        usage.push(row);
        return json(201, [{ id: row.id }]);
      }
      if (method === "DELETE") {
        const gone = new Set(matching(url).map((row) => row.id));
        usage = usage.filter((row) => !gone.has(row.id));
        return json(204, null);
      }
      return json(200, matching(url));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
  process.env.ANON_COOKIE_SECRET = SECRET;
  // No relay: the events route reports to Meta only with both of these set.
  delete process.env.META_CAPI_ACCESS_TOKEN;
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  delete process.env.ANON_TRY_IP_PER_HOUR;
  delete process.env.ANON_TRY_IP_PER_DAY;
  delete process.env.ANON_TRY_GLOBAL_PER_DAY;

  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    if (url.startsWith("https://api.anthropic.com/")) modelCalls++;
    return Promise.reject(new Error(`test: blocked request to ${url}`));
  }) as typeof fetch;

  ({ POST: tryPOST } = (await import("../app/api/try/route")) as { POST: Post });
  ({ POST: eventsPOST, resetCaps } = (await import("../app/api/events/route")) as {
    POST: Post;
    resetCaps: () => void;
  });
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  // The visitor's one demo, already spent: the next press is `ip_limit`.
  usage = [{ id: 1, ip_hash: "an-earlier-address", anon_id: VISITOR, created_at: new Date().toISOString() }];
  nextId = 2;
  events = [];
  modelCalls = 0;
  resetCaps();
});

const NOTES =
  "Osmosis is the movement of water across a semi-permeable membrane, from a dilute solution " +
  "to a concentrated one. It needs no energy from the cell, which is what makes it passive transport.";

/** What a browser can say about consent without saying it in the body. */
type Signals = { country?: string; consent?: string; gpc?: string };

function signalHeaders(signals: Signals, cookies: string[] = []): Record<string, string> {
  const headers: Record<string, string> = {};
  const jar = [...cookies];
  if (signals.consent !== undefined) jar.push(`${CONSENT_COOKIE}=${signals.consent}`);
  if (jar.length) headers.cookie = jar.join("; ");
  if (signals.country !== undefined) headers["x-vercel-ip-country"] = signals.country;
  if (signals.gpc !== undefined) headers["sec-gpc"] = signals.gpc;
  return headers;
}

/**
 * One press of the demo's button by the visitor whose demo is spent.
 *
 * The body claims consent in every spelling a client might try. It is never
 * what decides: a body is what the caller wrote, the headers are what the
 * browser and the platform sent.
 */
async function press(signals: Signals): Promise<{
  status: number;
  body: string;
  rows: Record<string, unknown>[];
  lines: string[];
}> {
  const lines: string[] = [];
  const real = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const keep = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  console.log = console.info = console.warn = console.error = keep;
  try {
    const res = await tryPOST(
      new Request("http://localhost/api/try", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": IP,
          ...signalHeaders(signals, [`${ANON_TRY_COOKIE}=${signAnonId(VISITOR, SECRET)}`]),
        },
        body: JSON.stringify({
          notes: NOTES,
          language: "en",
          consent: "granted",
          stydra_consent: "granted",
          consented: true,
          region: "us",
          gpc: false,
        }),
      }),
    );
    return { status: res.status, body: await res.text(), rows: [...events], lines };
  } finally {
    Object.assign(console, real);
  }
}

/** Whether the events route keeps a page view sent with these signals. */
async function eventsRouteKeeps(signals: Signals): Promise<boolean> {
  events = [];
  resetCaps();
  const res = await eventsPOST(
    new Request("http://localhost/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...signalHeaders(signals) },
      body: JSON.stringify({ event: "page_view", anon_id: "anon-1", path: "/try" }),
    }),
  );
  assert.equal(res.status, 204);
  const kept = events.length;
  events = [];
  return kept === 1;
}

const REFUSED = { status: 429, code: "demo_ip_used" };
const CAP_ID = capIdForLog(VISITOR);

/** The refusal the visitor reads, which no consent signal may change. */
function assertRefused(answer: { status: number; body: string }, label: string) {
  assert.equal(answer.status, REFUSED.status, label);
  assert.equal((JSON.parse(answer.body) as { code?: string }).code, REFUSED.code, label);
  assert.equal(modelCalls, 0, `${label}: the model was asked`);
}

/** Without consent: no row, and one log line that names the refusal and nobody. */
function assertNothingKept(answer: Awaited<ReturnType<typeof press>>, label: string) {
  assertRefused(answer, label);
  assert.deepEqual(answer.rows, [], `${label}: a refusal row was written without consent`);
  const said = answer.lines.filter((line) => line.includes("demo_ip_used"));
  assert.equal(said.length, 1, `${label}: the refusal is not in the server log exactly once`);
  for (const line of answer.lines) {
    assert.ok(!line.includes(String(CAP_ID)) && !line.includes(VISITOR), `${label}: the log names the visitor`);
    assert.ok(!line.includes(IP), `${label}: the log carries the address`);
  }
}

test("an unanswered visitor in Germany is refused the demo and no row is kept", async () => {
  assertNothingKept(await press({ country: "DE" }), "DE, no answer");
});

test("a browser sending Global Privacy Control leaves no row", async () => {
  assertNothingKept(await press({ gpc: "1" }), "GPC, no country");
  assertNothingKept(await press({ gpc: "1", country: "US" }), "GPC, US");
});

test("a visitor who said no leaves no row, wherever they are", async () => {
  assertNothingKept(await press({ consent: "denied", country: "US" }), "denied, US");
  assertNothingKept(await press({ consent: "denied", country: "FR" }), "denied, FR");
});

test("a visitor who agreed leaves the one row the cap's dashboard reads", async () => {
  const answer = await press({ consent: "granted", country: "US" });
  assertRefused(answer, "granted, US");
  assert.equal(answer.rows.length, 1, "the refusal of a consenting visitor is not logged");
  assert.deepEqual(answer.rows[0], {
    event: "demo_refused",
    path: "/try",
    anon_id: CAP_ID,
    refusal_code: "demo_ip_used",
  });
  assert.match(String(CAP_ID), /^cap:[0-9a-f]{32}$/);
});

/**
 * Every combination of the three signals a request can carry, with the
 * spellings that are easy to get wrong: a lower-case country, a GPC header
 * that is present and not "1", a consent cookie holding something else.
 */
const TABLE: Signals[] = (() => {
  const out: Signals[] = [];
  for (const country of [undefined, "US", "DE", "GB", "NO", "de", "XX"]) {
    for (const consent of [undefined, "granted", "denied", "maybe"]) {
      for (const gpc of [undefined, "1", "0"]) out.push({ country, consent, gpc });
    }
  }
  return out;
})();

const show = (signals: Signals) =>
  `country=${signals.country ?? "-"} consent=${signals.consent ?? "-"} gpc=${signals.gpc ?? "-"}`;

test("the demo's refusal log and the events route keep a row for the same visitors", async () => {
  let kept = 0;
  for (const signals of TABLE) {
    const label = show(signals);
    const shared = requestConsent(
      new Request("http://localhost/api/try", { headers: signalHeaders(signals) }),
    );
    const eventsKeeps = await eventsRouteKeeps(signals);
    assert.equal(eventsKeeps, shared === "granted", `${label}: lib/request-consent.ts and the events route disagree`);

    // Each press starts from the same spent demo.
    usage = [{ id: 1, ip_hash: "an-earlier-address", anon_id: VISITOR, created_at: new Date().toISOString() }];
    events = [];
    const answer = await press(signals);
    assertRefused(answer, label);
    assert.equal(answer.rows.length, eventsKeeps ? 1 : 0, `${label}: /api/try and /api/events disagree`);
    if (eventsKeeps) kept++;
  }
  // Neither always nor never: a table every row of which agreed on "no" would
  // pass with the log removed.
  assert.ok(kept > 0 && kept < TABLE.length, `kept ${kept} of ${TABLE.length}`);
});

test("a visitor with no answer outside the EEA and UK is treated as the events route treats them", async () => {
  const signals = { country: "US" };
  const eventsKeeps = await eventsRouteKeeps(signals);
  usage = [{ id: 1, ip_hash: "an-earlier-address", anon_id: VISITOR, created_at: new Date().toISOString() }];
  const answer = await press(signals);
  assertRefused(answer, "US, no answer");
  assert.equal(answer.rows.length, eventsKeeps ? 1 : 0);
});

test("the visitor reads the same refusal whatever they answered", async () => {
  const answers = [];
  for (const signals of [
    { country: "DE" },
    { gpc: "1" },
    { consent: "denied", country: "US" },
    { consent: "granted", country: "US" },
    { country: "US" },
  ]) {
    usage = [{ id: 1, ip_hash: "an-earlier-address", anon_id: VISITOR, created_at: new Date().toISOString() }];
    const answer = await press(signals);
    answers.push({ status: answer.status, body: answer.body });
  }
  for (const answer of answers) assert.deepEqual(answer, answers[0]);
  assert.equal(answers[0].status, 429);
});

test("every country that must be asked first is asked first", () => {
  for (const country of CONSENT_REQUIRED_COUNTRIES) {
    const request = new Request("http://localhost/api/try", { headers: { "x-vercel-ip-country": country } });
    assert.equal(requestConsent(request), "pending", country);
  }
});

// ── One rule, in two files until the events route imports it ──────────────

/** A function's body, from its opening brace to the brace that closes it. */
function bodyOf(source: string, name: string): string | null {
  const at = source.indexOf(`function ${name}(`);
  if (at < 0) return null;
  const open = source.indexOf("{", source.indexOf(")", at));
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1).replace(/\s+/g, " ");
  }
  return null;
}

test("the events route answers with the shared rule and has none of its own", () => {
  assert.ok(
    bodyOf(withoutComments(src("lib/request-consent.ts")), "requestConsent"),
    "lib/request-consent.ts lost requestConsent",
  );
  const route = withoutComments(src("app/api/events/route.ts"));
  assert.match(route, /import \{[^}]*\brequestConsent\b[^}]*\} from "@\/lib\/request-consent"/);
  // A second rule in the route is how the two drift: the next region or GPC
  // change lands in one and /api/events keeps rows /api/try refuses. Neither a
  // declaration of the name nor a direct reading of the rule's inputs belongs
  // here, whatever the local function is called.
  assert.doesNotMatch(route, /\b(?:function|const|let|var)\s+requestConsent\b/);
  assert.doesNotMatch(route, /\b(?:consentFrom|consentRequiredIn|CONSENT_COOKIE|REGION_CONSENT_REQUIRED)\b/);
  assert.match(route, /if \(requestConsent\(request\) !== "granted"\) return NOTED\(\);/);
});

test("the refusal log asks the request, before it has a database client", () => {
  const route = withoutComments(src("app/api/try/route.ts"));
  const body = bodyOf(route, "logRefusal");
  assert.ok(body, "logRefusal moved");
  const gate = body.indexOf('requestConsent(request) !== "granted"');
  const client = body.indexOf("adminClient(");
  assert.ok(gate > 0, "the refusal log does not ask for consent");
  assert.ok(client > gate, "the database client is built before consent is asked");
  assert.match(route, /await logRefusal\(claim\.status, identity\.id, request\);/);
});
