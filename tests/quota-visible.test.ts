/**
 * A monthly cap is told to the student before they spend, not after.
 *
 * Three routes count against a monthly allowance — packs, audio recaps, photo
 * solves — and each of them refuses with a 403 and a price. That refusal is the
 * right answer to the request and the wrong first mention of the limit: by the
 * time it arrives the student has already done the work. /upload learned this in
 * #214 and grew a meter. /solve and /podcast copied it. /notes, which is the one
 * screen where the material is a lecture that happened once and cannot be
 * pasted again, was still finding out from the 403.
 *
 * So the rule, and it is a rule about every screen rather than about those four:
 * a screen that presses a metered route reads that route's allowance and draws
 * it, before the press.
 *
 * And reads it *at* the press, not once when the page opened. A count taken on
 * mount stops being true the moment the same account spends somewhere else — a
 * second tab, a phone, or the UTC month turning over under a tab left open —
 * and a screen still holding it puts two claims side by side: a meter saying
 * there is some left and a refusal saying there is none, with an upgrade button
 * between them. /podcast made it worse still by refusing on its own, before
 * asking anyone, out of the number it had been holding since load.
 *
 * Nothing here is a hand-written list of screens. The routes come out of
 * lib/rate-limit.ts by finding the exported `enforce…Quota` helpers and reading
 * the route name and quota table out of the `enforcePlanQuota` call inside each
 * one; the API paths come from which handler calls which helper; the screens
 * come from which sources name those paths in a call. A new metered route, or a
 * second screen pressing an existing one, arrives here on its own — which is the
 * only version of this guard that would have caught /notes, since a list written
 * the day /upload got its meter would have listed /upload.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, sources, apiRoutes, block, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { showsFreeWall } from "../lib/paid-return";

/** A route whose spend is counted against a monthly quota, as the server sees it. */
type Metered = {
  /** The `enforce…Quota` export in lib/rate-limit.ts. */
  helper: string;
  /** The `api_usage.route` value it counts, e.g. "generate". */
  route: string;
  /** The quota table it measures against, e.g. "PLAN_PACK_QUOTA". */
  table: string;
};

/**
 * Every monthly quota the server enforces, read out of the helper that enforces
 * it.
 *
 * `enforcePlanQuota` is the one that counts a month; `enforceRateLimit` is the
 * fair-use window and `enforcePlanFeature` is a yes/no on the plan, and neither
 * is a number a meter could draw. So the helpers are found by the call they
 * make rather than by their names.
 */
function meteredRoutes(): Metered[] {
  const s = withoutComments(src("lib/rate-limit.ts"));
  const out: Metered[] = [];
  for (const m of s.matchAll(/export async function (enforce\w+Quota)\s*\(/g)) {
    const inner = s.indexOf("enforcePlanQuota(", m.index);
    if (inner === -1) continue;
    const open = inner + "enforcePlanQuota".length;
    const args = s.slice(open, closeParen(s, open));
    // req, userId, "<route>", <QUOTA_TABLE>, describe… — the two middle
    // arguments are the whole contract between the server and a meter.
    const parts = args.match(/"([a-z]+)"\s*,\s*(PLAN_[A-Z_]+)\s*,/);
    if (parts) out.push({ helper: m[1], route: parts[1], table: parts[2] });
  }
  return out;
}

/** `app/api/generate/route.ts` → `/api/generate`. */
const pathOf = (rel: string) => `/${rel.slice("app/".length, -"/route.ts".length)}`;

/** Which handler file answers each metered route, by the helper it calls. */
function handlersFor(quota: Metered): string[] {
  return apiRoutes()
    .filter(([, s]) => new RegExp(`\\b${quota.helper}\\(`).test(withoutComments(s)))
    .map(([rel]) => rel);
}

/**
 * Which of our own files press `path` — a call whose first argument is that
 * path, whatever the call is named. `fetchWithDeadline` today, `readApi` and a
 * bare `fetch` in other corners of the tree, and none of those names is the
 * thing worth pinning.
 */
function callersOf(path: string): string[] {
  // Comments first, or every docblock in lib/ that mentions /api/generate in
  // prose reads as a screen that presses it and has no meter.
  const call = new RegExp(`\\(\\s*"${path}"`);
  return sources()
    .filter(([rel]) => !rel.startsWith("app/api/"))
    .filter(([, s]) => call.test(withoutComments(s)))
    .map(([rel]) => rel);
}

test("the monthly quotas are the ones this file thinks they are", () => {
  const quotas = meteredRoutes();
  // A walker that finds nothing passes every loop below it in silence. The
  // count is the canary: a fifth metered route is meant to fail here once,
  // loudly, rather than be skipped forever.
  assert.deepEqual(
    quotas.map((q) => `${q.helper}:${q.route}:${q.table}`).sort(),
    [
      "enforceChatQuota:chat:PLAN_CHAT_QUOTA",
      "enforceGenerateQuota:generate:PLAN_PACK_QUOTA",
      "enforcePodcastQuota:podcast:PLAN_PODCAST_QUOTA",
      "enforceSolveQuota:solve:PLAN_SOLVE_QUOTA",
    ],
    "a monthly quota was added, removed or renamed — check the screens that spend it draw it",
  );
});

test("every metered route has a handler that enforces it", () => {
  for (const quota of meteredRoutes()) {
    const handlers = handlersFor(quota);
    assert.ok(
      handlers.length > 0,
      `${quota.helper} is exported and nothing calls it — the ${quota.route} quota isn't enforced anywhere`,
    );
  }
});

/** Every screen that presses a metered route, as `screen → the routes it presses`. */
function spendingScreens(): Map<string, Metered[]> {
  const out = new Map<string, Metered[]>();
  for (const quota of meteredRoutes()) {
    for (const handler of handlersFor(quota)) {
      for (const rel of callersOf(pathOf(handler))) {
        out.set(rel, [...(out.get(rel) ?? []), quota]);
      }
    }
  }
  return out;
}

test("every metered route is pressed by a screen this guard can find", () => {
  for (const quota of meteredRoutes()) {
    for (const handler of handlersFor(quota)) {
      const path = pathOf(handler);
      assert.ok(
        callersOf(path).length > 0,
        `nothing in the app presses ${path} — this guard has stopped looking`,
      );
    }
  }
});

test("every screen that spends a metered route counts that route, and only that route", () => {
  for (const [rel, quotas] of spendingScreens()) {
    const s = withoutComments(src(rel));
    // The route name as the server counts it. readAllowance on three screens,
    // countThisMonth directly on /podcast, which needs the same read's error
    // for its own load-failed banner — either way the string has to be the
    // server's, because a meter counting a different bucket is a wrong number
    // wearing a right one's face.
    const counted = [...s.matchAll(/(?:readAllowance|countThisMonth)\([^)]*"([a-z]+)"/g)].map((m) => m[1]);
    // Set equality in both directions, and the second one is not pedantry: a
    // screen with two of these reads can name the right bucket in one of them
    // and something else in the other, and the meter a student sees is then a
    // real number about a quota they aren't spending.
    assert.deepEqual(
      [...new Set(counted)].sort(),
      quotas.map((q) => q.route).sort(),
      `${rel} spends ${quotas.map((q) => q.route).join(", ")} and counts ${counted.join(", ") || "nothing"}`,
    );
    for (const quota of quotas) {
      // And against the server's own ceiling, not a literal beside it. Imports
      // don't count as naming it: a screen can keep the import, measure against
      // a copy of the numbers, and read as compliant.
      const body = s.replace(/^import[\s\S]*?;$/gm, "");
      assert.ok(
        body.includes(quota.table),
        `${rel} draws a ${quota.route} meter against something other than ${quota.table}`,
      );
    }
  }
});

test("every screen that spends a metered route draws it before the press", () => {
  for (const [rel, quotas] of spendingScreens()) {
    assert.match(
      withoutComments(src(rel)),
      /<UsageMeter\b/,
      `${rel} knows what's left of the ${quotas.map((q) => q.route).join("/")} quota and doesn't say so until the 403`,
    );
  }
});

/**
 * The state each `<UsageMeter used={…}>` on a screen reads, and the setter that
 * moves it, taken from the `useState` line that declares the pair.
 *
 * `used={usage.used}` on three screens and `used={podcastsUsed}` on the fourth,
 * so the state is the head of the expression and the setter is whatever its
 * declaration named — not `set` + the capitalised state, which is a convention
 * rather than a rule.
 */
function meterState(rel: string): { state: string; setter: string; declared: string }[] {
  const s = withoutComments(src(rel));
  return [...s.matchAll(/<UsageMeter\b[^>]*\bused=\{([A-Za-z][\w.]*)\}/g)].map((m) => {
    const state = m[1].split(".")[0];
    const decl = s.match(new RegExp(`\\[${state}, (set[A-Z]\\w*)\\] = useState(<[^>]*>)?\\([^)]*\\)`));
    assert.ok(decl, `${rel}: ${state} is drawn as a meter and isn't state — this walk has drifted`);
    return { state, setter: decl[1], declared: decl[0] };
  });
}

test("the meter is drawn from a read that may have failed, never from a guess", () => {
  // The number is optional state on every one of these screens, because all
  // three ways of not having it — unknown plan, unlimited plan, count that
  // didn't come back — mean draw nothing. A meter initialised to 0 is the
  // reassuring reading of a failed read, and the one that costs a student the
  // work they were about to do. See lib/usage-month.ts.
  for (const rel of spendingScreens().keys()) {
    const meters = meterState(rel);
    assert.ok(meters.length > 0, `${rel}: no meter found to check — the attribute walk has drifted`);
    for (const { state, declared } of meters) {
      assert.match(
        declared,
        /useState<[^>]*(?:\| null|null \|)[^>]*>\(null\)/,
        `${rel}: ${state} starts at a number, so a failed count draws as a real one`,
      );
    }
  }
});

test("a spend moves the meter it was drawn beside", () => {
  // The route counts the request the moment it accepts it, so from that instant
  // the number on screen is one behind — and it stays behind until the screen
  // is loaded again, which on /notes is a lecture later. /upload, /solve and
  // /podcast each learned this; /notes was given the meter without it, and read
  // "1 of 3" through a second pack and a third.
  //
  // Functional updater, not `set({ used: usage.used + 1 })`: this fires after
  // an await, and the `usage` captured in that closure is the render's, not the
  // one the press-time re-read just wrote. Either shape of one counts —
  // `spendOne` from lib/usage-month.ts handed straight to the setter, which is
  // a functional updater by reference and is what the three Allowance screens
  // do, or the inline arrow /podcast still needs because its meter is a bare
  // number rather than an allowance. That `spendOne` moves the meter up by
  // exactly one is held over the function itself in
  // tests/meter-refunded.test.ts, rather than over three copies of its body.
  for (const [rel, quotas] of spendingScreens()) {
    const s = withoutComments(src(rel));
    for (const { state, setter } of meterState(rel)) {
      const bump = new RegExp(`${setter}\\(\\s*(?:spendOne\\s*\\)|\\(\\w+\\)\\s*=>[^;]*\\+ 1)`);
      assert.match(s, bump, `${rel}: nothing moves ${state} when a ${quotas.map((q) => q.route).join("/")} is spent`);
      // And after the request, not at mount: a screen that incremented on load
      // would draw a number the server disagrees with from the first paint.
      const press = s.search(new RegExp(`\\(\\s*"${pathOf(handlersFor(quotas[0])[0])}"`));
      const moved = s.search(bump);
      // Both found, or the comparison below is two -1s agreeing about nothing.
      assert.ok(press >= 0 && moved >= 0, `${rel}: the press or the bump moved out of this walk's sight`);
      assert.ok(press < moved, `${rel}: ${state} moves before the request that would justify it`);
    }
  }
});

/**
 * The innermost named function whose body contains `at`.
 *
 * The press is always inside one — `runGenerate`, `runAnalyze`,
 * `runGenerateScript`, `runGenerateFromTranscript` — and the mount read never
 * is, because a mount read lives in the arrow passed to `useEffect`. That is
 * the whole reason this walk is worth doing rather than counting reads: a
 * screen with two `readAllowance` calls and both of them at mount reads as
 * compliant to a counter and is exactly the bug.
 *
 * Named declarations only. An arrow assigned to a const would drag the walk up
 * to the component function on the screens that use one, and the guard below
 * fails loudly if it ever lands there rather than passing on a body that
 * contains everything.
 */
function pressHandler(s: string, at: number): { name: string; body: string } | null {
  let found: { name: string; body: string } | null = null;
  for (const m of s.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/g)) {
    if (m.index === undefined || m.index > at) break;
    const paren = m.index + m[0].length - 1;
    const open = s.indexOf("{", closeParen(s, paren));
    if (open === -1) continue;
    const body = block(s, open);
    // Later starts win, so the last one still covering the press is the
    // innermost. A return type written `(): Promise<{…}>` closes its brace
    // before the press and simply doesn't match, which costs a candidate and
    // never invents one.
    if (open + body.length > at) found = { name: m[1], body };
  }
  return found;
}

test("a screen re-reads the allowance in the press, not only when it loaded", () => {
  // A count taken when the page opened is a claim about a number the page has
  // since stopped knowing: a solve spent on the phone, a recap generated in the
  // next tab, or the UTC month turning over under a tab left open. What the
  // student then gets is two sentences on one screen — a meter saying they have
  // some left and a refusal saying they have none — with an upgrade button
  // between them. /upload and /notes each re-read on the press. /solve drew its
  // meter once and never again, and /podcast refused *on its own*, before
  // asking anyone, out of the number it had been holding since load.
  //
  // So: the read that the press acts on happens in the press.
  for (const [rel, quotas] of spendingScreens()) {
    const s = withoutComments(src(rel));
    for (const quota of quotas) {
      const path = pathOf(handlersFor(quota)[0]);
      const press = s.search(new RegExp(`\\(\\s*"${path}"`));
      assert.ok(press >= 0, `${rel}: the press of ${path} moved out of this walk's sight`);
      const handler = pressHandler(s, press);
      assert.ok(handler, `${rel}: ${path} is pressed from nothing this walk can find the edges of`);
      // The canary. If the walk ever drifts up to the component function, its
      // body contains the mount read too and every screen passes on a read it
      // doesn't make at press time. No press handler declares state; every
      // component does.
      assert.ok(
        !/\buseState[<(]/.test(handler.body),
        `${rel}: ${handler.name} declares state, so this walk has climbed to the component and is checking nothing`,
      );
      assert.match(
        handler.body,
        new RegExp(`(?:readAllowance|countThisMonth)\\([^)]*"${quota.route}"`),
        `${rel}: ${handler.name} spends a ${quota.route} against a count taken at load — the meter beside the refusal will disagree with it`,
      );
    }
  }
});

/** The local name assigned to `field` inside an object destructuring list. */
function destructuredLocal(fields: string, field: string): string | null {
  const found = new RegExp(`(?:^|,)\\s*${field}\\s*(?::\\s*(\\w+))?\\s*(?=,|$)`).exec(fields);
  return found ? (found[1] ?? field) : null;
}

test("a failed press-time count removes the old meter before the request", () => {
  // A refresh is not just an opportunity to improve the number. Once it has
  // failed, the number from page load is no longer an answer this screen has:
  // another tab may have spent the remainder. Keeping that old state lets the
  // server's quota refusal sit underneath a meter that still promises room.
  //
  // Derive the screens, routes, press handlers and meter setters exactly as the
  // guards above do. Then require the nullable result of the press-time read to
  // replace meter state before any branch can preserve the previous value.
  // `readAllowance` calls that value `allowance`; the direct podcast count calls
  // it `used`. Both are null on failure by contract with lib/usage-month.ts.
  for (const [rel, quotas] of spendingScreens()) {
    const s = withoutComments(src(rel));
    const meters = meterState(rel);
    assert.equal(meters.length, 1, `${rel}: expected one meter state, found ${meters.length}`);

    for (const quota of quotas) {
      const path = pathOf(handlersFor(quota)[0]);
      const press = s.search(new RegExp(`\\(\\s*"${path}"`));
      assert.ok(press >= 0, `${rel}: the press of ${path} moved out of this walk's sight`);
      const handler = pressHandler(s, press);
      assert.ok(handler, `${rel}: ${path} is pressed from nothing this walk can find the edges of`);

      const reads = [...handler.body.matchAll(
        new RegExp(
          `const\\s*\\{([^}]*)\\}\\s*=\\s*await\\s*(?:readAllowance|countThisMonth)\\([^;]*?"${quota.route}"[^;]*?\\);`,
          "g",
        ),
      )];
      assert.equal(reads.length, 1, `${rel}: expected one press-time ${quota.route} count, found ${reads.length}`);
      const read = reads[0];
      const value = destructuredLocal(read[1], read[0].includes("readAllowance") ? "allowance" : "used");
      assert.ok(value, `${rel}: the ${quota.route} read drops the nullable count this guard needs`);

      const afterRead = handler.body.slice((read.index ?? 0) + read[0].length);
      const write = new RegExp(`\\b${meters[0].setter}\\(\\s*${value}\\s*\\);`).exec(afterRead);
      assert.ok(write, `${rel}: a failed ${quota.route} refresh leaves ${meters[0].state}'s old claim on screen`);
      assert.doesNotMatch(
        afterRead.slice(0, write.index),
        /\bif\s*\(|\bswitch\s*\(|\breturn\b|\bthrow\b|\?|&&|\|\|/,
        `${rel}: ${meters[0].state} is only replaced on one outcome of the ${quota.route} refresh`,
      );
    }
  }
});

/**
 * Live Notes after the student has paid.
 *
 * Measured on main before this, in a browser against a faked account: free at
 * 3 of 3, Generate refused, the profile turned to "pro", and eight seconds
 * later the screen still read "You've used this month's 3 free packs" over a
 * checkout link, beside "Free packs 3/3 this month". The plan refresh was
 * handed a bare `setPlan`, so the plan moved and nothing that had been drawn
 * from the old one did. /upload, /solve and the voice tutor each take the wall
 * down in the refresh's callback; /notes is held to the same here, and to the
 * render gates that keep the wall and the meter down whichever read turned the
 * plan.
 */
const NOTES = "app/notes/page.tsx";

test("/notes takes the free wall and the free meter down when the plan turns paid", () => {
  const s = withoutComments(src(NOTES));
  const hook = /usePlanRefresh\(([^()]*)\)/.exec(s);
  assert.ok(hook, `${NOTES}: no usePlanRefresh call this guard can read`);
  const handler = hook[1].split(",").map((a) => a.trim())[2];
  assert.ok(handler, `${NOTES}: usePlanRefresh is given nothing to call when the plan changes`);
  assert.notEqual(handler, "setPlan", `${NOTES}: the plan refresh is a bare setPlan, so a wall raised under the free plan outlives it`);

  const decl = new RegExp(`function ${handler}\\(next: string\\)\\s*\\{`).exec(s);
  assert.ok(decl, `${NOTES}: ${handler} is not a function this guard can find the edges of`);
  const body = block(s, decl.index + decl[0].length - 1);
  const paid = /if \(justPaid\(plan, next\)\) \{([\s\S]*?)\}\s*setPlan\(next\);\s*\}$/.exec(body);
  assert.ok(paid, `${NOTES}: ${handler} doesn't ask justPaid before taking the plan, or doesn't take it`);
  // Through `say`, the one way this screen writes the box: it withdraws the
  // sentence, the offer under it, the wall's place and the number it quotes.
  assert.match(paid[1], /if \(quota === "free"\) say\(null\);/, `${NOTES}: the free-quota refusal stays up after the plan is paid for`);
  assert.match(paid[1], /setUsage\(null\);/, `${NOTES}: the free meter's count stays after the plan is paid for`);
  assert.match(paid[1], /setNowPaid\(paidPlanName\(next\)\);/, `${NOTES}: nothing says the plan is paid where the wall was`);
  // A lecture happened once. Paying for a plan is not a reason to touch it.
  assert.doesNotMatch(body, /Transcript|Draft|Recording|discard/i, `${NOTES}: ${handler} reaches for the transcript, the draft or the recorder`);
});

test("a free wall stands for every plan that is not known to be paid", () => {
  // A plan read that failed, or never ran because the session id had not
  // arrived, is null. The press goes to the server, and its quota_packs_free
  // has to find a wall to land in.
  assert.equal(showsFreeWall(null), true, "an unread plan draws no wall, so the server's free-quota refusal is silent");
  assert.equal(showsFreeWall(undefined), true);
  assert.equal(showsFreeWall(""), true);
  assert.equal(showsFreeWall("free"), true, "the free plan has no wall");
  assert.equal(showsFreeWall("pro"), false, "Pro is sold Pro");
  assert.equal(showsFreeWall("max"), false, "Max is sold Pro");
  // A plan this build has never heard of is still somebody's subscription.
  assert.equal(showsFreeWall("team"), false);
});

test("/notes draws the free wall unless the plan reads paid, the free meter only while it reads free", () => {
  const s = withoutComments(src(NOTES));
  // Both places the one `freeWall` is drawn: under the meter on arrival, and
  // beside Generate after a press. The definition is `const freeWall = (`.
  const sites = s.split("\n").filter((line) => /\bfreeWall\}/.test(line));
  assert.equal(sites.length, 2, `${NOTES}: expected the wall drawn in two places, found ${sites.length}`);
  for (const line of sites) {
    assert.match(line, /wallAtTop && showsFreeWall\(plan\) &&/, `${NOTES}: a free wall is drawn whatever the plan is: ${line.trim()}`);
    // The gate this replaced: null is not "free", and a refusal from the
    // server on an unread plan drew nothing.
    assert.doesNotMatch(line, /plan === "free"/, `${NOTES}: the wall waits for the plan read to agree with the server: ${line.trim()}`);
  }
  // The path that gate left with nothing on the screen: the server's
  // quota_packs_free is filed as a quota (so the red box stands down for it),
  // and the wall is the only other box there is.
  assert.match(s, /if \(r\.code === "quota_packs_free"\) \{\s*say\(message, "free"\);\s*return;/, `${NOTES}: the server's free-quota refusal is no longer filed as a quota`);
  assert.match(s, /\{!wallAtTop && showsFreeWall\(plan\) && freeWall\}\s*(?:\{\s*\}\s*)*\{error && !quota && \(/, `${NOTES}: the press's wall and the red box are no longer the two boxes beside Generate`);
  // LastFreePack sells the same upgrade, and is held inside the same block.
  assert.match(
    s,
    /\{usage && plan === "free" && \(\s*<div[^>]*>\s*<UsageMeter\b[^>]*\/>\s*<LastFreePack\b/,
    `${NOTES}: "Free packs n/3" or the last-pack offer is drawn for an account that is not on the free plan`,
  );
  assert.equal(s.match(/<UsageMeter\b/g)?.length, 1, `${NOTES}: a second meter this guard has not read`);
});

test("/notes says the plan is paid above Generate, in the words /upload uses", () => {
  const s = withoutComments(src(NOTES));
  const line = /\{nowPaid && !error && ([^(]*)\(\s*<p role="status"[^>]*>\s*\{t\("upload\.nowPaidGenerate"/.exec(s);
  assert.ok(line, `${NOTES}: the paid line is not drawn, or is drawn beside an error`);
  // The sentence names the Generate button, which is only on screen with a
  // transcript and no recording running.
  assert.match(line[1], /transcript && !recording &&/, `${NOTES}: the paid line names a button that is not on screen`);
  const press = s.indexOf("<button onClick={generateFromTranscript}");
  assert.ok(press > line.index, `${NOTES}: the paid line is drawn after the button it names`);
  // And a press answers it.
  const fn = /async function runGenerateFromTranscript\(\)\s*\{/.exec(s);
  assert.ok(fn, `${NOTES}: runGenerateFromTranscript moved out of this guard's sight`);
  assert.match(block(s, fn.index + fn[0].length - 1), /setNowPaid\(null\);/, `${NOTES}: the paid line stays up over a pack already being built`);
});
