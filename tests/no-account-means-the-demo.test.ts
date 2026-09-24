/**
 * "No account" on a search page means the demo, and says so.
 *
 * `/youtube-to-notes` told Google, in the one sentence a searcher reads before
 * clicking, that it was "free, no credit card, no account needed to try it".
 * The page's headline is pasting a YouTube link, and app/api/extract-youtube
 * opens with `requireAuth` — the link needs a free account, which the page's
 * own hero note already said. What takes no account is `/try`, and `/try`
 * takes pasted text or a photo, never a link. So the student searched for a
 * way to turn a lecture video into notes, was promised it without signing up,
 * and met a signup form at the exact thing they came for.
 *
 * The rule: on a use-case page whose headline names something the demo cannot
 * take, every clause promising "no account" names the demo. Which pages those
 * are is read off `HERO` in components/UseCasePage.tsx rather than listed here
 * — a page whose primary button is `/try` is one where the headline's input
 * really needs no account, and every other page's primary is the signup.
 * `/free-flashcard-maker` is the first kind, which is why its "no account
 * needed to try it" stands.
 *
 * Every string on the page, not only `description`: the snippet is the one
 * that failed, but a card preview or a hero sentence making the same promise
 * is the same broken promise a click later.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { block, sources, src } from "./source-scan";

/** A sentence that tells the reader they won't need an account. */
const NO_ACCOUNT =
  /\bno (account|sign-?up)\b|without (an account|signing up|a sign-?up)|(doesn[’']t|does not|don[’']t|never) (needs?|asks? for|requires?) an account/i;

/** Clauses, so "Free account, no credit card; no account for the demo" is two. */
const clauses = (text: string) => text.split(/[.;!?—]/).map((c) => c.trim()).filter(Boolean);

const broken = (text: string) => clauses(text).filter((c) => NO_ACCOUNT.test(c) && !/\bdemo\b/i.test(c));

/** The `HERO` entry for one input, bounded by its own braces. */
function heroEntry(input: string): string {
  const source = withoutComments(src("components/UseCasePage.tsx"));
  const table = block(source, source.indexOf("= {", source.indexOf("const HERO")) + 2);
  const at = table.indexOf(`${input}: {`);
  assert.ok(at >= 0, `the HERO table has no ${input} entry`);
  return block(table, table.indexOf("{", at));
}

/** True when the page's primary button is the demo, so its input needs no account. */
function demoTakes(input: string): boolean {
  const primary = heroEntry(input).match(/primary:\s*\{\s*href:\s*([^,}]+)/);
  assert.ok(primary, `HERO.${input} has no primary href this test can read`);
  return primary[1].trim() === '"/try"';
}

/** Every page built on UseCasePage, with the input its headline names. */
function useCasePages(): { file: string; input: string; code: string }[] {
  return sources()
    .filter(([file, code]) => file.endsWith("/page.tsx") && code.includes("<UseCasePage"))
    .map(([file, code]) => {
      const bare = withoutComments(code);
      const input = bare.match(/\binput: "(\w+)"/)?.[1];
      assert.ok(input, `${file} renders UseCasePage without an input this test can read`);
      return { file, input, code: bare };
    });
}

test("the check can tell a demo promise from a page promise", () => {
  assert.deepEqual(broken("Free, no credit card, no account needed to try it."), [
    "Free, no credit card, no account needed to try it",
  ]);
  assert.deepEqual(broken("Free account, no credit card; no account for the text demo."), []);
  assert.deepEqual(broken("It never asks for an account. The demo doesn’t need an account."), [
    "It never asks for an account",
  ]);
  assert.deepEqual(broken("Upload it without signing up."), ["Upload it without signing up"]);
});

test("the HERO table still tells the demo's input from the others", () => {
  // The exemption below rests on this split. If every input led with /try the
  // rule would exempt everything; if none did, /free-flashcard-maker's honest
  // snippet would fail.
  assert.equal(demoTakes("text"), true, "HERO.text no longer leads with the demo");
  assert.equal(demoTakes("youtube"), false, "HERO.youtube leads with the demo, which cannot take a link");
  assert.equal(demoTakes("pdf"), false, "HERO.pdf leads with the demo, which cannot take a file");
});

test("a search page promises no account only for the demo", () => {
  const pages = useCasePages();
  assert.ok(pages.length >= 5, `only ${pages.length} UseCasePage routes found — the scan lost some`);
  const offenders: string[] = [];
  for (const { file, input, code } of pages) {
    if (demoTakes(input)) continue;
    for (const [, text] of code.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
      for (const clause of broken(text)) offenders.push(`${file} (${input}): "${clause}"`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "these pages' headlines need a free account (HERO's primary button is the signup), " +
      "so a bare \"no account\" promises the thing the page is about without one. Say it is the demo.",
  );
});
