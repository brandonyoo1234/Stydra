/**
 * The step between building a pack and being someone this app can reach again.
 *
 * Rating one card is not a nicety in this product, it is the hinge the whole
 * retention loop turns on, and nothing else in the codebase says so in one
 * place. Three facts make it load-bearing:
 *
 *   • The daily cron's due count is built from `card_progress` and nothing
 *     else (app/api/cron/reminders/route.ts, `dueCounts`). An account that has
 *     never rated a card has no rows there and nothing is ever due.
 *   • The nudge written for exactly that account, `activationPack`, is capped
 *     at ACTIVATION_WITHIN_DAYS (lib/reminder-queue.ts). Past that window it
 *     returns null, and `noPackNudge` refuses anyone who holds a pack — so the
 *     account falls into no branch at all and is counted as `skippedNoDue`
 *     every night for the life of the account.
 *   • The only push ask in the app is drawn on a session summary and nowhere
 *     else (components/PushAsk.tsx), so the second channel is behind the same
 *     door as the first.
 *
 * A person who builds a pack and never rates a card is therefore unreachable
 * by every channel this product has, permanently, and 25 of the 36 people who
 * have ever built one are in that state. So the rule the checks below hold is
 * about the handful of screens that can still prevent it:
 *
 *     a screen that has just finished a piece of work on a pack sends the
 *     student into the cards, rather than offering a page with a Study
 *     button on it
 *
 * `?study=1` is how that is spelled — app/pack/[id]/page.tsx reads it on mount,
 * deals the deck, and takes the parameter back out of the URL. /upload and the
 * signed-in home already used it; /claim and /notes were the two that did not,
 * and /claim is the one every account the funnel has ever produced walks
 * through exactly once.
 *
 * The quiz results screen is in the list for a different reason and it is the
 * sharpest case. A quiz is not a lesser session — it writes a `study_sessions`
 * row, so it records the day and holds the streak, and it sits beside "Start
 * studying" as a first-class exit from a brand-new pack. What it never writes
 * is `card_progress`. So a student who only ever quizzes looks active on every
 * screen the app draws for them and is invisible to the one job that decides
 * whether they hear from us again. That divergence is the whole reason this
 * file names `study_sessions` and `card_progress` separately rather than
 * talking about "studying".
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const PACK = "app/pack/[id]/page.tsx";

/**
 * The build flows, and the variable each one holds the new pack's id in.
 *
 * Named per file rather than matched loosely: the destination is a template
 * literal, so the only honest way to ask "does this land in a session" is to
 * look for the whole thing, interpolation included. A bare search for
 * `study=1` would also be satisfied by the word appearing in a comment, and
 * comments are stripped here precisely so that cannot happen.
 */
const BUILDS: { file: string; id: string; why: string }[] = [
  { file: "app/claim/page.tsx", id: "packId", why: "the pack a signup just kept" },
  { file: "app/upload/page.tsx", id: "packId", why: "the pack an upload just made" },
  { file: "app/notes/page.tsx", id: "packId", why: "the pack a recording just made" },
  { file: "app/signed-in-home.tsx", id: "newestPack.id", why: "the streak CTA's pack" },
  { file: "app/quiz/[id]/page.tsx", id: "id", why: "the pack a finished quiz was about" },
  // The demo's own save, which a signed-out visitor never reaches — they go
  // through /claim, which is already on this list. This is the student who was
  // already signed in and ran the demo anyway, which /try explicitly says they
  // may: the same insert, and for a long time the only one of the six that
  // landed on an overview page.
  { file: "app/try/page.tsx", id: "data.id", why: "the pack a signed-in student saved from the demo" },
  // The ready-made one, off the last screen of signup and off the notice a
  // claim with nothing to claim lands on. Aimed squarely at the account that
  // has never built anything, which makes it the one entry here where the
  // overview is not merely a worse destination but the end of the loop: no
  // card rated, no `card_progress`, no SessionNextSteps, and `noPackNudge`
  // drops the account from the reminder cron for having no progress at all.
  { file: "components/DemoPackOffer.tsx", id: "data.id", why: "the ready-made pack a new account just opened" },
];

for (const { file, id, why } of BUILDS) {
  test(`${file} sends the student into the cards, not onto a page about them`, () => {
    const code = withoutComments(src(file));
    const dest = `/pack/\${${id}}?study=1`;
    assert.ok(
      code.includes(dest),
      `${file} no longer builds ${dest} for ${why}. A destination without ` +
        `?study=1 is the pack's overview screen, which is where somebody ` +
        `RETURNING to a pack belongs — the person who just watched this one ` +
        `being written has one thing left to do and this is how they do it. ` +
        `Rating a card is what writes card_progress, and card_progress is the ` +
        `only thing the reminder cron can see.`,
    );
  });
}

test("the parameter every one of those links carries is one the pack screen still reads", () => {
  const code = withoutComments(src(PACK));
  assert.match(
    code,
    /params\.has\("study"\)/,
    `${PACK} stopped reading ?study=1. ${BUILDS.length} screens build that ` +
      `link; nothing else in the app tells the student a card is waiting, so ` +
      `dropping the handler turns every one of them into a link to an overview ` +
      `page and no test but this one would have said so.`,
  );
});

test("dealing on arrival is refused when there is nothing to deal", () => {
  const code = withoutComments(src(PACK));
  const at = code.indexOf('params.has("study")');
  assert.notEqual(at, -1, "the ?study=1 handler is gone");
  // The guard the landings rely on. /claim appends ?study=1 before it knows
  // whether the insert produced any cards, so an empty deck has to be the
  // handler's problem rather than the caller's — otherwise the one screen a
  // brand-new account cannot avoid is the one that deals an empty overlay.
  const handler = code.slice(at, at + 900);
  assert.match(
    handler,
    /deck\.length === 0\)\s*return;/,
    "the ?study=1 handler stopped checking that the deck has cards in it. " +
      "/claim adds the parameter to a pack whose flashcards it has not " +
      "counted, so this is the check that makes that safe.",
  );
});

test("the words those buttons carry exist in every language", async () => {
  for (const locale of LOCALES) {
    // `loadDictionary` fills a cache and returns nothing; `translate` is given
    // the locale, not the dictionary — see lib/i18n/index.ts:182.
    await loadDictionary(locale);
    const copy = translate(locale, "pack.startStudying");
    assert.notEqual(
      copy,
      "pack.startStudying",
      `pack.startStudying does not resolve in ${locale}; the button that ` +
        `starts a first session would render its own key.`,
    );
    assert.ok(copy.trim(), `pack.startStudying is blank in ${locale}`);
  }
});
