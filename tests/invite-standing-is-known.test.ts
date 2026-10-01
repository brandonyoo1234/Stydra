/**
 * An invite link may not say who has the pack unless it found out.
 *
 * The invite screen draws one of three things under the invitation: "This is
 * your own pack" with a link into it, "You already have access" with the same
 * link, or a **Join pack** button. Every one of those is a claim about whether
 * this reader already has the pack, and /api/invite/[token] raised all three
 * from two reads that are each allowed to fail without saying so.
 *
 *  - `readViewer` answers `{ id: null, outage: true }` when GoTrue was never
 *    reached. That distinction exists on purpose — POST refuses to join anyone
 *    on it, and the docblock beside it says a dropped connection is not a
 *    verdict on the token. GET then compared that null id against the pack's
 *    owner, got false, skipped the membership read on the strength of it, and
 *    sent `isOwner: false, alreadyMember: false`.
 *  - The `pack_members` read destructured `{ data }` and dropped `error`, so a
 *    PostgREST timeout or a statement cancellation arrived as `null`, became
 *    `existing?.length ?? 0`, and read as "not a member".
 *
 * Both collapse "nobody could read it" into "there is nothing". What the owner
 * of a pack got was an invitation to join the pack they wrote, with the link
 * into it gone; what a classmate already in it got was **Join pack** where
 * **Open pack** had been — on the one screen in the app whose entire job is a
 * single press by someone who may not have an account.
 *
 * The rule, as properties rather than examples:
 *
 *  - Whenever a read the answer depends on did not land, the answer is
 *    `unknown` — and `unknown` is a fourth value, never one of the three the
 *    screen makes a claim from.
 *  - Whenever the answer is not `unknown`, it is the truth. Being cautious is
 *    not a licence to be vague: a function that returned `unknown` for
 *    everything would satisfy the line above and tell no one anything.
 *  - A read that is skipped may not change the answer. The route skips the
 *    membership read for an owner and for a signed-out visitor, so for those
 *    the standing must be the same whatever a membership read would have said —
 *    otherwise the skip is a second copy of this decision, in the caller, free
 *    to drift.
 *
 * The corpus is the full grid of (what is true) × (which reads failed), seeded
 * ids and all, and it carries its own discrimination guard: unless every one of
 * the four answers actually comes up, and unless a good number of cases are
 * ones where the truth is that the reader HAS the pack and a read failed — the
 * exact cases the old code answered "no" for — these properties are being
 * proved on inputs that could not have caught the defect.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  inviteStanding,
  needsMembershipRead,
  type MembershipRead,
  type Standing,
  type Viewer,
} from "../lib/invite-standing";
import { GET as inviteGET } from "../app/api/invite/[token]/route";
import { forgetCountColumn } from "../lib/pack-counts";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the space of worlds this decision is made in ───────────────────────────

/** mulberry32: the same ids every run, so a failure here is reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What is actually the case, before anything is read. */
type Truth = "owner" | "member" | "stranger" | "signedOut";
const TRUTHS: Truth[] = ["owner", "member", "stranger", "signedOut"];

/** One world: what is true, and which of the two reads failed to land. */
type World = {
  truth: Truth;
  authFailed: boolean;
  membershipFailed: boolean;
  viewer: Viewer;
  packOwner: unknown;
  membership: MembershipRead;
  /** What the screen is entitled to be told. */
  expected: Standing;
};

/**
 * The owner id, as the row can actually carry it.
 *
 * `user_id` is optional on the embedded pack shape the route reads, so the
 * absent forms are part of the space rather than decoration — a viewer whose id
 * is a real uuid must not come out "owner" because both sides were nothing.
 */
const OWNER_SHAPES: unknown[] = [null, undefined, ""];

function corpus(): World[] {
  const rand = rng(20260818);
  const out: World[] = [];
  let n = 0;

  for (const truth of TRUTHS) {
    for (const authFailed of [false, true]) {
      for (const membershipFailed of [false, true]) {
        // Several ids per cell, so nothing here can be passing on one string.
        for (let rep = 0; rep < 6; rep++) {
          n++;
          const viewerId = `v-${Math.floor(rand() * 1e9).toString(16)}-${n}`;
          const otherId = `o-${Math.floor(rand() * 1e9).toString(16)}-${n}`;
          // Every few cases the pack's owner column is one of the shapes it is
          // genuinely allowed to be, rather than a second uuid.
          const shaped = rand() < 0.2;
          const packOwner =
            truth === "owner"
              ? viewerId
              : shaped
                ? OWNER_SHAPES[Math.floor(rand() * OWNER_SHAPES.length)]
                : otherId;

          const viewer: Viewer = authFailed
            ? { id: null, outage: true }
            : { id: truth === "signedOut" ? null : viewerId, outage: false };

          const membership: MembershipRead = membershipFailed
            ? { ok: false, member: false }
            : { ok: true, member: truth === "member" };

          // What the screen is owed, stated independently of the function:
          // an outage says nothing about anybody; a settled sign-out is an
          // answer; ownership is settled by the row the invite already carried;
          // and only then does a failed membership read become the not-knowing.
          const expected: Standing = authFailed
            ? "unknown"
            : truth === "signedOut"
              ? "outsider"
              : truth === "owner"
                ? "owner"
                : membershipFailed
                  ? "unknown"
                  : truth === "member"
                    ? "member"
                    : "outsider";

          out.push({ truth, authFailed, membershipFailed, viewer, packOwner, membership, expected });
        }
      }
    }
  }
  return out;
}

const WORLDS = corpus();

/** Worlds where the reader HAS the pack and a read the answer needs failed. */
const LIED_TO = WORLDS.filter(
  (w) =>
    (w.truth === "owner" || w.truth === "member") &&
    (w.authFailed || (w.truth === "member" && w.membershipFailed)),
);

function describe(w: World): string {
  return `${w.truth}/auth${w.authFailed ? "✗" : "✓"}/members${w.membershipFailed ? "✗" : "✓"}`;
}

test("the corpus covers every answer and the cases that can see the defect", () => {
  // Every property below is a loop, and the way a loop lies is by never
  // reaching the shapes it was written for.
  assert.ok(WORLDS.length >= 90, `only ${WORLDS.length} worlds`);
  for (const answer of ["owner", "member", "outsider", "unknown"] as Standing[]) {
    const n = WORLDS.filter((w) => w.expected === answer).length;
    assert.ok(n >= 6, `only ${n} worlds where the honest answer is "${answer}"`);
  }
  assert.ok(
    LIED_TO.length >= 24,
    `only ${LIED_TO.length} worlds where the reader has the pack and a read failed`,
  );
  // And in every one of those the old answer — false, false, rendered as the
  // Join button — differs from the honest one, which is what makes them the
  // discriminating cases rather than merely the interesting-sounding ones.
  for (const w of LIED_TO) assert.equal(w.expected, "unknown", describe(w));
});

// ── the rule ───────────────────────────────────────────────────────────────

test("a read that did not land never becomes an answer", () => {
  for (const w of WORLDS) {
    const got = inviteStanding(w.viewer, w.packOwner, w.membership);
    if (got === "unknown") continue;
    assert.equal(w.authFailed, false, `${describe(w)} answered "${got}" over an auth outage`);
    if (needsMembershipRead(w.viewer, w.packOwner)) {
      assert.equal(
        w.membershipFailed,
        false,
        `${describe(w)} answered "${got}" over a membership read that failed`,
      );
    }
  }
});

test("an answer that is given is the truth", () => {
  // The other half, and the one that stops "always unknown" from passing.
  for (const w of WORLDS) {
    assert.equal(
      inviteStanding(w.viewer, w.packOwner, w.membership),
      w.expected,
      describe(w),
    );
  }
});

test("not knowing is its own answer and never one of the three claims", () => {
  for (const w of WORLDS) {
    const got = inviteStanding(w.viewer, w.packOwner, w.membership);
    const knowable = !w.authFailed && !(needsMembershipRead(w.viewer, w.packOwner) && w.membershipFailed);
    assert.equal(got === "unknown", !knowable, describe(w));
  }
});

/** Every value a `MembershipRead` can take, including the two the route never
 * builds — a decision that ignores a read has to ignore all of it. */
const EVERY_READ: MembershipRead[] = [
  { ok: true, member: true },
  { ok: true, member: false },
  { ok: false, member: false },
  { ok: false, member: true },
];

test("a read the route skips cannot change the answer", () => {
  // The skip lives in the caller, so this is what stops it from being a second
  // copy of the decision: where the read isn't made, every result it could have
  // had has to give the same standing.
  let skipped = 0;
  for (const w of WORLDS) {
    if (needsMembershipRead(w.viewer, w.packOwner)) continue;
    skipped++;
    const answers = new Set(EVERY_READ.map((m) => inviteStanding(w.viewer, w.packOwner, m)));
    assert.equal(
      answers.size,
      1,
      `${describe(w)} skips the membership read but answers ${[...answers].join("/")}`,
    );
  }
  assert.ok(skipped >= 24, `only ${skipped} worlds skip the read`);
});

test("the read is made exactly when the answer needs it", () => {
  // The converse, so the skip can't be widened into "never read it".
  for (const w of WORLDS) {
    const needed =
      inviteStanding(w.viewer, w.packOwner, { ok: true, member: true }) !==
      inviteStanding(w.viewer, w.packOwner, { ok: true, member: false });
    assert.equal(needsMembershipRead(w.viewer, w.packOwner), needed, describe(w));
  }
});

test("a read is never made on the strength of a session nobody could read", () => {
  // `Viewer` permits an outage that still carries an id. No reader hands one
  // over today — `readViewer` nulls the id whenever it sets the flag — and the
  // corpus above therefore cannot see the difference between guarding on the
  // outage and guarding on the null, because the null covers for it in every
  // world the corpus can build. That coincidence is exactly the kind that stops
  // being true when a second reader is written, so the two functions are held
  // to the rule directly: a read whose answer the standing is going to throw
  // away is a read that must not be made, and an outage throws all of them away
  // no matter what id came with it.
  for (const id of [null, "u-self", "u-other"]) {
    for (const owner of ["u-self", null, "", 0] as unknown[]) {
      const blind = { id, outage: true };
      const where = `id=${JSON.stringify(id)} owner=${JSON.stringify(owner)}`;
      assert.equal(
        needsMembershipRead(blind, owner),
        false,
        `asked the roster about a session that was never read (${where})`,
      );
      for (const membership of EVERY_READ) {
        assert.equal(
          inviteStanding(blind, owner, membership),
          "unknown",
          `an outage became an answer (${where}, ${JSON.stringify(membership)})`,
        );
      }
    }
  }
});

// ── the route answers with it ──────────────────────────────────────────────

type AuthAnswer = "user" | "unreachable";
type MemberAnswer = "none" | "one" | "broken";

let authAnswer: AuthAnswer = "user";
let memberAnswer: MemberAnswer = "none";
let owner = "22222222-2222-4222-8222-222222222222";
let server: Server;

const READER = "11111111-1111-4111-8111-111111111111";
const TOKEN = "header.payload.signature";

/** Twenty-four cards, which is what this pack's count has always meant here. */
const DECK = Array.from({ length: 24 }, (_, i) => ({
  question: `Question ${i + 1}`,
  answer: `Answer ${i + 1}`,
}));

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (url.startsWith("/auth/v1/user")) {
      // A socket accepted and then dropped is what a fetch that never completes
      // looks like from this side; supabase-js raises AuthRetryableFetchError.
      if (authAnswer === "unreachable") return void req.socket.destroy();
      return json(200, { id: READER, email: "reader@school.test", aud: "authenticated" });
    }
    // `.single()`, so PostgREST answers with the object rather than a list.
    if (url.startsWith("/rest/v1/pack_invites")) {
      return json(200, {
        pack_id: 12,
        expires_at: "2099-01-01T00:00:00.000Z",
        created_by: owner,
        // The cards themselves, not `card_count`: GET shows the link holder the
        // first few of them now, so the column it selects is the array, and the
        // count it prints is that array's length. A fixture still answering with
        // the generated column would be answering a read this route no longer
        // makes — and every assertion below about 24 would be about nothing.
        packs: { title: "Cell biology", flashcards: DECK, user_id: owner },
      });
    }
    if (url.startsWith("/rest/v1/pack_members")) {
      if (memberAnswer === "broken") return json(500, { message: "canceling statement due to statement timeout" });
      return json(200, memberAnswer === "one" ? [{ id: 5 }] : []);
    }
    return json(404, {});
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
});

after(() => {
  // Both clients keep their sockets alive, so `close()` alone would hold the
  // test process open waiting for them.
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  authAnswer = "user";
  memberAnswer = "none";
  owner = "22222222-2222-4222-8222-222222222222";
  forgetCountColumn();
});

/** One GET to the real handler, with the console captured. */
async function open(token: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  const real = console.error;
  console.error = () => {};
  try {
    const req = new Request("https://stydra.test/api/invite/inv_abcdef", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const res = await inviteGET(req, { params: Promise.resolve({ token: "inv_abcdef" }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    console.error = real;
  }
}

test("a classmate who isn't in the pack is told so, and only then", async () => {
  const r = await open(TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.standing, "outsider");
});

test("a classmate already in the pack gets the way into it", async () => {
  memberAnswer = "one";
  const r = await open(TOKEN);
  assert.equal(r.body.standing, "member");
});

test("the owner opening their own link is the owner", async () => {
  owner = READER;
  const r = await open(TOKEN);
  assert.equal(r.body.standing, "owner");
});

test("a visitor with no account is an outsider, which is an answer", async () => {
  const r = await open(null);
  assert.equal(r.status, 200);
  assert.equal(r.body.standing, "outsider");
});

test("a membership read that failed is not a classmate who hasn't joined", async () => {
  // The read the route used to destructure `{ data }` out of. A statement
  // timeout came back null, `?? 0` made it zero, and somebody already in the
  // pack was shown the button that says they aren't.
  memberAnswer = "broken";
  const r = await open(TOKEN);
  assert.equal(r.status, 200, "the invitation itself is the same for anyone holding the link");
  assert.equal(r.body.standing, "unknown");
  assert.notEqual(r.body.standing, "outsider");
});

test("an auth server we never reached says nothing about who is reading", async () => {
  authAnswer = "unreachable";
  const r = await open(TOKEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.standing, "unknown");
});

test("not knowing still leaves an invitation on the screen", async () => {
  // The half that must NOT change: lib/invite-join.ts turns a 5xx load into the
  // whole screen becoming an error message, so the fix for the claim must not
  // become a 503 that takes the invitation away.
  for (const setup of [
    () => { authAnswer = "unreachable"; },
    () => { memberAnswer = "broken"; },
  ]) {
    authAnswer = "user";
    memberAnswer = "none";
    setup();
    const r = await open(TOKEN);
    assert.equal(r.status, 200);
    assert.equal(r.body.title, "Cell biology");
    assert.equal(r.body.cardCount, 24);
    assert.equal(r.body.packId, 12);
  }
});

test("the route never sends the two booleans it used to decide this with", async () => {
  // A response carrying both shapes is a response two screens can disagree
  // about, and the old pair is exactly the one that could not say "unknown".
  for (const setup of [
    () => {},
    () => { authAnswer = "unreachable"; },
    () => { memberAnswer = "broken"; },
    () => { memberAnswer = "one"; },
  ]) {
    authAnswer = "user";
    memberAnswer = "none";
    setup();
    const r = await open(TOKEN);
    assert.equal(r.body.isOwner, undefined);
    assert.equal(r.body.alreadyMember, undefined);
  }
});

// ── and the screen draws it ────────────────────────────────────────────────

const PAGE = withoutComments(src("app/invite/[token]/InviteView.tsx"));

test("each claim about having the pack is drawn from the value that says so", () => {
  // Not `invite.standing !== "outsider"` and not a truthiness check: the two
  // panels below assert the reader already has this pack, so each is allowed
  // exactly the one answer that asserts it. Anything else — including a body
  // this page could not read — has to miss both.
  assert.match(PAGE, /\{invite\.standing === "owner" \? \(/);
  assert.match(PAGE, /\) : invite\.standing === "member" \? \(/);

  // The claim panels' own strings, each inside the arm that earned it.
  const ownerArm = PAGE.indexOf('invite.standing === "owner"');
  const memberArm = PAGE.indexOf('invite.standing === "member"');
  const join = PAGE.indexOf("onClick={joinPack}", memberArm);
  assert.ok(ownerArm > 0 && memberArm > ownerArm && join > memberArm, "the arms moved");
  assert.ok(PAGE.slice(ownerArm, memberArm).includes('t("invite.ownPack")'));
  assert.ok(PAGE.slice(memberArm, join).includes('t("invite.alreadyAccess")'));

  // And nothing outside those two arms claims it. `alreadyAccess` under a
  // fallthrough would be the defect back in a different spelling.
  for (const key of ["invite.ownPack", "invite.alreadyAccess"]) {
    const hits = [...PAGE.matchAll(new RegExp(`t\\("${key.replace(".", "\\.")}"\\)`, "g"))];
    assert.equal(hits.length, 1, `${key} is drawn ${hits.length} times`);
  }
});

test("the button only says Join when the route found out this reader has not", () => {
  // "Join pack" is a claim too — that the reader is not in this pack — and it
  // was the one the defect actually rendered. Under an unread standing the
  // label has to be the one that is true in every world the reader might be in.
  const join = PAGE.indexOf("onClick={joinPack}");
  assert.ok(join > 0, "the join button moved");
  const label = PAGE.slice(join, PAGE.indexOf("</button>", join));
  assert.match(label, /invite\.standing === "outsider"\s*\?\s*t\("invite\.joinPack"\)/);
  assert.match(label, /:\s*t\("invite\.openPack"\)/);
  // The one `joinPack` label in the file, so there is no second spelling of it.
  assert.equal([...PAGE.matchAll(/t\("invite\.joinPack"\)/g)].length, 1);
});

test("the page reads no other field to decide who has the pack", () => {
  // The two names the old response answered with. Either one still being read
  // means there are two sources for one claim.
  assert.doesNotMatch(PAGE, /(?<![\w$.])isOwner(?![\w$])/);
  assert.doesNotMatch(PAGE, /(?<![\w$.])alreadyMember(?![\w$])/);
  // And `standing` is only ever compared, never coerced to a boolean — a
  // `!invite.standing` or an `invite.standing &&` would make "unknown" truthy
  // and put it back in with the three answers.
  const reads = [...PAGE.matchAll(/invite\.standing(.{0,5})/g)];
  assert.ok(reads.length >= 3, `only ${reads.length} reads of invite.standing`);
  for (const m of reads) {
    assert.match(m[1], /^\s*===/, `invite.standing${m[1]} is not a comparison`);
  }
});

test("the route asks the two questions through the one decision", () => {
  const ROUTE = withoutComments(src("app/api/invite/[token]/route.ts"));
  // The membership read is read for its error as well as its rows. `{ data }`
  // alone is the destructuring the defect was.
  assert.match(ROUTE, /const \{ data: existing, error \} = await db/);
  assert.match(ROUTE, /if \(error \|\| !existing\)/);
  // The standing is computed once, by the shared function, and nothing else
  // reaches for the pieces on the way out.
  assert.match(ROUTE, /standing: inviteStanding\(viewer, owner, membership\),/);
  assert.match(ROUTE, /if \(needsMembershipRead\(viewer, owner\)\)/);
  assert.equal([...ROUTE.matchAll(/inviteStanding\(/g)].length, 1);
});
