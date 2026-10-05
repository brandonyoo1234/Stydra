/**
 * Coming home from a finished checkout: `/?upgraded=1`.
 *
 * Lemon Squeezy's confirmation button sends the buyer to that address (item 8c
 * of .claude/million/OWNER-DO-THIS.md), in the tab checkout opened in, so the
 * home it lands on is a fresh mount with no mark from the buy-button click and
 * a plan the webhook may not have written yet. Until w24 the parameter meant
 * nothing: the page read Free and said so.
 *
 * What it now does, and what this holds:
 *  - it writes the post-checkout mark before `usePlanRefresh` looks for one, so
 *    the wait is the hook's own ~29s schedule and not a second loop;
 *  - it hands the hook Free as the plan being waited on, because the hook
 *    counts any different answer as the purchase landing and would otherwise
 *    stop at its first read;
 *  - it takes `upgraded` out of the address, and nothing else, so a reload is
 *    an ordinary visit;
 *  - it says "You're on Pro" (or Max) only once a read says so. Free, a failed
 *    read, or a webhook that never lands inside the wait all say nothing.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  UPGRADED_PARAM,
  arrivedFromCheckout,
  markUpgradeStarted,
  scheduleReads,
  shouldStartSchedule,
  urlWithoutUpgradedParam,
} from "../lib/plan-refresh";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { de, en, es, fr, hi, ja, ko, pt, si, zh };

const ROOT = join(import.meta.dirname, "..");
const HOME = withoutComments(readFileSync(join(ROOT, "app/signed-in-home.tsx"), "utf8"));
const HOOK = withoutComments(readFileSync(join(ROOT, "lib/use-plan-refresh.ts"), "utf8"));
const OWNER = readFileSync(join(ROOT, ".claude/million/OWNER-DO-THIS.md"), "utf8");

beforeEach(() => {
  const map = new Map<string, string>();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
});

// ── the address ──────────────────────────────────────────────────────────

test("only ?upgraded=1 is an arrival from checkout", () => {
  assert.equal(UPGRADED_PARAM, "upgraded");
  assert.equal(arrivedFromCheckout("?upgraded=1"), true);
  assert.equal(arrivedFromCheckout("?lang=si&upgraded=1"), true, "beside the reader's language");
  assert.equal(arrivedFromCheckout(""), false);
  assert.equal(arrivedFromCheckout("?lang=si"), false);
  assert.equal(arrivedFromCheckout("?upgraded=0"), false);
  assert.equal(arrivedFromCheckout("?upgraded="), false);
  assert.equal(arrivedFromCheckout("?upgraded=true"), false, "one spelling, the one 8c sets");
});

test("the address the owner is told to set is the one home reads", () => {
  // 8c is the dashboard setting that makes any of this happen. If the two
  // drift, every buyer lands on a plain home and nothing says so.
  const item = OWNER.slice(OWNER.indexOf("**8c."), OWNER.indexOf("**8d."));
  const url = item.match(/https:\/\/stydra\.xyz\/\?[^\s`)]*/)?.[0];
  assert.ok(url, "8c no longer gives an address");
  const parsed = new URL(url);
  assert.equal(parsed.pathname, "/", "8c points somewhere other than home");
  assert.equal(arrivedFromCheckout(parsed.search), true, `home does not read ${url} as a finished checkout`);
});

test("reading the arrival takes upgraded out of the address and nothing else", () => {
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?upgraded=1"), "/");
  // `?lang=` is the reader's language and the hash is theirs; a reload after
  // this has to open the same page in the same language, minus the one line.
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?lang=si&upgraded=1#top"), "/?lang=si#top");
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?upgraded=1&utm_source=ls"), "/?utm_source=ls");
  // Nothing to take out is not a history entry worth rewriting.
  assert.equal(urlWithoutUpgradedParam("https://stydra.xyz/?lang=si"), null);
  assert.equal(urlWithoutUpgradedParam("not a url"), null);
});

// ── the wait ─────────────────────────────────────────────────────────────

test("the arrival writes the mark the hook starts its schedule from", () => {
  // The tab checkout opened in has no mark: the click that would have written
  // one happened in the other tab. The hook's mount check is `shouldStartSchedule`.
  assert.equal(shouldStartSchedule({ handled: null }), false, "a mark before the arrival wrote one");
  markUpgradeStarted();
  assert.equal(shouldStartSchedule({ handled: null }), true);
});

test("home writes the mark before the hook's mount check, and waits with no loop of its own", () => {
  // Effects run in the order they are declared. The same effect after the
  // hook would write the mark a moment after the hook had looked for it.
  const effect = HOME.indexOf("markArrivedFromCheckout()");
  const hook = HOME.indexOf("usePlanRefresh(");
  assert.ok(effect > 0, "home no longer writes the mark on arrival");
  assert.ok(hook > effect, "the mark is written after usePlanRefresh has already looked for one");
  const body = HOME.slice(HOME.lastIndexOf("useEffect(", effect), hook);
  // `arrived` is the address saying so. A remount that only the arrival's
  // record vouches for (lib/paid-arrival.ts) writes nothing: the mark's hour
  // and the record's are both counted from the receipt, not from a reload.
  assert.match(body, /if \(!arrived\) return;/, "the mark is written on every visit, not only an arrival");
  assert.match(HOME, /const \[arrived\] = useState\(\(\) => arrivedFromCheckout\(window\.location\.search\)\);/);
  assert.match(body, /window\.history\.replaceState\(window\.history\.state, "", once\)/);
  assert.match(body, /urlWithoutUpgradedParam\(window\.location\.href\)/);
  // The wait is the hook's. A timer here would be a second schedule over the
  // same purchase.
  assert.ok(!/setTimeout|setInterval|scheduleReads/.test(HOME), "home polls for the plan itself");
});

/**
 * The hook's own rule, run through the real schedule: an answer that differs
 * from the plan it was handed is the purchase landing, and the schedule stops.
 * Tied to the hook's source by the assertion below, so a change there fails
 * here rather than leaving this a model of something that no longer exists.
 */
async function answersTaken(handed: string | null, answers: string[]): Promise<string[]> {
  let shown = handed;
  const taken: string[] = [];
  const timers: (() => void)[] = [];
  scheduleReads(async () => {
    const next = answers[taken.length] ?? answers[answers.length - 1];
    taken.push(next);
    if (next === shown) return false;
    shown = next;
    return true;
  }, { setTimer: (fn) => void timers.push(fn), clearTimer: () => {} });
  while (timers.length) {
    timers.shift()!();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
  return taken;
}

test("handed Free, the schedule waits through a slow webhook; handed nothing, it would not", async () => {
  assert.match(HOOK, /if \(next === planRef\.current\) return false;/, "the hook's rule for a move changed; revisit this test");
  // The webhook lands on the third read.
  const answers = ["free", "free", "pro"];
  assert.deepEqual(await answersTaken("free", answers), ["free", "free", "pro"]);
  // Handed null, the first Free is a "move" and the wait ends before the
  // purchase does: the reason home hands the hook Free on an arrival.
  assert.deepEqual(await answersTaken(null, answers), ["free"]);
  assert.match(
    HOME,
    /usePlanRefresh\(userId, plan \?\? \(fromCheckout \? "free" : null\), setPlan,/,
    "home hands the hook a plan that ends the wait at the first read",
  );
});

// ── the line ─────────────────────────────────────────────────────────────

test("the line is only ever said to a plan a read has called paid", () => {
  // One place renders it: paid by rank, and behind isPlan because it names the
  // plan. Without isPlan a tier this build does not know would rank above Free
  // and be told it is on Pro by the ternary's else; `plan !== "free"` would let
  // a failed read (null) through (tests/plan-unknown).
  for (const key of ["home.upgradedToPro", "home.upgradedToMax"]) {
    assert.equal(HOME.split(`t("${key}")`).length - 1, 1, `${key} is rendered somewhere else too`);
  }
  assert.match(
    HOME,
    /\{fromCheckout && isPlan\(plan\) && planRank\(plan\) > planRank\("free"\) && \(\s*<p role="status"[^>]*>\s*\{plan === "max" \? t\("home\.upgradedToMax"\) : t\("home\.upgradedToPro"\)\}/,
  );
});

/** What each locale calls a pack, from its own "+ New pack" button. */
const PACK: Record<Locale, string> = {
  en: "pack", si: "පැකේජ", es: "pack", fr: "pack", pt: "pacote",
  de: "Paket", hi: "पैक", zh: "学习包", ja: "パック", ko: "팩",
};

test("every language says which plan, and about packs, in its own words", () => {
  for (const locale of LOCALES) {
    const { upgradedToPro: p, upgradedToMax: m } = DICTS[locale].home;
    assert.ok(p && m, `${locale} is missing a line`);
    assert.ok(p.includes("Pro") && !p.includes("Max"), `${locale} Pro line: ${p}`);
    assert.ok(m.includes("Max") && !m.includes("Pro"), `${locale} Max line: ${m}`);
    assert.ok(p.includes(PACK[locale]) && m.includes(PACK[locale]), `${locale} does not say ${PACK[locale]}`);
    // No numbers: the monthly ceiling is the fair-use line's to state.
    assert.ok(!/\d/.test(p + m), `${locale} puts a number in the line`);
  }
});
