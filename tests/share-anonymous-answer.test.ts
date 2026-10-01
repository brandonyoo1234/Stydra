/**
 * What /api/share tells a reader it could not identify.
 *
 * The title and the cards — the two things the page's own HTML already holds —
 * and that they are signed out. It used to send the pack's `id` as well: the
 * row number in `packs`, a serial, which the page uses for exactly one link, in
 * the owner's own panel. Nobody without a session can be the owner, so to
 * everyone else holding a share link it was a running count of how many packs
 * this app has ever made, and the one identifier of the pack that is not the
 * unguessable one they were given.
 *
 * A reader the route verified still gets it: the owner's "open my pack" link
 * needs it, and tests/own-pack-is-not-offered-back.test.ts holds that panel.
 *
 * Driven through the real handler against a Supabase that is a local HTTP
 * server, never the production route.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { GET } from "../app/api/share/[share_id]/route";

// A number that cannot be mistaken for anything else in the body.
const PACK_ID = 918273645;
const OWNER = "11111111-1111-4111-8111-111111111111";
const READER = "22222222-2222-4222-8222-222222222222";
const CARDS = [{ question: "What does chlorophyll absorb?", answer: "Light" }];

let reader: string | null = READER;
let server: Server;

before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith("/auth/v1/user")) {
      if (reader === null) return json(401, { code: 401, msg: "invalid claim: token is expired" });
      return json(200, { id: reader, email: "reader@school.test", aud: "authenticated" });
    }
    if (url.pathname.startsWith("/rest/v1/packs")) {
      const cols = (url.searchParams.get("select") ?? "").split(",").map((c) => c.trim()).filter(Boolean);
      const row: Record<string, unknown> = {
        id: PACK_ID, user_id: OWNER, title: "Photosynthesis", flashcards: CARDS,
        study_guide: [{ title: "Step 1", content: "Read" }], key_concepts: [],
      };
      const projected: Record<string, unknown> = {};
      for (const col of cols) if (col in row) projected[col] = row[col];
      return json(200, [projected]);
    }
    return json(404, {});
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

async function ask(token: string | null): Promise<{ status: number; body: { pack?: Record<string, unknown>; signedIn?: unknown }; text: string }> {
  const real = console.error;
  console.error = () => {};
  try {
    const req = new Request("https://stydra.test/api/share/sh_abcdef", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const res = await GET(req, { params: Promise.resolve({ share_id: "sh_abcdef" }) });
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text), text };
  } finally {
    console.error = real;
  }
}

test("a reader with no session is sent the title and the cards, and not the pack's row number", async () => {
  const r = await ask(null);
  assert.equal(r.status, 200);
  assert.equal(r.body.signedIn, false);
  assert.deepEqual(Object.keys(r.body.pack ?? {}).sort(), ["flashcards", "title"], "exactly the two fields the page's HTML already holds");
  assert.equal(r.body.pack?.title, "Photosynthesis");
  assert.deepEqual(r.body.pack?.flashcards, CARDS);
  assert.ok(!r.text.includes(String(PACK_ID)), "the row number reached an anonymous reader, under whatever name");
  assert.ok(!r.text.includes(OWNER), "and so did who wrote it");
});

test("a token the auth server refuses is a reader with no session", async () => {
  reader = null;
  try {
    const r = await ask("header.payload.signature");
    assert.equal(r.status, 200);
    assert.equal(r.body.signedIn, false);
    assert.ok(!("id" in (r.body.pack ?? {})));
    assert.ok(!r.text.includes(String(PACK_ID)), "an expired token is enough to be told the row number");
  } finally {
    reader = READER;
  }
});

test("a reader the route verified still gets the id their own panel links to", async () => {
  const r = await ask("header.payload.signature");
  assert.equal(r.status, 200);
  assert.equal(r.body.signedIn, true);
  assert.equal(r.body.pack?.id, PACK_ID);
  assert.deepEqual(r.body.pack?.flashcards, CARDS);
});
