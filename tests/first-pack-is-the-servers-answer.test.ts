/**
 * Which pack is the account's first, asked of the only thing that knows.
 *
 * The first pack a free account builds comes out at Pro's size — 25 cards
 * rather than 10 — and the screen it lands on says so instead of quoting a
 * price. Deciding *which* screen that is was, until now, a guess made in the
 * browser: a pack bigger than the free ceiling had to be the reverse-trial one,
 * because nothing else builds one that big.
 *
 * True of the pack and false of the student. `cardCountInstruction` asks for 25
 * and the model writes what the source material is worth, so a genuine first
 * pack made from half a page of notes comes out at twelve — under the ceiling,
 * indistinguishable from an ordinary free pack. That student got the price, on
 * the one screen a new account reaches at its highest intent, and landed in the
 * `upgrade_shown` denominator as an offer nobody was made. Meanwhile `usage` is
 * no help either: it is the calendar-month meter, reset on the 1st, and
 * "first pack" here is a lifetime fact — `isFirstFreePack` counting generate
 * rows ever.
 *
 * So the server states it, in a response header, and the page reads it. This
 * pins the contract's two ends and the three ways it goes quiet: a success path
 * that forgets to say, a page that goes back to counting cards, and a second
 * pack in the same session inheriting the first one's answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = withoutComments(src("app/api/generate/route.ts"));
const PAGE = withoutComments(src("app/upload/page.tsx"));
const HEADER = "X-First-Pack";

/** Every `return new Response(…)` / `return Response.json(…)`, whole. */
function returns(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/return (?:new Response|Response\.json)\(/g)) {
    const open = source.indexOf("(", m.index);
    out.push(source.slice(m.index, closeParen(source, open)));
  }
  return out;
}

test("every answer this route hands a pack back in says whether it is the first", () => {
  const all = returns(ROUTE);
  // Both shapes, because the streaming path and the JSON one are separate
  // returns and the streaming one is the path /upload actually takes. A scan
  // that found only errors would pass by having looked at nothing.
  const wins = all.filter((r) => !/status: [45]\d\d/.test(r));
  assert.ok(wins.length >= 2, `only ${wins.length} success returns found in the generate route`);
  for (const r of wins) {
    assert.ok(r.includes(HEADER), `a 200 leaves without the first-pack answer: ${r.slice(0, 80)}…`);
  }
  // And it is stated nowhere else, so the two above are the whole contract.
  assert.equal(ROUTE.match(new RegExp(HEADER, "g"))?.length, wins.length);
});

test("the header states the count the server took, not the size of what the model wrote", () => {
  // `firstPack` is `isFirstFreePack`'s answer — tests/plan-cards.test.ts pins
  // where it comes from and that it is asked before this request's own row
  // exists. Here: that it is what the header carries, on both paths.
  //
  // The one exception is the sample notes, answered from lib/demo-packs before
  // the account is read at all (tests/generate-sample-free.test.ts). That
  // request spends no pack, so it is not the reverse-trial one, and it says
  // "0" — from inside `samplePackResponse` and nowhere else.
  const sample = ROUTE.indexOf("async function samplePackResponse(");
  assert.ok(sample > 0, "the sample answer moved; say where its header is decided");
  const sampleEnd = blockEnd(ROUTE, ROUTE.indexOf("{", ROUTE.indexOf(")", sample)));
  let counted = 0;
  for (const m of ROUTE.matchAll(new RegExp(`"${HEADER}": ([^,\\n}]+)`, "g"))) {
    const inSample = m.index > sample && m.index < sampleEnd;
    assert.equal(
      m[1].trim(),
      inSample ? '"0"' : 'firstPack ? "1" : "0"',
      "the header answers something other than the count",
    );
    if (!inSample) counted++;
  }
  assert.equal(counted, 2, "a generated pack leaves without the count's answer, or with it more than twice");
  // The card count is the thing this replaced. A header derived from it would
  // ship the same bug through a new pipe.
  const stated = ROUTE.indexOf(`"${HEADER}": firstPack`);
  assert.ok(stated > 0);
  assert.doesNotMatch(
    ROUTE.slice(stated, stated + 200),
    /flashcards|\.length/,
    "the header is computed from the pack instead of from the account",
  );
});

test("the screen takes the answer off the response and keeps it", () => {
  const read = new RegExp(`set(\\w+)\\(res\\.headers\\.get\\("${HEADER}"\\) === "1"\\)`).exec(PAGE);
  assert.ok(read, "/upload never reads the first-pack header off the response");
  const held = new RegExp(`const \\[(\\w+), set${read[1]}\\] = useState`).exec(PAGE);
  assert.ok(held, `set${read[1]} writes to somewhere this page never reads`);

  // The gate is the state and the plan, and nothing about how many cards came
  // back. `offersUpgrade` is the rest of it — saved, not streaming, free.
  assert.match(
    PAGE,
    new RegExp(`const firstFreePack = offersUpgrade && ${held[1]};`),
    "the first-pack branch is decided by something other than the server's answer",
  );
  assert.doesNotMatch(
    PAGE,
    /flashcards\.length > PLAN_CARDS/,
    "the screen is inferring the first pack from the card count again",
  );
  // And the denominator still excludes it, because that branch draws no price.
  assert.match(PAGE, /useFunnelOnce\("upgrade_shown", offersUpgrade && !firstFreePack/);
});

test("it is read on the success path, past the branch that reads a refusal body", () => {
  // The refusal branch consumes the body and returns; a read placed inside it
  // is a read that never runs for the pack it is about. And it has to be taken
  // before the stream is drained, which is where this function spends the next
  // half-minute.
  const refusal = PAGE.indexOf("if (!res.ok) {");
  assert.ok(refusal > 0, "/upload no longer branches on a failed generate");
  const read = PAGE.indexOf(`res.headers.get("${HEADER}")`);
  assert.ok(read > blockEnd(PAGE, PAGE.indexOf("{", refusal)), "the header is read inside the refusal branch");
  const drain = PAGE.indexOf("res.body.getReader()");
  assert.ok(drain > 0 && read < drain, "the header is read after the stream it arrived with is consumed");
});

test("the second pack of a session does not inherit the first one's answer", () => {
  // `offersUpgrade` is false while a generation is running, so a stale `true`
  // is invisible until the new pack saves — and then the ordinary free pack
  // that follows the reverse-trial one gets the return sentence and no price,
  // for as long as the tab stays open.
  const read = new RegExp(`set(\\w+)\\(res\\.headers\\.get\\("${HEADER}"\\)`).exec(PAGE);
  assert.ok(read);
  const cleared = PAGE.indexOf(`set${read[1]}(false)`);
  assert.ok(cleared > 0, "nothing ever clears the first-pack answer");
  assert.ok(
    cleared < PAGE.indexOf(`res.headers.get("${HEADER}")`),
    "the answer is cleared after it is written rather than before the run that replaces it",
  );
  // Beside the other per-run flag, which is the reset this run already does.
  assert.match(
    PAGE.slice(cleared - 200, cleared + 40),
    /setTruncated\(false\)/,
    "the clear has drifted away from the reset that starts a generation",
  );
});
