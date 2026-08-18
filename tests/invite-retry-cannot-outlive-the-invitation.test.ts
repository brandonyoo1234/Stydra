/**
 * A control is a claim, and the retry on this screen claims the invitation can
 * come back.
 *
 * lib/invite-join.ts writes the rule down twice and in two vocabularies. On the
 * press it is `fatal`: "true only for the two answers a second press would get
 * again — the link expired, or the link is no longer there — because a retry
 * button that cannot succeed is worse than no button." On the load it is
 * `retryable`: "a link that is expired or malformed will be expired or
 * malformed on the second load". They are one question. Nothing made them agree.
 *
 * They disagreed at exactly one status. `joinFailure(404)` — the invite was
 * revoked, or the pack behind it was deleted, while the page was open — is
 * fatal, so the screen becomes the message and the invitation is gone. Its key
 * was `common.error`, which is *the 500's sentence*, and `loadFailureView`
 * decides the retry from the sentence: `common.error` falls to `BLAMELESS`,
 * `retryable: true`. So the one terminal answer this page has produced a screen
 * that erased the invitation and then offered the reader a button to try again
 * — the only control on it — pointed at a link that had just stopped existing.
 *
 * The other half is upstream. `loadInvite` read the invite row with
 * `if (error || !data) return notFound()`, and PostgREST reports "there is no
 * such invite" and "the database didn't answer" in the same slot. So a
 * statement timeout on the press came back as 404 — the one status this module
 * treats as the end of the invitation — and a classmate pressing Join during a
 * bad ten seconds was told the link had stopped existing. lib/supabase-errors.ts
 * has had that discrimination, with tests, the whole time.
 *
 * These tests are derived from the contract rather than from the two examples:
 * every status, every key either failure can produce, and the one relation
 * between them.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  joinFailure,
  loadFailure,
  loadFailureView,
  routeJoinFailure,
} from "../lib/invite-join";
import { RequestTimeoutError, thrownMessageKey } from "../lib/fetch-deadline";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { forgetCountColumn } from "../lib/pack-counts";
import {
  GET as inviteGET,
  POST as invitePOST,
} from "../app/api/invite/[token]/route";

// ── the statuses, and the two states a press can be written to ─────────────

/**
 * Every status the press can be handed, and then some.
 *
 * The whole HTTP range rather than the handful this route answers today,
 * because the rule below has to hold for the status it grows next — which is
 * how `common.error` came to be shared by a 500 and a revoked invite in the
 * first place. The tail is what a status looks like when it isn't one: a
 * `Response.status` is a number, and nothing between `readApi` and here
 * promises which.
 */
const STATUSES: number[] = [
  ...Array.from({ length: 600 }, (_, i) => i),
  -1, 0.5, 404.5, 1e9, NaN, Infinity, -Infinity,
];

/** The two pieces of state the screen keeps, as a test can see them. */
function press(status: number): { end?: string; inline?: string } {
  const wrote: { end?: string; inline?: string } = {};
  routeJoinFailure(
    status,
    (key) => {
      wrote.end = key;
    },
    (key) => {
      wrote.inline = key;
    },
  );
  return wrote;
}

/** Every sentence either half of this screen can put in front of a reader. */
function everySentence(): string[] {
  const keys = new Set<string>();
  for (const status of STATUSES) {
    keys.add(loadFailure(status));
    keys.add(joinFailure(status).key);
  }
  keys.add(thrownMessageKey(new RequestTimeoutError()));
  keys.add(thrownMessageKey(new Error("offline")));
  return [...keys];
}

// ── the contract ───────────────────────────────────────────────────────────

test("a press that ends the invitation never offers to try again", () => {
  // The rule, in the module's own words, with the two vocabularies joined:
  // `fatal` is "a second press would get this again", `retryable` is "a second
  // load could get past this", and a screen that has erased the invitation has
  // nothing left but the load.
  let fatal = 0;
  for (const status of STATUSES) {
    const failure = joinFailure(status);
    if (!failure.fatal) continue;
    fatal++;
    assert.equal(
      loadFailureView(failure.key).retryable,
      false,
      `${status} takes the invitation away and then offers a retry that cannot bring it back ` +
      `(key ${JSON.stringify(failure.key)})`,
    );
  }
  assert.ok(fatal >= 2, `only ${fatal} statuses were fatal, so this proves nothing`);
});

test("the screen erases the invitation exactly when it will not try again", () => {
  // Both directions of the one relation, so neither half can be satisfied by
  // making everything fatal or nothing retryable. `end` is the state the render
  // checks before it checks for an invitation; `inline` is the line under a
  // button that is still there.
  let erased = 0;
  let kept = 0;
  for (const status of STATUSES) {
    const wrote = press(status);
    const failure = joinFailure(status);
    const view = loadFailureView(failure.key);

    if (wrote.end !== undefined) {
      erased++;
      assert.equal(wrote.inline, undefined, `${status} wrote both states`);
      assert.equal(view.retryable, false, `${status} erased the invitation and drew a retry`);
    } else {
      kept++;
      assert.equal(wrote.inline, failure.key, `${status} said nothing under the button`);
      assert.equal(
        loadFailureView(wrote.inline).retryable,
        true,
        `${status} keeps the invitation but its sentence would draw no way forward ` +
        `if it ever reached the load's state`,
      );
    }
  }
  assert.ok(erased >= 2 && kept >= 2, `${erased} erased / ${kept} kept — the corpus is one-sided`);
});

test("a sentence that ends the invitation is never a sentence that survives one", () => {
  // The defect restated as a property of the vocabulary. `common.error` was
  // both the 500's sentence and the revoked invite's, and the sentence is the
  // only thing `loadFailureView` gets to look at — so one of the two was always
  // going to be drawn wrong, whichever way that entry went.
  const terminal = new Set<string>();
  const survivable = new Set<string>();
  for (const status of STATUSES) {
    const failure = joinFailure(status);
    (failure.fatal ? terminal : survivable).add(failure.key);
  }
  for (const key of terminal) {
    assert.ok(
      !survivable.has(key),
      `${JSON.stringify(key)} is the sentence for a failure that ends the invitation ` +
      `and for one that doesn't — the retry is decided from the sentence, so it is wrong for one of them`,
    );
  }
  assert.ok(terminal.size >= 2, `only ${terminal.size} terminal sentences`);
  assert.ok(survivable.size >= 1, "no survivable sentence — the corpus is one-sided");
});

test("a revoked invite does not borrow the sentence a 500 uses", () => {
  // Named, because it is the specific collision, and because a rule with no
  // example in it is easy to satisfy by deleting the interesting case.
  assert.equal(joinFailure(404).fatal, true);
  assert.notEqual(joinFailure(404).key, joinFailure(500).key);
  assert.notEqual(joinFailure(404).key, loadFailure(404), "it blames the visitor's link again");
  assert.equal(loadFailureView(joinFailure(404).key).retryable, false);
});

test("the heading over a revoked invite still blames nobody", () => {
  // Dropping the retry must not turn this into "Invalid invite". Nothing about
  // the link was wrong: it resolved a moment ago, and somebody else changed
  // something. `invite.errorTitle` is "Couldn't open this invite".
  assert.equal(loadFailureView(joinFailure(404).key).title, "invite.errorTitle");
  assert.equal(loadFailureView(joinFailure(410).key).title, "invite.expiredTitle");
});

test("a status this module has never seen keeps the invitation", () => {
  // The default is the design: an unlisted status is one we know nothing about,
  // and the answer that assumes least is the one that leaves a button.
  for (const status of [418, 429, 451, 599, 0, NaN, -1]) {
    const failure = joinFailure(status);
    assert.equal(failure.fatal, false, `${status} ended the invitation on no evidence`);
    assert.deepEqual(press(status), { inline: failure.key });
  }
});

test("every sentence either failure can reach exists in all ten locales", async () => {
  const keys = new Set(everySentence());
  for (const key of keys) keys.add(loadFailureView(key).title);
  keys.add("common.retry");
  assert.ok(keys.size >= 5, `only ${keys.size} keys — the derivation collapsed`);
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of keys) {
      const out = translate(locale, key);
      assert.notEqual(out, key, `${locale} has no ${key}`);
      assert.ok(out.trim().length > 0, `${locale}: ${key} is blank`);
    }
  }
});

test("the corpus reaches the shapes this rule is about", () => {
  // Without these the properties above are true of a corpus that never built a
  // fatal failure, or never built one whose sentence is shared.
  const fatal = STATUSES.filter((s) => joinFailure(s).fatal);
  assert.ok(fatal.includes(404) && fatal.includes(410), "the two terminal statuses are missing");
  assert.ok(
    STATUSES.some((s) => !joinFailure(s).fatal && s >= 500),
    "no server failure in the corpus",
  );
  assert.ok(
    STATUSES.some((s) => Number.isNaN(s)) && STATUSES.some((s) => !Number.isInteger(s)),
    "no status that isn't a status",
  );
  // And every distinct sentence a press can produce is actually reached.
  const keys = new Set(STATUSES.map((s) => joinFailure(s).key));
  assert.ok(keys.size >= 3, `only ${keys.size} distinct press sentences`);
});

// ── a read that failed is not an invitation that ended ─────────────────────

type ReadAnswer = "ok" | "noRows" | "broken";

let readAnswer: ReadAnswer = "ok";
let server: Server;

const OWNER = "22222222-2222-4222-8222-222222222222";
const TOKEN = "header.payload.signature";

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (url.startsWith("/auth/v1/user")) {
      return json(200, { id: OWNER, email: "owner@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/pack_invites")) {
      // 57014 is Postgres cancelling a statement that ran too long — the
      // ordinary bad ten seconds, and nothing at all about this invite.
      if (readAnswer === "broken") {
        return json(500, { message: "canceling statement due to statement timeout", code: "57014" });
      }
      // What `.single()` answers when the token really matches no row.
      if (readAnswer === "noRows") {
        return json(406, { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" });
      }
      return json(200, {
        pack_id: 12,
        expires_at: "2099-01-01T00:00:00.000Z",
        created_by: OWNER,
        packs: { title: "Cell biology", card_count: 24, user_id: OWNER },
      });
    }
    if (url.startsWith("/rest/v1/pack_members")) return json(200, []);
    return json(404, {});
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
});

after(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  readAnswer = "ok";
  forgetCountColumn();
});

/** One request to a real handler, with the console captured. */
async function call(verb: "GET" | "POST"): Promise<number> {
  const real = console.error;
  console.error = () => {};
  try {
    const req = new Request("https://stydra.test/api/invite/inv_abcdef", {
      method: verb,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    const params = { params: Promise.resolve({ token: "inv_abcdef" }) };
    const res = verb === "GET" ? await inviteGET(req, params) : await invitePOST(req, params);
    return res.status;
  } finally {
    console.error = real;
  }
}

test("a database that didn't answer is not an invitation that ended", async () => {
  // 404 is the status lib/invite-join.ts reads as terminal, so answering it
  // here for a statement timeout is what erased the invitation, on the press,
  // for a reason that had nothing to do with the link.
  for (const verb of ["GET", "POST"] as const) {
    readAnswer = "broken";
    const status = await call(verb);
    assert.equal(status, 503, `${verb} called a live invite dead because a read failed`);
    assert.equal(joinFailure(status).fatal, false, "and the press treats that answer as the end");
  }
});

test("a token that matches no row is still a dead link", async () => {
  // The other direction: telling the two apart must not make every missing
  // invite look like an outage, which would offer a retry forever on a link
  // that was never real.
  for (const verb of ["GET", "POST"] as const) {
    readAnswer = "noRows";
    assert.equal(await call(verb), 404, `${verb} stopped recognising a dead link`);
  }
  assert.equal(joinFailure(404).fatal, true);
});

test("an invite that is really there is still answered", async () => {
  // The baseline. A guard that answered 503 for everything would satisfy both
  // tests above and break the page.
  assert.equal(await call("GET"), 200);
});

test("the read asks the question lib/supabase-errors.ts already answers", async () => {
  // Not a source scan for its own sake: the discrimination is one `!==` away
  // from being inverted, and inverted it fails silently — every real invite
  // becomes a 503 and every dead link becomes a live one. This pins that the
  // route uses the shared helper rather than a fourth hand-written copy.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { withoutComments } = await import("./strip-comments");
  const source = withoutComments(
    readFileSync(join(import.meta.dirname, "../app/api/invite/[token]/route.ts"), "utf8"),
  );
  assert.match(source, /isReadFailure\(error\)/, "the route decides this by hand again");
  assert.ok(
    !/if \(error \|\| !data\)/.test(source),
    "a failed read is being reported as a missing invite again",
  );
});
