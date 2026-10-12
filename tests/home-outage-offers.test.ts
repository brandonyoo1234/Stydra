/**
 * The signed-in home does not sell Pro or Max while the AI is down.
 *
 * w57 took the offers off the dashboard, the pack page and the walls for as
 * long as /api/health/ai answers 503 `{ ok: false }`. `/`, the screen every
 * free account lands on, never asked: with health down it still drew a
 * checkout link under each padlocked toolkit row, the plan banner's Pro
 * button and its yearly line, and wrote an `upgrade_shown` row for them. A
 * plan bought there opened with every AI feature failing.
 *
 * What is held here, read from the source because there is no DOM in this
 * suite (the screen itself was walked in a browser; see the session notes):
 *
 *  - who asks and when: through `useOfferVerdict` and `useAiDown`, with the
 *    offer's own condition, so a paying account causes no health request;
 *  - the count: `upgrade_shown` is sent on `counted`, which is the condition
 *    that draws once the route itself has answered. w58 sent it on `clear`,
 *    and `clear` is also true on 2.5 s of silence and on an "ok" kept from
 *    hours ago: with health answering 503 at 3 s the four links were drawn,
 *    the row was written, the links were taken back and the row stayed;
 *  - the three places a price is drawn: each row's button, the banner's
 *    button and the yearly line under it, every one behind `clear`;
 *  - what stays: the padlock and the row's words, the nudge's `reported`,
 *    the two roads to /upgrade, the portal link of an account already paying;
 *  - what is said instead: one `AiDownNote`, /upgrade's sentence, where the
 *    banner was.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { offerClear, type AiHealth } from "../lib/use-ai-health";
import { guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = withoutComments(src("app/signed-in-home.tsx"));
/** One line, without the empty `{ }` a stripped JSX comment leaves behind. */
const squash = (s: string) => s.replace(/\{\s*\}/g, " ").replace(/\s+/g, " ").trim();
const count = (needle: string) => HOME.split(needle).length - 1;
const every = (needle: string) => {
  const at: number[] = [];
  for (let i = HOME.indexOf(needle); i >= 0; i = HOME.indexOf(needle, i + 1)) at.push(i);
  return at;
};
/** The JSX conditions a position sits under, innermost first. */
const guards = (at: number) => guardsAt(HOME, at).map(squash);

test("the home asks the health hooks, and only when it has an offer to draw", () => {
  assert.match(HOME, /import \{ useAiDown, useOfferVerdict \} from "@\/lib\/use-ai-health";/);
  assert.match(HOME, /const offersUpgrade = ready && plan === "free" && !pending;/);
  assert.match(HOME, /const \{ clear, counted \} = useOfferVerdict\(offersUpgrade\);/);
  assert.match(HOME, /const aiDown = useAiDown\(offersUpgrade\);/);
  // Once each, and never with `true`: that would be a health request from
  // every paying account's first screen.
  assert.equal(count("useOfferVerdict("), 1);
  assert.equal(count("useOfferClear("), 0);
  assert.equal(count("useAiDown("), 1);
  // The hooks are the only road to the route from here.
  for (const direct of ["/api/health", "AI_HEALTH_PATH", "aiHealth(", "readAiHealth(", "watchAiHealth(", "useAiVerdict("]) {
    assert.equal(count(direct), 0, `the home reads the health route itself: ${direct}`);
  }
});

test("an offer is cleared by an answer that is not down, and by nothing less", () => {
  const cases: [AiHealth | null, boolean][] = [[null, false], ["down", false], ["ok", true], ["unknown", true]];
  for (const [answer, clear] of cases) assert.equal(offerClear(answer), clear, String(answer));
});

test("upgrade_shown is counted when the route has answered, not when the links are drawn on a guess", () => {
  assert.equal(count('useFunnelOnce("upgrade_shown"'), 1);
  assert.match(HOME, /useFunnelOnce\("upgrade_shown", offersUpgrade && counted, \{/);
  // Never on `clear`: that is true at the patience and on a stale "ok", and a
  // 503 after either takes the links back and leaves the row.
  assert.doesNotMatch(HOME, /useFunnelOnce\([^)]*\bclear\b/);
  // `counted` is read once, by the event; everything drawn reads `clear`.
  assert.equal(HOME.split(/\bcounted\b/).length - 1, 2);
  // After the hook it reads, or `counted` is not yet a value.
  assert.ok(HOME.indexOf("= useOfferVerdict(") < HOME.indexOf('useFunnelOnce("upgrade_shown"'));
  // And before the screen's early return: a hook under it is a hook that
  // runs on some renders and not others.
  assert.ok(HOME.indexOf("const aiDown = useAiDown(") < HOME.indexOf("if (!ready) return null;"));
});

test("every checkout link on the home waits for the answer", () => {
  const links = every("<CheckoutLink ");
  assert.equal(links.length, 2, "a checkout link this test has not seen");
  for (const at of links) {
    const heads = guards(at);
    assert.ok(heads.some((h) => /\bclear\b/.test(h)), `a checkout link is drawn without the health answer: ${heads.join(" | ")}`);
  }
});

test("a locked row loses its price while the AI is down and keeps its padlock", () => {
  const row = HOME.match(/\{!pending && !aiDown && <span className="ml-8 w-full[^>]*>([\s\S]*?)<\/span>\}\s*<\/li>/);
  assert.ok(row, "the locked row's price column is not withheld while the AI is down");
  const column = squash(row[1]);
  // Three branches, in this order: the portal for an account already paying
  // (never asked about health, so never withheld), the wait, the checkout.
  assert.match(
    column,
    /^\{badge === "Max" && planRank\(plan\) > planRank\("free"\) \? \( <NewTabLink [\s\S]*<\/NewTabLink> \) : plan === "free" && !clear \? \( <span aria-hidden className="block h-11 sm:h-0" \/> \) : \( <CheckoutLink [\s\S]*<\/CheckoutLink> \)\}$/,
  );
  // The padlock badge and the row's words are outside the gate: `inner` is
  // drawn before it, unconditionally.
  const li = HOME.lastIndexOf("<li key={item.href}", row.index);
  assert.match(squash(HOME.slice(li, row.index)), /^<li key=\{item\.href\} className="[^"]*"> \{inner\}$/);
});

test("the plan banner, its button and its yearly line are behind the answer", () => {
  const banner = HOME.match(/\{plan === "free" && !pending && clear && \(\s*<div[\s\S]*?\n        \)\}/);
  assert.ok(banner, "the plan banner is drawn without the health answer");
  for (const part of ['t("home.planBannerTitle")', "<CheckoutLink ", "<YearlyAlt ", "<CheckoutTrust "]) {
    assert.ok(banner[0].includes(part), `${part} is outside the gated banner`);
  }
  assert.equal(count("<YearlyAlt "), 1);
  const heads = guards(HOME.indexOf("<YearlyAlt "));
  assert.ok(heads.some((h) => h.startsWith('plan === "free" && !pending && clear && (')), heads.join(" | "));
});

test("one line says why, where the banner was, in /upgrade's words", () => {
  assert.match(HOME, /import \{ AiDownNote \} from "@\/components\/AiDownNote";/);
  assert.equal(count("<AiDownNote"), 1);
  const at = HOME.indexOf("<AiDownNote");
  assert.match(HOME.slice(at - 12, at + 60), /\{aiDown && <AiDownNote text=\{t\("upgrade\.aiDownNote"\)\} \/>\}/);
  // Straight after the banner and before the paying plans' own lines.
  const banner = HOME.indexOf('{plan === "free" && !pending && clear && (');
  const pro = HOME.indexOf('{plan === "pro" && (');
  assert.ok(banner >= 0 && banner < at && at < pro, "the outage line is not where the plan banner was");
  assert.match(squash(HOME.slice(at - 80, at)), /<\/div> \)\} \{aiDown &&$/);
});

test("what the brief left alone is left alone", () => {
  // The nudge is still told the screen's impression is the screen's to count;
  // it withholds itself by its own `useOfferVerdict`.
  assert.match(HOME, /<UpgradeNudge plan=\{plan\} packsCount=\{packsCount\} userId=\{userId\} email=\{userEmail\} reported=\{offersUpgrade\} \/>/);
  // The header link and the phone banner go to /upgrade, which says the
  // outage itself: neither waits on health.
  assert.match(HOME, /const sellsPlan = plan === "free" && !pending && packsCount !== null && packsCount > 0;/);
  for (const at of every("{sellsPlan && (")) {
    assert.ok(!/\b(clear|aiDown)\b/.test(HOME.slice(at - 80, at + 20)));
  }
});

// ── the tools tiles (w59) ────────────────────────────────────────────────────

test("a tool tile's label breaks a long word at a syllable, and a phone's tile gives it the room first", () => {
  // Measured at 320 px in German and French: "Wiederhol|ung",
  // "Schwachs|tellen" and "quotidien|ne" were cut where the line ran out, with
  // no hyphen. `break-words` alone does that; `hyphens-auto` breaks by the
  // language's rules and draws the hyphen, and `break-words` is kept for a
  // word the browser has no rule for.
  const at = HOME.indexOf("{quickActions.map((q) => {");
  assert.ok(at > 0);
  const tiles = HOME.slice(at, HOME.indexOf("</Link>", at));
  const label = tiles.match(/<span className="([^"]*)" style=\{\{ color: S\.text \}\}>\{q\.label\}<\/span>/);
  assert.ok(label, "the tile's label is not where this test looks");
  const words = label[1].split(" ");
  for (const c of ["min-w-0", "break-words", "hyphens-auto"]) assert.ok(words.includes(c), `the label lost ${c}`);
  for (const c of ["truncate", "whitespace-nowrap", "break-all", "hyphens-none", "hyphens-manual"]) assert.ok(!words.includes(c), `the label has ${c}`);
  // The room: eight pixels off the gap and the side padding on a phone, the
  // wider layout as it was. The height under a thumb is not what paid for it.
  const tile = tiles.match(/<Link key=\{q\.href\} href=\{q\.href\}\s*className="([^"]*)"/);
  assert.ok(tile, "the tile is not where this test looks");
  const box = tile[1].split(" ");
  for (const c of ["gap-2", "px-3", "py-3.5", "sm:gap-3", "sm:px-3.5"]) assert.ok(box.includes(c), `the tile lost ${c}`);
  for (const c of ["gap-3", "p-3.5", "p-3", "py-3", "py-2", "py-2.5"]) assert.ok(!box.includes(c), `the tile has ${c}`);
  // Hyphenation follows the language of the element, and it is the provider
  // that says which: <body lang> is the reader's.
  assert.match(withoutComments(src("app/language-provider.tsx")), /document\.body\.setAttribute\("lang", locale\);/);
});
