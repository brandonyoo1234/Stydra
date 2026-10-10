/**
 * The offer under a claimed /try demo says the next pack is the big one, free.
 *
 * A visitor who pastes notes into /try gets six cards and, on "Save my 6
 * cards", an account holding them. The claim writes no `api_usage` row, so the
 * first pack that account builds from /upload is built at PLAN_CARDS.pro on the
 * free plan (FIRST_PACK_TERMS in lib/plan.ts). The pack screen they land on
 * drew ProOffer under those six cards, and ProOffer said what Pro builds from
 * the same notes and what it costs: true, and it sold them the size their next
 * press gives away for nothing, with the price as the only bright button.
 *
 * So the screen now asks the question the route asks — `neverGenerated`, one
 * query in lib/usage-month.ts that `isFirstFreePack` also calls — and when the
 * answer is yes, the full panel says so and makes building that pack the
 * bright button, with checkout stepped down beside it. And /try's own plan
 * sentence, the one commercial line on the page the adverts buy, leads with
 * the same fact in every language.
 *
 * Pinned from the source because the screen needs a signed-in Supabase session
 * to render; the query itself is exercised against a stub below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { neverGenerated } from "../lib/usage-month";
import { LOCALES, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import { block, guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** The body of the module-level `function ProOffer(` in the page. */
function proOffer(): string {
  const at = PAGE.indexOf("\nfunction ProOffer(");
  assert.notEqual(at, -1, "ProOffer is gone from the pack page");
  return block(PAGE, PAGE.indexOf(") {\n", at) + 2);
}

// ── the question, asked once ────────────────────────────────────────────────

type Answer = { count: number | null; error: PostgrestError | null };

/** A client whose one count answers `answer`, recording what it was asked. */
function fakeClient(answer: Answer) {
  const seen: { table?: string; select?: unknown[]; eq: [string, unknown][]; other: string[] } = { eq: [], other: [] };
  const chain: Record<string, unknown> = {
    select: (...args: unknown[]) => {
      seen.select = args;
      return chain;
    },
    eq: (col: string, val: unknown) => {
      seen.eq.push([col, val]);
      return chain;
    },
    then: (ok: (a: Answer) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(answer).then(ok, bad),
  };
  // Any other filter — a month window, a second route — is recorded and
  // answered, so the assertion on `other` is what fails rather than a TypeError.
  for (const name of ["gte", "gt", "lt", "lte", "in", "neq", "order", "limit"]) {
    chain[name] = () => {
      seen.other.push(name);
      return chain;
    };
  }
  const client = {
    from: (table: string) => {
      seen.table = table;
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, seen };
}

const BOOM = { message: "permission denied for table api_usage", details: "", hint: "", code: "42501" } as PostgrestError;

test("an account with no generation on record is on its first pack", async () => {
  const { client, seen } = fakeClient({ count: 0, error: null });
  assert.equal(await neverGenerated(client, "u1"), true);
  assert.equal(seen.table, "api_usage");
  assert.deepEqual(seen.select, ["id", { count: "exact", head: true }]);
  // Exactly the route, and no window: "first" is a fact about the account's
  // whole history, and a `generate:void` row is a pack the student never got.
  assert.deepEqual(seen.eq, [["user_id", "u1"], ["route", "generate"]]);
  assert.deepEqual(seen.other, []);
});

test("one generation on record, or no readable answer, is not a first pack", async () => {
  // The screen promises a free Pro-size pack on `true`. A read that failed, or
  // a HEAD reply with no total in it, is not evidence of anything — and the
  // route, asking the same question, would build that pack at the free size.
  for (const [answer, why] of [
    [{ count: 1, error: null }, "an account that generated once"],
    [{ count: 7, error: null }, "an account that generated seven times"],
    [{ count: null, error: BOOM }, "a denied read"],
    [{ count: null, error: null }, "a reply with no count in it"],
  ] as [Answer, string][]) {
    assert.equal(await neverGenerated(fakeClient(answer).client, "u1"), false, `${why} reads as a first pack`);
  }
});

test("the route and the screen ask the same question", () => {
  // Two copies of the query are a sentence on the pack screen promising a size
  // the route, counting some other way, then declines to build.
  const limiter = withoutComments(src("lib/rate-limit.ts"));
  const fn = limiter.indexOf("export async function isFirstFreePack(");
  assert.notEqual(fn, -1, "isFirstFreePack moved");
  const body = block(limiter, limiter.indexOf("{\n", limiter.indexOf("): Promise<boolean>", fn)));
  assert.match(body, /return neverGenerated\(callerClient\(token\), userId\);\s*\}$/, "the route counts its own way");
  assert.match(PAGE, /\bneverGenerated\(supabase, userId\)/, "the pack screen no longer asks neverGenerated");
});

// ── when the pack screen asks ───────────────────────────────────────────────

test("the pack screen asks only where a price is drawn under a demo-sized pack", () => {
  // Only under the offer (`offersUpgrade`: a free owner, not editing), and
  // only below the free size — at it the panel is the padlocked tiles and above
  // it one quiet line, both about this deck. The sample is refused in ProOffer
  // (below), not here: tests/share-prompt.test.ts allows the page one negation
  // of the sample marker, and it belongs to the share card.
  assert.match(
    PAGE,
    // `builtCards`, not the deck's length: a nine-card demo with one card added
    // by hand is still a demo-sized pack (tests/pack-add-card.test.ts).
    /const asksFirstPack = offersUpgrade && builtCards < PLAN_CARDS\.free;/,
    "the first-pack question is asked somewhere it was not meant for",
  );
  const set = [...PAGE.matchAll(/\bsetFirstPackAhead\(/g)];
  assert.equal(set.length, 1, "firstPackAhead is set from something other than the one query");
  const effect = PAGE.lastIndexOf("useEffect(() => {", set[0].index);
  const body = block(PAGE, PAGE.indexOf("{", effect));
  assert.match(body, /^\{\s*if \(!asksFirstPack \|\| !userId\) return;/, "the query runs outside its gate");
  assert.match(body, /neverGenerated\(supabase, userId\)\.then\(\(first\) => \{\s*if \(alive\) setFirstPackAhead\(first\);/);
});

test("both prices are told, and only a yes counts as one", () => {
  // `null` is "not answered yet" and must draw the panel as it always was, so
  // the mounts pass the strict comparison rather than the tri-state itself.
  const mounts = [...PAGE.matchAll(/<ProOffer\b/g)].map((m) => tag(PAGE, m.index));
  assert.equal(mounts.length, 2, "a new mount of the price has to decide whether it is a first pack");
  for (const mount of mounts) {
    assert.match(mount, /\bfirstPackAhead=\{firstPackAhead === true\}/, `a price isn't told about the first pack: ${mount}`);
  }
});

// ── what the panel says when it is ──────────────────────────────────────────

test("the free first pack is said in the full panel, never on the sample", () => {
  const offer = proOffer();
  assert.match(offer, /const firstFree = firstPackAhead && !sample;/, "the sample can be told it has a free pack coming");

  // In the panel the demo sits in (below the free size), not in the Pro-size
  // branch, which returns before `capped` is ever declared.
  const said = offer.indexOf('t("pack.offer.firstPackFree", { cards: PLAN_CARDS.pro })');
  assert.notEqual(said, -1, "ProOffer no longer says the first pack is free");
  assert.ok(said > offer.indexOf("const capped"), "the sentence moved out of the full panel");
  assert.ok(said > offer.indexOf('t("pack.offer.body"'), "the sentence comes before what Pro builds");
  assert.ok(guardsAt(offer, said).some((g) => /^\s*firstFree &&/.test(g)), "the sentence is drawn without the answer");
});

test("building that pack is the bright button, and the price steps down", () => {
  const offer = proOffer();
  const row = offer.indexOf('t("pack.demoBridgeCta")');
  assert.notEqual(row, -1, "the first-pack button is gone from ProOffer");
  assert.ok(guardsAt(offer, row).some((g) => /^\s*firstFree &&/.test(g)), "the build button is drawn for everyone");

  const link = tag(offer, offer.lastIndexOf("<Link", row));
  assert.match(link, /href="\/upload\?draft=try"/, "the button doesn't open /upload with the /try draft");
  assert.match(link, /\bbtn-glow\b/, "the free pack is not the bright button");
  assert.match(link, /\bmin-h-11\b/, "the build button is under the 44px touch floor");

  // The checkout after it: same link, second in weight — never two glows side
  // by side, and never a ghost when there is no free pack to lead with.
  const checkout = offer.indexOf("<CheckoutLink", row);
  assert.ok(checkout > row, "checkout comes before the free pack");
  assert.match(tag(offer, checkout), /className=\{`\$\{firstFree \? "btn-ghost" : "btn-glow"\} /);
});

// ── the copy ────────────────────────────────────────────────────────────────

/** The dictionaries, read as text, so a leaf's position in its sentence can be asked. */
function leafIn(locale: Locale, key: string): string {
  const code = src(`lib/i18n/dictionaries/${locale}.ts`);
  const m = new RegExp(`\\n\\s*${key}: "([^"]*)"`).exec(code);
  assert.ok(m, `${locale} has no ${key}`);
  return m[1];
}

test("/try's plan sentence opens on the free first pack, in every language", () => {
  // The first number a visitor reads is the size of the pack they are about to
  // get, not the free ceiling. Asked of the holes rather than the words, so it
  // holds in ten languages without a list of ten phrasings.
  for (const locale of LOCALES) {
    const note = leafIn(locale, "planNote");
    const first = note.indexOf("{proCards}");
    for (const hole of ["{freeCards}", "{packs}", "{replies}", "{price}"]) {
      assert.ok(first !== -1 && first < note.indexOf(hole), `${locale} planNote says ${hole} before the first pack: ${note}`);
    }
    // And the free-first-pack sentence ends before the plan's ceiling starts:
    // one sentence, not a clause buried in the Free half.
    const stop = note.slice(first).search(/[.。।]/);
    assert.ok(stop !== -1 && first + stop < note.indexOf("{freeCards}"), `${locale} planNote runs the first pack into the free plan: ${note}`);
  }
  assert.match(en.growth.try.planNote, /^Your first full pack is built at \{proCards\} flashcards, free\./);
  assert.match(en.pack.offer.firstPackFree, /^Your first full pack is built at \{cards\} flashcards, free\./);
});
