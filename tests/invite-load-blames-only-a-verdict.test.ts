/**
 * A load may call the reader's link invalid only where something said so.
 *
 * `/invite/[token]` is the one screen in this app whose reader has no account
 * and no other way in. When its load fails, `loadFailure` picks the sentence,
 * and `loadFailureView` reads the heading *and whether there is anything left
 * to press* off that sentence. So the sentence is the whole verdict: pick
 * "invite.invalidLink" and the classmate gets **Invalid invite**, "This invite
 * link is invalid or has expired", and one link home. They go back to whoever
 * sent it to argue about a link that is fine.
 *
 * `loadFailureView` was fixed to be an allow-list — naming a sentence is what
 * earns a heading that blames the link, and anything unlisted is blameless and
 * retryable. `loadFailure`, one function earlier, was still the other way up:
 * it named 410 and the 5xx band and let everything else fall through to the
 * blaming sentence. Every status that had never been thought about arrived at
 * "your link is invalid, and there is nothing to press".
 *
 * That set is not empty and it is not exotic. `readApi` reports a success it
 * could not parse as a failure carrying the status it came in on, so the page
 * is handed a **200** when a captive portal serves its sign-in page, and a 407,
 * 408, 429 or 451 when an edge answers instead of the route. None of those is
 * the route's voice; all of them used to be read as a verdict on the link.
 *
 * The rule, in three parts, none of them a list of examples:
 *
 *  1. **One link, one story.** The load blames the link at exactly the statuses
 *     the press treats as the end of the invitation. `joinFailure` is that
 *     table, it is already exhaustive over the whole status range, and it is
 *     pinned by two other files — so the load is checked against it rather than
 *     against a restatement of it.
 *  2. **A retry exists wherever the link is not what is wrong.** The two claims
 *     the screen makes about a failed load are its heading and its button, and
 *     they have to agree.
 *  3. **The two blaming statuses are the route's own verdicts about the link.**
 *     Parsed out of app/api/invite/[token]/route.ts, so renumbering an answer
 *     there fails here instead of quietly splitting the two.
 *
 * The corpus is seeded, carries the statuses measured out of the real `readApi`
 * rather than imagined, and asserts its own discrimination: unless it holds
 * both statuses that do blame the link and a good crowd of statuses that must
 * not, none of the properties above is being exercised.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { joinFailure, loadFailure, loadFailureView } from "../lib/invite-join";
import { readApi } from "../lib/api-response";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE_PATH = "app/api/invite/[token]/route.ts";
const PAGE_PATH = "app/invite/[token]/InviteView.tsx";

/** Comments stripped: a rule about what the code answers must not be met by
 *  a comment saying it does. */
const ROUTE = withoutComments(src(ROUTE_PATH));
const PAGE = withoutComments(src(PAGE_PATH));

// ── What the route can answer, read out of the route ───────────────────────

/**
 * Every `{ error: "<code>" }, { status: N }` this route hands back, by code.
 *
 * Read rather than listed, because the point of part 3 below is that the two
 * statuses allowed to blame the link are the two the route uses to say
 * something about the link. A restated list would still agree with itself the
 * day somebody changes `expired()` to answer 409.
 */
function routeAnswers(): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of ROUTE.matchAll(/error:\s*"([a-z_]+)"\s*\}\s*,\s*\{\s*status:\s*(\d{3})/g)) {
    out.set(m[1], Number(m[2]));
  }
  return out;
}

/**
 * The two codes that are a statement about the link itself: there is no such
 * invite, and this invite has run out. Every other code this route sends is
 * about us — no service key, a database that didn't answer, a session.
 */
const LINK_CODES = ["not_found", "expired"] as const;

// ── What actually reaches the page, measured through the real readApi ───────

/**
 * The shapes something between the browser and the route puts in front of this
 * page. Run through `readApi` itself rather than described, because the claim
 * that a **200** can reach `loadFailure` is a claim about that function, and
 * hand-built failure objects would only test my belief about it.
 */
const INTERCEPTIONS: [string, () => Response][] = [
  ["a captive portal's own sign-in page, served 200", () =>
    new Response("<!doctype html><title>Guest Wi-Fi</title>", {
      status: 200, headers: { "content-type": "text/html" },
    })],
  ["a 200 with no body at all", () => new Response("", { status: 200 })],
  ["a 200 whose JSON is not an object", () =>
    new Response('"ok"', { status: 200, headers: { "content-type": "application/json" } })],
  ["a CDN error page", () =>
    new Response("<html><body>502 Bad Gateway</body></html>", {
      status: 502, headers: { "content-type": "text/html" },
    })],
  ["an edge that ran the request out of clock", () => new Response("", { status: 408 })],
  ["a proxy asking for its own credentials", () => new Response("", { status: 407 })],
  ["an edge rate limit that is not ours", () =>
    new Response(JSON.stringify({ message: "slow down" }), {
      status: 429, headers: { "content-type": "application/json" } })],
  ["a legal block put in the way of the link", () => new Response("", { status: 451 })],
];

type Measured = { label: string; status: number };

/**
 * `tsx --test` compiles to CJS, so a top-level await never transforms. The
 * measurement is a memoised promise awaited inside each test instead.
 */
let pending: Promise<Measured[]> | null = null;
function measured(): Promise<Measured[]> {
  pending ??= (async () => {
    const out: Measured[] = [];
    for (const [label, make] of INTERCEPTIONS) {
      const answer = await readApi<unknown>(make());
      assert.equal(answer.ok, false, `${label} was read as a load that worked`);
      if (!answer.ok) out.push({ label, status: answer.status });
    }
    return out;
  })();
  return pending;
}

// ── The corpus ─────────────────────────────────────────────────────────────

/** mulberry32: the same statuses every run, so a failure here is reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Statuses this screen can be handed: everything the route itself answers,
 * everything the measurement above found, a seeded spread across the whole
 * range, and the tail of things a `Response.status` can be when it isn't a
 * status at all — nothing between the network and `loadFailure` promises which.
 */
function corpus(found: Measured[]): number[] {
  const out = new Set<number>();
  for (const status of routeAnswers().values()) out.add(status);
  for (const m of found) out.add(m.status);
  const r = rng(20260819);
  while (out.size < 90) out.add(100 + Math.floor(r() * 500));
  for (const odd of [0, -1, 0.5, 404.5, 1e9, NaN, Infinity, -Infinity]) out.add(odd);
  return [...out];
}

/**
 * The headings that name the link, derived from the two sentences that are
 * about it rather than spelled. A heading is what the reader is actually
 * blamed by; the sentence is only how the screen gets there.
 */
const BLAMING_TITLES = new Set([
  loadFailureView("invite.invalidLink").title,
  loadFailureView("invite.expiredLink").title,
]);

/** Does a failed load at this status tell the reader their link is the problem? */
const blamesTheLink = (status: number) =>
  BLAMING_TITLES.has(loadFailureView(loadFailure(status)).title);

// ── The corpus is worth running the rules over ─────────────────────────────

test("the corpus holds both answers, and mostly the one that used to be wrong", async () => {
  const found = await measured();
  const all = corpus(found);
  assert.ok(all.length >= 80, `only ${all.length} statuses`);

  const blaming = all.filter(blamesTheLink);
  const ours = all.filter((s) => !blamesTheLink(s));
  // Both directions have to be present or half of every rule below is vacuous:
  // "nothing ever blames the link" and "everything does" would each satisfy a
  // one-sided corpus.
  assert.deepEqual(blaming.sort((a, b) => a - b), [404, 410]);
  assert.ok(ours.length >= 60, `only ${ours.length} statuses are ours`);

  // And the function is not a constant dressed up as a table.
  const sentences = new Set(all.map(loadFailure));
  assert.ok(sentences.size >= 3, `loadFailure only ever says ${[...sentences].join(", ")}`);
});

test("the corpus contains statuses this route cannot send, including one under 400", async () => {
  const found = await measured();
  const sent = new Set(routeAnswers().values());
  const all = corpus(found);

  const foreign = all.filter((s) => Number.isInteger(s) && s >= 100 && s < 600 && !sent.has(s));
  assert.ok(foreign.length >= 40, `only ${foreign.length} statuses the route never sends`);

  // The old table's cliff was at 500 and its floor was 400, so the statuses
  // that prove the point are the ones nobody swept: a success `readApi` could
  // not parse, and the 4xx band below the route's own answers.
  const measuredStatuses = found.map((m) => m.status);
  assert.ok(measuredStatuses.includes(200), "no measured interception arrived as a 200");
  assert.ok(
    measuredStatuses.some((s) => s >= 400 && s < 500 && !sent.has(s)),
    "no measured interception arrived as a 4xx the route cannot send",
  );
  // None of them is a verdict about the link — that is what makes them the
  // interesting cases rather than merely extra ones.
  for (const { label, status } of found) {
    assert.ok(status !== 404 && status !== 410, `${label} arrived as a link verdict (${status})`);
  }
});

test("the two headings the screen can blame a link with are actually different", () => {
  // `blamesTheLink` is a set membership test, and the way one fails is by the
  // set having collapsed onto the blameless heading and matching everything.
  assert.equal(BLAMING_TITLES.size, 2, "the two blaming headings are one heading");
  const blameless = loadFailureView("common.error").title;
  assert.ok(!BLAMING_TITLES.has(blameless), `${blameless} counts as blaming the link`);
});

// ── 1. One link, one story ─────────────────────────────────────────────────

test("the load blames the link exactly where the press says the invitation is over", async () => {
  // The rule the module states for 410 — "someone who was reading an
  // invitation a second ago must not be told two different stories about one
  // link depending on which request noticed" — held at that one status and
  // nowhere else. `joinFailure` is the correct table: it names its two answers
  // and defaults to the survivable one, and other files check it across the
  // whole range. So the load is measured against it.
  const all = corpus(await measured());
  for (const status of all) {
    assert.equal(
      blamesTheLink(status), joinFailure(status).fatal,
      blamesTheLink(status)
        ? `a load at ${status} calls the link invalid while a press at ${status} keeps the invitation`
        : `a press at ${status} ends the invitation while a load at ${status} blames nobody`,
    );
  }
});

// ── 2. A retry wherever the link is not what is wrong ──────────────────────

test("a failed load offers a way forward unless the link itself is the failure", async () => {
  const all = corpus(await measured());
  for (const status of all) {
    const view = loadFailureView(loadFailure(status));
    assert.equal(
      view.retryable, !blamesTheLink(status),
      blamesTheLink(status)
        ? `${status} draws a retry under a heading saying the link cannot work`
        : `${status} is a second request away from working and leaves nothing to press`,
    );
  }
});

test("every sentence the load can reach says something, and says it in ten languages", async () => {
  const all = corpus(await measured());
  const keys = new Set<string>();
  for (const status of all) {
    const sentence = loadFailure(status);
    keys.add(sentence);
    keys.add(loadFailureView(sentence).title);
  }
  keys.add("common.retry");
  assert.ok(keys.size >= 5, `only ${keys.size} distinct things can be on this screen`);
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of keys) {
      assert.notEqual(translate(locale, key), key, `${locale} has no ${key}`);
    }
  }
});

// ── 3. The blaming statuses are the route's own verdicts about the link ────

test("the route still answers with the statuses this rule is drawn from", () => {
  const answers = routeAnswers();
  // The parse is a regex over source text, and the way one fails is by matching
  // nothing and leaving every assertion below trivially true.
  assert.ok(answers.size >= 5, `only ${answers.size} answers found in ${ROUTE_PATH}`);
  for (const code of LINK_CODES) {
    assert.ok(answers.has(code), `${ROUTE_PATH} no longer answers "${code}"`);
  }
  // And there is a real "everything else" for the next assertion to be about.
  const others = [...answers.keys()].filter((c) => !LINK_CODES.includes(c as typeof LINK_CODES[number]));
  assert.ok(others.length >= 3, `only ${others.length} answers that are not about the link`);
});

test("a load blames the link at the route's two verdicts about it and nowhere else", () => {
  const answers = routeAnswers();
  for (const code of LINK_CODES) {
    const status = answers.get(code)!;
    assert.ok(
      blamesTheLink(status),
      `the route says "${code}" with ${status} and the screen blames nobody for it`,
    );
  }
  for (const [code, status] of answers) {
    if (LINK_CODES.includes(code as typeof LINK_CODES[number])) continue;
    assert.ok(
      !blamesTheLink(status),
      `the route says "${code}" with ${status} — which is about us — and the screen tells the reader their link is invalid`,
    );
  }
});

// ── The screen asks about the status it was actually given ─────────────────

test("the screen hands loadFailure the status the request came back with", () => {
  // A rule about a function only reaches a reader through the call. The load's
  // failure branch is the single call site, and what it passes has to be the
  // answer's own status rather than a constant or a status the page decided.
  //
  // Only the part that IS the rule is named: there is one such call, and what
  // it is handed is the `.status` of a binding. The binding's name belongs to
  // whoever owns that page next.
  const calls = [...PAGE.matchAll(/(?<![\w$.])loadFailure\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.equal(calls.length, 1, `${PAGE_PATH} calls loadFailure ${calls.length} times`);
  assert.match(calls[0], /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*\.status$/);
});
