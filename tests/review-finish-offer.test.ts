/**
 * One Pro offer on the daily review's finish.
 *
 * Every reminder (the cron email, a push) sends a returning student to
 * /review, and a free student who comes back for a second session is the
 * strongest buy signal this app gets. That finish ended on the day, the
 * calendar, the way back and the reminder ask, and named no price anywhere:
 * no CheckoutLink, no plan read. Now /review reads the plan beside its other
 * reads and hands the session one offer, drawn last on a real finish.
 *
 * Held here, by reading the sources as the rest of the suite does:
 * - who is offered it: a free plan read through readPlan, nothing while a
 *   purchase is pending, nothing on a failed read;
 * - when: the health verdict's `clear`, a finish that ran to its end with a
 *   rating kept, never a pause, and under every return control;
 * - how it is counted: once, as review_finish, when on screen and `counted`;
 * - /weak-spots passes nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { closeParen, guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { PLAN_CARDS } from "../lib/plan";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<string, { review: { finishOffer?: string } }> = { en, de, es, fr, hi, ja, ko, pt, si, zh };

const SESSION = withoutComments(src("components/ReviewSession.tsx"));
const PAGE = withoutComments(src("app/review/page.tsx"));
const OFFER = withoutComments(src("components/ReviewFinishOffer.tsx"));
const WEAK = withoutComments(src("app/weak-spots/page.tsx"));

// ── who is offered it ──────────────────────────────────────────────────

test("/review reads the plan through readPlan, inside the reads' Promise.all, and cannot fail the load on it", () => {
  assert.match(PAGE, /import \{ readPlan \} from "@\/lib\/profile";/);
  const open = PAGE.indexOf("await Promise.all([");
  assert.ok(open > 0, "the reads' Promise.all moved");
  const all = PAGE.slice(open, closeParen(PAGE, open + "await Promise.all".length));
  assert.match(all, /readPlan\(supabase, uid\)\.catch\(\(\) => null\)/,
    "the plan is read beside the other reads, and a throw reads as null");
  assert.doesNotMatch(PAGE, /from\("profiles"\)/, "never a bare profiles query");
  assert.doesNotMatch(PAGE, /saveProfile/, "the review never writes the profile");
  assert.match(PAGE, /setPlan\(planRead\);/);
});

test("the offer is built only for a free plan read with no purchase pending", () => {
  assert.match(PAGE, /const pending = useMemo\(\(\) => checkoutPending\(paidArrivalStands\(userId\), plan\), \[userId, plan\]\);/);
  assert.match(PAGE, /const offersUpgrade = plan === "free" && !pending;/);
  // A failed read is null, not "free".
  assert.match(PAGE, /useState<string \| null>\(null\);\n\s*const \[plan, setPlan\]|const \[plan, setPlan\] = useState<string \| null>\(null\);/);
  const at = PAGE.indexOf("<ReviewSession");
  const props = tag(PAGE, at);
  assert.match(props,
    /finishOffer=\{offersUpgrade && userId \? <ReviewFinishOffer userId=\{userId\} email=\{email\} \/> : undefined\}/);
});

test("/weak-spots passes no offer", () => {
  const at = WEAK.indexOf("<ReviewSession");
  assert.ok(at >= 0);
  assert.doesNotMatch(tag(WEAK, at), /finishOffer/);
  assert.doesNotMatch(WEAK, /ReviewFinishOffer|finishOffer/);
});

// ── what it says and where it leads ────────────────────────────────────

test("the offer is drawn only on the health verdict's clear, and asks only once it is mounted", () => {
  assert.match(OFFER, /const \{ clear, counted \} = useOfferVerdict\(true\);/);
  const gate = OFFER.indexOf("if (!clear) return null;");
  assert.ok(gate > 0, "drawn before the route has said the offer stands");
  assert.ok(gate < OFFER.indexOf("<section"), "the gate comes before the drawing");
});

test("Get Pro and the year carry review_finish, and the line's numbers come from PLAN_CARDS", () => {
  assert.match(OFFER, /export const SURFACE = "review_finish";/);
  const link = tag(OFFER, OFFER.indexOf("<CheckoutLink"));
  assert.match(link, /plan="pro"/);
  assert.match(link, /userId=\{userId\}/);
  assert.match(link, /surface=\{SURFACE\}/);
  assert.match(tag(OFFER, OFFER.indexOf("<YearlyAlt")), /surface=\{SURFACE\}/);
  assert.match(OFFER, /t\("review\.finishOffer", \{ cards: PLAN_CARDS\.pro, free: PLAN_CARDS\.free \}\)/);
  assert.match(OFFER, /first \? t\("pack\.offer\.ctaFirst", \{ first \}\) : t\("pack\.offer\.cta", \{ price \}\)/);
});

test("the line is in all ten languages with both numbers and no em dash", () => {
  assert.deepEqual([...LOCALES].sort(), Object.keys(DICTS).sort());
  for (const locale of LOCALES) {
    const line = DICTS[locale].review.finishOffer;
    assert.equal(typeof line, "string", `${locale} has no review.finishOffer`);
    assert.match(line!, /\{cards\}/, locale);
    assert.match(line!, /\{free\}/, locale);
    assert.doesNotMatch(line!, /—/, `${locale} uses an em dash`);
    assert.doesNotMatch(line!, new RegExp(`\\b(${PLAN_CARDS.pro}|${PLAN_CARDS.free})\\b`), `${locale} types a number`);
  }
});

// ── how it is counted ──────────────────────────────────────────────────

test("upgrade_shown is counted once as review_finish, only when on screen and counted", () => {
  assert.match(OFFER,
    /useFunnelOnce\("upgrade_shown", seen \|\| \(counted && noObserver\),\s*\{ userId, email: email \?\? undefined, refusalCode: SURFACE \}\);/);
  assert.match(OFFER, /if \(!el \|\| !counted \|\| noObserver\) return;/, "counted before the route answered");
  assert.match(OFFER, /\{ rootMargin: "0px 0px -80px 0px" \}/, "the pack offer's margin");
  assert.match(OFFER, /const noObserver = typeof IntersectionObserver === "undefined";/, "no observer counts on the verdict, not never");
  assert.match(OFFER, /if \(!entries\.some\(\(e\) => e\.isIntersecting\)\) return;\s*io\.disconnect\(\);\s*setSeen\(true\);/);
  assert.match(OFFER, /\}, \[counted, noObserver\]\);/);
  // `seen` is set by nothing else.
  assert.equal(OFFER.match(/setSeen\(/g)?.length, 1);
});

// ── when, and where on the finish ──────────────────────────────────────

test("the session draws the offer on a real finish only: ended, not paused, a rating kept", () => {
  assert.match(SESSION, /finishOffer\?: ReactNode;/);
  assert.match(SESSION, /const offerShown = ended && !paused && landed\.length > 0;/);
  const at = SESSION.indexOf("{offerShown && finishOffer}");
  assert.ok(at > 0, "the offer is not drawn behind its guard");
  assert.equal(SESSION.split("finishOffer}").length, 2, "drawn once");
  // Inside the finish's branch, and not in the session's own screen.
  const finishedAt = SESSION.indexOf("if (finished) {");
  assert.ok(finishedAt > 0 && at > finishedAt);
  assert.ok(at < SESSION.indexOf("return (", SESSION.indexOf("</>", at)), "outside the finish");
  // `offerShown` is the whole condition: no wrapper decides it as well.
  assert.deepEqual(guardsAt(SESSION, at), []);
});

test("the offer is under the reminder ask, the iOS hint and the way back, so none of them moves", () => {
  const at = SESSION.indexOf("{offerShown && finishOffer}");
  const push = SESSION.indexOf("<PushAsk");
  const ios = SESSION.indexOf("{iosHint && (");
  const back = SESSION.indexOf("{t(\"review.backToDashboardArrow\")}");
  const hint = SESSION.indexOf("<BrowserHint");
  assert.ok(push > 0 && ios > 0 && back > 0 && hint > 0);
  for (const [name, i] of [["PushAsk", push], ["iOS hint", ios], ["Back to dashboard", back], ["BrowserHint", hint]] as const) {
    assert.ok(i < at, `the offer is drawn above ${name}`);
  }
});
