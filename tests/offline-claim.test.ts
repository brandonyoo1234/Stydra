/**
 * A failed navigation does not prove the student's device is offline.
 *
 * The service worker catches every rejected navigation fetch and serves
 * /offline. That includes a dead origin, a DNS or TLS failure, and a broken
 * network between the student and Stydra while the rest of their internet is
 * fine. The fallback used to turn that one fact into two stronger claims:
 * "You're offline" and "nothing is lost". It cannot inspect either the cause
 * of the fetch failure or every write the student made before it, so on an
 * outage it blamed a working connection and promised a save it never observed.
 *
 * The rule is that failure chrome may state only what its trigger knows. Here
 * that is that Stydra could not be reached, plus the conditional truth that a
 * write which finished is still stored. The page title is part of that chrome;
 * fixing the heading while leaving the browser tab labelled "Offline" would
 * make the same unsupported claim one line higher.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const page = withoutComments(src("app/offline/page.tsx"));
const worker = withoutComments(src("public/sw.js"));

test("the generic navigation-failure fallback states only what it knows", () => {
  // The trigger is a rejected fetch, not a verdict from an online-status API.
  assert.match(
    worker,
    /if \(request\.mode === "navigate"\) \{[\s\S]{0,400}?fetch\(request\)\.catch\(async \(\) => \{[\s\S]{0,400}?caches\.match\(OFFLINE_URL\)/,
    "the fallback is no longer reached from the generic failure this rule describes",
  );

  assert.match(page, /title: "Page unavailable"/);
  assert.match(page, /Stydra couldn&rsquo;t load this page\./);
  assert.match(page, /We couldn&rsquo;t reach Stydra\./);
  assert.match(page, /Work that finished\s+saving is still on the server\./);

  // These were the unsupported verdicts, wherever visible copy puts them.
  assert.doesNotMatch(page, /(?:You(?:&rsquo;|['’])re|device is|internet is) offline/i);
  assert.doesNotMatch(page, /(?:progress|work) is saved|nothing is lost/i);
});
