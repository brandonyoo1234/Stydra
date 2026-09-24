/**
 * The demo reads a photo, so no page says it doesn't.
 *
 * `/handwritten-notes-to-flashcards` answered "Do I need an account?" with
 * "for photos, yes", and then told the visitor the demo "takes pasted text
 * only, so it can show you the quality of the cards, not the reading of the
 * page". That was true once. Since 2026-09-07 (tests/try-photo.test.ts) `/try`
 * reads one photographed page with no account at all, and this is the one
 * page where that is the whole question: every search that lands here is
 * "will it read *my* handwriting", and the page answered it by sending the
 * visitor to a signup form to find out something the demo would have shown
 * them free. Its closing ask said the same thing without the word "only": one
 * page is enough to tell, and it costs a free account.
 *
 * Three checks. The premise, so the scan below can't outlive what it protects;
 * a scan of every string a visitor can read for a sentence telling them the
 * demo is text-only; and, on the handwriting page, that the two places it
 * talks about the account say that one page needs none.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, src } from "./source-scan";

/**
 * A sentence telling the reader the demo reads text and nothing else.
 *
 * Narrow on purpose. "The demo takes pasted text" is true — it does — and
 * /powerpoint-to-flashcards says it about a deck, where pasting is the right
 * advice. What is false is the limit: "only", "just", or the demo being
 * unable to read a photo.
 */
const TEXT_ONLY =
  /\b(?:pasted|typed)? ?text only\b|\bonly (?:takes|reads|accepts) (?:pasted |typed )?text\b|\b(?:just|only) (?:pasted|typed) text\b|\b(?:can[’']t|cannot|doesn[’']t|does not|won[’']t) (?:read|take) (?:a |your )?(?:photos?|pictures?|images?)\b|\bnot the reading of the page\b/i;

/** Clauses, split the same way tests/no-account-means-the-demo.test.ts splits them. */
const clauses = (text: string) => text.split(/[.;!?—]/).map((c) => c.trim()).filter(Boolean);

/** Clauses that are about the demo and say it reads text only. */
const textOnly = (text: string) => clauses(text).filter((c) => /\bdemo\b/i.test(c) && TEXT_ONLY.test(c));

/** A clause telling the reader they won't need an account. Same as the no-account test's. */
const NO_ACCOUNT =
  /\bno (account|sign-?up)\b|without (an account|signing up|a sign-?up)|(doesn[’']t|does not|don[’']t|never) (needs?|asks? for|requires?) an account/i;

/** The string literals of a source file, comments removed first. */
const literals = (code: string) =>
  [...withoutComments(code).matchAll(/"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2]);

const PAGE = "app/handwritten-notes-to-flashcards/page.tsx";

test("the demo still reads a photo, with no account — the premise of everything below", () => {
  // If this fails the demo has gone back to text, and the sentences this file
  // forbids are true again. Rewrite the handwriting page's account answer
  // before deleting a check here.
  const route = withoutComments(src("app/api/try/photo/route.ts"));
  assert.match(route, /export async function POST\b/, "/api/try/photo no longer takes a POST");
  assert.doesNotMatch(route, /\brequireAuth\b/, "/api/try/photo asks for an account now");
  assert.match(
    withoutComments(src("app/try/page.tsx")),
    /fetchWithDeadline\(\s*"\/api\/try\/photo"/,
    "/try no longer sends a photo anywhere",
  );
});

test("the check can tell 'the demo takes text' from 'the demo takes text only'", () => {
  assert.deepEqual(
    textOnly("The demo needs no account but takes pasted text only, so it can show you the quality of the cards, not the reading of the page."),
    ["The demo needs no account but takes pasted text only, so it can show you the quality of the cards, not the reading of the page"],
  );
  assert.deepEqual(textOnly("The demo can’t read a photo of your notes."), ["The demo can’t read a photo of your notes"]);
  assert.deepEqual(textOnly("The demo only reads typed text"), ["The demo only reads typed text"]);
  // True sentences, all of them on a page today.
  assert.deepEqual(textOnly("The demo takes pasted text and needs no account at all."), []);
  assert.deepEqual(textOnly("The demo takes pasted text — or a photo of a page — and needs no account at all."), []);
  assert.deepEqual(textOnly("This box reads typed text. Photographing the page is what the full demo does."), []);
});

test("nothing a visitor reads says the demo takes text only", () => {
  const offenders: string[] = [];
  let scanned = 0;
  for (const [file, code] of sources()) {
    // The API's own English sentences never reach a page, and a model prompt
    // that says "text only" is about something else entirely.
    if (file.startsWith("app/api/")) continue;
    for (const text of literals(code)) {
      scanned++;
      for (const clause of textOnly(text)) offenders.push(`${file}: "${clause}"`);
    }
  }
  assert.ok(scanned > 1000, `only ${scanned} strings scanned — the scan lost the source`);
  assert.deepEqual(offenders, [], "the demo reads one photographed page with no account; these say it can't");
});

test("the handwriting page says one page needs no account wherever it asks for one", () => {
  const code = withoutComments(src(PAGE));
  const answer = code.match(/q: "Do I need an account\?",\s*a: "((?:[^"\\]|\\.)*)"/)?.[1];
  assert.ok(answer, `${PAGE} has no "Do I need an account?" answer this test can read`);
  const cta = code.match(/cta: \{[^}]*?body: "((?:[^"\\]|\\.)*)"/)?.[1];
  assert.ok(cta, `${PAGE} has no closing body this test can read`);

  // The question every visitor to this page has is whether one page reads.
  // Both places that bring up the account have to say the demo answers it
  // free, in a clause of its own — "no credit card" beside "free account" is
  // not that sentence.
  for (const [where, text] of [["the account answer", answer], ["the closing ask", cta]] as const) {
    const free = clauses(text).filter((c) => /\bdemo\b/i.test(c) && NO_ACCOUNT.test(c));
    assert.ok(free.length > 0, `${where} never says the demo reads a page with no account: "${text}"`);
  }

  // And the button beside "Photograph a page" says the no-account way in
  // takes a page too, rather than offering to paste text.
  const second = code.match(/secondaryLabel: "((?:[^"\\]|\\.)*)"/)?.[1];
  assert.ok(second, `${PAGE} leaves the second button saying "Or paste text"`);
  assert.match(second, /\b(page|photo)\b/i, `the second button doesn't offer a page: "${second}"`);
  assert.match(second, /\bdemo\b/i, `the second button promises no account without saying it's the demo: "${second}"`);

  // An override the component ignores is the same button as no override.
  const page = withoutComments(src("components/UseCasePage.tsx"));
  assert.equal(page.match(/\{secondaryLabel\}/g)?.length, 2, "UseCasePage doesn't render secondaryLabel on both buttons");
  assert.doesNotMatch(page, /\{hero\.secondary\.label\}/, "a button still reads the table's label past the override");
});
