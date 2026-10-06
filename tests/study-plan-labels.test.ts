/**
 * The study plan names a card's bucket the way the button the student pressed
 * named it.
 *
 * The three rating buttons, the tally and the chart that sits beside the plan
 * on a pack have read Forgot / Got it / Easy since 3bc8b85. That change was to
 * the dictionaries only. The prompt `/api/study-plan` sends kept the names the
 * buttons used to have — "Hard (need work)", "Medium (getting there)", and
 * "Prioritise the N hard cards" — so the model wrote back about "your Medium
 * cards" to a student who has never seen the word Medium on a card, in every
 * language, in a plan that counts against their month.
 *
 * Driven end to end rather than read off the source: the route's own POST, a
 * local server standing in for Supabase, and a fetch stub standing in for the
 * provider that keeps the body it was handed. Nothing leaves the process. What
 * is checked is the text the model would have read.
 *
 * The field names on the wire (`hardCount`, `mediumCount`, `easyCount`) are the
 * client's and stay as they are; each is pinned to the line it has to land on,
 * with four different numbers, so a relabel that crossed two of them is caught.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const STUDENT = "3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c";

type Sent = { system: string; messages: { role: string; content: string }[] };
let sent: Sent[] = [];
let server: Server;
const realFetch = globalThis.fetch;

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    req.on("data", () => {});
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "labels@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, []);
        if (method === "PATCH" || method === "DELETE") return json(204, []);
        return json(200, [{ id: 42 }]);
      }
      return json(200, []);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    if (url.startsWith("https://api.anthropic.com/")) {
      sent.push(JSON.parse(String(init?.body)) as Sent);
      return Response.json({
        model: "claude-haiku-4-5-20251001",
        stop_reason: "end_turn",
        usage: { input_tokens: 100, output_tokens: 50 },
        content: [{ type: "text", text: "Day 1: Today\nGo through the forgotten cards." }],
      });
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

/** Four counts no two of which are equal, so each can be found on its line. */
const COUNTS = { hardCount: 7, mediumCount: 11, easyCount: 13, unstudied: 17 };

/** What the model is handed for one plan request: the system text and the ask. */
async function promptFor(extra: Record<string, unknown> = {}) {
  const { POST } = (await import("../app/api/study-plan/route")) as {
    POST: (req: Request) => Promise<Response>;
  };
  sent = [];
  const res = await POST(
    new Request("https://stydra.test/api/study-plan", {
      method: "POST",
      headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
      body: JSON.stringify({
        flashcards: [{ question: "What is osmosis?", answer: "Water crossing a membrane." }],
        packTitle: "Osmosis",
        examDate: "2031-05-20",
        totalCards: 48,
        daysLeft: 5,
        ...COUNTS,
        ...extra,
      }),
    }),
  );
  assert.equal(res.status, 200, "the plan request itself succeeds");
  assert.equal(sent.length, 1, "one call to the model");
  const [{ system, messages }] = sent;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");
  return { system, user: messages[0].content, payload: (await res.json()) as { plan: string } };
}

/** The one line of the prompt that starts with `label`, or a failure saying so. */
function lineOf(prompt: string, label: string): string {
  const lines = prompt.split("\n").filter((l) => l.startsWith(label));
  assert.equal(lines.length, 1, `exactly one line starting "${label}" in:\n${prompt}`);
  return lines[0];
}

test("the plan is not asked for in the names the buttons no longer have", async () => {
  const { system, user } = await promptFor();
  for (const [where, text] of [["system", system], ["user", user]] as const) {
    assert.doesNotMatch(text, /\bHard \(/i, `${where} prompt names a "Hard" bucket`);
    assert.doesNotMatch(text, /\bMedium \(/i, `${where} prompt names a "Medium" bucket`);
    assert.doesNotMatch(text, /\bhard cards\b/i, `${where} prompt says "hard cards"`);
    assert.doesNotMatch(text, /\bmedium cards\b/i, `${where} prompt says "medium cards"`);
  }
});

test("each bucket is named as the button is, with the count the student's screen sent for it", async () => {
  const { user } = await promptFor();
  assert.match(lineOf(user, "- Forgot ("), new RegExp(`: ${COUNTS.hardCount} cards$`));
  assert.match(lineOf(user, "- Got it ("), new RegExp(`: ${COUNTS.mediumCount} cards$`));
  assert.match(lineOf(user, "- Easy ("), new RegExp(`: ${COUNTS.easyCount} cards$`));
  assert.match(lineOf(user, "- Not yet studied"), new RegExp(`: ${COUNTS.unstudied} cards$`));
});

test("a bucket's gloss says what happened to the card, not how hard it is", async () => {
  const { user } = await promptFor();
  assert.match(lineOf(user, "- Forgot ("), /missed/);
  assert.match(lineOf(user, "- Got it ("), /recalled/);
  assert.match(lineOf(user, "- Easy ("), /recalled easily/);
});

test("the cards put first are the forgotten ones and the unstudied ones, by their own counts", async () => {
  const { user } = await promptFor();
  const ask = lineOf(user, "Write a ");
  assert.match(
    ask,
    new RegExp(`Prioritise the ${COUNTS.hardCount} forgotten cards and ${COUNTS.unstudied} unstudied cards\\.`),
  );
});

test("nothing else about the request moved: title, exam day, total, the card list and the answer", async () => {
  const { user, payload } = await promptFor();
  assert.match(user, /^Create a study plan for: "Osmosis"$/m);
  assert.match(user, /^Exam date: 2031-05-20 \(5 days away\)$/m);
  assert.match(user, /^Total flashcards: 48$/m);
  assert.match(user, /^1\. What is osmosis\?$/m);
  assert.match(user, /^Write a 5-day study plan\./m);
  assert.equal(payload.plan, "Day 1: Today\nGo through the forgotten cards.");
});
