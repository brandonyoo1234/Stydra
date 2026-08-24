/**
 * Every screen that calls /api/generate asks for the stream.
 *
 * A student pasted a ~20,000-character lecture into /notes and it failed every
 * time. Not at any gate with a number on it: `canGenerate` clears 20k, the
 * route's `checkText` ceiling is 80k, and tests/input-limits pins both. The
 * limiter was the transport. /notes was the one caller that sent no
 * `stream: true`, and on the non-streaming path the provider holds the
 * response headers until the whole generation is done — so the route's
 * until-headers deadline (AI_GENERATE_DEADLINE_MS in lib/ai-error.ts, 120s)
 * has to cover the entire generation. A transcript that size makes a pack
 * long enough — in Sinhala, at ~4x the tokens per character, comfortably so —
 * that the model is still writing at 120s. The route answered 504, the screen
 * translated it to "that took too long", and the student's longest lectures
 * were exactly the ones the app refused.
 *
 * Streaming moves the headers to before the first token: the server deadline
 * then covers time-to-first-byte, the client's own guard is the per-chunk
 * stall deadline, and neither is a bet on how long the whole pack takes. So
 * the rule is not "notes streams now", it is that no caller of this route may
 * sit behind the until-headers deadline — a new screen that copies the old
 * fetch would reintroduce the same failure at the same sizes, and nothing
 * about its code would look wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { canGenerate, notesHint } from "../lib/notes-limits";
import { closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The reported size, well under every stated cap. */
const REPORTED_CHARS = 20_000;

test("the failing size passes the gates with numbers on them", () => {
  // What makes the report a transport bug: nothing visible refuses 20k. The
  // button is enabled, the hint is silent, and the route's own ceiling
  // (tests/input-limits.test.ts) admits it — so whatever failed, failed after
  // every limit this app states.
  const transcript = "a".repeat(REPORTED_CHARS);
  assert.equal(notesHint(transcript), null);
  assert.equal(canGenerate(transcript), true);
});

test("every caller of /api/generate sends stream: true", () => {
  let callers = 0;
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (let at = code.indexOf('"/api/generate"'); at !== -1; at = code.indexOf('"/api/generate"', at + 1)) {
      // The URL is the first argument, so the call's own `(` is the nearest
      // one behind it, and `closeParen` hands back the whole call — options
      // object, body and all.
      const open = code.lastIndexOf("(", at);
      assert.ok(open !== -1, `${rel} names /api/generate outside a call`);
      const call = code.slice(open, closeParen(code, open));
      assert.match(
        call,
        /\bstream:\s*true\b/,
        `${rel} calls /api/generate without stream: true — on the non-streaming ` +
          "path the until-headers deadline covers the whole generation, and long " +
          "notes time out at sizes every stated limit allows",
      );
      callers++;
    }
  }
  // The scan has to have found the two screens that exist today, or it has
  // stopped finding anything and passes by not looking.
  assert.ok(callers >= 2, `found ${callers} calls to /api/generate; the scan lost the screens`);
});

test("/notes holds the same billing contract as /upload", () => {
  // Streaming moved the spend/refund decision into the page, where /upload
  // already holds it under tests/billed-when-kept. The same three clauses,
  // read out of /notes: the pack is charged only after the route accepted the
  // request, an empty stream hands the charge back before the screen calls it
  // a failure, and the route's own truncation notice is recognised rather
  // than dropped.
  const page = withoutComments(
    sources().find(([rel]) => rel === "app/notes/page.tsx")![1],
  );
  assert.match(page, /setUsage\(spendOne\)/, "/notes no longer meters the accepted request");
  assert.match(
    page,
    /if \(isEmptyPack\([\s\S]*?\)\) \{[\s\S]*?setUsage\(refundOne\);[\s\S]*?throw new UserFacingError/,
    "/notes keeps the charge for a stream that carried no pack, or stopped asking isEmptyPack",
  );
  assert.match(page, /TRUNCATED_T/, "/notes drops the route's cut-short notice on the floor");
});
