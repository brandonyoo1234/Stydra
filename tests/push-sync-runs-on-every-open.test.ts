/**
 * The endpoint sync ran on the one screen the browser it was for never opens.
 *
 * A push service rotates a subscription's endpoint whenever it likes. The
 * server cannot notice — it only holds the endpoint it was last told about —
 * and the worker that *does* notice cannot say so, because /api/push/subscribe
 * authenticates on a bearer token and a service worker has no session. So the
 * page has to compare and re-post, which is `syncPush` in lib/push-client.ts,
 * and the only question is where that call lives.
 *
 * It lived in `PushAsk`, the panel that asks for permission. That panel draws
 * on a session summary and nowhere else, and it draws *nothing at all* once
 * permission is granted — its whole design is to ask once. Which makes the
 * browser it had to reach the exact browser that never ran it: a student who
 * granted months ago, opens the app to their dashboard, and hasn't finished a
 * review since the endpoint rotated. Their reminders stopped, silently, and
 * the comment in public/sw.js said this couldn't happen.
 *
 * So the call moved to the root client wrapper, which every screen mounts. Two
 * things have to stay true about the move, and neither is visible in a type
 * check:
 *
 *  - the wrapper does not *statically* import lib/push-client. That module
 *    pulls the Supabase client in, and the root layout wraps the marketing
 *    pages too — a static edge would put it in front of first paint for
 *    visitors who by definition have no subscription to sync;
 *  - `PushAsk` does not keep a copy. Two mounted listeners is two POSTs to
 *    /api/push/subscribe on the same summary.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));
const ASK = withoutComments(src("components/PushAsk.tsx"));
const SW = src("public/sw.js");

test("the root wrapper is what the root layout renders", () => {
  const layout = withoutComments(src("app/layout.tsx"));
  assert.match(layout, /import LoadingWrapper from "\.\/loading-wrapper"/);
  assert.match(layout, /<LoadingWrapper>/);
  assert.match(WRAPPER, /export default function LoadingWrapper\(/);
});

test("syncPush runs from the wrapper every screen mounts", () => {
  const then = WRAPPER.indexOf('import("@/lib/push-client")');
  assert.ok(then > 0, "the dynamic import moved");
  // Sliced above the listener on purpose. There are two calls here and only
  // one of them is this rule: the other answers a `pushsubscriptionchange`
  // that already happened while a tab was open, which is the rare case. The
  // open itself is the common one, and the one that was missing.
  const onOpen = WRAPPER.slice(then, WRAPPER.indexOf("const onMessage", then));
  assert.match(onOpen, /void syncPush\(userId\);/, "an app open no longer re-posts a rotated endpoint");
  assert.equal((WRAPPER.match(/syncPush\(userId\)/g) ?? []).length, 2);
  assert.ok(
    !/from "@\/lib\/push-client"/.test(WRAPPER),
    "a static push-client import puts the Supabase client in front of first paint",
  );
});

test("nobody is asked to load the push module who could not use it", () => {
  // The three gates sit above the import, not inside `syncPush` — which does
  // check permission itself, but only after the chunk has been fetched.
  const effect = WRAPPER.slice(
    WRAPPER.lastIndexOf("useEffect(() => {", WRAPPER.indexOf('import("@/lib/push-client")')),
    WRAPPER.indexOf('import("@/lib/push-client")'),
  );
  assert.match(effect, /if \(!userId\) return;/, "signed-out visitors fetch the push module");
  assert.match(effect, /"serviceWorker" in navigator/);
  assert.match(effect, /Notification\.permission !== "granted"/, "a browser that never granted fetches it anyway");
});

test("the in-flight import cannot leak a listener past unmount", () => {
  const start = WRAPPER.lastIndexOf("useEffect(() => {", WRAPPER.indexOf('import("@/lib/push-client")'));
  const effect = WRAPPER.slice(start, closeParen(WRAPPER, WRAPPER.indexOf("(", start)));
  assert.match(effect, /if \(gone\) return;/, "the resolved import adds a listener nothing removes");
  assert.match(effect, /gone = true;/);
  assert.match(effect, /removeEventListener\("message", onMessage\)/);
});

test("PushAsk keeps no copy of the sync", () => {
  assert.ok(!/syncPush/.test(ASK), "two mounted syncs double-POST /api/push/subscribe");
  assert.ok(!/PUSH_RESUBSCRIBE_MESSAGE/.test(ASK), "two ears for one worker message");
  // Asking is still its job, and still only its job.
  assert.match(ASK, /enablePush\(userId\)/);
  assert.equal((WRAPPER.match(/enablePush/g) ?? []).length, 0);
});

test("the worker's message and the page's ear are the same string", () => {
  // The contract public/sw.js leans on: it re-subscribes, posts, and trusts a
  // page to finish the job. A renamed constant would leave both halves
  // compiling and the sync silent.
  assert.match(SW, /postMessage\(\{ type: "stydra-push-resubscribe" \}\)/);
  assert.match(src("lib/push-client.ts"), /PUSH_RESUBSCRIBE_MESSAGE = "stydra-push-resubscribe"/);
  assert.match(WRAPPER, /\?\.type === PUSH_RESUBSCRIBE_MESSAGE\) void syncPush\(userId\)/);
  // And the promise in that comment now names the file that keeps it.
  assert.match(SW, /app\/loading-wrapper\.tsx/);
});
