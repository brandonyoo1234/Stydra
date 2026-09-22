/**
 * The FAQ a visitor reads and the FAQ Google reads.
 *
 * They have to be the same FAQ. Google's FAQPage policy is that the structured
 * data describes content actually on the page; markup that names a question the
 * page does not ask loses the rich result for the site, and a rich result for
 * five questions is five extra lines of the app's own words on a search page it
 * otherwise gets one line of.
 *
 * The landing page used to hold two lists to keep that promise with — five
 * `t("landing.faq.q…")` calls in `app/landing-page.tsx` and a separate
 * `[1, 2, 3, 4, 5]` in `app/page.tsx` — in two files that change for different
 * reasons, with nothing checking they agreed. Now both map over `LANDING_FAQ`,
 * which reads the run off the dictionary. So what is left to check is that the
 * run is whole, that the derivation is honest, and that nobody has quietly
 * started a second list again.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { CHECKOUT_FAQ, LANDING_FAQ } from "../lib/faq";
import en from "../lib/i18n/dictionaries/en";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const FAQ: Record<string, string> = en.landing.faq;

/** What a dotted key is worth in the English dictionary. */
function resolve(key: string): unknown {
  return key.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], en);
}

test("the dictionary's questions and answers come in pairs", () => {
  const numbers = (letter: "q" | "a") =>
    Object.keys(FAQ)
      .map((k) => new RegExp(`^${letter}(\\d+)$`).exec(k)?.[1])
      .filter((n): n is string => n !== undefined)
      .map(Number)
      .sort((x, y) => x - y);

  const questions = numbers("q");
  const answers = numbers("a");

  assert.deepEqual(
    questions,
    answers,
    "A question with no answer — or an answer with no question — is dropped by lib/faq.ts " +
      "rather than shipped half-written, so it silently reaches neither the page nor the " +
      "markup. Add the missing side, or delete the orphan from all ten dictionaries.",
  );

  // Contiguous from 1, because the derivation is the only thing that decides
  // which numbers exist and a gap means somebody deleted a question by hand.
  assert.deepEqual(
    questions,
    questions.map((_, i) => i + 1),
    `The FAQ numbering has a gap: ${questions.join(", ")}. Renumber, so the run stays readable.`,
  );

  // A rich result is worth having; four questions is roughly where it starts.
  assert.ok(questions.length >= 4, `Only ${questions.length} FAQ entries.`);
  assert.deepEqual(
    LANDING_FAQ.map((f) => f.n),
    questions,
    "LANDING_FAQ is not the dictionary's whole run — the page and the markup would both be " +
      "missing an entry the dictionary has.",
  );
});

test("each entry's keys and its words name the same question", () => {
  for (const f of LANDING_FAQ) {
    assert.equal(f.qKey, `landing.faq.q${f.n}`, `entry ${f.n} has the wrong question key`);
    assert.equal(f.aKey, `landing.faq.a${f.n}`, `entry ${f.n} has the wrong answer key`);
    // The two halves of the entry are read out separately — the key for the
    // surface that translates, the words for the surface a crawler reads — so
    // an off-by-one between them would show as a question answering the one
    // before it, on the page, in nine languages.
    assert.equal(resolve(f.qKey), f.q, `${f.qKey} and the English text disagree`);
    assert.equal(resolve(f.aKey), f.a, `${f.aKey} and the English text disagree`);
    assert.ok(f.q.trim() && f.a.trim(), `entry ${f.n} is blank`);
  }
});

test("the payment screen's two questions are still there to repeat", () => {
  // /upgrade shows a subset of the same list, chosen by number in lib/faq.ts.
  // A `find` that misses returns undefined and the subset quietly gets shorter,
  // so a renumbering of the dictionary's questions would take the cancellation
  // answer off the payment screen and nothing else in the suite would notice —
  // the page would still render, with one entry, in ten languages.
  assert.equal(
    CHECKOUT_FAQ.length, 2,
    "CHECKOUT_FAQ has lost an entry. It picks landing FAQ entries by number, so renumbering " +
      "the dictionary's questions silently drops whichever number no longer exists — repoint " +
      "ON_CHECKOUT in lib/faq.ts at the questions about cancelling and about the free plan.",
  );
  for (const f of CHECKOUT_FAQ) {
    assert.ok(
      LANDING_FAQ.some((e) => e.n === f.n && e.qKey === f.qKey && e.aKey === f.aKey),
      `CHECKOUT_FAQ entry ${f.n} is not the LANDING_FAQ entry of that number — two lists again`,
    );
  }
});

test("the FAQ makes no promise about AI training that the privacy notice omits", () => {
  // The marketing page told a student their notes are "never used to train AI
  // models". The binding document said nothing about training at all — the
  // word did not occur in app/privacy/page.tsx — so the only place the promise
  // existed was the page that is not the contract. That is the wrong way round
  // for a claim about a third party's behaviour, and it is the kind of gap
  // that is invisible until someone asks you to stand behind it.
  //
  // One-directional on purpose. Softening the FAQ is the other honest way to
  // close this, and a test that forbids it would be a test insisting on the
  // stronger claim rather than on the two documents agreeing.
  const claiming = Object.entries(FAQ).filter(([k, v]) => /^a\d+$/.test(k) && /\btrain/i.test(v));
  if (claiming.length === 0) return;

  const notice = withoutComments(src("app/privacy/page.tsx"));
  assert.match(
    notice,
    /is not used to train/i,
    `the FAQ promises this and the privacy notice does not say it: ${claiming.map(([k]) => k).join(", ")}`,
  );
});

test("nobody has started a second FAQ list", () => {
  const offenders: string[] = [];
  for (const [rel, raw] of sources()) {
    if (rel === "lib/faq.ts" || rel.startsWith("lib/i18n/dictionaries/")) continue;
    const code = withoutComments(raw);
    // A key written out in full, or the dictionary indexed straight into.
    for (const re of [/["'`]landing\.faq\.[qa]\d/, /\ben\.landing\.faq\s*\[/]) {
      const m = re.exec(code);
      if (m) offenders.push(`${rel}: ${m[0]}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "These name an FAQ entry directly instead of mapping over LANDING_FAQ, which is how the " +
      "page and the structured data came to describe different FAQs:\n" + offenders.join("\n"),
  );
});

test("both landing surfaces map the shared list, and take opposite halves of it", () => {
  const markup = withoutComments(src("app/page.tsx"));
  const page = withoutComments(src("app/landing-page.tsx"));

  for (const [rel, code] of [["app/page.tsx", markup], ["app/landing-page.tsx", page]] as const) {
    assert.ok(
      /import \{[^}]*\bLANDING_FAQ\b[^}]*\} from "@\/lib\/faq"/.test(code) &&
        /\bLANDING_FAQ\.map\(/.test(code),
      `${rel} no longer maps over LANDING_FAQ. Both surfaces have to walk the same list — ` +
        "that is the whole of what keeps them describing the same FAQ.",
    );
  }

  // Crawlers get the server's first render, and the locale switch is
  // client-side, so the markup carries the English words while the page asks
  // `t` for the reader's. Swap the two and the crawler is served dotted keys.
  assert.ok(
    /name: f\.q\b/.test(markup) && /text: f\.a\b/.test(markup),
    "app/page.tsx should put the entry's English words in the FAQPage markup (f.q and f.a), " +
      "not its dotted keys — a crawler has no `t` to resolve them with.",
  );
  // Paired, not merely both present: `q: t(f.aKey)` reads as a page whose five
  // questions are its five answers, and every one of them still resolves.
  assert.ok(
    /\bq: t\(f\.qKey\)/.test(page) && /\ba: t\(f\.aKey\)/.test(page),
    "app/landing-page.tsx should render the entry's keys through `t`, question to question — " +
      "not its English words, which the nine translated locales would read in English.",
  );
});

test("no FAQPage in the tree types its questions into the markup", () => {
  let found = 0;

  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (let i = code.indexOf("mainEntity"); i !== -1; i = code.indexOf("mainEntity", i + 1)) {
      found++;
      const value = code.slice(code.indexOf(":", i) + 1, i + 400).trim();

      assert.ok(
        !value.startsWith("["),
        `The FAQPage at ${rel} lists its questions inline. Map them out of the array the page ` +
          "renders instead, the way components/UseCasePage.tsx does — a question retyped into " +
          "the markup is a question that stops matching the page the first time the copy moves.",
      );

      // Either mapped on the spot, or bound to a name a few lines up that is.
      const named = /^([A-Za-z_$][\w$]*)/.exec(value)?.[1];
      const mapped =
        value.startsWith(".") ||
        /^[\w$.]+\.map\(/.test(value) ||
        (named !== undefined &&
          new RegExp(`const ${named} = [\\w$.]+\\.map\\(`).test(code));
      assert.ok(
        mapped,
        `The FAQPage at ${rel} builds \`mainEntity\` from something that is not a map over a ` +
          `list: ${value.split("\n")[0]}`,
      );
    }
  }

  assert.ok(found >= 3, `Expected the app's three FAQPage blocks; found ${found}.`);
});
