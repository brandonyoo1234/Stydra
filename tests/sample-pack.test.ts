/**
 * The ready-made sample, after the student has studied it.
 *
 * components/DemoPackOffer is the flow built for an account with no notes to
 * hand: one tap writes a canned sixteen-card pack into their library and deals
 * it straight into a study session. About half of all accounts take it. What
 * that session ended on was built for somebody else — a student who had made
 * the pack they were studying:
 *
 *  - The summary offered "Study again" on our deck, "Done" back to our deck, a
 *    date to come back to our deck, and a Pro price. Nothing on it led to the
 *    paste box, and the pack they make there is the product: the sample is
 *    kept out of `first_pack`, so a student who stops here never started.
 *  - The price, on the summary and under the cards, took ProOffer's branch for
 *    a deck bigger than Free builds and said "This pack was built at Pro size.
 *    Free packs make 10 cards." — false of a deck nobody built, and the wrong
 *    lesson about the free plan before they have made a single card.
 *
 * And the page knew it was the sample only from `?sample=1` on the link, which
 * the visits after the first one arrive without. So this pins the three
 * halves: the page's one answer to "is this the sample", what every session
 * summary on it ends with, and what the price under its cards says. What it
 * does NOT change is pinned too — the price under the cards stays, and is
 * counted, because a free owner is told Stydra is paid, sample or not.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Locale } from "../lib/i18n/config";
import type { StudyPack } from "../lib/pack-shape";
import { SAMPLE_PACK_TITLES, isSamplePackTitle } from "../lib/demo-packs/titles";
import { block, blockEnd, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

import en from "../lib/demo-packs/en";
import es from "../lib/demo-packs/es";
import fr from "../lib/demo-packs/fr";
import pt from "../lib/demo-packs/pt";
import de from "../lib/demo-packs/de";
import hi from "../lib/demo-packs/hi";
import zh from "../lib/demo-packs/zh";
import ja from "../lib/demo-packs/ja";
import ko from "../lib/demo-packs/ko";
import si from "../lib/demo-packs/si";

/** Typed against Locale, so a locale added without a pack is a compile error. */
const PACKS: Record<Locale, StudyPack> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** The body of the module-level `function <name>(` in the page. */
function fn(name: string): string {
  const at = PAGE.indexOf(`\nfunction ${name}(`);
  assert.notEqual(at, -1, `${name} is gone from the pack page`);
  // Past the parameter list's own braces (a destructured props object and its
  // type literal) to the `{` that opens the body.
  const body = PAGE.indexOf(") {\n", at);
  return block(PAGE, body + 2);
}

/** The initialiser of `const <name> = …;` in the page, up to its semicolon. */
function constant(name: string): string {
  const at = PAGE.indexOf(`const ${name} = `);
  assert.notEqual(at, -1, `\`${name}\` is gone from the pack page`);
  // Parentheses and braces balanced, so a `;` inside the JSX doesn't end it.
  let depth = 0;
  for (let i = at; i < PAGE.length; i++) {
    const c = PAGE[i];
    if (c === "(" || c === "{") depth++;
    else if (c === ")" || c === "}") depth--;
    else if (c === ";" && depth === 0) return PAGE.slice(at, i + 1);
  }
  throw new Error(`\`${name}\` never ends`);
}

test("every locale's sample is recognised by the title it is written under", () => {
  // The two copies of the title: the pack each locale inserts, and the list
  // the pack screen checks a row against. A title fixed in the pack file and
  // not in the list would turn every sample written from then on back into
  // "the student's own pack" — with nothing on any screen to say so.
  for (const [locale, pack] of Object.entries(PACKS) as [Locale, StudyPack][]) {
    assert.equal(SAMPLE_PACK_TITLES[locale], pack.title, `${locale}'s sample is written under a title the pack screen doesn't know`);
    assert.ok(isSamplePackTitle(pack.title), `${locale}'s sample reads as the student's own pack`);
  }
});

test("a student's own pack is never taken for the sample", () => {
  // Exact match, because the cost runs one way. A sample missed reads as
  // theirs, which is what every sample read as before this. A pack of theirs
  // taken for the sample loses its share prompt and its price, and its
  // summary tells somebody with a library of their own to make their first.
  for (const title of ["Photosynthesis", "Photosynthesis (sample pack) ", "photosynthesis (sample pack)",
    "Survey sample sizes", "(sample pack)", ""]) {
    assert.equal(isSamplePackTitle(title), false, `"${title}" is somebody's own pack`);
  }
  assert.equal(isSamplePackTitle(null), false);
  assert.equal(isSamplePackTitle(undefined), false);
});

test("the page answers \"is this the sample\" from the link or the row's title", () => {
  // The link alone is one visit. The calendar link the sample's own summary
  // hands out, and the home screen's "Study anyway", both open it again with
  // `?study=1` and nothing else — and those are the visits the sample's
  // return loop was built to produce.
  assert.match(PAGE, /setFromSample\(new URLSearchParams\(window\.location\.search\)\.has\("sample"\)\)/,
    "the pack screen no longer reads the marker DemoPackOffer puts on the link");
  // `pack?.title`, the row as loaded, and not `title`, which is the edit
  // field: typing a name into it must not change what the screen around it is.
  assert.match(PAGE, /const isSample = fromSample \|\| isSamplePackTitle\(pack\?\.title\);/,
    "the sample is the sample only on the visit whose link says so");
});

test("every session summary on the sample ends on the way to their own pack", () => {
  const offer = constant("summaryOffer");
  // The sample is decided first. With it second, a free owner — every sampler
  // — would take the price branch, and the sample's branch would only ever be
  // reached by a paid account.
  const head = /^const summaryOffer = isSample && isOwner \? \(([\s\S]*?)\) : offersUpgrade \? \(([\s\S]*?)\) : null;$/.exec(offer);
  assert.ok(head, `summaryOffer no longer puts the sample before the price: ${offer}`);
  const [, onSample, otherwise] = head;

  // The paste box, through the same link the page's demo bridge uses, under
  // the copy onboarding already asks the same question with.
  assert.match(onSample, /^\s*<div className="[^"]*">\s*<Link href="\/upload\?draft=try" [^>]*>\s*\{t\("onboarding\.createFirst"\)\}\s*<\/Link>\s*<\/div>\s*$/,
    "the sample's summary no longer leads to /upload");
  assert.doesNotMatch(onSample, /ProOffer|CheckoutLink/, "the sample's summary still sells");
  assert.match(otherwise, /^\s*<ProOffer [^>]*onSeen=\{markOfferSeen\}[^>]*\/>\s*$/,
    "every other pack's summary lost its price");

  // All four overlays, not the first. `?sample=1` stays in the address bar,
  // and Done leads back to a screen with Recall, Weak spots and Due on it.
  const mounts = [...PAGE.matchAll(/<(StudyMode|RecallMode)\b/g)].map((m) => tag(PAGE, m.index));
  assert.ok(mounts.length >= 4, `only ${mounts.length} session overlays are mounted`);
  for (const mount of mounts) {
    assert.match(mount, /\boffer=\{summaryOffer\}/, `a session summary decides its own offer: ${mount}`);
  }
  // And nothing else is handed to one. A second `offer=` built inline is the
  // copy that drifts back to a price on the sample.
  const offers = [...PAGE.matchAll(/\boffer=\{/g)].map((m) => block(PAGE, m.index + "offer=".length));
  assert.deepEqual(new Set(offers), new Set(["{summaryOffer}"]));
});

test("the sample's way to their own pack sits centred under the summary's buttons", () => {
  // Both summaries draw the offer in a `text-left` box, which suits the price
  // — a panel of prose — and put the sample's one inline button flush left
  // under two centred ones. So the link brings its own row, centred the way
  // the buttons' row is, and the price's box is left as it is.
  const summaries = ["StudyMode", "RecallMode"].map((name) => [name, fn(name)] as const);
  const rows = summaries.map(([name, body]) => {
    const at = body.indexOf("{offer && ");
    assert.notEqual(at, -1, `${name}'s summary no longer draws the offer`);
    // A whole class, so the overlay's own `justify-center-safe` is not a row.
    const row = [...body.slice(0, at).matchAll(/<div className="((?:[^"]*\s)?justify-center(?:\s[^"]*)?)">/g)].at(-1);
    assert.ok(row, `${name}'s summary has no centred row of buttons above the offer`);
    return row[1].split(/\s+/);
  });

  const [, onSample] = /^const summaryOffer = isSample && isOwner \? \(([\s\S]*?)\) : /.exec(constant("summaryOffer"))!;
  const wrap = /^\s*<div className="([^"]*)">\s*<Link /.exec(onSample);
  assert.ok(wrap, "the sample's link sits straight in the summary's left-aligned box");
  const mine = wrap[1].split(/\s+/);
  for (const cls of ["flex", "justify-center"]) {
    assert.ok(mine.includes(cls), `the sample's link is not centred: no \`${cls}\` on its row`);
    for (const row of rows) assert.ok(row.includes(cls), `the summary's buttons stopped using \`${cls}\`, so the sample's row no longer matches them`);
  }
});

test("the price under the sample's cards stays, and does not say it was built at Pro size", () => {
  // Kept, and counted, on purpose: the mount's own comment is that nobody
  // should study on this screen for days without learning Stydra is paid,
  // sample or not. The fix for the false sentence is the sentence, not the
  // price — so the sample must not have crept into this gate.
  const gate = constant("offersUpgrade");
  assert.equal(gate, `const offersUpgrade = pack !== null && isOwner && !editMode && plan === "free";`);
  assert.match(PAGE, /useFunnelOnce\("upgrade_shown", offerSeen,/);

  const under = PAGE.indexOf("{offersUpgrade && (\n");
  assert.notEqual(under, -1, "the price under the cards is gone");
  const mount = tag(PAGE, PAGE.indexOf("<ProOffer", under));
  assert.match(mount, /\bsample=\{isSample\}/, "the price under the sample's cards isn't told it is the sample");

  // Every price on the page is either told, or is the summary's — which is
  // never drawn on the sample, above.
  const prices = [...PAGE.matchAll(/<ProOffer\b/g)];
  assert.equal(prices.length, 2, "a new mount of the price has to decide what it says on the sample");

  // And ProOffer listens. The Pro-size line is the claim; the padlocks drawn
  // at exactly ten are the same claim drawn instead of said — a sample the
  // student trimmed to ten in the editor was stopped by no generator.
  const offer = fn("ProOffer");
  assert.match(PAGE, /\nfunction ProOffer\(\{ userId, email, cards, sample = false, onSeen, className \}/);
  const line = offer.indexOf(`t("pack.offer.proSizeLine"`);
  assert.notEqual(line, -1, "the Pro-size line moved out of ProOffer");
  const branch = offer.slice(offer.lastIndexOf("if (", line), offer.indexOf("{", offer.lastIndexOf("if (", line)));
  assert.equal(branch.trim(), "if (!sample && cards > PLAN_CARDS.free)",
    "the sample can still be told it was built at Pro size");
  assert.match(offer, /const capped = !sample && cards === PLAN_CARDS\.free;/,
    "a ten-card sample is drawn as a pack the free cap cut short");
  // The Pro-size branch returns before the panel, so the panel is what the
  // sample gets: what Pro builds, and the price.
  assert.ok(blockEnd(offer, offer.indexOf("{", offer.lastIndexOf("if (", line))) < offer.indexOf("const capped"));
});
