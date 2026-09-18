/**
 * The two links that told a signed-in student to sign in.
 *
 * Shared packs and invites are the only two ways into this app that don't start
 * with an account, and they are the two routes that check a bearer token
 * themselves instead of through `requireAuth`. Both read only `{ data }` back
 * from `getUser(token)` and threw the error away — so both had one answer for
 * "GoTrue said no" and "GoTrue never replied", and it was the first one.
 *
 * /api/share/[share_id] answered 401 with a teaser, which the page rendered as
 * a padlock over the pack with "Create a free account" underneath it: shown to
 * somebody who is signed in, sent a pack by a friend, about the account they
 * already have. (A signed-out reader gets the cards now, with `signedIn: false`
 * and the same sign-up button in place of Save — so the harm is the same one
 * with the padlock taken off, and the 503 below is still what prevents it.) /api/invite/[token] answered its POST 401, and the invite page
 * reads 401 as "the session expired between load and click" and pushes straight
 * to /auth — so the same blip took a student off the invitation the moment they
 * pressed Join. Neither is a slow path: signing in fixes nothing, because
 * nothing was wrong with the session.
 *
 * lib/auth-api.ts had already been fixed for exactly this on the other
 * thirty-eight routes, and `isTokenRejected` is the discrimination it uses.
 * These two hadn't gone through it — which is also why one of them built a
 * second Supabase client per request and the other verified tokens with the
 * service-role key.
 *
 * The tests run the real handlers against a Supabase that is a local HTTP
 * server: it answers the table reads as PostgREST and the token check as
 * GoTrue, and most cases below are that second answer changing. A dropped
 * socket is the genuine article — supabase-js raises AuthRetryableFetchError
 * for it — and a predicate can be perfect while the route still answers 401, so
 * every assertion is on what the visitor is handed.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { GET } from "../app/api/share/[share_id]/route";
import { GET as inviteGET, POST as invitePOST } from "../app/api/invite/[token]/route";
import { apiRoutes } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** What the stand-in GoTrue does with the next token it is handed. */
type AuthAnswer = "user" | "rejected" | "gone" | "gateway" | "unreachable";

/** What the stand-in PostgREST returns for the next share id it is asked about. */
type PackAnswer = "one" | "none" | "broken";

let authAnswer: AuthAnswer = "user";
let packAnswer: PackAnswer = "one";
let authCalls = 0;
let joined: unknown[] = [];
let server: Server;

const READER = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";

const ROW = {
  id: 7,
  title: "Photosynthesis",
  flashcards: [
    { question: "What does chlorophyll absorb?", answer: "Light" },
    { question: "What gas is released?", answer: "Oxygen" },
  ],
};

/** Twenty-four cards, which is what this pack's count has always meant here. */
const DECK = Array.from({ length: 24 }, (_, i) => ({
  question: `Question ${i + 1}`,
  answer: `Answer ${i + 1}`,
}));

/** One live invite, created by the owner of the pack it points at. */
const INVITE = {
  pack_id: 12,
  // Far enough out that this file doesn't start failing on a date.
  expires_at: "2099-01-01T00:00:00.000Z",
  created_by: OWNER,
  // The array, not `card_count`: GET shows a link holder the first few cards
  // now, so that is the column it selects and the count it prints is this
  // array's length. A fixture answering with the generated column would be
  // answering a read this route no longer makes.
  packs: { title: "Cell biology", flashcards: DECK, user_id: OWNER },
};

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (url.startsWith("/auth/v1/user")) {
      authCalls++;
      // A socket the server accepts and then drops, which is what a fetch that
      // never completes looks like from this side. supabase-js turns it into
      // AuthRetryableFetchError with status 0 — the one no status can be read
      // off, and the one the old code was least equipped to notice.
      if (authAnswer === "unreachable") return void req.socket.destroy();
      if (authAnswer === "rejected") return json(401, { code: 401, msg: "invalid claim: token is expired" });
      // 403, GoTrue answering about the user behind a perfectly valid token.
      if (authAnswer === "gone") return json(403, { code: 403, msg: "user not found" });
      // A gateway in front of GoTrue. Same class of failure as the dropped
      // socket, arriving with a status attached instead of without one.
      if (authAnswer === "gateway") return json(503, { msg: "service unavailable" });
      return json(200, { id: READER, email: "reader@school.test", aud: "authenticated" });
    }

    if (url.startsWith("/rest/v1/packs")) {
      if (packAnswer === "broken") return json(500, { message: "connection reset" });
      return json(200, packAnswer === "one" ? [ROW] : []);
    }

    // `.single()`, so PostgREST answers with the object rather than a list.
    if (url.startsWith("/rest/v1/pack_invites")) return json(200, INVITE);

    if (url.startsWith("/rest/v1/pack_members")) {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (c) => (body += c));
        return void req.on("end", () => {
          joined.push(JSON.parse(body || "null"));
          json(201, {});
        });
      }
      // Nobody has joined yet, so the invitation shows its Join button.
      return json(200, []);
    }

    return json(404, {});
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  // After the import above, and that is fine: neither client below reads the
  // environment until it is called. The auth one is then cached for the rest of
  // the file, which is why every case here is the same server answering
  // differently rather than a different address.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
});

after(() => {
  // Both clients keep their sockets alive, so `close()` alone would wait for
  // them and hold the test process open.
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  authAnswer = "user";
  packAnswer = "one";
  authCalls = 0;
  joined = [];
});

type Answer = { status: number; body: Record<string, unknown>; retryAfter: string | null; logged: string };

/**
 * One request to the route, with the console captured.
 *
 * Captured because supabase-js logs a fetch failure itself, on top of the
 * route's own line, and a test suite that prints a stack trace per passing test
 * is a suite nobody reads the output of.
 */
async function open(token: string | null, shareId = "sh_abcdef"): Promise<Answer> {
  const real = console.error;
  let logged = "";
  console.error = (...args: unknown[]) => { logged += args.map(String).join(" ") + "\n"; };
  try {
    const req = new Request(`https://stydra.test/api/share/${shareId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const res = await GET(req, { params: Promise.resolve({ share_id: shareId }) });
    return {
      status: res.status,
      body: (await res.json()) as Record<string, unknown>,
      retryAfter: res.headers.get("Retry-After"),
      logged,
    };
  } finally {
    console.error = real;
  }
}

const TOKEN = "header.payload.signature";

// ── the two answers that were always right ──────────────────────────────────

test("the reader the link was sent to gets the pack", async () => {
  const r = await open(TOKEN);
  assert.equal(r.status, 200);
  const pack = r.body.pack as { id: number; title: string; flashcards: unknown[] };
  assert.equal(pack.id, 7);
  assert.equal(pack.title, "Photosynthesis");
  assert.equal(pack.flashcards.length, 2);
});

test("a visitor with no account reads the cards, and no token is checked", async () => {
  // A shared link is how most people meet this app, and the cards are what
  // their friend sent. Keeping them is what takes an account, not reading them.
  const r = await open(null);
  assert.equal(r.status, 200);
  assert.equal(r.body.signedIn, false);
  const pack = r.body.pack as { title: string; flashcards: unknown[]; studyGuide?: unknown; keyConcepts?: unknown };
  assert.equal(pack.title, "Photosynthesis");
  assert.equal(pack.flashcards.length, 2);
  // What an anonymous reader is handed is what the page draws. The guide and
  // concepts exist on the answer only for Save, and Save needs an account.
  assert.equal(pack.studyGuide, undefined);
  assert.equal(pack.keyConcepts, undefined);
  assert.equal(authCalls, 0, "there is nothing to verify, and GoTrue is a network round trip");
});

test("a token the auth server read and refused is the same signed-out answer", async () => {
  // The everyday one: a tab left open over the weekend. Signing in is exactly
  // what this visitor should do before saving, so the sign-up offer is right.
  authAnswer = "rejected";
  const r = await open(TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.signedIn, false);
  assert.ok(r.body.pack);
});

test("a token whose account is gone is a verdict too", async () => {
  authAnswer = "gone";
  const r = await open(TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.signedIn, false);
});

// ── the answer that was missing ─────────────────────────────────────────────

test("an auth server that never answers is not a reason to ask for a sign-in", async () => {
  authAnswer = "unreachable";
  const r = await open(TOKEN);

  assert.equal(r.status, 503, "the pack is not unshared and the reader is not signed out — we just don't know");
  assert.notEqual(r.status, 401);
  assert.equal(r.body.signedIn, undefined, "`signedIn: false` is what the page draws the sign-up buttons from");
  assert.equal(r.body.error, "unavailable");
  assert.equal(r.retryAfter, "5");
  assert.match(r.logged, /\[share-api\] couldn't verify the token/,
    "a 503 the reader can only retry is a bug report with no evidence unless this is logged");
});

test("a gateway between us and the auth server is the same not-knowing", async () => {
  // 503 from whatever sits in front of GoTrue. It arrives with a status, so it
  // is the case a check on `status` alone would have got wrong.
  authAnswer = "gateway";
  const r = await open(TOKEN);
  assert.equal(r.status, 503);
  assert.equal(r.body.signedIn, undefined);
});

test("an unreachable auth server never produces a pack either", async () => {
  // The half that matters more than the wording: not knowing has to fail shut.
  // A pack here would be the signed-out page, drawn for a reader who may well
  // be signed in.
  authAnswer = "unreachable";
  const r = await open(TOKEN);
  assert.equal(r.body.pack, undefined);
});

// ── the other two ways the lookup can end ───────────────────────────────────

test("a share id nobody has is 404, and not something to retry", async () => {
  packAnswer = "none";
  const r = await open(TOKEN);
  assert.equal(r.status, 404);
  assert.equal(r.retryAfter, null, "the link is wrong or revoked; coming back in five seconds won't change it");
  assert.equal(authCalls, 0, "there is nothing behind the link to protect");
});

test("a pack read we couldn't complete answers like the token check", async () => {
  // Both halves of this handler can fail for the same reason at the same
  // moment, and the page has one sentence for it.
  packAnswer = "broken";
  const r = await open(TOKEN);
  assert.equal(r.status, 503);
  assert.equal(r.retryAfter, "5");
  assert.equal(r.body.error, "unavailable");
});

// ── the invite link, same defect, worse landing ─────────────────────────────

/** One request to the invite route, with the console captured the same way. */
async function invite(verb: "GET" | "POST", token: string | null): Promise<Answer> {
  const real = console.error;
  let logged = "";
  console.error = (...args: unknown[]) => { logged += args.map(String).join(" ") + "\n"; };
  try {
    const req = new Request("https://stydra.test/api/invite/inv_abcdef", {
      method: verb,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const params = { params: Promise.resolve({ token: "inv_abcdef" }) };
    const res = verb === "GET" ? await inviteGET(req, params) : await invitePOST(req, params);
    return {
      status: res.status,
      body: (await res.json()) as Record<string, unknown>,
      retryAfter: res.headers.get("Retry-After"),
      logged,
    };
  } finally {
    console.error = real;
  }
}

test("a classmate who presses Join joins", async () => {
  const r = await invite("POST", TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.packId, 12);
  assert.deepEqual(joined, [{ pack_id: 12, user_id: READER, invited_by: null }]);
});

test("a visitor with no account is asked to sign in, because that is true", async () => {
  const r = await invite("POST", null);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, "auth_required");
  assert.deepEqual(joined, []);
});

test("an auth server we can't reach does not send a signed-in student to /auth", async () => {
  // The page's own reading of 401 is "the session expired between load and
  // click", and it acts on it — `router.push("/auth?redirect=…")`. So this is
  // the status that decides whether pressing Join takes somebody off the
  // invitation entirely.
  authAnswer = "unreachable";
  const r = await invite("POST", TOKEN);

  assert.equal(r.status, 503);
  assert.notEqual(r.status, 401);
  assert.equal(r.body.error, "unavailable");
  assert.equal(r.retryAfter, "5");
  assert.deepEqual(joined, [], "not knowing who is asking has to fail shut");
  assert.match(r.logged, /\[invite\] couldn't verify the token/);
});

test("a gateway in front of the auth server is the same on the join", async () => {
  authAnswer = "gateway";
  const r = await invite("POST", TOKEN);
  assert.equal(r.status, 503);
  assert.deepEqual(joined, []);
});

test("a token the auth server refused is still a sign-in", async () => {
  // The other half. A student whose session really has lapsed should be sent to
  // sign in, and this is the answer that does it.
  authAnswer = "rejected";
  const r = await invite("POST", TOKEN);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, "auth_required");
});

test("the invitation still renders when we can't say who is reading it", async () => {
  // The opposite call from POST's, on purpose: lib/invite-join.ts turns a 5xx
  // on the load into the whole screen becoming an error message, so answering
  // 503 would take away the invitation over a blip that costs the reader
  // nothing. Not knowing matters at the press, and the press is what refuses.
  //
  // But the invitation goes out saying it doesn't know. This used to report
  // `isOwner: false, alreadyMember: false`, which is the same shape of answer
  // POST refuses to give one function down — see
  // tests/invite-standing-is-known.test.ts.
  authAnswer = "unreachable";
  const r = await invite("GET", TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.title, "Cell biology");
  assert.equal(r.body.cardCount, 24);
  assert.equal(r.body.standing, "unknown");
});

test("the invite route sends a sample of the cards, and never the column", async () => {
  // Belt to tests/narrow-reads.test.ts, from the other side: the response is
  // what a stranger holding a link gets, and this is the request that had to
  // keep working while readViewer changed underneath it.
  //
  // It used to send no cards at all. It sends three now, deliberately, and the
  // number that matters to this file is the one that did not change with them:
  // the pack is twenty-four cards and the body says twenty-four. What is still
  // forbidden is the column itself — `flashcards` on the body would be the deck
  // leaving the building on a bearer token, which is the whole of what the cap
  // in the route is for.
  const r = await invite("GET", TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.cardCount, 24);
  assert.equal(r.body.flashcards, undefined);
  const sample = r.body.previewCards as { question: string; answer: string }[];
  assert.equal(sample.length, 3, "the sample is not the sample size");
  assert.ok(sample.length < 24, "the sample is the deck");
  assert.equal(sample[0].question, "Question 1", "the sample is not the opening of the pack");
});

// ── no way back round it ────────────────────────────────────────────────────

/** Route files that check a bearer token themselves rather than via requireAuth. */
function handRolled(): string[] {
  return apiRoutes()
    .filter(([, raw]) => /\.getUser\s*\(/.test(withoutComments(raw)))
    .map(([rel]) => rel);
}

test("the scan still finds the routes it is about", () => {
  // Two, and they are the two ways into this app that begin without an account.
  // A third would be a third copy of the same three lines, written by somebody
  // reading one of these — which is how the second one got here.
  assert.deepEqual(
    handRolled().sort(),
    ["app/api/invite/[token]/route.ts", "app/api/share/[share_id]/route.ts"],
    "a route that verifies its own token needs both rules below — not an edit here",
  );
});

test("a route that verifies its own token reads the error as well as the user", () => {
  // The defect was one destructure. `{ data: userData }` compiles, type-checks,
  // works in every test with a reachable auth server, and turns an outage into
  // a claim about the reader's account.
  for (const rel of handRolled()) {
    const code = withoutComments(apiRoutes().find(([r]) => r === rel)![1]);
    assert.match(code, /isTokenRejected/, `${rel}: "refused" and "never asked" arrive in the same error`);
  }
});

test("nothing builds a second client to verify a token with", () => {
  // lib/auth-api.ts keeps one per warm function precisely because supabase-js
  // is not free to construct, and this route made a new one per request while
  // the cached one sat next door.
  for (const rel of handRolled()) {
    const code = withoutComments(apiRoutes().find(([r]) => r === rel)![1]);
    assert.doesNotMatch(code, /createClient\s*\(/, `${rel}: verify through authClient() from lib/auth-api.ts`);
    assert.match(code, /authClient\s*\(\s*\)/, `${rel}: and actually use it`);
  }
});
