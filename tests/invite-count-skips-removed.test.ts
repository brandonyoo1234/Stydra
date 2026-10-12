/**
 * An invitation says how many cards the pack holds, less the ones its owner
 * removed.
 *
 * A removed card is a slot emptied in place (`isRemoved`, lib/pack-edit.ts):
 * it stays in `packs.flashcards` so no other card's ratings move. The
 * invitation counted the column's items, so a classmate was told "12 cards"
 * about a pack that deals 11. The real GET handler is run here against a stub
 * PostgREST, with nobody signed in, which is how a link is first opened.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { GET as inviteGET } from "../app/api/invite/[token]/route";

let server: Server;
let deck: unknown = [];

const OWNER = "22222222-2222-4222-8222-222222222222";
const card = (i: number) => ({ question: `Question ${i}`, answer: `Answer ${i}` });
const GONE = { question: "", answer: "" };

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    // `.single()`, so PostgREST answers with the object rather than a list.
    if (url.startsWith("/rest/v1/pack_invites")) {
      return json(200, {
        pack_id: 12,
        expires_at: "2099-01-01T00:00:00.000Z",
        created_by: OWNER,
        packs: { title: "Cell biology", flashcards: deck, user_id: OWNER },
      });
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

async function open(flashcards: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  deck = flashcards;
  const real = console.error;
  console.error = () => {};
  try {
    const req = new Request("https://stydra.test/api/invite/inv_abcdef");
    const res = await inviteGET(req, { params: Promise.resolve({ token: "inv_abcdef" }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    console.error = real;
  }
}

test("an invitation to a pack with a removed card counts the cards that are left", async () => {
  const r = await open([card(1), GONE, card(3)]);
  assert.equal(r.status, 200);
  assert.equal(r.body.cardCount, 2);
  // The sample under the number never held the empty slot, and still does not.
  assert.deepEqual(r.body.previewCards, [card(1), card(3)]);
});

test("an invitation still counts a card with one side cleared", async () => {
  const r = await open([card(1), { question: "Half written", answer: "" }, GONE, { question: "", answer: "Only the back" }]);
  assert.equal(r.status, 200);
  assert.equal(r.body.cardCount, 3);
});

test("an invitation to a pack nobody removed a card from counts every card", async () => {
  const r = await open(Array.from({ length: 24 }, (_, i) => card(i + 1)));
  assert.equal(r.body.cardCount, 24);
  // And a column that is not a list has no cards, as before.
  assert.equal((await open("flashcards")).body.cardCount, 0);
});
