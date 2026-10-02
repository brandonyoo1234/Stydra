export type Plan = "free" | "pro" | "max";

/** Plans weakest to strongest. */
const PLAN_RANK: Record<string, number> = { free: 0, pro: 1, max: 2 };

/**
 * Every plan name, weakest first.
 *
 * The Lemon Squeezy webhook needs the set as well as the ordering: the filter
 * that stops one subscription's expiry from cancelling another's plan asks the
 * database whether the recorded plan is one of those this event is at least as
 * strong as, and that list has to be enumerated. tests/plan-rank.test.ts holds
 * it to PLAN_RANK so a tier added to one and not the other is caught.
 */
export const PLANS: readonly Plan[] = ["free", "pro", "max"];

/** The strongest plan this build knows about. `PLANS` is ordered. */
const STRONGEST: Plan = PLANS[PLANS.length - 1];

/**
 * Is this a plan name this build has heard of?
 *
 * For labels, and only for labels. Nothing that decides *access* should ask
 * this — `planRank` is the question there, and it has an answer for a name this
 * file has never seen. What a screen cannot do is print one: the plan on a
 * profile row is whatever Lemon Squeezy wrote, so `plan === "pro" ? "Pro" :
 * "Max"` labels a tier added tomorrow as Max, and the same shape spelled the
 * other way round — `plan === "max" ? … : plan === "pro" ? … : t("free")` —
 * told a subscriber on it that they are on the free plan. A badge that isn't
 * sure which plan somebody is on has one honest move, which is not to draw one.
 */
export function isPlan(plan: unknown): plan is Plan {
  return typeof plan === "string" && (PLANS as readonly string[]).includes(plan);
}

/**
 * How strong a plan name is.
 *
 * Used for two things, both of which turn on the same ordering: deciding
 * whether a plan clears a feature gate, and picking a winner when a user has
 * duplicate profile rows. It lived in two files with two slightly different
 * fallbacks, which is exactly the sort of pair that drifts.
 *
 * A name this file doesn't recognise ranks ABOVE max on purpose. If a tier is
 * ever added above Max, its subscribers must not be locked out of everything
 * until this table catches up — the failure to notice a new tier should cost
 * us margin, not cost them what they paid for.
 *
 * A missing or empty plan ranks below free: that's an absence, not a tier, and
 * it must lose to any real row sitting beside it.
 */
export function planRank(plan: unknown): number {
  if (typeof plan !== "string" || !plan) return -1;
  return PLAN_RANK[plan] ?? Infinity;
}

/**
 * How many flashcards a pack is built with, per plan.
 *
 * This is a promise the pricing table makes in all nine languages — "10
 * flashcards per pack" on Free, "25 flashcards per pack" on Pro, "unlimited
 * packs & flashcards" on Max — and until now nothing in the product read it.
 * The generation prompt asked for 15-24 cards for everybody, so a free account
 * already got more than one of the seven things Pro is sold on, and a Max
 * subscriber paying $24.99 (the price then; now $39.99) for "unlimited" got the
 * same pack as somebody paying nothing. The differentiator existed only on the
 * page selling it.
 *
 * So the number lives here, the route asks the model for it, and
 * tests/plan-cards.test.ts holds every dictionary to it — a copy of a number in
 * nine translations is exactly the kind of thing that drifts silently, and this
 * one had already drifted from a product that never implemented it.
 *
 * Max is Infinity rather than a large number because "unlimited" is what is
 * advertised, and a hidden 40 would be the same bug in a smaller font. In
 * practice the pack is bounded by the material and by max_tokens, which is the
 * honest meaning of the claim.
 */
export const PLAN_CARDS: Record<Plan, number> = {
  free: 10,
  pro: 25,
  max: Infinity,
};

/**
 * The card count to build for a caller, given whatever the plan read returned.
 *
 * A tier this table hasn't heard of resolves to the most generous target, for
 * the same reason `planRank` sorts an unknown name above max: not recognising
 * what somebody is paying for should cost us margin, not cost them the thing
 * they bought. A tier added to Lemon Squeezy before it is added here is a
 * customer, and the failure that costs us a pack's worth of tokens is cheaper
 * than the one that shortchanges them.
 *
 * "Couldn't read the plan at all" is NOT that case, and used to be treated as
 * it. `null`, `undefined` and `""` are what a failed profiles read, a missing
 * token and an empty column look like — states every account can be in,
 * including one that has never paid — so the generous reading handed an
 * unlimited pack to whoever could arrange an outage, and taught a free account
 * that free is unlimited. `enforcePlanQuota` now refuses an unreadable plan
 * with `usage_unavailable` before the model is ever called, so this branch is
 * defence in depth rather than the live path; it resolves to free because a
 * pack we can't attribute is one we shouldn't be paying full price for.
 */
export function cardTarget(plan: unknown): number {
  if (typeof plan !== "string" || !plan) return PLAN_CARDS.free;
  return plan in PLAN_CARDS ? PLAN_CARDS[plan as Plan] : PLAN_CARDS.max;
}

/**
 * The first pack an account ever builds is built at Pro's size, once.
 *
 * A free plan that has never produced anything has nothing to compare 10 cards
 * to: the first pack is both the first impression and the only evidence the
 * product works, and capping it at the cheapest tier means the one pack most
 * likely to be shown to somebody else is the weakest one we make. Building it
 * at `PLAN_CARDS.pro` costs a few cents once per account and makes the free
 * plan's own ceiling legible from the inside — the second pack is smaller
 * because it is a free pack, which is a fact about the plan rather than a claim
 * in an advert.
 *
 * It is not a trial and must never be called one in copy (tests/no-trial.test.ts
 * holds every dictionary to that): nothing is switched on for a fortnight and
 * taken away. One pack is bigger, the rest are the size they are sold as, and
 * the pack still counts as one of the free plan's three for the month.
 *
 * The route decides who qualifies — free plan, no prior generation — because
 * only it can read api_usage. This is the sentence that states the rule, built
 * from the two numbers it is a promise about so it cannot drift from them.
 */
export const FIRST_PACK_TERMS =
  `The first study pack on a new account is built at the Pro size of ${PLAN_CARDS.pro} flashcards. ` +
  `Free packs after it are ${PLAN_CARDS.free} flashcards, and the first pack still counts as one of ` +
  `the free plan's packs for the month.`;

/**
 * How many of each metered thing a plan gets in a month.
 *
 * These are enforced in lib/rate-limit.ts, which is where they used to live —
 * under a comment that said "shared with the client for accurate UI". They
 * weren't: lib/rate-limit.ts imports next/server and the service-role client,
 * so no client component can read it, and the two screens that needed these
 * numbers retyped them instead. /podcast had `7` in eight places and /upload
 * had `3`, none of them reachable from the table they were copied from.
 *
 * The direction that fails is the expensive one. Raise the recap quota and the
 * server allows the eighth, while the screen keeps its button `disabled` at
 * seven — so a Max subscriber is refused something they've paid for by a
 * comparison that never sends a request the server could have corrected.
 *
 * So they live here, beside PLAN_CARDS, for the same reason it does: this file
 * is a leaf with no server imports, and the numbers a plan is sold on should
 * have exactly one home. tests/plan-quota.test.ts holds the screens and the
 * nine dictionaries to them.
 *
 * `Record<string, number>` rather than `Record<Plan, number>`: the value being
 * looked up is a plan name off a database row, which is a string that might not
 * be a Plan yet — a tier added to Lemon Squeezy before it is added here.
 */

/**
 * Packs a month. Counted from api_usage (generations), NOT from current pack
 * count — so deleting packs can't reset it. `Infinity` here does not mean no
 * ceiling: Pro and Max are bounded by the fair-use caps instead. For packs
 * those are set by hand in lib/rate-limit.ts (`LIMITS.generate.paidPerMonth`)
 * rather than scaled by FAIR_USE_HEADROOM below, because the scaled 30 was low
 * enough that a real student could reach it while being told "no pack limit".
 * tests/fair-use-vs-plan.test.ts keeps Pro at two a day. The comment there says
 * what a subscriber at that ceiling costs, which is under the first payment in
 * English and over it in every other language.
 */
export const PLAN_PACK_QUOTA: Record<string, number> = {
  free: 3,
  pro: Infinity,
  max: Infinity,
};

/**
 * Photo problem-solves a month.
 *
 * A vision call — by far the most expensive thing a free user can do, and the
 * one with the least retention value (they solve one problem and leave). Capped
 * per plan so it stops subsidising non-converters and becomes an actual reason
 * to upgrade.
 */
export const PLAN_SOLVE_QUOTA: Record<string, number> = {
  free: 5,
  pro: 40,
  max: Infinity,
};

/**
 * Audio recaps a month: 7 on Max, the number the Terms commit to.
 *
 * Free and Pro never get here — enforcePlanFeature refuses them first — but
 * they're listed rather than left to a default, so a gate that ever stops
 * running fails closed on the expensive route instead of open.
 */
export const PLAN_PODCAST_QUOTA: Record<string, number> = {
  free: 0,
  pro: 0,
  max: 7,
};

/**
 * AI tutor replies a month.
 *
 * This table is the whole of `price-objector1`. The tutor used to be a feature
 * gate — `enforcePlanFeature(req, user.id, "tutor")`, 403, an UpgradeWall — so
 * Pro was sold on a thing no free account had ever seen work. Two of the seven
 * lines on the pricing card named it, and the only evidence a visitor had that
 * it was any good was that we said so. That is the objection the funnel loses
 * on: not price, but a price quoted for an unknown.
 *
 * A metered allowance sells it instead. Ten replies is enough to have a real
 * conversation about one topic and not enough to replace the subscription, and
 * the moment it runs out is the one moment a student is provably getting value
 * from the thing the upgrade is for. The refusal is the offer.
 *
 * Ten rather than five because a tutor exchange is a turn, not a task: a
 * student asks, misunderstands, asks again. Five buys two questions and reads
 * as a demo that was switched off; ten is a session. The cost is bounded by
 * LIMITS.chat.perMinute and by the context the route sends, not by this.
 */
export const PLAN_CHAT_QUOTA: Record<string, number> = {
  free: 10,
  pro: Infinity,
  max: Infinity,
};

/**
 * How much fair-use headroom a plan buys, as a multiple of the free tier's.
 *
 * There has to be *some* number here, because the alternative is what was here
 * before: one `perMonth` per route applied to every plan, "including Max". That
 * reads like prudence and was a refund waiting to happen. PLAN_SOLVE_QUOTA gave
 * Pro 40 photo solves and Max `Infinity`; LIMITS.solve.perMonth was 40; so the
 * 41st solve was refused on both plans, and Max — at $24.99 against Pro's $7.99
 * (the prices then; now $39.99 and $19.99) — bought exactly zero extra solves.
 * The sentence a Pro subscriber was shown when they hit it read "Upgrade to
 * Max for unlimited."
 *
 * Nothing related the two tables, which is why nobody noticed one of them
 * silently repealing the other. tests/fair-use-vs-plan.test.ts is that
 * relation: what a plan is *sold* is `PLAN_*_QUOTA`, what a plan is *allowed*
 * is the lower of that and this, and the second must never quietly become the
 * first.
 *
 * These multiples are a pricing judgement, not a fact about the code, and they
 * are meant to be edited. What the test holds is the shape, not the values: a
 * stronger plan is never allowed less than a weaker one, a plan sold as
 * unlimited genuinely gets more than the tier below it, and the fair-use cap
 * always sits above the plan quota on the same route — because a cap that
 * undercuts the quota replaces "upgrade for more" with "reach out if you
 * genuinely need more", which is the wrong sentence and the wrong outcome.
 */
export const FAIR_USE_HEADROOM: Record<Plan, number> = {
  free: 1,
  pro: 3,
  max: 8,
};

/**
 * What one of the tables above allows a plan, including a plan it has never
 * heard of.
 *
 * The rule lives here because a screen drawing "2 of 5 used" and the route
 * refusing the sixth have to make the same guess — otherwise the meter is
 * confident about a number the server disagrees with, which is worse than no
 * meter. What it had to guess, though, was written the wrong way round: a tier
 * added to Lemon Squeezy before it is added here read as *free*, filed under
 * "the safe direction on a route that spends money".
 *
 * It was not the safe direction. `PLAN_PODCAST_QUOTA.free` is 0, and
 * `enforcePlanFeature` had already let that same caller through — it ranks an
 * unrecognised name above max on purpose — so the pair of them answered a
 * subscriber who had made no recaps at all, on a tier sold with seven, "You've
 * used all 0 audio recaps this month." The meter beside it drew 0 of 0. Free is
 * the one plan whose numbers are the numbers for somebody who has paid nothing,
 * which makes it the worst available guess about somebody who has.
 *
 * So an unknown name gets the strongest listed plan's allowance, which is the
 * call `fairUseCap`, `cardTarget` and `planRank` all already make, and the one
 * that leaves the fair-use cap — not a table that hasn't caught up — deciding
 * when a route says no.
 */
export const quotaFor = (quotas: Record<string, number>, plan: string): number =>
  quotas[plan] ?? quotas[STRONGEST] ?? Infinity;

/**
 * One metered allowance, and the three ways it can read in a sentence.
 *
 * Three, because a number is not the only thing these tables say. A finite cap
 * is the digits; `Infinity` is the word the plan is sold on, and printing it as
 * a figure would be a lie in both directions; and 0 is neither — "0 audio
 * recaps a month" reads as a spent allowance to somebody who has never had one,
 * which is the sentence `quotaFor`'s docblock above exists to stop.
 */
export type PlanLimit = {
  quotas: Record<string, number>;
  /** A finite, positive cap. */
  some: (allowed: number) => string;
  /** No allowance at all on this plan. */
  none: string;
  /** No ceiling but the fair-use one. */
  unlimited: string;
};

/**
 * Every metered allowance the Terms state, in the order section 5 states them.
 *
 * Section 5 is the contract, and it had all four figures typed into it by hand
 * — "3 packs/month, 10 cards per pack", "40 problem solves/month", "podcast
 * generation (7/month)". Right on the day they were written, and unreachable
 * from the tables above them ever after: tests/plan-quota.test.ts catches a
 * quota a screen *compares against*, and tests/pricing-truth.test.ts catches a
 * quota a *dictionary* spells out, so prose sitting in a page's JSX was the one
 * place a plan number could go stale with nothing reading it.
 *
 * One of them already had. Max's row said "all Pro features", and Pro's row
 * said 40 problem solves a month, so the contract capped a Max subscriber at
 * Pro's allowance while `PLAN_SOLVE_QUOTA.max` is `Infinity` and the pricing
 * table sells Max on unlimited photo solves. The document a buyer is held to
 * and the page that took their money disagreed about what they had bought.
 */
export const PLAN_LIMITS: readonly PlanLimit[] = [
  {
    quotas: PLAN_PACK_QUOTA,
    some: (n) => `${n} study packs a month`,
    none: "no study packs",
    unlimited: "unlimited study packs",
  },
  {
    quotas: PLAN_CARDS,
    some: (n) => `${n} cards per pack`,
    none: "no cards per pack",
    unlimited: "unlimited cards per pack",
  },
  {
    quotas: PLAN_SOLVE_QUOTA,
    some: (n) => `${n} photo problem solves a month`,
    none: "no photo problem solves",
    unlimited: "unlimited photo problem solves",
  },
  {
    quotas: PLAN_CHAT_QUOTA,
    some: (n) => `${n} AI tutor replies a month`,
    none: "no AI tutor replies",
    unlimited: "unlimited AI tutor replies",
  },
  {
    quotas: PLAN_PODCAST_QUOTA,
    some: (n) => `${n} audio recaps a month`,
    none: "no audio recaps",
    unlimited: "unlimited audio recaps",
  },
];

/** What one plan is allowed of one metered thing, said out loud. */
export function stateLimit(limit: PlanLimit, plan: string): string {
  const allowed = quotaFor(limit.quotas, plan);
  if (!isFinite(allowed)) return limit.unlimited;
  return allowed > 0 ? limit.some(allowed) : limit.none;
}

/** Everything one plan is allowed, in the order the contract states it. */
export const planLimits = (plan: string): string[] =>
  PLAN_LIMITS.map((limit) => stateLimit(limit, plan));

const PLAN_NAME: Record<Plan, string> = { free: "Free", pro: "Pro", max: "Max" };

/**
 * What each plan costs a month, in US dollars, as a number.
 *
 * The one number in this file that is charged rather than metered, and the only
 * one that had no home at all. It was written out seventy-three times: once for
 * the Terms below, twice as English literals in the pricing table on
 * app/landing-page.tsx, and seventy more across the ten dictionaries — the
 * heading CTA, and the upgrade buttons on /settings, /profile and every
 * UpgradeWall. Nothing related any of them, and nothing could: the guard that
 * catches a second table of per-plan numbers matched `^\d+$` on the values, so
 * a table of prices was the one per-plan table it was structurally unable to
 * see. tests/plan-quota.test.ts now reads a decimal, and tests/price-truth.test.ts
 * holds every sentence that states a price to this.
 *
 * Outside the `PLAN_` prefix on purpose, like FAIR_USE_HEADROOM and TRIAL_DAYS:
 * that prefix means an allowance the app meters, and §5 of the Terms states a
 * row for each. A price is not an allowance — it is the other side of the deal
 * — and it already has its own line in every contract row below.
 *
 * A number rather than a string because the notation is not one thing. Every
 * locale writes the same amount its own way — "$19.99", "19,99 $", "US$ 19,99"
 * and that is a translator's call, not this file's. What is not a translator's
 * call is the amount, and that is what lives here.
 */
export const PRICE_USD: Record<Plan, number> = {
  free: 0,
  pro: 19.99,
  max: 39.99,
};

/**
 * Pro, paid once for a year.
 *
 * A single number rather than a second per-plan table, because it is a single
 * number: one plan is sold by the year. A `Record<Plan, number>` here would
 * also be the second table of per-plan prices in this file, which is precisely
 * the shape tests/plan-quota.test.ts exists to catch.
 *
 * Whether anybody is ever shown it is not this file's call — `YEARLY_AVAILABLE`
 * in lib/checkout.ts is, because a price with no variant behind it is a button
 * that 404s. This is the amount; that is whether it is for sale.
 */
export const PRICE_YEARLY_USD = 149.99;

/**
 * What the year works out at per month, and what it saves against paying by
 * the month — both derived, because a year is only worth offering if the two
 * numbers under it are true. Rounded to the cent and floored to the percent:
 * every rounding here goes the way that understates our own offer, so the
 * sentence on the card can never promise more than the arithmetic delivers.
 *
 * Zero savings, rather than a negative percentage, when a year costs what
 * twelve months cost or more: the caller then has nothing to boast about and
 * the card says nothing instead of "save -4%".
 */
export function yearlyPerMonthUsd(yearlyUsd: number = PRICE_YEARLY_USD): number {
  return Math.round((yearlyUsd / 12) * 100) / 100;
}

export function yearlySavingsPercent(
  monthlyUsd: number = PRICE_USD.pro,
  yearlyUsd: number = PRICE_YEARLY_USD,
): number {
  const full = monthlyUsd * 12;
  if (!(full > 0) || !(yearlyUsd > 0) || yearlyUsd >= full) return 0;
  return Math.floor(((full - yearlyUsd) / full) * 100);
}

/**
 * What one payment for `plan` comes to, at the period it is being sold for.
 *
 * The one place a screen or an analytics call asks "how much is this button?"
 * — so a yearly button cannot report a monthly price, which is the whole
 * failure `firstPaymentUsd` was introduced against, one billing period along.
 * Whether the year is on sale at all is lib/checkout.ts's `billingFor`; this
 * answers only the amount for the period it is handed.
 */
export function listPriceUsd(plan: Plan, billing: "monthly" | "yearly" = "monthly"): number {
  return billing === "yearly" && plan === "pro" ? PRICE_YEARLY_USD : PRICE_USD[plan];
}

/**
 * A price the way the Terms state it: US notation, because the Terms are one
 * document in one language. Cents are dropped when there are none — "$0 / month"
 * rather than "$0.00 / month" — which is how the row already read.
 *
 * The period is a parameter and defaults to the month, so every existing caller
 * and every row of the contract table reads exactly as it did. It is here at
 * all because a plan sold by the year cannot be stated by a function that can
 * only say "/ month".
 */
export function statePrice(usd: number, period: "month" | "year" = "month"): string {
  const amount = Number.isInteger(usd) ? String(usd) : usd.toFixed(2);
  return `$${amount} / ${period}`;
}

const PLAN_PRICE: Record<Plan, string> = Object.fromEntries(
  PLANS.map((plan) => [plan, statePrice(PRICE_USD[plan])])
) as Record<Plan, string>;

/**
 * The features a plan includes that no table meters — the ones that are on or
 * off rather than counted. Listed per plan rather than as "all Pro features":
 * an inherited list is what let Max quietly inherit Pro's solve cap.
 */
const PLAN_UNMETERED: Record<Plan, readonly string[]> = {
  free: ["quizzes", "sharing"],
  pro: ["quizzes", "sharing", "deep dives"],
  max: ["quizzes", "sharing", "deep dives"],
};

/**
 * The free trial each plan is sold with, in days.
 *
 * Zero is "not sold on a trial", which is what free is: the free plan is not a
 * trial and does not expire, and app/vs/turbolearn/page.tsx says so out loud.
 *
 * All zeros since 2026-08-24: the owner removed the 7-day trial from both
 * paid plans in Lemon Squeezy, so no plan is sold on a trial any more. The
 * badge, the CTA and the Terms all derive from this table, which is why the
 * removal is three numbers here and not twenty sentences in ten languages.
 * lib/subscription.ts dropped `on_trial` from the statuses entitled to the paid
 * tier when the trials went (its `LIVE` is `active` and `past_due`), so there is
 * no longer a defensive read here to describe.
 *
 * It lives here, with the prices and the quotas, and both screens read it.
 * Outside the `PLAN_` prefix, like `FAIR_USE_HEADROOM` and for the same reason:
 * that prefix means a per-plan allowance of something the app meters, and a
 * trial is neither metered nor an allowance. tests/contract-limits.test.ts
 * reads the prefix as a list of the tables section 5 has to state a row for.
 */
export const TRIAL_DAYS: Record<Plan, number> = {
  free: 0,
  pro: 0,
  max: 0,
};

/**
 * How long a plan's trial is, for a table that may not list it.
 *
 * Absent, negative, zero and infinite all come back 0 — "we do not sell this
 * plan on a trial" — because the only safe direction to guess in is the one
 * that makes the contract promise less than the checkout does. A trial the
 * Terms invent is a free week we have to honour.
 */
export function trialDays(trials: Record<string, number>, plan: string): number {
  const days = trials[plan];
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/** A plan's trial, said out loud, or "" when it is not sold with one. */
export function stateTrial(trials: Record<string, number>, plan: string): string {
  const days = trialDays(trials, plan);
  return days > 0 ? `${days}-day free trial` : "";
}

/**
 * The trial badge on a pricing card: what fills the sentence, or nothing.
 *
 * The pricing table said "7-day free trial" as twenty translated literals, one
 * pair per locale, with the number baked into each. So `TRIAL_DAYS.pro` could
 * be moved to three and the table would go on promising seven, in ten
 * languages, on the same screen as a button labelled "Start free trial" and a
 * link to Terms that — being derived from this constant by `stateBilling` —
 * said three. Two claims about one number, a scroll apart, with nothing
 * holding them together.
 *
 * The number could not be sliced out of those sentences and glued back on: the
 * ten put it in different places ("7-day free trial", "දින 7 නොමිලේ
 * අත්හදාබැලීම", "7日間の無料トライアル") and half of them inflect the word after
 * it. So it is a hole in the sentence instead, filled through `t`, and the
 * sentence is a counted one — `{ one, other }` — because a table that changes
 * 7 to 1 in the checkout would otherwise print "1 Tage" and "1 días".
 *
 * Returns the vars object rather than a number so a caller cannot forget the
 * absent case: a plan sold with no trial has no badge at all, which is the
 * same "" that `stateTrial` answers with, and `null` here is a value a screen
 * has to decide about rather than a zero it can print.
 *
 * What this cannot reach is the third statement of the same number: the trial
 * length configured on the Lemon Squeezy variant, which is what actually
 * happens to the card. It is not in this repo. The constant below is now what
 * every screen in the app states; it still has to be set to match the checkout
 * by hand.
 */
export function trialBadge(
  trials: Record<string, number>,
  plan: string,
): { count: number } | null {
  const days = trialDays(trials, plan);
  return days > 0 ? { count: days } : null;
}

/**
 * When the first charge lands, derived from the trials above.
 *
 * Grouped by length rather than listed per plan, so two tiers sold the same
 * week read as one sentence and two sold different weeks still each get their
 * number. The closing clause covers both kinds of plan at once, which is what
 * lets the sentence survive a table where only some plans have a trial.
 */
export function stateBilling(trials: Record<string, number>): string {
  const sold = PLANS.filter((plan) => trialDays(trials, plan) > 0);
  if (sold.length === 0) {
    return "Subscriptions are billed monthly on a recurring basis, starting from the date of purchase.";
  }
  const lengths = [...new Set(sold.map((plan) => trialDays(trials, plan)))].sort((a, b) => a - b);
  const clauses = lengths.map((days) => {
    const plans = sold.filter((plan) => trialDays(trials, plan) === days);
    return `${namePlans(plans)} ${plans.length === 1 ? "starts" : "start"} with a ${days}-day free trial`;
  });
  return (
    `${clauses.join("; ")}. You are not charged during a trial, and cancelling before it ends ` +
    "costs nothing. Subscriptions are then billed monthly on a recurring basis, starting at the " +
    "end of the trial where there is one and from the date of purchase where there is not."
  );
}

/** Rendered by app/terms/page.tsx. Derived, never typed. */
export const BILLING_TERMS: string = stateBilling(TRIAL_DAYS);

/**
 * The yearly subscription, as the Terms have to state it — or nothing.
 *
 * /upgrade sells Pro by the year and links to the Terms from under the button,
 * and the Terms said subscriptions "are billed monthly" and named no yearly
 * price at all. That is the document a dispute, a chargeback or the payment
 * processor's review reads, and it described neither what the buyer of a year
 * was charged nor when they would be charged again.
 *
 * Mirrors the monthly clause point for point: the amount, the period it is
 * billed for, that it renews, and that cancelling keeps what has been paid for.
 * The amount is `PRICE_YEARLY_USD` through `statePrice`, the same function the
 * plan rows are written by, so the Terms cannot state a year at a price the
 * button does not charge.
 *
 * `available` is a parameter for the reason `PRICE_YEARLY_USD` gives: whether
 * the year is on sale is lib/checkout.ts's `YEARLY_AVAILABLE`, not this file's.
 * The page passes it. Empty when the year is not sold, so Terms for a deploy
 * with no yearly variant promise nothing about one — and are, to the byte,
 * the Terms they were.
 */
export function stateYearlyBilling(available: boolean, yearlyUsd: number = PRICE_YEARLY_USD): string {
  if (!available) return "";
  return (
    `${PLAN_NAME.pro} is also sold as a yearly subscription at ${statePrice(yearlyUsd, "year")}. ` +
    "A yearly subscription is billed once a year in advance, starting from the date of purchase, " +
    "and renews for another year at the listed price until you cancel. You may cancel at any time, " +
    "and you keep access to paid features until the end of the year you have paid for."
  );
}

/**
 * Every plan, as the Terms have to state it. Rendered by app/terms/page.tsx,
 * derived here, and held to the tables above by tests/contract-limits.test.ts.
 */
export const PLAN_CONTRACT: readonly {
  plan: Plan;
  name: string;
  price: string;
  features: string;
  /** Empty when the plan is not sold on a trial. */
  trial: string;
}[] = PLANS.map((plan) => ({
  plan,
  name: PLAN_NAME[plan],
  price: PLAN_PRICE[plan],
  features: [...planLimits(plan), ...PLAN_UNMETERED[plan]].join(", "),
  trial: stateTrial(TRIAL_DAYS, plan),
}));

/**
 * The plans a fair-use ceiling can refuse.
 *
 * `lib/rate-limit.ts`'s `fairUseCap` is `perMonth × FAIR_USE_HEADROOM[plan]`,
 * or a route's own `paidPerMonth` for that plan where it sets one (packs and
 * YouTube do). Every route's `perMonth` and every override is a finite number,
 * so a plan with finite headroom has a finite hidden ceiling on every metered
 * route and can be shown the `rate_month` refusal — "you've reached this
 * month's fair-use limit".
 * Free's headroom is 1, which makes the free ceiling and the free fair-use cap
 * the same number: the very first refusal a free student ever sees is a
 * fair-use one. A contract that scopes the clause to a subset of these is
 * describing a limit to everyone except the people it is used on.
 */
export function fairUsePlans(headroom: Record<string, number>): readonly Plan[] {
  return PLANS.filter((plan) => isFinite(headroom[plan]));
}

/** A list of plan names as prose: "Free", "Free and Pro", "Free, Pro and Max". */
export function namePlans(plans: readonly Plan[]): string {
  const names = plans.map((plan) => PLAN_NAME[plan]);
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Who the contract's fair-use clause covers, phrased to survive any subset —
 * the sentence around it reads "They apply to ___".
 */
export function stateFairUse(headroom: Record<string, number>): string {
  const plans = fairUsePlans(headroom);
  if (plans.length === 0) return "no plan";
  if (plans.length === PLANS.length) return `every plan: ${namePlans(plans)}`;
  return `the ${namePlans(plans)} plan${plans.length > 1 ? "s" : ""}`;
}

/** Rendered by app/terms/page.tsx. Derived, never typed. */
export const FAIR_USE_SCOPE: string = stateFairUse(FAIR_USE_HEADROOM);
