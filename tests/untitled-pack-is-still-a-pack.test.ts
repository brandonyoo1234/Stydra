/**
 * An untitled pack is not a missing pack.
 *
 * A pack title is model output in a text column and it is allowed to be
 * nothing: the stream can send a malformed title line, /pack/[id] lets a
 * student clear the box and save, and a copy made from a share link carries
 * whatever the original had. `displayText` flattens every one of those shapes —
 * an object, a null, "   " — to the same empty string, and both lib/shared-pack
 * and /api/invite/[token] pass that empty string on as `title`.
 *
 * Four surfaces then said four different things about the same pack:
 *
 *   - `generateMetadata` answered the group chat with "This study pack isn't
 *     available", about a row it had just read, with the cards in hand, whose
 *     page the very same link opens straight into;
 *   - the OG image dropped the pack and drew the generic "make your own" pitch;
 *   - the share page, the signed-out gate and the invite screen each rendered
 *     an empty <h1> above "40 flashcards" and a Join button;
 *   - and Save copied the emptiness into the classmate's library.
 *
 * The app had already decided what an untitled pack is called: /try and /upload
 * name one `upload.untitledPack` as they create it, with the comment "one name
 * for one thing". Nothing on the reading side had heard of it. These tests are
 * about the two halves of that: a name that always exists (lib/pack-name.ts),
 * and no surface deciding whether a link is dead by looking at its title.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { packName, UNTITLED_PACK } from "../lib/pack-name";
import { displayText } from "../lib/model-json";
import { readSharedPack } from "../lib/shared-pack";
import en from "../lib/i18n/dictionaries/en";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the corpus ─────────────────────────────────────────────────────────────

/** Deterministic: a title corpus that changes between runs can't be a guard. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20260819);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];

/**
 * Titles a student really wrote. Ten dictionaries means ten scripts, and the
 * one thing every entry here has in common is that `displayText` keeps it —
 * including "0", which is a title a spreadsheet export produces and which every
 * falsy check in the app used to swallow.
 */
const WRITTEN: readonly unknown[] = [
  "Cell biology",
  "Chapitre 3 — la Révolution",
  "細胞生物学 第4章",
  "빠른 복습",
  "Capítulo 12: termodinâmica",
  "  padded on both sides  ",
  "0",
  "…",
  "🧬 genetics",
  "अध्याय ५",
  0,
  7,
  -3,
  1984,
];

/**
 * Titles that survived storage but say nothing. Whitespace-only strings are the
 * common one — a student selects the title, hits space, and saves.
 */
const BLANK_STRINGS: readonly unknown[] = ["", " ", "   ", "\t", "\n", "\r\n ", " ", "   "];

/**
 * Shapes a title column holds when the model didn't answer with a string. Every
 * one of these is why the read coerces at all: an object rendered as
 * "[object Object]" in a preview card and threw inside the image route.
 */
const NOT_TEXT: readonly unknown[] = [
  null,
  undefined,
  {},
  { title: "Cell biology" },
  [],
  ["Cell biology"],
  true,
  false,
  NaN,
  Infinity,
  -Infinity,
];

type Case = { value: unknown; kind: "written" | "blank" | "shapeless"; label: string };

const CORPUS: Case[] = [];
for (let i = 0; i < 140; i++) {
  const kind = pick(["written", "blank", "shapeless"] as const);
  const value =
    kind === "written" ? pick(WRITTEN) : kind === "blank" ? pick(BLANK_STRINGS) : pick(NOT_TEXT);
  CORPUS.push({ value, kind, label: `${kind} ${JSON.stringify(value) ?? String(value)}` });
}

/**
 * What a caller can offer as the untitled name. The last three are the point:
 * a component reads this out of a dictionary, and a dictionary is a file that
 * can lose a key. A fallback that is itself blank must not put the blank
 * heading back on the page.
 */
const OFFERED: readonly string[] = [
  UNTITLED_PACK,
  "Pack de révision",
  "학습 팩",
  "අධ්‍යයන පැකේජය",
  "",
  "   ",
  "\t\n",
];

test("the corpus reaches the shapes the rule is about", () => {
  const kinds = { written: 0, blank: 0, shapeless: 0 };
  for (const c of CORPUS) kinds[c.kind]++;
  for (const [kind, n] of Object.entries(kinds)) {
    assert.ok(n >= 20, `only ${n} ${kind} titles — the corpus can't see this rule`);
  }

  // The three kinds have to be the three answers `displayText` actually gives,
  // or the properties below are checking a classification nobody makes.
  for (const c of CORPUS) {
    const kept = displayText(c.value) !== null;
    assert.equal(kept, c.kind === "written", `displayText disagrees about ${c.label}`);
  }

  // Specific shapes that each broke something once.
  const has = (p: (v: unknown) => boolean) => CORPUS.some((c) => p(c.value));
  assert.ok(has((v) => v === ""), "no empty string — the shape both reads hand on");
  assert.ok(has((v) => typeof v === "string" && v.trim() === "" && v !== ""), "no whitespace-only title");
  assert.ok(has((v) => typeof v === "object" && v !== null && !Array.isArray(v)), "no object title");
  assert.ok(has((v) => typeof v === "number" && Number.isFinite(v)), "no numeric title");
  assert.ok(has((v) => typeof v === "number" && !Number.isFinite(v)), "no non-finite numeric title");
  assert.ok(has((v) => v === "0"), 'no "0" — the title every falsy check swallows');

  // And the fallbacks include the ones a broken dictionary produces.
  assert.ok(OFFERED.some((o) => o.trim() === ""), "no blank fallback in OFFERED");
  assert.ok(OFFERED.some((o) => o.trim() !== "" && o !== UNTITLED_PACK), "no translated fallback in OFFERED");
});

// ── the name ───────────────────────────────────────────────────────────────

test("a pack always has a name", () => {
  for (const c of CORPUS) {
    for (const offered of OFFERED) {
      const out = packName(c.value, offered);
      assert.equal(typeof out, "string", `${c.label} named a non-string`);
      assert.ok(
        out.trim().length > 0,
        `blank heading for ${c.label} with fallback ${JSON.stringify(offered)}`,
      );
    }
    // The default is what the two crawler-facing surfaces get, and they pass
    // no fallback at all.
    assert.ok(packName(c.value).trim().length > 0, `blank heading for ${c.label} with no fallback`);
  }
});

test("a pack that has a name is called by it", () => {
  for (const c of CORPUS) {
    const written = displayText(c.value);
    if (written === null) continue;
    for (const offered of OFFERED) {
      assert.equal(
        packName(c.value, offered),
        written,
        `${c.label} was renamed over a title it had`,
      );
    }
  }
});

test("a pack with no name takes the one it is offered", () => {
  for (const c of CORPUS) {
    if (displayText(c.value) !== null) continue;
    for (const offered of OFFERED) {
      const usable = displayText(offered);
      assert.equal(
        packName(c.value, offered),
        usable ?? UNTITLED_PACK,
        `${c.label} with fallback ${JSON.stringify(offered)}`,
      );
    }
  }
});

test("a dictionary that lost the key cannot put the blank heading back", () => {
  // The failure this guards is two steps deep: a locale drops
  // `upload.untitledPack`, `t()` hands back something empty, and every screen
  // is exactly where it started — a heading with nothing in it. The English
  // constant is the floor under all ten.
  for (const blank of ["", " ", "\t\n", " "]) {
    for (const nameless of ["", "   ", null, undefined, {}, NaN]) {
      assert.equal(packName(nameless, blank), UNTITLED_PACK, `fallback ${JSON.stringify(blank)}`);
    }
  }
});

test("the constant is the word the dictionary already uses", () => {
  // Two spellings of one name is the defect this unit is about, one level up.
  assert.equal(UNTITLED_PACK, en.upload.untitledPack);
});

test("every locale has a name for a pack with none", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const out = translate(locale, "upload.untitledPack");
    assert.notEqual(out, "upload.untitledPack", `${locale} renders the key path`);
    assert.ok(out.trim().length > 0, `${locale} names an untitled pack with nothing`);
    // Whatever it says, it has to survive the same coercion the titles do.
    assert.equal(packName("", out), out.trim(), `${locale} loses its own word`);
  }
});

// ── the empty title really does reach a screen ─────────────────────────────

type Row = Record<string, unknown>;

/** A client whose packs select resolves to the given rows. */
function fakeClient(result: { data: Row[] | null; error: PostgrestError | null }) {
  return {
    from() {
      const chain = {
        eq: () => chain,
        limit: () => chain,
        then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
      };
      return { select: () => chain };
    },
  } as unknown as SupabaseClient;
}

const CARDS = [
  { question: "What is 2+2?", answer: "4" },
  { question: "Capital of Peru?", answer: "Lima" },
];

test("a pack with no title still reads as a pack", async () => {
  // Reachability, not decoration: if the read answered `missing` for these the
  // rest of this file would be about a state nothing can produce.
  for (const stored of ["", "   ", null, {}, ["Cell biology"], true]) {
    const result = await readSharedPack(
      "test",
      "abc123",
      fakeClient({ data: [{ id: 7, title: stored, flashcards: CARDS }], error: null }),
    );
    assert.equal(result.status, "ok", `title ${JSON.stringify(stored)} lost the pack`);
    if (result.status !== "ok") continue;
    assert.equal(result.pack.title, "", "the read invented a title");
    assert.equal(result.pack.cardCount, 2, "the cards went with the title");
    assert.equal(packName(result.pack.title, "Pack de révision"), "Pack de révision");
  }
});

// ── no surface decides availability by looking at a name ───────────────────

const META = withoutComments(src("app/share/[share_id]/page.tsx"));
const OG = withoutComments(src("app/share/[share_id]/opengraph-image.tsx"));
const VIEW = withoutComments(src("app/share/[share_id]/SharePackView.tsx"));
const INVITE = withoutComments(src("app/invite/[token]/InviteView.tsx"));

test("the preview calls a link dead on the read's answer alone", () => {
  const gone = META.indexOf('const gone = "This study pack isn');
  assert.ok(gone > 0, "the dead-link branch moved — this guard is reading nothing");

  // The branch condition, exactly. `|| !result.pack.title` here is the defect:
  // it told a group chat a pack was unavailable because nobody had named it.
  assert.match(META, /if \(result\.status === "missing"\) \{/);
  assert.ok(
    !/status === "missing"[^\n]*\|\|/.test(META),
    "the dead-link branch takes something other than the read's answer",
  );
  assert.ok(!/!result\.pack\.title/.test(META), "a title is being read as evidence a pack is gone");

  // And the one place the title is still touched is the naming.
  const mentions = META.match(/result\.pack\.title/g) ?? [];
  assert.equal(mentions.length, 1, `the metadata reads the raw title ${mentions.length} times`);
  assert.match(META, /packName\(result\.pack\.title\)/);
});

test("the preview card is drawn for every pack the read returns", () => {
  assert.match(OG, /const pack = result\.status === "ok" \? result\.pack : null;/);
  assert.ok(
    !/result\.status === "ok" &&/.test(OG),
    "the card still asks a second question before drawing a pack",
  );
  assert.match(OG, /packName\(pack\.title\)/);
  assert.ok(
    !/headline = pack \? pack\.title/.test(OG),
    "the headline is the raw column again",
  );
});

test("no heading on a shared pack renders a raw title", () => {
  const screens: [string, string][] = [
    ["app/share/[share_id]/SharePackView.tsx", VIEW],
    ["app/invite/[token]/InviteView.tsx", INVITE],
  ];
  let headings = 0;
  for (const [rel, body] of screens) {
    for (let i = body.indexOf("<h1"); i !== -1; i = body.indexOf("<h1", i + 1)) {
      const end = body.indexOf("</h1>", i);
      assert.ok(end > i, `${rel}: an <h1> with no close`);
      // A `t("…title")` in a heading is a key this app chose, not something a
      // student stored, so the rule doesn't reach it — the invite screen's
      // failure view is one.
      const heading = body.slice(i, end).replace(/\bt\([^)]*\)/g, "");
      headings++;
      if (!/\.title\b/.test(heading)) continue;
      assert.ok(
        /packName\(/.test(heading),
        `${rel}: a heading renders a stored title straight into the page:\n${heading}`,
      );
    }
  }
  // Three headings — the shared pack, the invite, and the invite's failure view
  // (the share page's signed-out gate had one too, until shared packs opened to
  // readers without an account) — and a scan that found none of them would
  // pass no matter what they said.
  assert.ok(headings >= 3, `only ${headings} headings scanned`);
});

test("every screen with a locale asks for the name in it", () => {
  for (const [rel, body] of [
    ["app/share/[share_id]/SharePackView.tsx", VIEW],
    ["app/invite/[token]/InviteView.tsx", INVITE],
  ] as const) {
    const calls = body.match(/packName\([^)]*\)/g) ?? [];
    assert.ok(calls.length > 0, `${rel} names no pack`);
    for (const call of calls) {
      assert.match(
        call,
        /t\("upload\.untitledPack"/,
        `${rel}: ${call} falls back to English on a screen that knows the reader's language`,
      );
    }
  }
});

test("the copy a classmate saves is saved under the name they were shown", () => {
  // The heading and the insert used to read the same empty column, so pressing
  // Save on a blank heading put a blank row in a brand-new library.
  assert.match(VIEW, /title: packName\(pack\.title, t\("upload\.untitledPack"\)\),/);
  assert.ok(
    !/\btitle: pack\.title\b/.test(VIEW),
    "the saved copy still carries the raw column",
  );
});

test("the app spells the untitled pack's name in one place", () => {
  const written: string[] = [];
  for (const [rel, body] of sources()) {
    if (rel.startsWith("lib/i18n/dictionaries/")) continue;
    if (body.includes(JSON.stringify(UNTITLED_PACK))) written.push(rel);
  }
  assert.deepEqual(
    written,
    ["lib/pack-name.ts"],
    "more than one file spells out what an untitled pack is called",
  );
});
