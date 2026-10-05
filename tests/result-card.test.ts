/**
 * The quiz result card: what a stranger can put on it, what it can draw, and
 * the one ordering the share button cannot survive getting wrong.
 *
 * Three rules, and each of them fails silently:
 *
 * 1. Two integers in, clamped, and nothing else. app/api/og/result is public
 *    and the picture carries our name, so anything the route accepts is
 *    something anybody holding the URL can put on a picture under our brand. A
 *    pack title is the obvious thing to add and the thing this file refuses:
 *    it is free text.
 * 2. Everything drawn is ASCII, and every element with more than one child says
 *    how to lay them out. No font is loaded (see lib/og-card.tsx), so anything
 *    outside the built-in face is tofu; and Satori throws on a multi-child
 *    element with no `display` — at request time, inside a stream that has
 *    already answered 200, so the student's share goes out with no picture and
 *    nothing on our side says so.
 * 3. `navigator.share` is reached with nothing awaited first. A share sheet
 *    opens only from inside the tap that asked for it, and the tap is spent at
 *    the first await. A desktop never shows the failure; a phone throws
 *    NotAllowedError, and the phone is the only place this button is for.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidElement, type ReactElement, type ReactNode } from "react";

import {
  RESULT_CARD_CACHE,
  RESULT_CARD_MAX,
  RESULT_CARD_SIZE,
  resultCardFits,
  resultCardPath,
  resultCardScore,
  resultCardWords,
  resultShareUrl,
} from "../lib/result-card";
import { ResultCard } from "../lib/og-card";
import { block, closeParen, skipString, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Printable ASCII — the only range the renderer's built-in face is sure to have. */
const ASCII = /^[\x20-\x7E]+$/;

// ── What a URL can ask for ─────────────────────────────────────────────────

test("whatever s and n a URL carries, the card draws 0 <= score <= total <= the cap", () => {
  // Every spelling of "not a small whole number" a hand-edited link can hold,
  // crossed with every small one either side of the range.
  const raw: (string | null)[] = [
    null, "", " 7", "7 ", "7.5", "-3", "1e3", "0x10", "+4", "abc", "Infinity", "NaN",
    "99999999999999999999999", "٣",
    ...Array.from({ length: RESULT_CARD_MAX + 13 }, (_, i) => String(i - 2)),
  ];
  for (const s of raw) {
    for (const n of raw) {
      const { score, total } = resultCardScore(s, n);
      const asked = `s=${JSON.stringify(s)} n=${JSON.stringify(n)}`;
      assert.ok(Number.isInteger(score) && Number.isInteger(total), `${asked} drew ${score}/${total}`);
      assert.ok(total >= 1 && total <= RESULT_CARD_MAX, `${asked} drew a total of ${total}`);
      assert.ok(score >= 0 && score <= total, `${asked} drew ${score}/${total}`);
    }
  }
});

test("an honest result comes back exactly, by the address the screen asks for", () => {
  for (let n = 1; n <= RESULT_CARD_MAX; n++) {
    for (let s = 0; s <= n; s++) {
      assert.equal(resultCardFits(n), true, `a ${n}-question quiz gets no card`);
      const query = new URLSearchParams(resultCardPath(s, n).split("?")[1]);
      assert.deepEqual(
        resultCardScore(query.get("s"), query.get("n")),
        { score: s, total: n },
        `the screen asks for ${s}/${n} and the route would draw something else`,
      );
    }
  }
  // Out of range is pinned, not refused — see `resultCardScore`.
  assert.deepEqual(resultCardScore("12", "10"), { score: 10, total: 10 });
  assert.deepEqual(resultCardScore("3", "0"), { score: 1, total: 1 });
  assert.deepEqual(resultCardScore("3", "500"), { score: 3, total: RESULT_CARD_MAX });
  assert.deepEqual(resultCardScore(null, null), { score: 0, total: 1 });
  // And the screen doesn't ask for a card that would be pinned: past the cap
  // the picture would say a different number from the screen under it.
  for (const total of [0, -1, 7.5, RESULT_CARD_MAX + 1, Number.NaN]) {
    assert.equal(resultCardFits(total), false, `a total of ${total} would be drawn as something else`);
  }
});

test("the route reads s and n, and nothing else a URL could carry", () => {
  const code = withoutComments(src("app/api/og/result/route.tsx"));
  const read = [...code.matchAll(/\.get\(\s*"([^"]*)"\s*\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(read, ["n", "s"], "the card now reads a parameter a stranger can fill with anything");
  assert.doesNotMatch(code, /\.(getAll|entries|keys|values|forEach|toString)\(/, "the route reads the query as a whole");
  assert.doesNotMatch(code, /\btitle\b/i, "a title is free text, drawn under our name");
  assert.match(code, /resultCardScore\(params\.get\("s"\), params\.get\("n"\)\)/, "the two numbers are no longer clamped");
  assert.match(code, /<ResultCard score=\{score\} total=\{total\} \/>/, "the card is handed something besides the clamped pair");
  // The palette belongs to lib/og-card.tsx; a colour here is a second copy.
  assert.doesNotMatch(code, /#[0-9a-f]{3,8}\b/i);
});

test("the card is cached as the fixed picture it is", () => {
  const code = withoutComments(src("app/api/og/result/route.tsx"));
  assert.equal(RESULT_CARD_CACHE, "public, max-age=31536000, immutable");
  assert.match(code, /"Cache-Control":\s*RESULT_CARD_CACHE/, "ImageResponse's own max-age=0 is back");
  assert.deepEqual({ ...RESULT_CARD_SIZE }, { width: 1080, height: 1920 });
  assert.match(code, /\.\.\.RESULT_CARD_SIZE/);
});

// ── What the card draws ────────────────────────────────────────────────────

type Drawn = ReactElement<{ style?: Record<string, unknown>; children?: ReactNode }>;

/** Every element in the tree, and every text leaf, depth first. */
function walk(node: ReactNode, element: (el: Drawn) => void, text: (leaf: unknown) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, element, text);
    return;
  }
  if (isValidElement(node)) {
    const el = node as Drawn;
    element(el);
    walk(el.props.children, element, text);
    return;
  }
  if (node === null || node === undefined || node === false || node === true) return;
  text(node);
}

/** The children Satori counts: what is left once the nothing-values are gone. */
function childCount(children: ReactNode): number {
  return [children].flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true && c !== "").length;
}

/** Enough results to reach both score sizes, both ends of the bar and the cap. */
const SAMPLES: [number, number][] = [[0, 1], [1, 1], [0, 10], [7, 10], [9, 10], [10, 10], [3, 7], [49, 50], [50, 50]];

test("every word the card can draw is printable ASCII", () => {
  for (let n = 1; n <= RESULT_CARD_MAX; n++) {
    for (let s = 0; s <= n; s++) {
      for (const [key, word] of Object.entries(resultCardWords(s, n))) {
        assert.match(word, ASCII, `${key} for ${s}/${n} is ${JSON.stringify(word)}`);
      }
    }
  }
});

test("the card draws its words and nothing else, each laid out explicitly", () => {
  // The words are a function of the two integers and nothing else, so the
  // only way free text reaches the picture is the card writing some itself.
  assert.equal(resultCardWords.length, 2, "the card's words take something besides the score and total");
  for (const [score, total] of SAMPLES) {
    const words = new Set<string>(Object.values(resultCardWords(score, total)));
    const drawn: unknown[] = [];
    const bare: string[] = [];
    walk(
      ResultCard({ score, total }),
      (el) => {
        const children = childCount(el.props.children);
        if (children > 1 && el.props.style?.display === undefined) {
          bare.push(`<${String(el.type)}> with ${children} children`);
        }
      },
      (leaf) => drawn.push(leaf),
    );
    assert.deepEqual(bare, [], `${score}/${total}: Satori throws on these, inside a 200`);
    for (const leaf of drawn) {
      assert.equal(typeof leaf, "string", `${score}/${total}: the card draws ${JSON.stringify(leaf)} of its own`);
      assert.match(leaf as string, ASCII, `${score}/${total}: ${JSON.stringify(leaf)} is not ASCII`);
      assert.ok(words.has(leaf as string), `${score}/${total}: ${JSON.stringify(leaf)} is not one of the card's words`);
    }
    assert.deepEqual(new Set(drawn), words, `${score}/${total}: a word the card is meant to carry is not on it`);
  }
});

test("the card sends a friend to the demo, tagged as a shared result", () => {
  const url = new URL(resultShareUrl("https://example.test", "en"));
  assert.equal(url.pathname, "/try");
  assert.equal(url.searchParams.get("utm_source"), "quiz_result");
  assert.equal(url.searchParams.get("utm_medium"), "share");
  // And the address printed on the card is the same page.
  assert.match(resultCardWords(7, 10).host, /\/try$/);
});

test("a result from a pack its owner already shared sends the friend to that pack, and from any other to the demo", () => {
  const ORIGIN = "https://example.test";
  const demo = `${ORIGIN}/try?utm_source=quiz_result&utm_medium=share`;
  // A private pack — no id, a null one, an empty one — is the demo link, to the byte.
  assert.equal(resultShareUrl(ORIGIN, "en"), demo);
  assert.equal(resultShareUrl(ORIGIN, "en", null), demo);
  assert.equal(resultShareUrl(ORIGIN, "en", undefined), demo);
  assert.equal(resultShareUrl(ORIGIN, "en", ""), demo, "an empty share id linked to /share/ with nothing after it");
  assert.equal(resultShareUrl(ORIGIN, "ko", null), `${demo}&lang=ko`);
  assert.equal(resultShareUrl(ORIGIN, "ko", ""), `${demo}&lang=ko`);

  // A shared one is its public page, behind the same tags.
  assert.equal(
    resultShareUrl(ORIGIN, "en", "abcdefghjkmn"),
    `${ORIGIN}/share/abcdefghjkmn?utm_source=quiz_result&utm_medium=share`,
  );
  for (const locale of ["en", "ko"] as const) {
    const url = new URL(resultShareUrl(ORIGIN, locale, "abcdefghjkmn"));
    assert.equal(url.origin, ORIGIN);
    assert.equal(url.pathname, "/share/abcdefghjkmn", locale);
    assert.equal(url.searchParams.get("utm_source"), "quiz_result", `${locale}: the shared-result tag is gone`);
    assert.equal(url.searchParams.get("utm_medium"), "share", `${locale}: the shared-result tag is gone`);
    assert.equal(url.searchParams.get("lang"), locale === "en" ? null : "ko", `${locale}: the sharer's language`);
  }

  // The id is one path segment whatever is in it: it cannot open a second
  // segment, a query of its own, or a fragment that swallows the tags.
  const odd = new URL(resultShareUrl(ORIGIN, "ko", "a/b?c=d#e f"));
  assert.equal(odd.pathname, "/share/a%2Fb%3Fc%3Dd%23e%20f");
  assert.equal(odd.hash, "");
  assert.deepEqual([...odd.searchParams.keys()], ["utm_source", "utm_medium", "lang"]);
});

test("the quiz reads the pack's share id on the read it already makes, hands it to the link, and never asks for one", () => {
  const code = withoutComments(src(PAGE));
  // One packs read, as before, with the one column more.
  assert.deepEqual(code.match(/\.from\("packs"\)/g), ['.from("packs")'], "the quiz reads packs more than once, or not at all");
  assert.match(code, /\.from\("packs"\)\.select\("id, title, flashcards, share_id"\)\.eq\("id", packId\)\.single\(\)/);
  assert.match(code, /share_id: string \| null;/);
  // Only an id that is already there: nothing on this screen makes a pack public.
  assert.equal(code.match(/share_id/g)?.length, 3, "share_id is named somewhere other than the type, the select and the link");
  assert.doesNotMatch(code, /\/api\/share|shareIdFor|createShare/, "the quiz screen asks for a share id");
});

// ── The share button ───────────────────────────────────────────────────────

const PAGE = "app/quiz/[id]/page.tsx";

/** The body of `function shareResult`, and whether it was declared async. */
function shareHandler(): { body: string; isAsync: boolean } {
  const code = withoutComments(src(PAGE));
  const at = code.indexOf("function shareResult(");
  assert.notEqual(at, -1, `${PAGE} no longer has shareResult`);
  const open = code.indexOf("{", closeParen(code, code.indexOf("(", at)));
  return { body: block(code, open), isAsync: /\basync\s+$/.test(code.slice(Math.max(0, at - 12), at)) };
}

/**
 * What `at` sits inside, reading from the start of `body`: each bracket still
 * open there, and whether it opens a callback — a call's argument list, or an
 * arrow's body. Strings are stepped over.
 */
function enclosing(body: string, at: number): { bracket: string; callback: boolean }[] {
  const open: { bracket: string; callback: boolean }[] = [];
  for (let i = 0; i < at; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(body, i); continue; }
    if (c === "(") open.push({ bracket: c, callback: true });
    else if (c === "{") open.push({ bracket: c, callback: /=>\s*$/.test(body.slice(0, i)) });
    else if (c === ")" || c === "}") open.pop();
  }
  return open;
}

test("the share handler reaches navigator.share with nothing awaited first", () => {
  const { body, isAsync } = shareHandler();
  assert.equal(isAsync, false, "shareResult is async again — the first await spends the tap the sheet needs");
  assert.doesNotMatch(body, /\bawait\b/, "shareResult awaits something");

  const calls = [...body.matchAll(/navigator\.share\(/g)].map((m) => m.index);
  assert.ok(calls.length > 0, "shareResult no longer opens a share sheet");
  for (const at of calls) {
    // Everything but the handler's own brace. A `.then(() => navigator.share())`
    // or a `queueMicrotask(...)` has no await in it and runs after the tap all
    // the same.
    const inside = enclosing(body, at).slice(1);
    assert.deepEqual(
      inside.filter((b) => b.callback),
      [],
      `navigator.share is called from inside a callback: "${body.slice(Math.max(0, at - 60), at + 20)}"`,
    );
  }

  // The fallback is for a browser with no sheet, decided before one is opened.
  // A copy chained after a sheet that refused runs outside the tap, and the
  // clipboard refuses that as well.
  assert.doesNotMatch(body.slice(calls[0]), /copyText\(/, "a failed share falls through to a copy that cannot succeed");
  assert.match(body, /AbortError/, "a cancelled sheet is reported as a failure");
  assert.match(body, /resultShareUrl\(window\.location\.origin, locale, pack\?\.share_id\)/);
});

test("the card is a file before the press, and only where the sheet takes one", () => {
  const code = withoutComments(src(PAGE));
  const { body } = shareHandler();
  assert.match(body, /navigator\.share\(\{ files: \[cardFile\]/, "the primed card is never handed to the sheet");
  assert.doesNotMatch(body, /\bfetch\w*\(|\.blob\(|new File\(/, "the card is fetched inside the tap");
  assert.match(code, /const cardPath = finished && resultCardFits\(result\.total\) \? resultCardPath\(result\.score, result\.total\) : null;/);
  assert.match(code, /fetchWithDeadline\(cardPath,/);
  assert.match(code, /new File\(\[blob\], RESULT_CARD_FILENAME, \{ type: "image\/png" \}\)/);
  assert.match(code, /navigator\.canShare\?\.\(\{ files: \[file\] \}\)/, "a card is kept where the sheet cannot take a file");
  // A retake leaves the last card in state; it goes out only under its own score.
  assert.match(code, /resultCard\.path === cardPath \? resultCard\.file : null/);
});
