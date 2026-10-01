/**
 * An invite link arrives as the invitation, not as a spinner.
 *
 * `/invite/[token]` was a client component from its first line. The document a
 * classmate's phone received held no pack title and no cards: both waited on
 * the framework, the auth SDK and a request back to `/api/invite/…`, which on
 * Slow 4G at 390 px measured 9.5–9.8 s to the title. The page is split now the
 * way `/share/[share_id]` is — a server component that reads the invitation and
 * a client view that takes over — and three things follow that nothing in a
 * type check holds:
 *
 *  1. the server reads and renders the invitation, and hands the view no more
 *     than an anonymous link holder is already told;
 *  2. the auth SDK is out of the scripts a signed-out reader downloads;
 *  3. the join a reader asked for before they had an account is finished on
 *     their return — once per tab, and only when the route has said who they
 *     are and that they are not already in.
 *
 * The rules are pure functions in app/invite/[token]/{first-paint,join-intent}.ts
 * and lib/invite-read.ts, so what runs here is what the screen runs. The
 * source-level checks hold the wiring those functions cannot see.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";
import { loadFailure, loadFailureView } from "../lib/invite-join";
import { inviteReadFrom, previewFrom } from "../lib/invite-read";
import { keepsInvitation, needsOwnRead, startFrom, type InviteInitial } from "../app/invite/[token]/first-paint";
import {
  JOIN_INTENT_PARAM,
  claimAutoJoin,
  hasJoinIntent,
  wantsAutoJoin,
  withJoinIntent,
  withoutJoinIntent,
} from "../app/invite/[token]/join-intent";

const ROOT = join(import.meta.dirname, "..");
const raw = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const PAGE = withoutComments(raw("app/invite/[token]/page.tsx"));
const VIEW = withoutComments(raw("app/invite/[token]/InviteView.tsx"));
const READ = withoutComments(raw("lib/invite-read.ts"));

const CARDS = [1, 2, 3, 4, 5].map((n) => ({ question: `Q${n}`, answer: `A${n}` }));
const LIVE: InviteInitial = { status: "ok", title: "Cell biology", cardCount: 12, previewCards: CARDS.slice(0, 3) };

/* ── 1. the server renders the invitation ─────────────────────────────── */

test("the invite page is a server component that reads the invitation before it is sent", () => {
  // A client directive here is the whole defect: everything below it renders
  // in the browser, after the scripts, and the HTML is a spinner again.
  assert.doesNotMatch(PAGE, /["']use client["']/, "the invite page is a client component again");
  assert.match(PAGE, /export default async function InvitePage\(/, "the page no longer awaits anything on the server");
  assert.match(PAGE, /import \{ readInvite \} from "@\/lib\/invite-read";/);
  assert.match(PAGE, /const read = await readInvite\(token\);/, "the page renders without reading the invite");
  // And it hands the answer to the view, keyed on the token.
  assert.match(PAGE, /<InviteView key=\{token\} token=\{token\} initial=\{initial\} \/>/);
  // No hooks: nothing here can defer the read to the browser.
  assert.doesNotMatch(PAGE, /\buse(State|Effect|Ref)\b|\buse\(params\)/);
});

test("an answer about a token is never kept from one request to the next", () => {
  // A cached "live" shows a stranger the cards after the owner pulled the
  // link; a cached "expired" turns away a classmate holding a good one.
  assert.match(PAGE, /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(PAGE, /revalidate|generateStaticParams|use cache/);
});

test("the view starts from the server's answer instead of from nothing", () => {
  // Seeded in the initializer, so the first render — which is the HTML — is
  // already the invitation. An effect that sets it is the spinner again.
  assert.match(VIEW, /useState<InviteInfo \| null>\(\(\) => startFrom\(initial\)\.invite\)/);
  assert.match(VIEW, /useState<string \| null>\(\(\) => startFrom\(initial\)\.errorKey\)/);
  // The spinner is "nothing to draw", not a flag that starts raised.
  assert.match(VIEW, /const loading = !invite && !errorKey;/);
  assert.doesNotMatch(VIEW, /useState\(true\)/, "something on the invite starts out as loading");
  // The title and the cards are drawn from that state by the same JSX the
  // browser uses — there is no second, server-only copy to drift.
  assert.match(VIEW, /packName\(invite\.title, t\("upload\.untitledPack"\)\)/);
  assert.match(VIEW, /preview\.map\(\(card, index\) =>/);
});

test("a live link starts as the invitation, a refused one as its verdict, and an outage as neither", () => {
  assert.deepEqual(startFrom(LIVE), {
    invite: { title: "Cell biology", cardCount: 12, previewCards: CARDS.slice(0, 3) },
    errorKey: null,
  });
  for (const httpStatus of [404, 410] as const) {
    const start = startFrom({ status: "refused", httpStatus });
    assert.equal(start.invite, null);
    // The same sentence the browser's own read would have chosen.
    assert.equal(start.errorKey, loadFailure(httpStatus));
    assert.equal(loadFailureView(start.errorKey!).retryable, false, `${httpStatus} offered a retry`);
  }
  assert.notEqual(startFrom({ status: "refused", httpStatus: 404 }).errorKey, startFrom({ status: "refused", httpStatus: 410 }).errorKey,
    "an expired link and an unknown one read the same");
  // "We could not find out" is never drawn as a dead link.
  assert.deepEqual(startFrom({ status: "unavailable" }), { invite: null, errorKey: null });
});

test("the server passes on a title, a count and at most three cards — nothing else the route said", () => {
  const body = {
    packId: 4242,
    standing: "owner",
    ownerId: "user-1",
    title: "Cell biology",
    cardCount: 12,
    previewCards: [...CARDS, { question: 7, answer: "x" }, null],
  };
  const preview = previewFrom(body);
  assert.deepEqual(preview, { title: "Cell biology", cardCount: 12, previewCards: CARDS.slice(0, 3) });
  assert.deepEqual(Object.keys(preview!).sort(), ["cardCount", "previewCards", "title"]);
  for (const card of preview!.previewCards) assert.deepEqual(Object.keys(card).sort(), ["answer", "question"]);
  // A card that is not a card costs a card, not the page.
  assert.deepEqual(previewFrom({ cardCount: 2, previewCards: [null, { question: "Q", answer: 1 }, CARDS[0]] })!.previewCards, [CARDS[0]]);
  // Not an invitation at all: ours to have got wrong, never an empty pack.
  for (const junk of [null, undefined, "x", 3, {}, { title: "t" }, { cardCount: "12" }]) assert.equal(previewFrom(junk), null);
  // Field by field in the source too — a spread is how a new route field
  // reaches a stranger's HTML by existing.
  assert.doesNotMatch(READ, /\.\.\.(body|b)\b/);
  assert.doesNotMatch(READ, /packId|standing/, "the server read passes on who the reader is or which pack this is");
  assert.doesNotMatch(PAGE, /packId|standing/);
});

test("a refusal is the route's verdict; everything else that is not an invitation is ours", async () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  assert.deepEqual(await inviteReadFrom(json(404, { error: "x", code: "not_found" })), { status: "refused", httpStatus: 404 });
  assert.deepEqual(await inviteReadFrom(json(410, { error: "x", code: "expired" })), { status: "refused", httpStatus: 410 });
  for (const status of [400, 401, 429, 500, 502, 503]) {
    assert.deepEqual(await inviteReadFrom(json(status, { error: "x" })), { status: "unavailable" }, `${status} was drawn as a dead link`);
  }
  assert.deepEqual(await inviteReadFrom(new Response("<html>", { status: 200 })), { status: "unavailable" });
  assert.deepEqual(await inviteReadFrom(json(200, { title: "t" })), { status: "unavailable" });
  assert.deepEqual(
    await inviteReadFrom(json(200, { packId: 9, standing: "outsider", title: "t", cardCount: 1, previewCards: [CARDS[0]] })),
    { status: "ok", title: "t", cardCount: 1, previewCards: [CARDS[0]] },
  );
});

test("the server read is the anonymous one, and the token is not written anywhere", () => {
  assert.match(READ, /import \{ GET as readInviteRoute \} from "@\/app\/api\/invite\/\[token\]\/route";/);
  assert.match(READ, /readInviteRoute\(new Request\("https:\/\/stydra\.invalid\/api\/invite"\), \{/);
  assert.doesNotMatch(READ, /authorization|Bearer|headers:/i, "the server read sends a session");
  // One read per request between the head and the page.
  assert.match(READ, /export const readInvite = cache\(async \(token: string\)/);
  // The token is the credential: not in a log, not in an event, not in a tag,
  // not in storage.
  for (const [name, source] of [["lib/invite-read.ts", READ], ["page.tsx", PAGE], ["InviteView.tsx", VIEW]] as const) {
    for (const call of source.matchAll(/console\.\w+\(([^;]*)\);/g)) {
      assert.doesNotMatch(call[1], /\btoken\b/, `${name} logs the token`);
    }
  }
  const funnel = /useFunnelOnce\(([^;]*)\);/.exec(VIEW);
  assert.ok(funnel);
  assert.doesNotMatch(funnel[1], /\btoken\b/, "the arrival event carries the token");
  assert.match(VIEW, /const INVITE_SIGNUP_TAG = "utm_source=share&utm_medium=invite_signup";/);
  assert.match(VIEW, /claimAutoJoin\(\(\) => window\.sessionStorage, packId\)/, "the join latch is keyed on something other than the pack id");
});

/* ── 2. the auth SDK leaves the first scripts ─────────────────────────── */

test("the invite view has no static import of the Supabase client", () => {
  assert.match(VIEW, /^\s*["']use client["'];/, "the view is the client half");
  const statics = [...VIEW.matchAll(/^import\s[^;]*?from\s+"([^"]+)";/gm)].map((m) => m[1]);
  assert.ok(statics.length > 10, "the scan stopped finding this file's imports");
  for (const from of statics) {
    assert.doesNotMatch(from, /supabase/i, `static import of ${from} puts the auth SDK in every invite visitor's scripts`);
    // And the server read holds the service-role client: never in a browser.
    assert.doesNotMatch(from, /invite-read|api\/invite/, `the client view imports ${from}`);
  }
  assert.match(VIEW, /const loadSupabase = \(\) => import\("@\/lib\/supabase"\);/);
  // Every use of the session read goes through the lazy loader.
  const uses = [...VIEW.matchAll(/getAuthHeaders/g)].length;
  assert.equal(uses, 2, "getAuthHeaders is reached some other way than the one lazy load");
  assert.match(VIEW, /const \{ getAuthHeaders \} = await loadSupabase\(\);\s*const headers = await getAuthHeaders\(\);/);
});

test("a signed-out reader holding a good link makes no request and loads no SDK", () => {
  // The reader this page is for.
  assert.equal(needsOwnRead({ reader: false, initial: "ok", attempt: 0 }), false);
  // Nobody has asked yet — the server render and the hydration matching it.
  for (const initial of ["ok", "refused", "unavailable"] as const) {
    for (const attempt of [0, 1]) assert.equal(needsOwnRead({ reader: null, initial, attempt }), false);
  }
  // Standing is an answer the route gives to a session.
  assert.equal(needsOwnRead({ reader: true, initial: "ok", attempt: 0 }), true);
  // The server had nothing to show: ask, whoever is reading.
  assert.equal(needsOwnRead({ reader: false, initial: "unavailable", attempt: 0 }), true);
  assert.equal(needsOwnRead({ reader: true, initial: "unavailable", attempt: 0 }), true);
  // 404 and 410 are decided before the route looks at who is asking.
  assert.equal(needsOwnRead({ reader: true, initial: "refused", attempt: 0 }), false);
  assert.equal(needsOwnRead({ reader: false, initial: "refused", attempt: 0 }), false);
  // "Try again" always asks.
  for (const initial of ["ok", "refused", "unavailable"] as const) {
    for (const reader of [true, false]) assert.equal(needsOwnRead({ reader, initial, attempt: 1 }), true);
  }
  // Wired: the effect leaves before anything is fetched, and the SDK is only
  // loaded for a reader with a token to send.
  assert.match(VIEW, /const ownRead = needsOwnRead\(\{ reader: hinted, initial: initial\.status, attempt \}\);/);
  assert.match(VIEW, /useEffect\(\(\) => \{\s*if \(!ownRead\) return;/);
  assert.match(VIEW, /const headers: Record<string, string> = hinted \? await authHeaders\(\) : \{\};/);
});

test("a stalled second read does not take back an invitation that is on screen", () => {
  const ours = ["common.timedOut", "common.error", loadFailure(503), loadFailure(500)];
  for (const key of ours) {
    if (!loadFailureView(key).retryable) continue;
    assert.equal(keepsInvitation(true, key), true, key);
    // With nothing on screen there is nothing to keep.
    assert.equal(keepsInvitation(false, key), false, key);
  }
  assert.ok(ours.some((key) => loadFailureView(key).retryable), "the corpus has no failure of ours in it");
  // The link ending between the HTML and the re-read ends the screen.
  for (const status of [404, 410]) {
    assert.equal(loadFailureView(loadFailure(status)).retryable, false);
    assert.equal(keepsInvitation(true, loadFailure(status)), false, `${status} left a dead invitation on screen`);
  }
});

/* ── 3. the join the reader asked for, finished once ──────────────────── */

test("the two doors under the invitation carry the join intent, and the nav's does not", () => {
  const INVITE = "`/invite/${encodeURIComponent(token)}`";
  assert.ok(
    VIEW.includes("href={`${signupPath(withJoinIntent(" + INVITE + "))}&${INVITE_SIGNUP_TAG}`}"),
    "the signup door lost its join intent or its attribution tag",
  );
  assert.ok(VIEW.includes("href={signInHref(withJoinIntent(" + INVITE + "))}"), "the 'I have an account' door lost its join intent");
  // A press on the nav's "Sign in" did not say "join", so it is the one bare
  // way to /auth. A join the server refused for want of a session was asked
  // for, and carries the intent back: tests/invite-locale-join.test.ts.
  assert.equal(VIEW.split("signInHref(" + INVITE + ")").length - 1, 1, "a way to /auth that nobody pressed Join on now joins");
  assert.equal(VIEW.split("withJoinIntent(").length - 1, 3);
});

test("the intent survives the trip through /auth and is taken off the address it lands on", () => {
  assert.equal(JOIN_INTENT_PARAM, "join");
  assert.equal(withJoinIntent("/invite/abc"), "/invite/abc?join=1");
  assert.equal(withJoinIntent("/invite/abc?x=1"), "/invite/abc?x=1&join=1");
  // Through the encoding a redirect parameter gets, and back.
  const through = decodeURIComponent(encodeURIComponent(withJoinIntent("/invite/a%23b")));
  assert.equal(through, "/invite/a%23b?join=1");
  assert.equal(hasJoinIntent(new URL(through, "https://x.test").search), true);

  assert.equal(hasJoinIntent("?join=1"), true);
  assert.equal(hasJoinIntent("?utm_source=share&join=1"), true);
  for (const not of ["", "?", "?join=0", "?join=", "?join", "?joined=1", "?rejoin=1", "?JOIN=1"]) {
    assert.equal(hasJoinIntent(not), false, not);
  }
  // Stripped at once: a link copied out of the address bar must not join the
  // next signed-in classmate who only opened it to look.
  assert.equal(withoutJoinIntent("?join=1"), "");
  assert.equal(withoutJoinIntent("?utm_source=share&join=1&x=2"), "?utm_source=share&x=2");
  assert.equal(withoutJoinIntent("?x=2"), "?x=2");
  assert.equal(withoutJoinIntent(""), "");
  assert.equal(hasJoinIntent(withoutJoinIntent("?join=1&join=1")), false);
  assert.match(
    VIEW,
    /joinIntent\.current = hasJoinIntent\(search\);\s*if \(joinIntent\.current\) window\.history\.replaceState\(null, "", `\$\{pathname\}\$\{withoutJoinIntent\(search\)\}\$\{hash\}`\);/,
    "the intent stays in the address bar",
  );
});

test("the page joins by itself only for a verified reader the route says is not in the pack", () => {
  const yes = { intent: true, answered: true, signedIn: true as boolean | null, standing: "outsider" as const, ran: false };
  assert.equal(wantsAutoJoin(yes), true);
  // Each condition alone is enough to say no.
  assert.equal(wantsAutoJoin({ ...yes, intent: false }), false, "joined a reader who only opened the link");
  assert.equal(wantsAutoJoin({ ...yes, answered: false }), false, "joined on a stored token nobody verified");
  assert.equal(wantsAutoJoin({ ...yes, signedIn: false }), false, "joined a signed-out reader");
  assert.equal(wantsAutoJoin({ ...yes, signedIn: null }), false, "joined a reader nobody has identified");
  assert.equal(wantsAutoJoin({ ...yes, ran: true }), false, "joined twice in one mount");
  for (const standing of ["owner", "member", "unknown", null] as const) {
    assert.equal(wantsAutoJoin({ ...yes, standing }), false, `joined for standing ${standing}`);
  }
  // Wired to the route's answer, not to the guess from storage.
  assert.match(
    VIEW,
    /if \(!wantsAutoJoin\(\{ intent: joinIntent\.current === true, answered, signedIn: reader, standing, ran: autoJoinRan\.current \}\)\) return;/,
  );
  assert.match(VIEW, /setInvite\(result\.data\);\s*setAnswered\(true\);/, "`answered` is set by something other than the reader's own read");
  assert.equal(VIEW.split("setAnswered(true)").length - 1, 1);
  // Through the same join a press runs, so a failure lands under the button.
  assert.match(VIEW, /const autoJoin = useSingleFlight\(joinPack\);/);
});

function fakeStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const writes: [string, string][] = [];
  return {
    data,
    writes,
    store: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        writes.push([k, v]);
        data.set(k, v);
      },
    },
  };
}

test("one automatic join per pack per tab, however many times Back replays the intent", () => {
  const tab = fakeStorage();
  assert.equal(claimAutoJoin(() => tab.store, 4242), true, "the first arrival was refused");
  // Back to /auth, forwarded to the redirect again: same tab, same intent.
  assert.equal(claimAutoJoin(() => tab.store, 4242), false, "Back joined the pack a second time");
  assert.equal(claimAutoJoin(() => tab.store, 4242), false);
  // Another pack's invitation is another yes.
  assert.equal(claimAutoJoin(() => tab.store, 4243), true);
  // A new tab is a new history.
  assert.equal(claimAutoJoin(() => fakeStorage().store, 4242), true);
  // Written once, under the pack — never under anything else.
  assert.deepEqual(tab.writes, [["stydra:invite-autojoin:4242", "1"], ["stydra:invite-autojoin:4243", "1"]]);
});

test("a browser that cannot remember it joined is not joined automatically", () => {
  // Storage refused outright (Safari private mode, a blocked site-data setting).
  assert.equal(claimAutoJoin(() => { throw new Error("SecurityError"); }, 1), false);
  assert.equal(claimAutoJoin(() => ({ getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } }), 1), false);
  assert.equal(claimAutoJoin(() => ({ getItem: () => { throw new Error("x"); }, setItem: () => {} }), 1), false);
  // A write that does not read back is a latch that will not hold.
  assert.equal(claimAutoJoin(() => ({ getItem: () => null, setItem: () => {} }), 1), false);
});

test("the claim is made last, by a visit that passed every other condition", () => {
  // Arriving signed out, or as a member, must not spend the tab's one claim.
  const effect = /useEffect\(\(\) => \{\s*if \(!wantsAutoJoin\([\s\S]*?\}, \[answered, reader, standing, packId, autoJoin\]\);/.exec(VIEW);
  assert.ok(effect, "the auto-join effect is no longer where this test reads it");
  const body = effect[0];
  const order = ["wantsAutoJoin(", "autoJoinRan.current = true", "claimAutoJoin(", "void autoJoin()"].map((s) => body.indexOf(s));
  assert.ok(order.every((at) => at >= 0), "a step of the auto-join is missing");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "the auto-join's steps run in another order");
  assert.match(body, /if \(!claimAutoJoin\(\(\) => window\.sessionStorage, packId\)\) return;\s*void autoJoin\(\);/);
});

/* ── the signed-out doors are in the HTML ─────────────────────────────── */

test("the signed-out doors are drawn before anybody knows who is reading, and hidden only on a guess of signed in", () => {
  // `reader === true` is the only thing that removes them, so the server
  // render — where the reader is null — draws real links a slow phone can
  // press before any script has run.
  assert.match(VIEW, /const signedIn = reader === true;/);
  assert.match(VIEW, /const hinted = useSyncExternalStore\(subscribeAuthHint, readerHere, readerBeforeAsking\);/);
  // Hidden in place (visibility, not display) so nothing moves when the
  // answer lands, and by the mark the pre-hydration script writes.
  assert.match(
    VIEW,
    /const doorsGuess = hinted === null \? "\[html\[data-auth=in\]_&\]:invisible" : reader === null \? "invisible" : "";/,
  );
  // The arrival is not counted until the reader is known not to own the pack.
  assert.match(VIEW, /const settling = hinted === null \|\| \(ownRead && !readDone\);/);
});
