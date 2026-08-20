/**
 * The rule: an element pinned to an edge of the screen spends that edge's
 * inset — and all four insets the stylesheet defines are spent by something.
 *
 * This is the other half of the viewport fix. While the document was not in
 * cover, env(safe-area-inset-*) was 0 everywhere, `top-0` and "the top of the
 * safe area" were the same pixel, and --safe-top, --safe-left and --safe-right
 * could be defined and never read without anyone noticing. They are read now,
 * or the clock sits on top of the header.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources, tag, block } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { edgesPinned, insetsSpent, unspentEdges, EDGES, type Edge } from "./edge-chrome";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Class tokens that pay for an edge. The inline-style spelling is exercised on its own, below. */
const PAYMENT: Record<Edge, string[]> = {
  top: ["safe-top", "safe-top-offset"],
  bottom: ["bottom-nav"],
  left: ["safe-sides", "bottom-nav"],
  right: ["safe-sides", "bottom-nav", "safe-right-offset"],
};
const NOISE = ["z-30", "z-[60]", "md:hidden", "hidden md:flex", "flex flex-col", "h-14", "px-4 pt-4", "origin-left", "overflow-hidden"];

type Case = { tag: string; pinned: Edge[]; unspent: Edge[] };

/** Dozens of tags: pinned and paid, pinned and not, and positioned nowhere. */
function corpus(): Case[] {
  const r = rng(20260818);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const out: Case[] = [];
  for (let i = 0; i < 72; i++) {
    // Every edge takes its turn at being the one in question, so no edge is
    // exercised only by luck of the seed.
    const spotlight = EDGES[i % EDGES.length];
    const positioned = r() < 0.8;
    const pos = pick(["fixed", "sticky"]);
    const pins = EDGES.filter((e) => e === spotlight || r() < 0.3);
    // The token that pays is the token that goes in, not a second draw from
    // the same list — one of those is bookkeeping and the other is a coin flip.
    const paid = new Map<Edge, string>();
    for (const e of pins) if (r() < 0.5) paid.set(e, pick(PAYMENT[e]));
    const classes = [
      positioned ? pos : "absolute",
      ...pins.map((e) => `${e}-0`),
      ...new Set(paid.values()),
      pick(NOISE),
    ];
    // A responsive pin is a different question, and answering it here would
    // report every breakpoint-scoped layout in the app.
    if (r() < 0.2) classes.push(`md:${pick(EDGES)}-0`);
    const text = `<div className="${classes.join(" ")}" data-i="${i}" />`;
    const spent = new Set<Edge>();
    for (const token of paid.values()) for (const e of insetsSpent(`<div className="${token}" />`)) spent.add(e);
    out.push({
      tag: text,
      pinned: positioned ? pins : [],
      unspent: positioned ? pins.filter((e) => !spent.has(e)) : [],
    });
  }
  return out;
}

const CASES = corpus();

test("the corpus is dozens of distinct tags, and both verdicts are crowded", () => {
  assert.equal(CASES.length, 72);
  assert.equal(new Set(CASES.map((c) => c.tag)).size, 72, "duplicate tags prove nothing twice");
  const bad = CASES.filter((c) => c.unspent.length > 0);
  assert.ok(bad.length >= 20, `only ${bad.length} tags leave an edge unpaid`);
  assert.ok(CASES.length - bad.length >= 20, `only ${CASES.length - bad.length} tags are clean`);
  assert.ok(CASES.some((c) => c.pinned.length === 0), "nothing in the corpus is unpositioned");
  for (const e of EDGES) {
    assert.ok(CASES.some((c) => c.unspent.includes(e)), `${e} is never left unpaid anywhere in the corpus`);
    assert.ok(CASES.some((c) => c.pinned.includes(e) && !c.unspent.includes(e)), `${e} is never paid anywhere`);
  }
});

test("edgesPinned names every edge a positioned tag pins, and none it does not", () => {
  for (const c of CASES) assert.deepEqual(edgesPinned(c.tag), c.pinned, c.tag);
});

test("unspentEdges is the difference between the two, case by case", () => {
  for (const c of CASES) assert.deepEqual(unspentEdges(c.tag), c.unspent, c.tag);
});

test("an offset-0 on an unpositioned element pins nothing", () => {
  assert.deepEqual(edgesPinned('<div className="absolute top-0 left-0" />'), []);
  assert.deepEqual(edgesPinned('<div className="top-0 bottom-0 left-0 right-0" />'), []);
  assert.deepEqual(edgesPinned('<div className="fixed top-0" />'), ["top"]);
});

test("a breakpoint-scoped pin is not this rule's question", () => {
  assert.deepEqual(edgesPinned('<div className="fixed md:top-0 lg:left-0" />'), []);
  assert.deepEqual(edgesPinned('<div className="fixed top-0 md:bottom-0" />'), ["top"]);
});

test("inset-0 is a scrim, not a pin", () => {
  assert.deepEqual(edgesPinned('<div className="fixed inset-0 z-40" />'), []);
  assert.deepEqual(edgesPinned('<div className="fixed inset-x-0 top-0 px-4 pt-4" />'), ["top"]);
});

test("a payment is a whole class token, not a substring of one", () => {
  // safe-top-offset contains safe-top, and .not-safe-top contains neither.
  assert.deepEqual(insetsSpent('<div className="safe-top-offset" />'), ["top"]);
  assert.deepEqual(insetsSpent('<div className="unsafe-topping" />'), []);
  assert.deepEqual(insetsSpent('<div className="safe-sides" />'), ["left", "right"]);
  assert.deepEqual(insetsSpent('<div className="bottom-nav" />'), ["bottom", "left", "right"]);
  assert.deepEqual(insetsSpent('<div style={{ paddingBottom: "var(--safe-bottom)" }} />'), ["bottom"]);
});

/** Every positioned, edge-pinned tag the app actually renders. */
function pinnedTags(): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, text] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const clean = withoutComments(text);
    for (const m of clean.matchAll(/<[a-zA-Z]/g)) {
      const t = tag(clean, m.index);
      if (edgesPinned(t).length > 0) out.push([rel, t.replace(/\s+/g, " ")]);
    }
  }
  return out;
}

/**
 * Named, with the reason, rather than loosened into the rule. A full-viewport
 * sticky panel is meant to reach the physical edge — that is what a full-bleed
 * visual is — and its contents are centred by its own alignment rather than
 * placed against the pin.
 */
const EDGE_TO_EDGE: { file: string; marker: string; edges: Edge[]; why: string }[] = [
  {
    file: "components/ScrollStory.tsx",
    marker: "h-screen",
    edges: EDGES,
    why: "a full-bleed scroll panel whose contents are centred by its own alignment",
  },
  {
    file: "app/landing-page.tsx",
    marker: "h-[2px]",
    edges: ["left", "right"],
    why: "a hairline that measures how far down the page you are — inset it and it reports less scroll than there is. Its top is paid for; its width is the screen's.",
  },
];
const exempt = (rel: string, t: string, e: Edge) =>
  EDGE_TO_EDGE.some((x) => x.file === rel && t.includes(x.marker) && x.edges.includes(e));

test("every edge-pinned element in the app pays for the edge it pinned to", () => {
  const found = pinnedTags();
  assert.ok(found.length >= 6, `only ${found.length} pinned elements found — the sweep stopped working`);
  const debts = found
    .map(([rel, t]) => [rel, t, unspentEdges(t).filter((e) => !exempt(rel, t, e))] as const)
    .filter(([, , owed]) => owed.length > 0)
    .map(([rel, t, owed]) => `${rel}: ${owed.join("+")} unpaid — ${t.slice(0, 90)}`);
  assert.deepEqual(debts, [], "the document is in viewport-fit=cover, so these pin to the clock and the home indicator");
});

test("the exemption is an answer rather than an absence", () => {
  const found = pinnedTags();
  for (const x of EDGE_TO_EDGE) {
    const hit = found.filter(([f, t]) => f === x.file && t.includes(x.marker));
    assert.equal(hit.length, 1, `${x.file} (${x.marker}) no longer pins anything, so its exemption is stale: ${x.why}`);
    assert.ok(
      unspentEdges(hit[0][1]).some((e) => x.edges.includes(e)),
      `${x.file} (${x.marker}) now pays for every edge it pins, so its exemption is doing nothing`,
    );
  }
  // And the list stays short by being counted: exempt everything and the guard
  // above passes on an app with no safe-area handling at all.
  assert.ok(EDGE_TO_EDGE.length <= 3, "the exemption list is becoming the rule");
});

/**
 * The class tokens this module treats as payment, read out of the module
 * itself rather than restated here — a token added to `insetsSpent` with no
 * rule behind it in the stylesheet is a receipt for a payment nobody made, and
 * every tag carrying it would pass the sweep above while still pinning to the
 * clock.
 */
function creditedTokens(): string[] {
  const mod = withoutComments(src("tests/edge-chrome.ts"));
  const body = block(mod, mod.indexOf("{", mod.indexOf("export function insetsSpent")));
  return [...new Set([...body.matchAll(/has\(tag,\s*`?"?([a-z-]+)"?`?\)/g)].map((m) => m[1]))];
}

/** The body of `.token { … }` in globals.css, or null if the class is not defined. */
function ruleFor(css: string, token: string): string | null {
  const m = new RegExp(`(^|[^-\\w.])\\.${token}\\s*\\{`, "m").exec(css);
  return m === null ? null : block(css, m.index + m[0].length - 1);
}

test("a class token credited with an inset is one the stylesheet actually spends", () => {
  const css = withoutCssComments(src("app/globals.css"));
  const tokens = creditedTokens();
  assert.ok(tokens.length >= 4, `only ${tokens.length} payment tokens found — the lift stopped working`);
  for (const token of tokens) {
    const paid = insetsSpent(`<div className="${token}" />`);
    assert.ok(paid.length > 0, `${token} is matched by insetsSpent and pays for nothing`);
    const rule = ruleFor(css, token);
    assert.notEqual(rule, null, `.${token} pays for ${paid.join("+")} and is not a class app/globals.css defines`);
    for (const e of paid) {
      assert.ok(
        rule!.includes(`var(--safe-${e})`),
        `.${token} is credited with the ${e} inset, and its rule never reads var(--safe-${e}): ${rule}`,
      );
    }
  }
  // The lift has to be able to come back empty-handed, or the loop above is
  // vacuous on a stylesheet that defines none of these.
  assert.equal(ruleFor(css, "safe-nothing-at-all"), null);
  assert.notEqual(ruleFor(css, "safe-top"), ruleFor(css, "safe-top-offset"));
});

test("all four insets are defined from env, and all four are spent", () => {
  const css = withoutCssComments(src("app/globals.css"));
  for (const e of EDGES) {
    assert.ok(css.includes(`--safe-${e}: env(safe-area-inset-${e},`), `--safe-${e} is not an inset`);
    const readers = [css, ...sources().map(([, t]) => t)].filter((t) => t.includes(`var(--safe-${e})`)).length;
    assert.ok(readers >= 1, `--safe-${e} is defined and never read — which is how the header came to sit under the clock`);
  }
});

test("nothing reads an inset behind the variables' back", () => {
  const strays = sources()
    .filter(([, t]) => /env\(safe-area-inset-/.test(withoutComments(t)))
    .map(([rel]) => rel);
  assert.deepEqual(
    strays,
    [],
    "a second spelling of the same measurement is one the app cannot change in one place, and one a test cannot drive — read var(--safe-*) from app/globals.css",
  );
});
