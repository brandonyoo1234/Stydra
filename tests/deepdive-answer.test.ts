/**
 * The four things a deep-dive answer can be, and the one it must never become.
 *
 * A deep dive is a Pro feature with a monthly count, and what /api/deepdive
 * returns is written straight into the `deepdives` table by the client — so this
 * reading isn't a render decision that a reload would fix. It is what the
 * student's library holds from then on.
 *
 * The bug this file was written for: the route asked for a JSON wrapper, and
 * when `JSON.parse` threw it fell back to sending the model's text as prose,
 * because a model that answers in prose instead of JSON is a real thing that
 * happens and that prose is a real article. What it couldn't tell apart was a
 * wrapper that never closed — which is what a `max_tokens` stop always leaves,
 * the article being one long JSON string. So the student's saved article became
 * `{"title":"How plants eat light","content":"Light is food.\n\nPlants ea` —
 * permanently, with the month's count spent, and nothing anywhere saying why.
 *
 * The fixtures below are therefore mostly the failures: a cut wrapper, cut
 * prose, a wrapper broken by an unescaped quote, and a `content` that arrived as
 * an object. The two success cases are here to hold the line from the other
 * side — a whole article must survive all of this, in a wrapper or without one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readDeepDive } from "../lib/deepdive-answer";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The title the route offers when the model didn't write one. */
const FALLBACK = "Deep dive: Photosynthesis";

const ARTICLE =
  "Light is food.\n\nA plant doesn't eat soil — it eats photons, and the soil is mostly plumbing.\n\nKey takeaway: photosynthesis is a battery, not a meal.";
const TITLE = "How plants eat light";
const WRAPPER = JSON.stringify({ title: TITLE, content: ARTICLE });

/** A Messages response carrying `text`, stopped for `stop`. */
function answer(text: string, stop = "end_turn"): unknown {
  return {
    id: "msg_01",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-4-6",
    content: [{ type: "text", text }],
    stop_reason: stop,
    usage: { input_tokens: 940, output_tokens: 1180 },
  };
}

// ── What a whole article looks like ────────────────────────────────────────

test("a wrapper the model closed is the article inside it", () => {
  assert.deepEqual(readDeepDive(answer(WRAPPER), FALLBACK), {
    ok: true,
    title: TITLE,
    content: ARTICLE,
  });
});

test("a wrapper in a code fence is unwrapped too", () => {
  // Asked for "ONLY the article in this exact JSON format", answered with
  // ```json around it. The most common shape after the plain one.
  assert.deepEqual(readDeepDive(answer("```json\n" + WRAPPER + "\n```"), FALLBACK), {
    ok: true,
    title: TITLE,
    content: ARTICLE,
  });
});

test("a wrapper with no title of its own takes the one the route offers", () => {
  const r = readDeepDive(answer(JSON.stringify({ content: ARTICLE })), FALLBACK);
  assert.deepEqual(r, { ok: true, title: FALLBACK, content: ARTICLE });
});

test("prose with no wrapper at all is still the article", () => {
  // The case the fallback was written for, and the reason it can't simply be
  // deleted: the model wrote the piece and skipped the envelope, and the piece
  // is what the student paid for.
  assert.deepEqual(readDeepDive(answer(ARTICLE), FALLBACK), {
    ok: true,
    title: FALLBACK,
    content: ARTICLE,
  });
});

test("a wrapper that closed is kept whatever the stop reason says", () => {
  // The ceiling falling on the closing brace is a freak case, but the article
  // is whole — a wrapper that parses holds a string that closed — and throwing
  // it away would cost a student a good article over a technicality.
  assert.deepEqual(readDeepDive(answer(WRAPPER, "max_tokens"), FALLBACK), {
    ok: true,
    title: TITLE,
    content: ARTICLE,
  });
});

// ── The ceiling ────────────────────────────────────────────────────────────

/** Where a `max_tokens` stop left the model, mid-wrapper. */
const CUT_WRAPPER: Record<string, string> = {
  "mid-article": '{"title":"How plants eat light","content":"Light is food.\\n\\nA plant doesn\'t eat so',
  "mid-title": '{"title":"How plants ea',
  "after the content, before the brace": `{"title":"${TITLE}","content":"${ARTICLE.slice(0, 14)}"`,
  "on the opening brace": "{",
};

for (const [where, cut] of Object.entries(CUT_WRAPPER)) {
  test(`a wrapper cut off ${where} is not an article`, () => {
    assert.deepEqual(readDeepDive(answer(cut, "max_tokens"), FALLBACK), {
      ok: false,
      reason: "truncated",
    });
  });
}

test("prose cut off at the ceiling is not an article either", () => {
  // No wrapper to fail on, so nothing here looks wrong — which is exactly why
  // the stop reason has to be read rather than inferred from the shape.
  const half = ARTICLE.slice(0, 60);
  assert.deepEqual(readDeepDive(answer(half, "max_tokens"), FALLBACK), {
    ok: false,
    reason: "truncated",
  });
});

test("a model that finished early is not truncated", () => {
  // `end_turn` on a short article is a model with nothing left to say, not a
  // ceiling. Telling that student to narrow their topic would be nonsense.
  const short = JSON.stringify({ title: TITLE, content: "Short, but finished." });
  assert.deepEqual(readDeepDive(answer(short), FALLBACK), {
    ok: true,
    title: TITLE,
    content: "Short, but finished.",
  });
});

// ── A wrapper that arrived whole and still isn't readable ──────────────────

test("a wrapper broken by an unescaped quote is not prose", () => {
  // Every word of the article is in there, and none of it is extractable
  // without guessing. Answering "try again" costs a retry; forwarding it costs
  // the student a saved row full of JSON.
  //
  // PREMISE CHANGED: a bare quote is no longer unreadable by itself — a quoted
  // term followed by more words is read as text now, which is what rescued the
  // Chinese articles (tests/a-quoted-term-is-text.test.ts). This one is still
  // broken because its quote is followed by a comma, and a comma after a quote
  // is where valid JSON ends a string; `parseModelJson` can't tell the two
  // apart and doesn't guess.
  const broken = '{"title":"How plants eat light","content":"He called it "the battery", which stuck."}';
  assert.deepEqual(readDeepDive(answer(broken), FALLBACK), { ok: false, reason: "unreadable" });
});

test("a content field that came back as an object is not prose", () => {
  // This one parses. It used to be forwarded as `text`, and before that as an
  // object, which crashed the article view on every visit.
  const nested = JSON.stringify({ title: TITLE, content: { intro: "…", body: "…" } });
  assert.deepEqual(readDeepDive(answer(nested), FALLBACK), { ok: false, reason: "unreadable" });
});

// ── Nothing at all ─────────────────────────────────────────────────────────

for (const [what, data] of Object.entries({
  "no text": answer(""),
  "whitespace": answer("   \n  "),
  "no blocks": { content: [], stop_reason: "end_turn" },
  "no content field": { stop_reason: "end_turn" },
  "a body that isn't an object": "the API said something else entirely",
  "a block with no text in it": { content: [{ type: "text" }], stop_reason: "end_turn" },
})) {
  test(`${what} is empty, not an article`, () => {
    assert.deepEqual(readDeepDive(data, FALLBACK), { ok: false, reason: "empty" });
  });
}

test("the text is read from every text block, not from the first one", () => {
  // `content[0]` is only reliably the prose while nothing else is switched on.
  // A leading block of another kind used to make a whole article read as empty.
  const data = {
    content: [
      { type: "thinking", thinking: "The student asked about photosynthesis…" },
      { type: "text", text: WRAPPER },
    ],
    stop_reason: "end_turn",
  };
  assert.deepEqual(readDeepDive(data, FALLBACK), { ok: true, title: TITLE, content: ARTICLE });
});

// ── The line none of the above may cross ───────────────────────────────────

test("nothing that comes back as an article is the JSON we asked for", () => {
  // The bug in one assertion, over every fixture above at once: whatever this
  // returns is what gets saved, so no ok answer may hand back the wrapper's own
  // source. Anything shaped like one is a broken wrapper, and a broken wrapper
  // is a retry.
  const everything = [
    WRAPPER,
    "```json\n" + WRAPPER + "\n```",
    ARTICLE,
    ...Object.values(CUT_WRAPPER),
    '{"title":"How plants eat light","content":"He called it "the battery", which stuck."}',
    JSON.stringify({ title: TITLE, content: { intro: "…" } }),
    JSON.stringify({ title: TITLE }),
    "{}",
    '{"content":""}',
  ];
  for (const stop of ["end_turn", "max_tokens", "stop_sequence"]) {
    for (const text of everything) {
      const r = readDeepDive(answer(text, stop), FALLBACK);
      if (!r.ok) continue;
      assert.equal(
        r.content.trimStart().startsWith("{"),
        false,
        `saved as an article, but it is JSON source: ${r.content.slice(0, 60)}`,
      );
      assert.equal(r.content.includes('"content":'), false, `${r.content.slice(0, 60)}`);
    }
  }
});

// ── The route still asks ───────────────────────────────────────────────────

test("the deep dive route reads its answer through readDeepDive", () => {
  // The reading above is only worth anything while the route uses it. What it
  // replaced — a `JSON.parse` in the route with a catch that forwarded the text
  // — is easy to write again by hand, and looks like a simplification.
  const route = withoutComments(src("app/api/deepdive/route.ts"));
  assert.match(route, /readDeepDive\(/, "the route no longer reads its answer through readDeepDive");
  assert.equal(
    /JSON\.parse\(/.test(route),
    false,
    "the route parses the model's text itself again — that parse is where the wrapper-as-article bug lived",
  );
});

test("every way of having no article gives the month's count back", () => {
  // Three refusals, one handback, and the handback has to be on the path all
  // three take. A student who got nothing must not be charged for it — the
  // count is the whole cost of the feature.
  //
  // PREMISE CHANGED, deliberately (w34): this used to find
  // `refundRateLimit(user.id, "deepdive")` here. The student's side of the rule
  // has not moved — the article comes off their month either way. What moved
  // is the burst and fair-use meters: every one of these three endings is an
  // answer the provider wrote and billed, and a refund deleted the row from
  // those too, so a topic that is always cut off was an unmetered loop over a
  // full-length article. `voidRateLimit` gives the count back and keeps the
  // spend counted. See lib/ai-billed.ts and tests/ai-void.test.ts.
  const route = withoutComments(src("app/api/deepdive/route.ts"));
  const guard = route.indexOf("if (!answer.ok)");
  assert.notEqual(guard, -1, "the route no longer has one place where a failed reading is handled");
  const refund = route.indexOf("voidRateLimit(user.id, \"deepdive\")", guard);
  assert.notEqual(refund, -1, "no handback inside the failure branch");
  assert.ok(
    refund < route.indexOf("return", guard),
    "the refund is behind a return — some failures still bill",
  );
  // And before the reasons are told apart, so it can't have drifted into one of
  // their branches: two of the three would keep billing, silently, and the one
  // still refunding would look like proof that the path works.
  assert.ok(
    refund < route.indexOf("answer.reason", guard),
    "the refund is inside one reason's branch — the other failures still bill",
  );
});
