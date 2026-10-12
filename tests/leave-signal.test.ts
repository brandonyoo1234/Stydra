/**
 * The student who tapped something else.
 *
 * lib/ai-error.ts now stops a generation the moment the connection to the
 * browser ends, and tests/ai-error.test.ts checks that every route hands it the
 * signal to do it with. That closes the tab and the tunnel. It does not close
 * the commonest way a student walks away from a pack that is still being
 * written, because a client-side navigation is not a disconnect: the socket
 * stays exactly where it was, `request.signal` never fires, the tokens go on
 * arriving for another minute, and the answer is handed to a React component
 * that came off the tree while it was being written.
 *
 * Nothing on the client had ever asked for a request to stop — `AbortController`
 * appeared nowhere in `app` or `components`, and no `fetchWithDeadline` init
 * carried a `signal`. So this is two files: lib/leave-signal.ts, whose whole
 * behaviour is which signals fire and when, and the twenty-odd call sites, where
 * the failure is not that the mechanism is wrong but that a screen never reached
 * for it. Both are below, because either one alone leaves the money on the table.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { departures } from "../lib/leave-signal";
import { block, closeParen, skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── what the signals do ─────────────────────────────────────────────────────

test("a request from a screen that is still up runs", () => {
  // The direction that matters most. Every generation in the app now carries
  // one of these, so a signal that arrived already fired would not be a leak —
  // it would be an app where nothing works.
  const at = departures();
  assert.equal(at.signal().aborted, false);
});

test("two requests from one screen get two signals", () => {
  // One controller per screen would mean the second question a student asks the
  // tutor cancels the first one's answer, which is a worse bug than the one this
  // exists to fix and would look exactly like the model failing.
  const at = departures();
  const first = at.signal();
  const second = at.signal();
  assert.notEqual(first, second);
  at.leave();
  assert.equal(first.aborted, true);
  assert.equal(second.aborted, true);
});

test("a request in flight hears the cancel rather than being left to notice it", () => {
  // `fetch` listens; it does not poll. A signal that flipped a flag without
  // firing the event would read as aborted in a test and keep streaming in a
  // browser.
  const at = departures();
  let heard = false;
  at.signal().addEventListener("abort", () => {
    heard = true;
  });
  at.leave();
  assert.ok(heard, "the request was never told");
});

test("a request started after the screen has gone is cancelled before it is made", () => {
  // Fail closed. The alternative — hand back a fresh, live signal — is the exact
  // hole this exists to close, reopened for the one call that got away: an async
  // handler that awaits a session read and only then reaches for the network.
  const at = departures();
  at.leave();
  assert.equal(at.signal().aborted, true);
});

test("a screen that comes back hands out live signals again", () => {
  // React's development double-invoke mounts, unmounts and remounts. A screen
  // left permanently marked as gone would abort every request for the rest of
  // its life — in development only, which is the worst place to introduce a
  // difference from production.
  const at = departures();
  at.leave();
  at.arrive();
  assert.equal(at.signal().aborted, false);
});

test("the hook hands a screen's unmount to the mechanism above", () => {
  // The one join between everything tested above and React, and the only part of
  // this unit no assertion can reach: there is no renderer in this suite, so an
  // effect that stopped returning its cleanup would take the whole feature out
  // and leave every test in this file passing.
  const code = withoutComments(src("lib/leave-signal.ts"));
  const hook = block(code, code.indexOf("{", code.indexOf("export function useLeaveSignal")));
  assert.match(hook, /useEffect\(/, "nothing is watching the mount any more");
  assert.match(hook, /return \(\) =>[^;]*\.leave\(\)/, "unmount no longer ends the screen's requests");
  assert.match(hook, /\.arrive\(\)/, "a remount no longer revives the screen");
  assert.match(hook, /\.signal\(\)/, "the callback no longer hands out a signal");
});

// ── who reaches for them ────────────────────────────────────────────────────

/** The call's first argument, as written — quotes, backticks, substitutions and all. */
function firstArg(call: string): string {
  const open = call.indexOf("(");
  let depth = 0;
  for (let i = open; i < call.length; i++) {
    const c = call[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(call, i);
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 1) return call.slice(open + 1, i).trim();
  }
  return call.slice(open + 1, -1).trim();
}

/**
 * The calls that must not be cut off, and why.
 *
 * A request whose only product is a response the screen renders can be dropped
 * the moment that screen goes: nobody is left to read it. A request that
 * *changes something on the server* cannot, because the student pressed a button
 * meaning it and then navigated — and a delete that reached the route and was
 * cancelled halfway is a pack with its cards gone and its row still there.
 *
 * And one that changes nothing on the server but has been paid for by the time
 * anybody could leave: starting a quiz. Its product is not only a response the
 * screen renders. Storage keeps it, the quiz page opens on it at the next visit,
 * and cutting it off left the attempt on the meters with nothing to show for it.
 *
 * That distinction is not derivable from the method: every AI generation in the
 * app is a POST too, and all the others are abortable. So it is a list, keyed by
 * file, method and URL rather than by file — /pack/[id] and /invite/[token] each
 * hold both kinds, and a per-file exemption would quietly excuse the reads
 * sitting next to these.
 */
const NO_ABORT = new Map([
  [
    'app/settings/page.tsx POST "/api/delete-account"',
    "deleting an account reaches nine tables; leaving halfway through is what the route's own ordering exists to avoid",
  ],
  [
    "app/pack/[id]/page.tsx DELETE `/api/pack/${packId}`",
    "the same, one pack down: the five tables that hang off it go first, and the row itself last",
  ],
  [
    "app/pack/[id]/page.tsx DELETE `/api/pack/${packId}/members`",
    "removing a classmate, or leaving a pack yourself — the click is the whole point of it, not the screen it was made from",
  ],
  [
    "app/invite/[token]/InviteView.tsx POST `/api/invite/${encodeURIComponent(token)}`",
    "joining a pack, which then navigates *to* that pack: the navigation is the success case, and it unmounts this screen",
  ],
  [
    'app/quiz/[id]/page.tsx POST "/api/quiz"',
    "a quiz takes up to twenty-five seconds and is on the meters long before it lands; one that arrives after the student stepped away is written to storage and is the quiz the page opens on next (lib/quiz-late-arrival.ts)",
  ],
]);

test("every request a screen makes for itself stops when that screen goes", () => {
  const missing: string[] = [];
  const cutOff: string[] = [];
  const seen = new Set<string>();

  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    // Only the browser's half. `fetchWithDeadline` is also how the server calls
    // YouTube and Resend, and a route handler has no unmount — the directive is
    // the honest way to ask "can this code be taken off a tree?", rather than a
    // list of the four server files that happen to use it today.
    if (!/^\s*"use client";/.test(code)) continue;

    for (const m of code.matchAll(/(?<!function )\bfetchWithDeadline\(/g)) {
      const call = code.slice(m.index, closeParen(code, m.index + m[0].length - 1));
      const method = /\bmethod:\s*"([A-Z]+)"/.exec(call)?.[1] ?? "GET";
      const key = `${rel} ${method} ${firstArg(call)}`;
      seen.add(key);
      // `leaveSignal()` is the mechanism; a bare `signal` is the one helper that
      // takes it as a parameter instead, and takes it as a *required* one, so
      // what fills it is a question for the type checker rather than for a regex.
      const carries = /[{,\s]signal\s*(?::\s*leaveSignal\(\)|[,}])/.test(call);
      // Both directions. An exemption is not a shrug — it says this request must
      // survive the screen it was made from, so a later edit that "finishes the
      // job" by giving it a signal has broken the thing the exemption is for,
      // and would otherwise be waved through by the same `continue`.
      if (NO_ABORT.has(key)) {
        if (carries) cutOff.push(key);
      } else if (!carries) {
        missing.push(key);
      }
    }
  }

  assert.ok(seen.size >= 20, `only ${seen.size} call sites — the scan is not scanning`);
  assert.deepEqual(missing, [], "a request that carries on being paid for after the student has gone");
  assert.deepEqual(cutOff, [], "a write that can now be cancelled halfway through");

  // An exemption whose call moved, changed method or changed URL is one nobody
  // re-argued, and it would go on excusing whatever else lands under that key.
  for (const [key, why] of NO_ABORT) {
    assert.ok(seen.has(key), `no such call any more: ${key} — excused because ${why}`);
  }
});
