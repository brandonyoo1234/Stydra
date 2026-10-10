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
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ALL_SAMPLE_TITLES, RETIRED_SAMPLE_TITLES, SAMPLE_PACK_TITLES, isSamplePackTitle, ownsPackBesides,
} from "../lib/demo-packs/titles";
import { openSamplePack } from "../lib/open-demo-pack";
import { block, blockEnd, guardsAt, src, tag } from "./source-scan";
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

/** What the Spanish and French samples were written under until w51. */
const OLD_ES = "La fotosíntesis (paquete de ejemplo)";
const OLD_FR = "La photosynthèse (paquet d’exemple)";

test("the Spanish and French sample is a \"pack\", the noun the rest of the screen uses", () => {
  // tests/one-noun-for-a-pack.test.ts holds the dictionaries to "pack" in
  // both languages. The sample's title is not in a dictionary, and it is the
  // one pack a new account sees under "Mis packs" / "Mes packs".
  assert.equal(es.title, "La fotosíntesis (pack de ejemplo)");
  assert.equal(fr.title, "La photosynthèse (pack d’exemple)");
  assert.equal(SAMPLE_PACK_TITLES.es, es.title);
  assert.equal(SAMPLE_PACK_TITLES.fr, fr.title);
  for (const locale of ["es", "fr"] as const) {
    assert.doesNotMatch(SAMPLE_PACK_TITLES[locale], /paquete|paquet/i, `${locale}'s sample is still titled with the retired noun`);
  }
});

test("a sample saved under a retired title is still the sample", () => {
  // A row keeps the title it was inserted with, and nothing rewrites it. An
  // old Spanish sample read as the student's own pack would count against the
  // free quota, take a share prompt and a price, and be named in a reminder.
  assert.deepEqual([...RETIRED_SAMPLE_TITLES], [OLD_ES, OLD_FR]);
  for (const title of [OLD_ES, OLD_FR, SAMPLE_PACK_TITLES.es, SAMPLE_PACK_TITLES.fr]) {
    assert.ok(isSamplePackTitle(title), `"${title}" reads as the student's own pack`);
  }
  assert.deepEqual(
    [...ALL_SAMPLE_TITLES].sort(),
    [...Object.values(SAMPLE_PACK_TITLES), ...RETIRED_SAMPLE_TITLES].sort(),
    "the full list is not the current titles plus the retired ones",
  );
  assert.equal(new Set(ALL_SAMPLE_TITLES).size, ALL_SAMPLE_TITLES.length, "a retired title is also a current one");
  // No retired title is one a sample is written under today, in any locale.
  for (const pack of Object.values(PACKS)) assert.ok(!RETIRED_SAMPLE_TITLES.includes(pack.title));
});

test("an account holding an old-title sample is not given a second one", async () => {
  // The press on /upload looks for a sample already held before it writes
  // one. Asked with only today's titles, it misses the "paquete de ejemplo"
  // row and the library gets two photosynthesis packs.
  for (const [old, locale] of [[OLD_ES, "es"], [OLD_FR, "fr"]] as const) {
    const sent: unknown[][] = [];
    let inserts = 0;
    const rows = [{ id: 41, user_id: ME, title: old }];
    const filters: ((r: { id: number; user_id: string; title: string }) => boolean)[] = [];
    const q = {
      select: () => q,
      eq(col: "user_id", v: unknown) { filters.push((r) => r[col] === v); return q; },
      in(col: "title", vs: unknown[]) { sent.push(vs); filters.push((r) => vs.includes(r[col])); return q; },
      order: () => q,
      limit: () => q,
      insert() { inserts++; return q; },
      single: () => Promise.resolve({ data: { id: 9000 }, error: null }),
      then(resolve: (v: unknown) => void) {
        resolve({ data: rows.filter((r) => filters.every((f) => f(r))).map(({ id }) => ({ id })), error: null });
      },
    };
    const db = { from: () => q } as unknown as SupabaseClient;
    assert.equal(await openSamplePack(db, ME, locale), 41, `${locale}: the old-title sample was not opened`);
    assert.equal(inserts, 0, `${locale}: a second sample was written beside the old one`);
    assert.equal(sent.length, 1);
    assert.deepEqual([...sent[0]].sort(), [...ALL_SAMPLE_TITLES].sort(), "the lookup does not send every sample title");
    assert.ok(sent[0].includes(old) && sent[0].includes(SAMPLE_PACK_TITLES[locale]));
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
  // To a sampler the read below has said owns nothing else, onboarding's
  // question — what are you studying — which components/TopicStart asks and
  // tests/topic-bridge runs. To the rest, the paste box through the same link
  // the page's demo bridge uses, as "Create new pack", which is true of every
  // sampler. Not `!ownsOtherPack`: that is also a read that failed or hasn't
  // answered, and it would build "my first pack" for a student with a library
  // of their own.
  assert.equal(constant("summaryAsksTopic"), "const summaryAsksTopic = isSample && isOwner && ownsOtherPack === false;",
    "the sample's summary no longer asks the sampler with no pack what they study, or asks without knowing");
  const bridge = constant("summaryBridge");
  const head = /^const summaryBridge = summaryAsksTopic \? \(\s*<TopicStart userId=\{userId\} \/>\s*\) : isSample && isOwner \? \(([\s\S]*?)\) : null;$/.exec(bridge);
  assert.ok(head, `summaryBridge is no longer the sample's, and its owner's, alone, or no longer asks the sampler with no pack: ${bridge}`);
  const [, onSample] = head;
  assert.match(onSample, /^\s*<div className="[^"]*">\s*<Link href="\/upload\?draft=try" [^>]*>\s*\{t\("pack\.createNewPack"\)\}\s*<\/Link>\s*<\/div>\s*$/,
    "the sample's summary no longer leads everybody else to /upload");
  assert.doesNotMatch(bridge, /ProOffer|CheckoutLink/, "the sample's summary still sells");

  // The sample is decided first. With it second, a free owner — every sampler
  // — would take the price branch and be sold to under the way to their pack.
  const offer = constant("summaryOffer");
  const price = /^const summaryOffer = isSample && isOwner \? null : offersUpgrade \? \(([\s\S]*?)\) : null;$/.exec(offer);
  assert.ok(price, `summaryOffer no longer keeps the price off the sample: ${offer}`);
  assert.match(price[1], /^\s*<ProOffer [^>]*onSeen=\{markOfferSeen\}[^>]*\/>\s*$/,
    "every other pack's summary lost its price");

  // All four overlays, not the first. `?sample=1` stays in the address bar,
  // and Done leads back to a screen with Recall, Weak spots and Due on it.
  const mounts = [...PAGE.matchAll(/<(StudyMode|RecallMode)\b/g)].map((m) => tag(PAGE, m.index));
  assert.ok(mounts.length >= 4, `only ${mounts.length} session overlays are mounted`);
  for (const mount of mounts) {
    assert.match(mount, /\boffer=\{summaryOffer\}/, `a session summary decides its own offer: ${mount}`);
    assert.match(mount, /\bbridge=\{summaryBridge\}/, `a session summary on the sample leads nowhere: ${mount}`);
    // And is told when that is the question, which it makes room for — see
    // tests/topic-bridge. One left out draws the form under its icon, and
    // the return block's Copy link goes below the fold again.
    assert.match(mount, /\bbridgeAsksTopic=\{summaryAsksTopic\}/, `a session summary doesn't know when it asks for a topic: ${mount}`);
  }
  // And nothing else is handed to one. A second `offer=` or `bridge=` built
  // inline is the copy that drifts back to a price on the sample.
  const handed = (prop: string) =>
    new Set([...PAGE.matchAll(new RegExp(`\\b${prop}=\\{`, "g"))].map((m) => block(PAGE, m.index + `${prop}=`.length)));
  assert.deepEqual(handed("offer"), new Set(["{summaryOffer}"]));
  assert.deepEqual(handed("bridge"), new Set(["{summaryBridge}"]));
  assert.deepEqual(handed("bridgeAsksTopic"), new Set(["{summaryAsksTopic}"]));
});

test("the sample's way to their own pack is the first thing under the buttons, paused or finished", () => {
  // It rode in the price's slot, so it had the price's place — under the
  // whole return block, y994 of an 844px Instagram view at 390 and y1165 in
  // Sinhala at 320 — and the price's gate, so Exit five cards in drew no way
  // to a pack of their own at all. Each summary: after the buttons' row, before
  // the return block, and gated on something having been rated — not on the
  // deck being finished.
  // `priced` is the price's own gate. On the study deck that is every card
  // rated (`passDone`), which a second look still owed does not undo — see
  // tests/summary-truth.test.ts.
  for (const [name, rated, finished, priced] of [
    ["StudyMode", "deck.done > 0", "allDone", "passDone"],
    ["RecallMode", "answered > 0", "done", "done"],
  ] as const) {
    const body = fn(name);
    const at = body.indexOf("{shown.node}");
    assert.notEqual(at, -1, `${name}'s summary no longer draws the sample's way to a pack`);
    const gate = guardsAt(body, at)[0];
    // The wrapper's class is an expression — it gives 8px back while the
    // question is drawn (tests/topic-bridge) — and the walk steps over it.
    assert.equal(gate.replace(/\s+/g, " ").trim(), `shown.node && ${rated} && <div className=>`,
      `${name} draws the sample's way to a pack behind the wrong gate: ${gate}`);
    assert.doesNotMatch(gate, new RegExp(`\\b${finished}\\b`),
      `${name} hides the sample's way to a pack from the paused panel`);

    const row = body.lastIndexOf('<div className="mt-7 flex gap-3 justify-center">', at);
    assert.notEqual(row, -1, `${name}'s summary lost its row of buttons`);
    // Straight after the row closes: its Done is behind it, and nothing but
    // the row's own `</div>` (and a stripped comment) in between. Or the `)}`
    // that closes a choice of rows: the finished pass over a quiz's misses
    // draws a row of its own in this one's place (tests/pack-missed-finish).
    const between = body.slice(row, body.lastIndexOf("{shown.node && ", at));
    assert.match(between, /t\("pack\.done/, `${name} draws the way to a pack inside or above its buttons`);
    assert.match(between, /<\/div>(?:\s|\)\}|\{\s*\})*$/, `${name} draws something between its buttons and the way to a pack`);
    assert.ok(at < body.indexOf("{nextSteps}", row), `${name} draws the return block before the way to a pack`);

    // And the price keeps its own gate: never on a panel somebody paused.
    const price = guardsAt(body, body.indexOf("{offer}"))[0];
    assert.match(price, new RegExp(`^\\s*offer && ${priced} && `), `${name}'s price is drawn on a paused panel: ${price}`);
  }
  // The return block under it is the date and the way back, on the sample.
  const steps = tag(PAGE, PAGE.indexOf("<SessionNextSteps"));
  assert.match(steps, /\bsample=\{isSample\}/, "the sample's summary still asks for an exam date and a calendar event");
});

test("the sample's way to their own pack sits centred under the summary's buttons", () => {
  // Both summaries draw the price in a `text-left` box, which suits a panel of
  // prose. The sample's one inline button brings its own row instead, centred
  // the way the buttons' row is.
  const summaries = ["StudyMode", "RecallMode"].map((name) => [name, fn(name)] as const);
  const rows = summaries.map(([name, body]) => {
    const at = body.indexOf("{shown.node && ");
    assert.notEqual(at, -1, `${name}'s summary no longer draws the sample's way to a pack`);
    // A whole class, so the overlay's own `justify-center-safe` is not a row.
    const row = [...body.slice(0, at).matchAll(/<div className="((?:[^"]*\s)?justify-center(?:\s[^"]*)?)">/g)].at(-1);
    assert.ok(row, `${name}'s summary has no centred row of buttons above the sample's link`);
    return row[1].split(/\s+/);
  });

  // The link's arm: the one after the sampler-with-no-pack's form.
  const [, onSample] = /^const summaryBridge = summaryAsksTopic \? \([\s\S]*?\) : isSample && isOwner \? \(([\s\S]*?)\) : null;$/.exec(constant("summaryBridge"))!;
  const wrap = /^\s*<div className="([^"]*)">\s*<Link /.exec(onSample);
  assert.ok(wrap, "the sample's link no longer brings its own row");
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
  assert.match(PAGE, /\nfunction ProOffer\(\{ userId, email, cards, sample = false, firstPackAhead = false, onSeen, className \}/);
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

// ── "Your first study pack", said only to somebody who hasn't made one ──

/** A `packs` row with only the columns the read below is filtered on. */
type Owned = { id: number; user_id: string; title: string };

const ME = "11111111-1111-4111-8111-111111111111";
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";

/**
 * A stand-in for `packs` that answers by applying the filters it was given to
 * one table, rather than handing back a canned answer per test — so a filter
 * the read stops sending is a row that comes back, not a fake that still
 * agrees. Anything the read asks for that isn't below throws, which the read
 * turns into "don't know" and every test here then fails on.
 */
function packsTable(rows: Owned[], fail?: "error" | "throw") {
  const asked: { columns: string; limit: number | null }[] = [];
  const client = {
    from(table: string) {
      assert.equal(table, "packs");
      const record = { columns: "", limit: null as number | null };
      asked.push(record);
      const keep: ((row: Owned) => boolean)[] = [];
      const builder = {
        select(columns: string) {
          record.columns = columns;
          return builder;
        },
        eq(column: keyof Owned, value: unknown) {
          keep.push((row) => row[column] === value);
          return builder;
        },
        neq(column: keyof Owned, value: unknown) {
          keep.push((row) => row[column] !== value);
          return builder;
        },
        notIn(column: keyof Owned, values: readonly unknown[]) {
          keep.push((row) => !values.includes(row[column]));
          return builder;
        },
        limit(count: number) {
          record.limit = count;
          return builder;
        },
        then<T>(
          resolve: (value: { data: { id: number }[] | null; error: unknown }) => T,
          reject: (reason: unknown) => T,
        ) {
          if (fail === "throw") return Promise.reject(new TypeError("fetch failed")).then(resolve, reject);
          if (fail === "error") {
            return Promise.resolve({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } })
              .then(resolve, reject);
          }
          const hits = rows.filter((row) => keep.every((kept) => kept(row)));
          const data = (record.limit === null ? hits : hits.slice(0, record.limit)).map(({ id }) => ({ id }));
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  return { db: client as unknown as SupabaseClient, asked };
}

test("a sampler whose only packs are samples is told it would be their first", async () => {
  // The sample on screen, the sample taken again in every language — an
  // account can press the button more than once, on /onboarding and on
  // /upload — and somebody else's pack. None of them is this student's own.
  const rows: Owned[] = [
    { id: 1, user_id: ME, title: SAMPLE_PACK_TITLES.en },
    // The retired titles with them: an old Spanish or French sample.
    ...ALL_SAMPLE_TITLES.map((title, i) => ({ id: 10 + i, user_id: ME, title })),
    { id: 99, user_id: SOMEONE_ELSE, title: "Cell biology, week 3" },
  ];
  const { db, asked } = packsTable(rows);
  assert.equal(await ownsPackBesides(db, ME, 1), false, "a sample, or another student's pack, was read as one of theirs");
  // And the cost the page's comment states: one column of at most one row.
  assert.deepEqual(asked, [{ columns: "id", limit: 1 }]);
});

test("a sampler with a pack of their own is not told to make their first", async () => {
  const { db } = packsTable([
    { id: 1, user_id: ME, title: SAMPLE_PACK_TITLES.ko },
    { id: 2, user_id: ME, title: SAMPLE_PACK_TITLES.en },
    { id: 3, user_id: ME, title: "Cell biology, week 3" },
  ]);
  assert.equal(await ownsPackBesides(db, ME, 1), true);
});

test("the sample on screen is never its own reason, even renamed", async () => {
  // Opened from the link that says `?sample=1`, under a name the student gave
  // it. The title no longer says sample; the id still says it is this pack.
  const { db } = packsTable([{ id: 1, user_id: ME, title: "My photosynthesis notes" }]);
  assert.equal(await ownsPackBesides(db, ME, 1), false);
});

test("a read that failed is \"don't know\", never \"none\"", async () => {
  // "None" is the answer that says "your first", and a timeout is not
  // evidence of an empty library.
  for (const fail of ["error", "throw"] as const) {
    const { db } = packsTable([{ id: 3, user_id: ME, title: "Cell biology, week 3" }], fail);
    assert.equal(await ownsPackBesides(db, ME, 1), null, `a read that ended in ${fail} was given an answer`);
  }
});

test("the page asks only on its owner's sample, and only about the pack on screen", () => {
  // Every other pack costs nothing: no sample, no read. A classmate's copy of
  // a shared sample is never offered the paste box, so it isn't asked either.
  assert.match(PAGE, /const sampleOwned = isSample && isOwner;/, "the read is no longer gated on the owner's sample");
  assert.match(PAGE, /if \(!sampleOwned \|\| !userId \|\| shownPackId === null\) return;/,
    "the read runs on packs whose summary never says \"first\"");
  assert.match(PAGE, /const shownPackId = pack\?\.id \?\? null;/);
  assert.match(PAGE, /ownsPackBesides\(supabase, userId, shownPackId\)\.then\(\(owns\) => \{\s*if \(alive\) setOwnsOtherPack\(owns\);/,
    "the answer no longer reaches the summary, or lands after the page has moved on");
  // The only setter, so nothing else can tell the summary "none".
  assert.equal((PAGE.match(/setOwnsOtherPack\(/g) ?? []).length, 1);
});
