/**
 * The demo only promises to carry a pack through signup when it can.
 *
 * /try is the one screen a stranger reaches before they trust this product, and
 * the sentence under the cards — "create a free account and this pack lands in
 * your library" — is the whole pitch. It rests on one `localStorage.setItem`,
 * because the pack has no account to belong to yet, and that write is refused
 * more often than the copy admits: this app's students arrive through a link in
 * a TikTok profile, which opens in the app's own webview, and a webview is
 * exactly where storage is partitioned, ephemeral, or off.
 *
 * Under a `savePendingPack` that returned nothing, every one of those visitors
 * read the promise, made an account, and landed on /claim with nothing to
 * claim — which sends them to an empty /upload form. The cards they watched
 * being built are gone by then, and so is the reason they signed up.
 *
 * So this file holds two things: that the write reports honestly, and that the
 * screen says something different when it comes back false.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { savePendingPack, readPendingPack } from "../lib/pending-pack";
import { flashcardsAsText, type Flashcard } from "../lib/pack-shape";
import { signupPath } from "../lib/auth-intent";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";

const CARDS: Flashcard[] = [
  { question: "What splits water in photosynthesis?", answer: "Photolysis, in the thylakoid." },
  { question: "Where does the Calvin cycle run?", answer: "The stroma." },
];

const PACK = { title: "Photosynthesis", flashcards: CARDS };

/** The store as a browser that works: writes land, reads give them back. */
function workingStorage(): Map<string, string> {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  return store;
}

beforeEach(workingStorage);

// ── what the write reports ────────────────────────────────────────────────

test("a pack that landed reports that it landed", () => {
  assert.equal(savePendingPack(PACK), true);
  // Not just the boolean: true has to mean the thing /claim reads is there.
  assert.equal(readPendingPack(new Date(Date.now() + 30_000).toISOString())?.title, "Photosynthesis");
});

test("a browser that refuses the write says so instead of throwing", () => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {},
  };
  // Both halves matter and they are not the same claim. Throwing would take
  // the demo's result panel down with it, so the old catch has to stay; what
  // is new is that the caller can tell the difference.
  let answer: boolean | undefined;
  assert.doesNotThrow(() => {
    answer = savePendingPack(PACK);
  });
  assert.equal(answer, false);
});

test("a browser that refuses to be read at all says so", () => {
  // The other shape of the same refusal: an iframe or a private window where
  // touching `localStorage` raises before any method is called.
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {},
    removeItem() {},
  };
  assert.equal(savePendingPack(PACK), false);
});

test("a store that takes the write and forgets it is not a store", () => {
  // The in-app webview. Nothing throws — `setItem` returns, the page carries
  // on — and the value is not there on the next read. This is the case the
  // read-back exists for, and the only one the old code could never have
  // noticed: it is indistinguishable from success until /claim, at which point
  // the visitor has already made the account and the cards are gone.
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem() {},
    removeItem() {},
  };
  assert.equal(savePendingPack(PACK), false);
});

test("a store that truncates the write is not a store either", () => {
  // A quota that accepts a short write and clips a long one, which is a real
  // Safari behaviour on a full disk. What comes back parses as JSON right up
  // until it doesn't, and a half-written pack is a pack.
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => "{\"title\":\"Photosynthesis\"",
    setItem() {},
    removeItem() {},
  };
  assert.equal(savePendingPack(PACK), false);
});

test("a pack with nothing in it was never carried, and says so", () => {
  const store = workingStorage();
  assert.equal(savePendingPack({ title: "Photosynthesis", flashcards: [] }), false);
  assert.equal(savePendingPack({ title: "", flashcards: CARDS }), false);
  assert.equal(store.size, 0, "an empty pack reached storage");
});

// ── what the visitor can take with them ───────────────────────────────────

test("the copied text carries every card, question above answer", () => {
  const text = flashcardsAsText("Photosynthesis", CARDS);
  for (const card of CARDS) {
    assert.ok(text.includes(`${card.question}\n${card.answer}`), `${card.question} lost its answer`);
  }
});

test("the copy opens with the pack's name", () => {
  assert.ok(flashcardsAsText("Photosynthesis", CARDS).startsWith("Photosynthesis\n"));
});

test("a pack with no name doesn't open on a blank line", () => {
  // /try always has a title to pass — `upload.untitledPack` if the stream's
  // title line was malformed — but a leading newline in somebody's notes app
  // is the kind of thing that survives for years because nobody reports it.
  const text = flashcardsAsText("", CARDS);
  assert.ok(!text.startsWith("\n"));
  assert.ok(text.startsWith(CARDS[0].question));
});

test("cards are separated, so a paste isn't one paragraph", () => {
  const text = flashcardsAsText("Photosynthesis", CARDS);
  assert.ok(
    text.includes(`${CARDS[0].answer}\n\n${CARDS[1].question}`),
    "one card runs straight into the next",
  );
});

test("nothing is numbered or labelled", () => {
  // This is what a student pastes back into /upload, where a "Q:" on every
  // other line is material the generator has to read past. It is also the
  // difference between text that looks like notes and text that looks like a
  // export from something.
  const text = flashcardsAsText("Photosynthesis", CARDS);
  assert.doesNotMatch(text, /^\s*(\d+[.)]|Q:|A:)/m);
});

// ── what the screen says ──────────────────────────────────────────────────

const DEMO = withoutComments(src("app/try/page.tsx"));

/**
 * The state the page keeps the stash's answer in, found by the write itself.
 *
 * PREMISE CHANGED, in how the flag is FOUND and not in what is then required
 * of it. This used to match only the inline form,
 * `setCarryBlocked(!savePendingPack({…}))`. The write now goes through a named
 * local because the same answer decides a second thing: a pack that reached
 * storage means the pasted draft behind it has been consumed and its own key
 * can be dropped (lib/pending-notes.ts). Both shapes read the return value,
 * which is the whole of what this rule is about — a stash whose answer is
 * thrown away is a promise made without checking — so both are accepted, and
 * everything downstream of here is unchanged.
 */
function blockedFlag(): string {
  const inline = /set(\w+)\(\s*!savePendingPack\(/.exec(DEMO);
  const viaLocal = /const (\w+) = savePendingPack\([\s\S]{0,300}?set(\w+)\(!\1\)/.exec(DEMO);
  const name = inline?.[1] ?? viaLocal?.[2];
  assert.ok(name, "the demo stashes the pack without reading whether the stash worked");
  const held = new RegExp(`const \\[(\\w+), set${name}\\] = useState`).exec(DEMO);
  assert.ok(held, `set${name} writes to somewhere this page never reads`);
  return held[1];
}

/**
 * Everything the save panel renders when the browser wouldn't hold the pack.
 *
 * All of the flag's branches joined rather than one of them, because the panel
 * changes in two places — the sentence and the buttons — and which of those a
 * given assertion belongs to is not something a test should have to know. What
 * matters is that the visitor who is told the carry failed can see the way out
 * from where they are standing.
 */
function blockedBranches(): string {
  const flag = blockedFlag();
  const found = [...DEMO.matchAll(new RegExp(`\\b${flag} \\? \\(`, "g"))].map((m) => {
    const end = DEMO.indexOf(") : (", m.index);
    assert.ok(end > m.index, `a \`${flag}\` branch never closes`);
    return DEMO.slice(m.index, end);
  });
  assert.ok(found.length > 0, "the save panel has no branch for a pack the browser refused");
  return found.join("\n");
}

test("the promise is not made when the browser refused to keep it", () => {
  const blocked = blockedFlag();
  // The body of the panel is the sentence in question, and both readings have
  // to be present: the promise for the ordinary visitor, and something else
  // for the one it isn't true for. A page that simply deleted the promise
  // would pass a test that only looked for the warning.
  assert.match(DEMO, /t\("growth\.try\.saveBody"\)/, "the demo stopped making the offer at all");
  assert.match(
    DEMO,
    new RegExp(`${blocked}[\\s\\S]{0,400}t\\("growth\\.try\\.carryBlocked"\\)`),
    "the panel says the pack will be carried whether or not it was",
  );
  // Announced. It replaces a line already on screen rather than appearing as
  // a new region, so nothing else would tell a screen-reader user that the
  // sentence they just heard has been withdrawn.
  const alert = DEMO.indexOf('t("growth.try.carryBlocked")');
  assert.match(
    DEMO.slice(Math.max(0, alert - 400), alert),
    /role="alert"/,
    "the warning that replaces the promise is never announced",
  );
});

test("the visitor whose pack can't be carried is given a way to take it", () => {
  const branch = blockedBranches();
  const copy = /async function (\w+)\(\)[\s\S]{0,300}setCopied,\s*\(await copyText\(/.exec(DEMO);
  assert.ok(copy, "the demo has no copy button that reports whether it worked");
  assert.match(
    branch, new RegExp(`\\b${copy[1]}\\(\\)`),
    "the panel warns that the pack won't be carried and offers nothing to do about it",
  );
  // And of the cards on screen, found by the list the panel is rendering
  // rather than by name. What the button hands over has to be the pack the
  // visitor just watched appear — a copy built from an empty list, or from the
  // notes they pasted, is a button that reports success and gives them
  // nothing, which is this whole defect again one step further down.
  const rendered = /\{(\w+)\.map\(\(card, \w+\) =>/.exec(DEMO);
  assert.ok(rendered, "the demo stopped rendering its cards from a list");
  assert.match(
    DEMO,
    new RegExp(`flashcardsAsText\\([\\s\\S]*?,\\s*${rendered[1]}\\)`),
    `the copy is not built from \`${rendered[1]}\`, which is what is on screen`,
  );
});

test("the copy button cannot say it worked when it didn't", () => {
  // lib/clipboard.ts returns a boolean precisely so a button can't claim a
  // copy that an insecure origin or an unfocused document refused — and this
  // is the button where that matters most, because it is the visitor's only
  // remaining copy of the pack.
  assert.match(blockedBranches(), /t\("pack\.copyFailed"\)/);
});

test("the visitor who lost the pack can still hand it to a friend, without spending their copy", () => {
  // The send control lived only in the arm where the carry worked, so the one
  // person who couldn't pass the cards on was the one whose browser had just
  // refused to keep them — and what it hands over is built from the cards on
  // screen, which a refused write has no bearing on.
  const branch = blockedBranches();
  const send = /onClick=\{\(\) => void (\w+)\(\)\}/g;
  const called = [...branch.matchAll(send)].map((m) => m[1]);
  const copy = /async function (\w+)\(\)[\s\S]{0,300}setCopied,\s*\(await copyText\(/.exec(DEMO);
  assert.ok(copy, "the demo has no copy button that reports whether it worked");
  const handover = called.filter((name) => name !== copy[1]);
  assert.equal(handover.length, 1, "the blocked panel offers no way to send the pack on, or offers two");

  // And it opens the sheet rather than the clipboard. This is the whole of why
  // it is a second function and not the one the other arm calls: the panel
  // above has just told this visitor to copy the cards and paste them into
  // /upload after signing up, and `shareCards` ends in
  // `copyText(text + url)` — so a press on a browser with no sheet would
  // replace the pack in their clipboard with the same cards plus a
  // `?utm_source=demo_share` link, landing a marketing URL in the middle of
  // the paste. The clipboard here is the only surviving copy of the pack.
  const body = new RegExp(`async function ${handover[0]}\\(\\)[\\s\\S]*?\\n  \\}`).exec(DEMO);
  assert.ok(body, `${handover[0]} is not a function this page declares`);
  assert.match(body[0], /navigator\.share\(/, `${handover[0]} never opens a share sheet`);
  assert.doesNotMatch(
    body[0], /copyText\(/,
    `${handover[0]} writes the clipboard, which is holding this visitor's only copy of the pack`,
  );

  // Which means it must not be offered where there is no sheet, or it is a
  // button that can only fail. Gated on the answer this page actually asked
  // for — found by the question, not by the name — because `{true && (` reads
  // as a gate and is not one.
  const asked = /set(\w+)\(typeof navigator\.share === "function"\)/.exec(DEMO);
  assert.ok(asked, "the page never asks whether this browser has a share sheet");
  const held = new RegExp(`const \\[(\\w+), set${asked[1]}\\] = useState`).exec(DEMO);
  assert.ok(held, `set${asked[1]} writes to somewhere this page never reads`);
  assert.match(
    branch, new RegExp(`\\{${held[1]} && \\([\\s\\S]{0,600}${handover[0]}\\(\\)`),
    `${handover[0]} is offered unconditionally, including where no sheet exists`,
  );
});

test("a pack that was never stashed is not sent to /claim to be collected", () => {
  // /claim reads the stash and, finding nothing, replaces to /upload. Sending
  // this visitor there is the same walk to an empty form the warning exists to
  // prevent, with an account created on the way.
  assert.doesNotMatch(blockedBranches(), /\/claim/);
  assert.match(blockedBranches(), NAMED_HREF, "the account stopped being offered at all");
});

/**
 * The one place /claim sends somebody who signed up for a pack and arrived
 * without one, read off /claim rather than written down here.
 *
 * Two screens answer the same question — the pack didn't survive, now what —
 * and only one of them had an answer. Deriving it is what makes them one
 * answer instead of two strings that agree until somebody edits one.
 */
function emptyHandedDestination(): string {
  const claim = withoutComments(src("app/claim/page.tsx"));
  const branch = /if \(!pending\) \{[\s\S]*?\n {6}\}/.exec(claim);
  assert.ok(branch, "the branch for an account with nothing to claim is gone");
  const sent = [...branch[0].matchAll(/\bland\(\s*\w+,\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(sent.length > 0, "/claim no longer sends the empty-handed visitor anywhere nameable");
  // The last of them, because "nothing to claim" is more than one situation
  // now: an account holding a pack the age rule says isn't theirs is told
  // something else and offered a copy of it, and an account that already
  // claimed here goes back to the pack it claimed. What this demo knows is
  // that the carry genuinely didn't happen, and that is the fallback exit.
  return sent[sent.length - 1];
}

/**
 * What the blocked panel's account button opens: the name it uses, and the
 * destination that name carries.
 *
 * Both halves, because either one alone passes while the pair is broken — a
 * const pointing at the right place that no button uses, or a button pointing
 * at a const that was repointed.
 */
/**
 * `href={NAME}`, and `href={carry(NAME)}` too.
 *
 * The wrapper is lib/use-campaign-carry.ts putting the advert's parameters back
 * on a link that leaves /try — see its docblock; without it the campaign
 * survives the hop to /auth only inside localStorage, which is the one thing a
 * webview can refuse. It changes nothing this file is about: the button still
 * names a constant, and the constant is still resolved and round-tripped
 * below. Reading through it, rather than accepting any expression, is what
 * keeps "the account offer names its destination inline again" a real failure.
 */
const NAMED_HREF = /href=\{(?:carry\((\w+)\)|(\w+))\}/;

function blockedSignup(): { name: string; carries: string } {
  const found = NAMED_HREF.exec(blockedBranches());
  const href = found && [found[0], found[1] ?? found[2]];
  assert.ok(href, "the account offer names its destination inline again");
  const decl = new RegExp(`const ${href[1]} = signupPath\\("([^"]+)"\\)`).exec(DEMO);
  assert.ok(decl, `${href[1]} is not a vetted /auth destination this page writes down`);
  // The encoding is half the assertion: `?carry=lost` is a query inside a
  // query inside a query — /auth's `redirect`, then onboarding's `next` — and
  // pasted in raw at any step it is read as the outer page's own parameter and
  // dropped. The visitor lands on the bare form again with the sentence that
  // explains it missing. tests/claim-empty-handed.test.ts holds the second hop.
  //
  // `signupPath` is what does that encoding now, so the honest check is to run
  // the destination the page names back through it and read the link apart
  // again — a page that stops encoding, or a `signupPath` that does, both come
  // back as a `redirect` that has lost everything after the `?`.
  const link = new URL(signupPath(decl[1]), "https://stydra.app");
  const carries = link.searchParams.get("redirect");
  assert.ok(carries, `${href[1]} is an /auth link with no destination left in it`);
  assert.equal(carries, decl[1], `${href[1]} drops ${decl[1]} on the way into the link`);
  return { name: href[1], carries };
}

test("the demo, which knew first, sends them where /claim would have", () => {
  // The sentence above this button is `growth.try.carryBlocked`: "Copy your
  // cards first … create your free account, then paste them straight in."
  // The button went to a bare /auth, which per lib/safe-path.ts opens
  // /onboarding and then the dashboard — no paste box, and no word about the
  // cards this page had told them to copy a moment earlier.
  //
  // /claim reaches the screen that finishes that sentence, and `upload.carryLost`
  // names "the cards you copied" outright. It was written for this visitor and
  // reachable by everyone except them: /claim discovers the carry failed after
  // the account exists, and this page knows before it. Knowing earlier is not a
  // reason to say less.
  assert.equal(
    blockedSignup().carries, emptyHandedDestination(),
    "the demo and /claim disagree about where a lost pack is rebuilt",
  );
});

test("only the visitor who lost the pack is sent to be told they lost it", () => {
  // The rest of the page keeps its plain /auth links, and should: the nav's
  // "Log in" is for an account that already exists, and the daily-cap CTA is
  // shown when there is no pack at all. A destination that explains a loss is
  // wrong for both — see the exemptions in tests/auth-return.test.ts.
  const { name } = blockedSignup();
  assert.equal(
    DEMO.match(new RegExp(`\\b${name}\\b`, "g"))?.length, 2,
    `${name} is offered somewhere other than the panel that knows the carry failed`,
  );
});

// ── the sentence at the other end of the signup ────────────────────────────

/**
 * "Check your email to confirm your account", and what it must not add to
 * that.
 *
 * This is the last thing /auth says to somebody who came from /try, and it is
 * said after the browser has already been asked to hold the pack — the stash
 * write happened on the demo, before they got here, and /auth never learns
 * whether it worked. So this screen is in no position to promise a pack is
 * waiting: the visitor whose browser refused the write was told on the demo to
 * copy their cards, and a promise here would withdraw that warning at the exact
 * moment they are about to close the tab and open a mail app.
 *
 * The audience makes it worse rather than better. Confirmation arrives by
 * email, and an email opened on another device — or, on this app's traffic, in
 * a webview whose storage is partitioned — has no stash to find whatever
 * happened on the demo. The honest sentence is the short one.
 */
test("the confirm-your-email message promises nothing about the pack", () => {
  const message = en.auth.checkEmail;
  for (const word of ["pack", "flashcard", "card", "librar", "wait", "saved"]) {
    assert.doesNotMatch(message.toLowerCase(), new RegExp(word),
      `"${message}" tells a visitor the pack is safe, and this screen cannot know that`);
  }
  // And the screen says it by that key — a literal sentence here would be
  // English on a page that ships in ten languages, and outside this check.
  assert.match(withoutComments(src("app/auth/page.tsx")), /setMessage\(t\("auth\.checkEmail"\)\)/);
});
