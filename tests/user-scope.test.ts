/**
 * Whose data the browser is holding.
 *
 * Signing out of this app clears the Supabase session and nothing else. Every
 * key the app writes itself — the daily review count, the streak milestones
 * already claimed, the upgrade nudge someone dismissed, the lecture transcript
 * autosave — survived it, so on a school computer, a family laptop or a
 * borrowed tablet the next person to sign in inherited all of it. The worst of
 * them restored the previous student's lecture into their editor, verbatim,
 * under a banner offering to carry on where they left off.
 *
 * lib/user-scope.ts puts the account in the key instead. The guard at the
 * bottom of this file is the part that matters in a year: a tenth key is going
 * to get added by someone who has never read any of this, and it has to be
 * classified before it ships.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCOPE, ownsKey, scopedKey } from "../lib/user-scope";
import { sources as allSources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

// ── The key builder ────────────────────────────────────────────────────────

test("two accounts never share a key", () => {
  assert.notEqual(scopedKey("stydra-thing", ALICE), scopedKey("stydra-thing", BOB));
});

test("no account means no key, rather than a key everyone shares", () => {
  // A shared fallback is the bug this module exists to prevent, so the absence
  // of a user has to be unrepresentable rather than merely discouraged.
  for (const nobody of [null, undefined, ""]) {
    assert.equal(scopedKey("stydra-thing", nobody), null);
  }
});

test("the separator can't appear in the parts it separates", () => {
  // A UUID is hex and hyphens and a date key is hyphen-separated, so nothing
  // being joined here can smuggle a separator in and land on another account's
  // key. Both halves of `stydra-reviewed-2026-07-01::<uuid>` are unambiguous.
  assert.ok(!/[0-9a-f-]/.test(SCOPE), `${SCOPE} collides with a uuid or a date`);
  assert.equal(scopedKey("stydra-reviewed-2026-07-01", ALICE)?.split(SCOPE).length, 2);
});

test("ownsKey recognises this account's key and no other", () => {
  const mine = scopedKey("stydra-thing", ALICE)!;
  assert.equal(ownsKey(mine, "stydra-thing", ALICE), true);
  assert.equal(ownsKey(mine, "stydra-thing", BOB), false);
  assert.equal(ownsKey(mine, "stydra-other", ALICE), false);
  // The unscoped key from before this existed belongs to nobody.
  assert.equal(ownsKey("stydra-thing", "stydra-thing", ALICE), false);
});

// ── The guard ──────────────────────────────────────────────────────────────

/**
 * Every storage key the app writes, and whose it is.
 *
 * PER_USER: holds one student's own work or choices. Must be scoped, or the
 * next person on this browser gets it.
 *
 * DEVICE: genuinely belongs to the browser rather than to a person, and
 * scoping it would break it — a theme has to apply before anyone signs in, and
 * the pack a visitor generates on /try has to survive the sign-up that creates
 * their account, which is the one moment there is no account to key it to.
 */
const CLASSIFIED: Record<string, "PER_USER" | "DEVICE" | "NOT_STORAGE"> = {
  // One student's own state.
  "stydra-reviewed-": "PER_USER",
  "stydra-milestone-": "PER_USER",
  // Which badges this account has been told about (lib/badge-seen.ts): shared,
  // one student's "Badge unlocked" is swallowed by another's.
  "stydra-badges-seen": "PER_USER",
  "stydra-live-transcript": "PER_USER",
  "stydra-study-plan-": "PER_USER",
  "stydra-podcast-recap-": "PER_USER",
  "stydra-quiz-run-": "PER_USER",
  // The score this account last finished a pack's quiz with, which a retake is
  // told it beat (lib/quiz-run-store.ts). One student's own result, and scoped
  // because the sentence it feeds is a claim about the reader: on the school
  // computer the next student's first quiz on a shared pack would otherwise be
  // congratulated for going up from a score somebody else got.
  "stydra-quiz-score-": "PER_USER",
  // The typed tutor's conversation, kept in the tab so a reload does not lose
  // it (lib/tutor-store.ts). The student's own questions and the answers their
  // month paid for, and replayed to the model as the history of the next turn.
  "stydra-tutor-thread": "PER_USER",
  "stydra-last-solve": "PER_USER",
  stydra_upgrade_nudge_dismissed_at: "PER_USER",
  // Whether this account's first pack has already been counted. One student's
  // own history, and scoped for the ordinary reason: on a shared computer the
  // second person's first pack is still their first, and an unscoped mark
  // would swallow the one event that says whether an advert ever reached a
  // real pack.
  "stydra-first-pack": "PER_USER",
  // Whether this account's first recall session has already been counted. The
  // same mark as the pack above it, one milestone later, and scoped for the
  // same reason — except that here the scoping is load-bearing twice over: the
  // mark is also what stops the `card_progress` read behind it from being
  // issued on every rating, and an unscoped one would answer that question for
  // the wrong student.
  "stydra-first-study": "PER_USER",
  // Ratings and study days a review couldn't send, kept until the connection
  // is back (lib/rating-outbox.ts). One student's own work, replayed into
  // their own `card_progress`, so the flush must only ever find the signed-in
  // student's box: on the school computer the next student's session holds
  // nothing it could send for somebody else.
  "stydra-outbox": "PER_USER",
  // The local day this account was last seen on this browser, which is what
  // makes the next visit a return rather than a second page. One student's own
  // history and nothing else, and unscoped it would be read as somebody's
  // first morning back the moment a second person signs in on the school
  // computer — a return counted against an account that never left.
  "stydra-last-visit": "PER_USER",
  // Which pack this account just claimed, so Back from it lands on the pack
  // instead of the "your pack didn't survive" page. One student's own history,
  // and scoped for the shared-computer reason: the second person to sign in
  // would otherwise be rescued onto a pack that is not theirs.
  "stydra-claimed-pack": "PER_USER",
  // Whether this account's CompleteRegistration has already been reported.
  // Scoped for the same shared-computer reason as the first-pack mark above:
  // unscoped, the second person to sign up on a borrowed phone is silently
  // counted as already registered and the event that pays for the ad is lost.
  "stydra-registered": "PER_USER",
  // Whether this account has already been asked to send a pack to whoever they
  // study with. One student's answer to a question, and scoped for the plainest
  // form of the shared-computer reason: the next person to sign in has never
  // been asked, and inheriting a "no" they never gave means the one prompt in
  // the app that asks for a second student is spent on somebody who left.
  "stydra-share-prompt": "PER_USER",
  // Which pack in this account is the copy of which shared link, so Back from
  // the copy, or the link reopened from the chat, offers "Open my copy" and
  // not a second Save (app/share/[share_id]/save-intent.ts). One student's own
  // library, and scoped for the shared-computer reason at its plainest: the
  // next student to open the same class link would otherwise be handed a link
  // to a pack that is somebody else's, where Save should be.
  "stydra-share-copy-": "PER_USER",
  // The exam date given at onboarding, held until /upload has a pack to hang
  // it on — `exam_dates` is keyed (user_id, pack_id), so there is nowhere to
  // put it before the first pack exists. Written behind the sign-in gate, so
  // there is always a name to scope it with, and it must be scoped: on the
  // school computer this is the one carried value that would silently rewrite
  // the next student's countdown and study plan with somebody else's deadline.
  "stydra-exam-intent": "PER_USER",
  // The subject typed into onboarding's second step, carried to /upload, which
  // builds a pack from it without a second press. Written behind the sign-in
  // gate like the date above, so there is always a name to scope it with, and
  // the reason it must be is the sharpest one in this table: what it sets off
  // spends a pack from the month's quota. Unscoped, a stash one student left
  // behind — the tab closed before /upload loaded — is picked up by the next
  // arrival at `?draft=topic` on that computer, the address bar's own
  // suggestion included, and a generation starts on a subject somebody else
  // typed, against the wrong account's quota. Ten minutes in
  // lib/pending-topic.ts, and taken out of storage by the read that acts on it.
  "stydra-pending-topic": "PER_USER",
  // The exam date and the subject as they stand on onboarding's second step,
  // half-typed, kept so a reload of that step comes back with them
  // (lib/onboarding-draft.ts). One student's, written behind the sign-in gate
  // and per tab: a tab outlives a sign-out on a shared computer, and the next
  // account to reach step 2 in it must not find somebody else's subject in
  // the box.
  "stydra-onboarding-draft": "PER_USER",
  // What a signed-in student had typed on /upload when they pressed a checkout
  // link, for the fresh page the checkout may send them back to. It was the
  // device key `stydra-pending-notes` below for a while, and that key's reason
  // for being unscoped — written by somebody with no account — was then false:
  // /try handed the student's notes to the next visitor to open it signed out,
  // and /upload to a second account on the same tab. Written behind the sign-in
  // gate, per tab, taken as it is read (lib/checkout-draft.ts).
  "stydra-checkout-draft": "PER_USER",
  // The page a signed-in student pressed Buy on, for the one link back to it
  // the home draws under "You're on Pro" (lib/checkout-origin.ts). A path can
  // name a pack, so scoped: the next account to pay on this browser is not
  // sent to somebody else's. Two hours, dropped once the link is drawn.
  "stydra-checkout-origin": "PER_USER",
  // That a receipt brought this account to the home, so a reload while the
  // webhook is late still says "Payment received" (lib/paid-arrival.ts).
  // Scoped: the next account on the browser has paid nothing. Every tab's, in
  // localStorage (the receipt's tab alone where that keeps nothing), one hour,
  // dropped by the first read that says paid.
  "stydra-paid-arrival": "PER_USER",
  // What a signed-in student has typed into /upload and not yet made a pack
  // of, kept so a reload, the dashboard and back, or a dropped tab doesn't
  // empty the box (lib/upload-draft.ts). A student's own notes, so scoped for
  // the shared-computer reason: unscoped, the next account to open /upload on
  // the school computer finds somebody else's notes in its box.
  "stydra-upload-draft": "PER_USER",
  // A pack /upload generated that has no row yet — still streaming, stopped
  // partway, or refused by the save — kept so a reload or the "My packs" link
  // doesn't cost the generation (lib/unsaved-pack.ts). One student's own
  // cards, so scoped: unscoped, the next account to open /upload on the school
  // computer is offered somebody else's pack to save as its own.
  "stydra-unsaved-pack": "PER_USER",
  // The pack /upload saved a moment ago — its id and title — kept for the tab
  // so a reload or Back names it above the empty form instead of reading as
  // "it is gone" (lib/last-saved-pack.ts). One student's own pack title, so
  // scoped: unscoped, a second account on that tab of the school computer is
  // told somebody else's pack is saved in its library, by its title.
  "stydra-last-saved-pack": "PER_USER",
  // Where on the dashboard a student was when they pressed a pack — the pack's
  // id and a scroll offset — kept for the tab and taken by the next draw of the
  // library (lib/dashboard-scroll.ts). One student's own place in their own
  // library, so scoped: unscoped, the next account on that tab of the school
  // computer opens its dashboard scrolled to wherever the last one stopped.
  "stydra-dashboard-scroll": "PER_USER",
  // The VAPID public key this browser's push subscription was created against.
  // One student's own state and scoped for the sharpest form of the
  // shared-computer reason: a subscription belongs to the browser, but the
  // server files it under an account. Unscoped, the second student to sign in
  // on the school computer would find a key already stored, `syncPush` would
  // decide nothing had changed, and nothing would ever be posted for them —
  // while the first student kept getting reminders on a machine they left.
  "stydra-push-key": "PER_USER",
  // The endpoint that was posted for this account, so a browser that quietly
  // re-subscribed is noticed and sent again. The other half of the key above
  // and scoped with it, for the same reason and to the same name.
  "stydra-push-endpoint": "PER_USER",
  // This account's "not now" to the reminder offer, remembered so the one
  // permission prompt the app gets is not spent twice. One student's answer to
  // a question, exactly like the share prompt above: the next person to sign in
  // has never been asked, and inheriting a refusal they never gave is how a
  // return channel silently fails to exist for them.
  "stydra-push-dismissed": "PER_USER",

  // The browser's, the tab's, or the not-yet-signed-up visitor's.
  "stydra-theme": "DEVICE",
  "stydra-lang": "DEVICE",
  "stydra-install-dismissed": "DEVICE",
  // Whether anyone has finished a study session on this device yet, which is
  // what the install banner now waits for before it asks. The browser's, and
  // for the same reason as the dismissal it sits beside: what both of them
  // gate is whether to offer to install the app *here*, and an installed app
  // is a property of the device, not of the account that happened to ask for
  // it. The shared-computer case argues the same way — the second student on
  // a borrowed phone may see the banner one session early, whereas scoping it
  // would ask the first student to install an app onto a phone that is not
  // theirs. Unscoped also keeps it writable from /try, where a card can be
  // rated with no account and so no name to scope with.
  "stydra-first-session-done": "DEVICE",
  // The "open this in your browser" strip, closed. The browser's, and
  // pointedly so: it is only ever set inside an in-app browser, which is a
  // session that is thrown away when the app closes.
  "stydra-browser-hint-dismissed": "DEVICE",
  // The signed-in half of the same strip — "open stydra.xyz in Safari and you
  // can get back to your packs" — closed. Its own key rather than the one
  // above because waving the signup-page line away must not silently answer
  // the question a student gets asked after they have an account. Still the
  // browser's: the account it talks about is named nowhere in it.
  "stydra-browser-hint-return-dismissed": "DEVICE",
  "stydra-pending-pack": "DEVICE",
  // The notes a visitor pasted into the demo, kept so a refusal — the daily
  // ceiling, the hourly per-address cap, an outage — can hand them to /upload
  // through the signup instead of throwing them away. The browser's for the
  // same reason as the pack above it and more plainly: it is written by
  // somebody with no account, so at the moment of the write there is no name
  // to scope it with. The shared-computer hazard the scoping rule exists for
  // is answered where it can be — one hour in lib/pending-notes.ts rather than
  // the pack's seven days, and readers that restore it only to a signed-out
  // visitor on /try or to an arrival carrying the demo's own `?draft=try`.
  "stydra-pending-notes": "DEVICE",
  // The subject a stranger typed into /try's topic box, for the same walk and
  // on the same terms as the notes above: written with no account to name, an
  // hour in lib/try-topic.ts, and read only by /upload at `?draft=try` when no
  // notes came through — into a field, never into a generation.
  "stydra-try-topic": "DEVICE",
  // That this browser's one free demo has been spent. The browser's, and it
  // could not be anything else: it is written by a visitor with no account, by
  // the only refusal on /try that never expires, so there is no name to scope
  // it with at the moment of the write and nothing about it survives into an
  // account. It holds the string "1" and says nothing about who pressed.
  "stydra-demo-spent": "DEVICE",
  "stydra-upgrade-started": "DEVICE",
  // The plan the tab left for the checkout with, beside the mark above and
  // for the same trip (lib/use-plan-refresh.ts). The same owner as the mark:
  // tab-scoped sessionStorage, read only while the mark stands, dropped when
  // the purchase lands and ignored after the mark's hour. It holds a time and
  // a plan name, and nothing that says whose.
  "stydra-upgrade-from": "DEVICE",
  // Whether /api/health/ai last said the AI is answering, and when it was
  // asked (lib/use-ai-health.ts). Tab-scoped sessionStorage, ignored after
  // two minutes. It is a fact about the service and the same for every
  // account: "ok" or "down" and a time, nothing that says who asked.
  "stydra-ai-health": "DEVICE",
  // The funnel log's visitor id. The browser's by definition: it exists to
  // join a page view to the sign-up that may follow it, so scoping it to an
  // account would key it to the thing it was invented to observe the creation
  // of. It is a random uuid and names nobody.
  "stydra-anon-id": "DEVICE",
  // The advert that brought this visitor, kept until there is an account to
  // write it onto. The browser's for the same reason as the id above, and more
  // so: it is captured before the account exists and its whole job is to
  // survive until one does. Nobody's name is in it — the utm_* parameters we
  // put on our own links, Meta's click id, and which page the click landed on.
  "stydra-attribution": "DEVICE",
  // Whether this visitor said yes to the Meta pixel. The browser's, and it has
  // to be: it is answered before any account exists, it is the record that the
  // question was asked at all, and scoping it to an account would re-ask
  // somebody who has already answered every time they signed out.
  "stydra-consent": "DEVICE",
  // The same answer as `stydra-consent`, written as a cookie because the two
  // readers that matter cannot see localStorage: the ES5 head script that
  // decides whether to install the pixel at all, and app/api/events, which
  // must make the same decision on the server. The localStorage copy is the
  // durable one; this is how it reaches those two.
  "stydra_consent": "DEVICE",
  // Which side of the EEA/UK line this request came from, written by the
  // proxy at the repo root from Vercel's geo header. The browser's, and it
  // names nobody: it is a country bucket, not a location.
  "stydra_region": "DEVICE",

  // Not a key at all: the fallback salt for hashing an anonymous visitor's IP.
  "stydra-anon-try": "NOT_STORAGE",
  // Nor this: the cookie the visitor id is mirrored into, so the server sees
  // the same id the browser is using. A cookie, not storage — and it holds the
  // same random uuid as `stydra-anon-id` above.
  stydra_anon: "NOT_STORAGE",
  // Nor this: the HttpOnly cookie the free demo's cap is counted on. It never
  // touches storage and the page could not read it if it tried — that is the
  // point of it, and the difference between it and `stydra_anon` above. It
  // holds a random uuid signed by the server and names nobody.
  stydra_try: "NOT_STORAGE",
  // Nor these: the name a downloaded file lands under, and the tag inside it
  // that says what kind of file it is. Nothing is stored in this browser.
  "stydra-cards": "NOT_STORAGE",
  "stydra-account-export": "NOT_STORAGE",
  // Nor this: the `postMessage` type the service worker sends the page when the
  // push service has swapped a subscription underneath it. A message name.
  "stydra-push-resubscribe": "NOT_STORAGE",
  // Nor these three: the `tag` on a notification, which is what lets tonight's
  // reminder replace last night's on the lock screen instead of stacking under
  // it. They live in the notification tray, not in this browser's storage.
  "stydra-due": "NOT_STORAGE",
  "stydra-streak": "NOT_STORAGE",
  "stydra-nopack": "NOT_STORAGE",
  // Nor this: the event a plan read says on the window after it has dropped
  // the receipt's record (lib/paid-forget.ts), so the links drawn in the same
  // tab ask again. An event's name; the record it is about is scoped above.
  "stydra-paid-forgotten": "NOT_STORAGE",
};

/** Every file the app is built from, named the way the scans below read it. */
const sources = () => allSources().map(([file, src]) => ({ file, src }));

/** Every `"stydra…"` literal in the app, with the files it appears in. */
function keyLiterals(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const { file, src } of sources()) {
    for (const m of src.matchAll(/["'`](stydra[-_][A-Za-z0-9_-]*)["'`]/g)) {
      const at = found.get(m[1]) ?? [];
      if (!at.includes(file)) at.push(file);
      found.set(m[1], at);
    }
  }
  return found;
}

test("every storage key in the app is classified as one student's or the browser's", () => {
  const unknown = [...keyLiterals().keys()].filter((k) => !(k in CLASSIFIED));
  assert.deepEqual(
    unknown,
    [],
    "New key(s) above. Decide whose they are and add them to CLASSIFIED — a key " +
      "holding one student's state must go through scopedKey(), or the next person " +
      "to sign in on a shared computer reads it as their own.",
  );
});

test("no key is classified that the app no longer has", () => {
  // A key that has been deleted or renamed leaves a stale line here, and a
  // stale line is how the guard above gets quietly satisfied by nothing.
  const live = keyLiterals();
  assert.deepEqual([...Object.keys(CLASSIFIED)].filter((k) => !live.has(k)), []);
});

test("every per-user key is built through scopedKey", () => {
  const literals = keyLiterals();
  const unscoped: string[] = [];
  for (const [key, cls] of Object.entries(CLASSIFIED)) {
    if (cls !== "PER_USER") continue;
    for (const file of literals.get(key) ?? []) {
      if (!src(file).includes("scopedKey(")) unscoped.push(`${key} in ${file}`);
    }
  }
  assert.deepEqual(unscoped, [], "reads or writes a per-student key without the account in it");
});

// ── Every storage call, traced back to a classified key ────────────────────

/**
 * The classification above is only as wide as the scan that feeds it, and that
 * scan finds keys by their spelling: `"stydra…"` inside quotes. Every key in the
 * app is spelled that way, which is exactly the problem — the convention is
 * doing the work of the guard, and a convention is the thing a newcomer doesn't
 * know. `localStorage.setItem("lastPack", id)` is one student's state under a
 * name `keyLiterals()` cannot see: not classified, so not required to be
 * scoped, and nothing here says a word about it. That is the original bug, with
 * the guard against it looking the other way.
 *
 * So the population becomes the storage calls themselves — there is no way to
 * write one without one of these four method names — and each call's key is
 * traced back to whatever it was built from. Anything that doesn't trace is a
 * failure, which is the point: an unresolvable key is one this file can't
 * classify, and an unclassified key is one nobody decided the owner of.
 */
const STORAGE_CALL = /(?:local|session)Storage\.(?:get|set|remove)Item\(/g;

/** Top-level comma-separated arguments of a call, `open` at the `(`. */
function argsOf(s: string, open: number): string[] {
  const out: string[] = [];
  let depth = 0, start = open + 1;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (--depth === 0) { out.push(s.slice(start, i).trim()); return out; }
    } else if (c === "," && depth === 1) { out.push(s.slice(start, i).trim()); start = i + 1; }
  }
  return out;
}

/** Every `const NAME = "literal"` in the app, by name. Assignments, not scopes. */
const CONST_STRINGS = (() => {
  const found = new Map<string, Set<string>>();
  for (const { src } of sources()) {
    for (const m of withoutComments(src).matchAll(/(?:export )?const (\w+)\s*=\s*"([^"]*)"/g)) {
      found.set(m[1], (found.get(m[1]) ?? new Set()).add(m[2]));
    }
  }
  return found;
})();

type Resolved = { keys: string[]; scoped: boolean };

/**
 * What key does this expression end up being, and was the account put in it?
 *
 * Five shapes, which is every shape the app uses. A literal is itself. An
 * identifier is followed to its `const`, to the `scopedKey()` that built it, to
 * the argument its caller passed, or — for the three boot scripts, which are
 * browser JS assembled as strings — to the constant interpolated into the
 * `var K=…` beside it.
 *
 * `scopedKey(PREFIX + day, userId)` resolves to `PREFIX`, so a scoped key is
 * still classified by its base rather than waved through for being scoped. The
 * suffix is a date or a streak count and belongs to the same student either way.
 */
function resolveKey(expr: string, src: string, seen = new Set<string>()): Resolved | null {
  const e = expr.trim();
  if (seen.has(e)) return null;
  seen.add(e);

  const literal = /^"([^"]*)"$/.exec(e);
  if (literal) return { keys: [literal[1]], scoped: false };
  if (!/^\w+$/.test(e)) return null;

  const built = new RegExp(`(?:const|let)\\s+${e}\\s*=\\s*scopedKey\\(`).exec(src);
  if (built) {
    const base = argsOf(src, built.index + built[0].length - 1)[0]?.split("+")[0];
    const under = base ? resolveKey(base, src, seen) : null;
    return under ? { keys: under.keys, scoped: true } : null;
  }

  const script = new RegExp(`\\b${e}\\s*=\\s*(?:\\$\\{)?JSON\\.stringify\\((\\w+)\\)`).exec(src);
  if (script) return resolveKey(script[1], src, seen);

  if (CONST_STRINGS.has(e)) return { keys: [...CONST_STRINGS.get(e)!], scoped: false };

  // A parameter: resolved through what its callers hand it, in this file.
  const decl = new RegExp(`function (\\w+)\\(([^)]*\\b${e}\\s*:[^)]*)\\)`).exec(src);
  if (decl) {
    const at = decl[2].split(",").findIndex((p) => new RegExp(`^\\s*${e}\\s*:`).test(p));
    const keys = new Set<string>();
    let scoped = true;
    for (const call of src.matchAll(new RegExp(`\\b${decl[1]}\\(`, "g"))) {
      if (call.index === decl.index + "function ".length) continue;
      const arg = argsOf(src, call.index + call[0].length - 1)[at];
      const under = arg ? resolveKey(arg, src, new Set(seen)) : null;
      if (!under) return null;
      under.keys.forEach((k) => keys.add(k));
      scoped = scoped && under.scoped;
    }
    return keys.size ? { keys: [...keys], scoped } : null;
  }
  return null;
}

/**
 * The storage calls whose key isn't authored anywhere, and why.
 *
 * Two, and they are one thing: lib/store-sweep.ts reads key names back *out of*
 * localStorage and takes the ones a student is finished with, so there is no
 * literal to trace — every name it handles was written by an earlier run of the
 * code classified above. It can only touch keys that already exist, only under
 * the prefix its caller named, and only this account's own; tests/store-sweep
 * .test.ts is what holds it to that last part.
 */
const UNAUTHORED: Record<string, string> = {
  "lib/store-sweep.ts:getItem(key)": "asks its caller about a key name read back out of storage",
  "lib/store-sweep.ts:removeItem(key)": "and removes it — neither name is authored here",
  // Sign out's sweep of the tutor's kept conversations (lib/tutor-store.ts). It
  // has no account id to build a key from, so it removes every name the store
  // already holds under that module's own scoped prefix, and nothing else.
  "lib/tutor-store.ts:removeItem(threadName)": "removes names read back out of storage under the tutor's scoped prefix",
};

/**
 * Per-student keys touched without the account in them, on purpose.
 *
 * Both are the legacy-draft migration in lib/notes-draft.ts, and they are the
 * one place that has to touch the unscoped key: reading it is how a lecture
 * recorded before drafts were scoped gets adopted, and removing it is how it
 * stops being offered to every other account on the machine. The copy it writes
 * *is* scoped, which is the line above these two.
 *
 * Listed per call rather than per file, so the exemption covers the migration
 * and not the screen: a third unscoped touch of the same key in the same file
 * fails, which is what should happen the day somebody adds one.
 */
const DELIBERATELY_UNSCOPED: Record<string, string> = {
  "lib/notes-draft.ts:getItem(DRAFT_KEY)": "adopts a draft written before drafts were scoped",
  "lib/notes-draft.ts:removeItem(DRAFT_KEY)": "and stops showing it to the next account",
};

function storageCalls(): { file: string; call: string; arg: string; src: string }[] {
  const out: { file: string; call: string; arg: string; src: string }[] = [];
  for (const { file, src } of sources()) {
    const s = withoutComments(src);
    for (const m of [...s.matchAll(STORAGE_CALL)]) {
      const arg = argsOf(s, m.index + m[0].length - 1)[0] ?? "";
      out.push({ file, call: `${m[0].split(".")[1]}${arg})`, arg, src: s });
    }
  }
  return out;
}

test("every storage call in the app is one whose key this file has classified", () => {
  const loose: string[] = [];
  for (const c of storageCalls()) {
    if (`${c.file}:${c.call}` in UNAUTHORED) continue;
    const resolved = resolveKey(c.arg, c.src);
    if (!resolved) {
      loose.push(`${c.file}: ${c.call} — can't tell what key this is`);
      continue;
    }
    for (const key of resolved.keys) {
      if (!(key in CLASSIFIED)) loose.push(`${c.file}: ${c.call} uses "${key}", which isn't classified`);
    }
  }
  assert.deepEqual(
    loose,
    [],
    "A key reaching localStorage that CLASSIFIED doesn't name. Add it there and " +
      "decide whose it is — the scan for `stydra…` literals only finds keys that " +
      "follow the naming convention, and this one is the guard that doesn't care.",
  );
});

test("a per-student key reaches storage with the account already in it", () => {
  // The rule the classification exists for, checked at the call rather than at
  // the file: `scopedKey()` being imported somewhere in the file is not the same
  // as this call having gone through it.
  const bare: string[] = [];
  for (const c of storageCalls()) {
    if (`${c.file}:${c.call}` in UNAUTHORED) continue;
    const resolved = resolveKey(c.arg, c.src);
    if (`${c.file}:${c.call}` in DELIBERATELY_UNSCOPED) continue;
    if (!resolved) continue; // the test above is the one that fails for this
    for (const key of resolved.keys) {
      if (CLASSIFIED[key] === "PER_USER" && !resolved.scoped) bare.push(`${c.file}: ${c.call} — "${key}" unscoped`);
    }
  }
  assert.deepEqual(bare, [], "one student's key, written without the account in it");
});

test("the trace finds every storage call and can fail to resolve one", () => {
  // Counted. A resolver that returns something for everything and a scan that
  // finds nothing produce the same clean sweep above.
  const calls = storageCalls();
  assert.ok(calls.length >= 35, `only ${calls.length} storage calls found — the scan stopped matching`);
  assert.ok(new Set(calls.map((c) => c.file)).size >= 13, "the storage calls found are all in a handful of files");
  const keys = new Set(calls.map((c) => `${c.file}:${c.call}`));
  assert.deepEqual(
    [...Object.keys(UNAUTHORED), ...Object.keys(DELIBERATELY_UNSCOPED)].filter((k) => !keys.has(k)),
    [],
    "an exemption above names a call that no longer exists",
  );

  // Each shape, and each way of not being a key.
  assert.deepEqual(resolveKey('"stydra-theme"', ""), { keys: ["stydra-theme"], scoped: false });
  assert.deepEqual(resolveKey("KEY", ""), { keys: ["stydra-pending-pack"], scoped: false });
  assert.deepEqual(resolveKey("k", "const k = scopedKey(PREFIX + day, uid);"), {
    keys: ["stydra-reviewed-"], scoped: true,
  });
  assert.deepEqual(resolveKey("K", "var K=${JSON.stringify(THEME_STORAGE_KEY)},g=1;"), {
    keys: ["stydra-theme"], scoped: false,
  });
  assert.deepEqual(resolveKey("p", 'function f(p: string) {}\nf("stydra-lang");'), {
    keys: ["stydra-lang"], scoped: false,
  });
  for (const nothing of ["whatever", "props.name", "`${a}-${b}`", "k"]) {
    assert.equal(resolveKey(nothing, "const other = scopedKey(KEY, uid);"), null, `${nothing} resolved to a key`);
  }
});

test("signing out doesn't reach for the keys a lecture recording depends on", () => {
  // The other way to fix this was to clear everything on sign-out. It is worse:
  // supabase-js fires SIGNED_OUT when a refresh token expires in a tab that has
  // been open all afternoon, which on /notes is a tab in the middle of
  // recording. Scoping costs nothing and can't destroy fifty minutes of audio
  // that can't be recorded again.
  for (const { file, src } of sources()) {
    if (!src.includes("SIGNED_OUT")) continue;
    assert.ok(
      !/localStorage\.(clear|removeItem)/.test(src),
      `${file} clears app storage on sign-out — see the comment on this test`,
    );
  }
});
