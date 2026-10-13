/**
 * The student who buys from the tutor's quota wall.
 *
 * They asked, were refused ("You've used all 10 free tutor replies this month.
 * Upgrade to Pro..."), and paid. Two things then went wrong with the question
 * that sold the plan.
 *
 * Back in the same page, the meter's wall went (usePlanRefresh) and the bubble
 * stayed: a wall is not a retryable failure, so there was no Try again under
 * it and the question had to be typed a second time.
 *
 * After a reload, which is what a same-tab checkout ends in, the kept thread
 * (lib/tutor-store.ts, twelve hours) opened on that question, unanswered, over
 * the sentence telling a paying student to upgrade.
 *
 * The decisions are lib/tutor-turn.ts and are tested as functions. The plan
 * callback is run around the real hook, and what the component does with both
 * is pinned in its source, comments stripped.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";

import { hookHost } from "./hook-host";
import { USER, advance, db, freshTab, installPlanStub, mockClock, removePlanStub, tabReturn } from "./plan-refresh-stub";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { markUpgradeStarted } from "../lib/plan-refresh";
import { usePlanRefresh } from "../lib/use-plan-refresh";
import { isPaid } from "../lib/paid-return";
import { recentHistory } from "../lib/tutor-history";
import {
  planWallCode,
  retryableFailure,
  retryQuestion,
  withoutFailedTurn,
  withoutWalls,
  withWallLifted,
  type Turn,
} from "../lib/tutor-turn";

const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));

const ask = (content: string): Turn => ({ role: "user", content });
const answer = (content: string): Turn => ({ role: "assistant", content });
/** Our sentence after a dropped connection: Try again is drawn under it. */
const dropped = (): Turn => ({ role: "assistant", content: "Couldn't reach the AI just now.", failed: true, retryable: true });
/** Our sentence at the month's quota: an offer to upgrade and no button. */
const wall = (): Turn => ({ role: "assistant", content: "You've used all 10 free tutor replies this month. Upgrade to Pro.", failed: true });

before(installPlanStub);
after(removePlanStub);

// ── which refusals a purchase ends ──────────────────────────────────────────

test("a plan wall is the quota, the fair use month and a feature the plan lacks", () => {
  for (const code of ["quota_chat_free", "quota_solve_plan", "rate_month", "rate_month_pro", "pro_required", "max_required"]) {
    assert.equal(planWallCode(code), true, code);
  }
});

test("a refused text, an outage, a burst and no code at all are not plan walls", () => {
  for (const code of ["text_too_long", "text_missing", "ai_unavailable", "server_error", "rate_burst", "rate_monthly", "", null, undefined]) {
    assert.equal(planWallCode(code), false, String(code));
  }
});

test("a free account still gets no Try again beside the offer to upgrade", () => {
  // `retryableFailure` now asks `planWallCode`; what it answers has not moved.
  for (const code of ["quota_chat_free", "rate_month", "rate_month_pro", "pro_required", "text_too_long", "text_missing"]) {
    assert.equal(retryableFailure(code), false, code);
  }
  for (const code of [undefined, "", "ai_unavailable", "server_error", "rate_burst"]) {
    assert.equal(retryableFailure(code), true, String(code));
  }
});

// ── what is written down for a reload ───────────────────────────────────────

test("an exchange that ended at the wall is not kept, and everything before it is", () => {
  const earlier = [ask("q1"), answer("a1"), ask("q2"), answer("a2")];
  assert.deepEqual(withoutWalls([...earlier, ask("refused"), wall()]), earlier);
});

test("a wall that was the whole conversation leaves nothing to keep", () => {
  assert.deepEqual(withoutWalls([ask("refused"), wall()]), []);
});

test("a wall with no question in front of it goes alone, and the answer before it stays", () => {
  assert.deepEqual(withoutWalls([ask("q1"), answer("a1"), wall()]), [ask("q1"), answer("a1")]);
  assert.deepEqual(withoutWalls([wall()]), []);
});

test("a failure Try again can fix is kept, with its mark", () => {
  const thread = [ask("q1"), answer("a1"), ask("q2"), dropped()];
  assert.deepEqual(withoutWalls(thread), thread);
  assert.equal(retryQuestion(withoutWalls(thread)), "q2");
});

test("an answered thread and a question still out are kept as they are", () => {
  const answered = [ask("q1"), answer("a1")];
  assert.deepEqual(withoutWalls(answered), answered);
  const out = [ask("q1"), answer("a1"), ask("q2")];
  assert.deepEqual(withoutWalls(out), out);
  assert.deepEqual(withoutWalls([]), []);
});

test("asked twice and refused twice: neither wall is kept, and the thread ends on the last answer", () => {
  // The box stays open at the wall, so the question is typed again and refused
  // again. With one pair taken off, the reload after checkout ended on the first.
  const earlier = [ask("q1"), answer("a1")];
  assert.deepEqual(withoutWalls([...earlier, ask("q2"), wall(), ask("q2 again"), wall()]), earlier);
  assert.deepEqual(withoutWalls([...earlier, ask("q2"), wall(), ask("q2 again"), wall(), ask("q2, please"), wall()]), earlier);
  assert.deepEqual(withoutWalls([ask("q2"), wall(), ask("q2 again"), wall()]), [], "nothing but walls is nothing to keep");
});

test("a wall further up a thread that carried on goes too, and takes only its own question", () => {
  assert.deepEqual(withoutWalls([ask("refused"), wall(), ask("q2"), answer("a2")]), [ask("q2"), answer("a2")]);
  // Under a failure that is kept: the thread a buyer reloads must not have the offer above its Try again.
  const kept = withoutWalls([ask("q1"), answer("a1"), ask("refused"), wall(), ask("q3"), dropped()]);
  assert.deepEqual(kept, [ask("q1"), answer("a1"), ask("q3"), dropped()]);
  assert.equal(retryQuestion(kept), "q3");
  // Two walls and one question: the second has none of its own, and must not take the one an answer has.
  assert.deepEqual(withoutWalls([ask("q1"), answer("a1"), ask("refused"), wall(), wall()]), [ask("q1"), answer("a1")]);
  assert.deepEqual(withoutWalls([ask("q0"), ask("refused"), wall(), wall()]), [ask("q0")]);
});

test("the wall the plan lifted is retryable on screen and still not kept", () => {
  const lifted = withWallLifted([ask("q1"), answer("a1"), ask("refused"), wall()]);
  const turn = lifted[lifted.length - 1];
  assert.deepEqual(withoutWalls(lifted), lifted, "without being told, it reads as a dropped connection");
  assert.deepEqual(withoutWalls(lifted, turn), [ask("q1"), answer("a1")]);
  // Named by the object it is: a dropped connection that reads the same is kept.
  assert.deepEqual(withoutWalls(lifted, { ...turn }), lifted);
  // The first refusal is still above it, and neither is kept.
  const twice = withWallLifted([ask("q1"), answer("a1"), ask("refused"), wall(), ask("refused again"), wall()]);
  assert.deepEqual(withoutWalls(twice, twice[twice.length - 1]), [ask("q1"), answer("a1")]);
  // Left out as well once the student has typed something else and not pressed Try again.
  assert.deepEqual(withoutWalls([...lifted, ask("q3"), answer("a3")], turn), [ask("q1"), answer("a1"), ask("q3"), answer("a3")]);
  // Being told so never takes an answer off the thread.
  assert.deepEqual(withoutWalls([ask("q1"), answer("a1")], turn), [ask("q1"), answer("a1")]);
});

test("it hands back a new list and leaves the transcript on screen alone", () => {
  const thread = [ask("q1"), answer("a1"), ask("refused"), wall()];
  const kept = withoutWalls(thread);
  assert.notEqual(kept, thread);
  assert.equal(thread.length, 4);
});

// ── Try again once the plan has landed ──────────────────────────────────────

test("the lifted wall offers the refused question, sent with the history its first attempt had", () => {
  const thread = [ask("q1"), answer("a1"), ask("refused"), wall()];
  assert.equal(retryQuestion(thread), null, "on Free there is nothing to press");
  const lifted = withWallLifted(thread);
  assert.equal(retryQuestion(lifted), "refused");
  assert.deepEqual(withoutFailedTurn(lifted), [ask("q1"), answer("a1")], "one question bubble after the retry, not two");
  assert.deepEqual(recentHistory([...lifted]), recentHistory([ask("q1"), answer("a1")]));
  assert.equal(thread[3].retryable, undefined, "the turn it was handed is not written on");
});

test("nothing else is touched: the same array comes back", () => {
  const answered = [ask("q1"), answer("a1")];
  assert.equal(withWallLifted(answered), answered);
  const already = [ask("q1"), dropped()];
  assert.equal(withWallLifted(already), already);
  const out = [ask("q1"), answer("a1"), ask("q2")];
  assert.equal(withWallLifted(out), out);
  const orphan = [wall()];
  assert.equal(withWallLifted(orphan), orphan, "a sentence with no question in front of it has nothing to resend");
  const empty: Turn[] = [];
  assert.equal(withWallLifted(empty), empty);
});

/** The tutor's own plan wiring, around the real hook. */
function tutor(turns: Turn[], failCode: string | null) {
  const host = hookHost((p: { userId: string | null }) => {
    const [usage, setUsage] = useState<{ used: number; quota: number } | null>({ used: 10, quota: 10 });
    const [messages, setMessages] = useState<readonly Turn[]>(turns);
    usePlanRefresh(p.userId, usage ? "free" : null, (next) => {
      if (!isPaid(next)) return;
      setUsage(null);
      if (!planWallCode(failCode)) return;
      const open = withWallLifted(messages);
      if (open === messages) return;
      setMessages([...open]);
    });
    return { usage, canRetry: retryQuestion(messages) !== null };
  });
  host.render({ userId: USER });
  return host;
}

test("bought from the wall: Try again is there on the read that finds Pro, and not before", async (t) => {
  mockClock(t);
  freshTab("free");
  const open = tutor([ask("q1"), answer("a1"), ask("refused"), wall()], "quota_chat_free");
  await advance(t, 0);
  assert.equal(open.flush().canRetry, false);

  // Came back without buying: the wall and no button, as it has always been.
  markUpgradeStarted();
  tabReturn();
  await advance(t, 0);
  assert.equal(open.flush().canRetry, false, "a read of Free drew Try again beside the offer");
  assert.notEqual(open.flush().usage, null);

  db.plan = "pro";
  await advance(t, 2_000);
  assert.equal(open.flush().usage, null);
  assert.equal(open.flush().canRetry, true, "the buyer has to type the refused question again");
  open.unmount();
});

test("a refused text is refused on any plan, so buying does not put a button under it", async (t) => {
  mockClock(t);
  freshTab("free");
  const refusedText: Turn = { role: "assistant", content: "That message is too long.", failed: true };
  const open = tutor([ask("q1"), answer("a1"), ask("long"), refusedText], "text_too_long");
  await advance(t, 0);
  markUpgradeStarted();
  db.plan = "pro";
  tabReturn();
  await advance(t, 0);
  assert.equal(open.flush().usage, null, "the plan did land");
  assert.equal(open.flush().canRetry, false);
  open.unmount();
});

// ── the component ───────────────────────────────────────────────────────────

test("the tutor writes down the thread without its wall, and forgets a thread that was only the wall", () => {
  const at = chrome.indexOf("saveTutor(");
  assert.notEqual(at, -1);
  const save = chrome.slice(chrome.lastIndexOf("useEffect(() => {", at), chrome.indexOf("]);", at) + 3);
  assert.match(
    save,
    /const kept = withoutWalls\(messages, liftedWall\);\s*if \(kept\.length === 0\) forgetTutor\(userId\);\s*else saveTutor\(userId, kept\);/,
  );
  assert.doesNotMatch(save, /saveTutor\(userId, messages\)/, "the wall's sentence is written down with the thread");
  // After the guard that names an account: `forgetTutor` with no id is Sign out's sweep of every account.
  assert.ok(save.indexOf("if (loading || !userId) return;") !== -1 && save.indexOf("if (loading || !userId) return;") < save.indexOf("forgetTutor("));
  assert.match(save, /\}, \[messages, loading, userId, restored, liftedWall\]\);$/);
  assert.equal(chrome.split("saveTutor(").length - 1, 1, "a second write would not go through the helper");
});

test("the tutor marks the wall retryable when the plan lands paid, and only then", () => {
  assert.match(
    chrome,
    /usePlanRefresh\(userId, usage \? "free" : null, \(next\) => \{\s*if \(!isPaid\(next\)\) return;\s*setUsage\(null\);\s*if \(!planWallCode\(failCode\)\) return;\s*const open = withWallLifted\(messages\);\s*if \(open === messages\) return;\s*setLiftedWall\(open\[open\.length - 1\]\);\s*setMessages\(\[\.\.\.open\]\);\s*\}\);/,
  );
  assert.equal(chrome.split("withWallLifted(").length - 1, 1, "the wall is lifted somewhere that has not heard of a paid plan");
  assert.equal(chrome.split("setLiftedWall(").length - 1, 1);
});
