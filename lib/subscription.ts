/**
 * What a Lemon Squeezy subscription event means for a user's plan.
 *
 * Split out of the webhook route so it can be tested directly: this is the
 * function that decides whether somebody who just paid actually gets what they
 * paid for, and every one of its branches is a money branch.
 */

// Re-exported rather than redeclared: lib/plan.ts owns what a plan is, and two
// identical unions in two files is one rename away from disagreeing.
export type { Plan } from "@/lib/plan";
import type { Plan } from "@/lib/plan";
import type { Billing } from "@/lib/checkout";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages, PAGE_SIZE } from "@/lib/paged";

export type PlanDecision =
  /** Write this plan onto the profile. */
  | { kind: "set"; plan: Plan }
  /** Deliberately leave the plan alone (cancelled, still inside the paid period). */
  | { kind: "keep"; reason: string }
  /** A live, paid subscription whose variant name matched no plan. */
  | { kind: "unmapped"; variantName: string }
  /** Not a subscription event at all. */
  | { kind: "ignore" };

/**
 * Statuses where the customer is entitled to the paid tier right now.
 *
 * `on_trial` is deliberately absent: no plan is sold on a trial any more
 * (TRIAL_DAYS in lib/plan.ts is all zeros), so a payload claiming one is not
 * a state our checkout can produce. It falls through to the "keep" branch —
 * the plan is left alone rather than granted — and
 * tests/trial-contract.test.ts holds this list to that table.
 */
const LIVE = ["active", "past_due"];
/**
 * Statuses where they are not, and the account should sit on free.
 *
 * `paused` is here because a paused subscription is not being billed: keeping
 * the tier through a pause handed out paid usage for as long as the pause
 * lasted. Unpausing arrives as `active`, which grants it back.
 */
const DEAD = ["expired", "unpaid", "paused"];

/**
 * Match the plan from the variant name.
 *
 * Substring matching is fragile by nature — it is the store's display text,
 * editable in a dashboard this code never sees — so a miss is reported rather
 * than treated as "no change". Checked "max" first: "Stydra Max" contains no
 * "pro", but a name like "Pro Max" must not resolve to the cheaper tier.
 */
export function planFromVariant(variantName: string): Plan | null {
  const v = variantName.toLowerCase();
  if (v.includes("max")) return "max";
  if (v.includes("pro")) return "pro";
  return null;
}

/** A comma-separated env list of Lemon Squeezy variant ids, e.g. "123,456". */
function variantIds(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((id) => id.trim()).filter(Boolean);
}

/**
 * Match the plan from the variant id, when the ids are configured.
 *
 * The id is fixed when a variant is created and can't be edited, which is
 * everything the name isn't: "Default", "Monthly" or "Annual" match no plan,
 * and "Promo" matches Pro. LS_VARIANT_PRO and LS_VARIANT_MAX each take a
 * comma-separated list, so a monthly and a yearly variant of the same tier
 * both map to it. Unset, or an id in neither list, is null and the caller
 * falls back to the name — a variant added before the env is updated must not
 * leave its buyer on free.
 */
export function planFromVariantId(
  variantId: unknown,
  env: Record<string, string | undefined> = process.env
): Plan | null {
  if (typeof variantId !== "number" && typeof variantId !== "string") return null;
  const id = String(variantId).trim();
  if (!id) return null;
  if (variantIds(env.LS_VARIANT_MAX).includes(id)) return "max";
  if (variantIds(env.LS_VARIANT_PRO).includes(id)) return "pro";
  return null;
}

/**
 * Which period the variant this event names is billed on.
 *
 * `planFromVariantId` above folds a tier's monthly and yearly variants into one
 * plan on purpose — the tier is what the app gates on, and a yearly Pro is a
 * Pro. The price is not: yearly Pro is $149.99 against monthly's $19.99, and
 * `settledUsd` was reporting every sale at the monthly figure because the plan
 * was the only thing the report carried. That understates a yearly sale to Meta
 * by an order of magnitude, on the one event the optimiser weights by value.
 *
 * LS_VARIANT_PRO_YEARLY is the subset of LS_VARIANT_PRO that bills annually,
 * and it still wins when it is set. It was the only way to say "yearly", and
 * production never got it: the yearly variant's id went into LS_VARIANT_PRO
 * beside the monthly one, so the plan was right and the first yearly sale was
 * going to reach Meta and the runbook at the monthly figure.
 *
 * So the variant's name is read too. The name is the weaker signal for the
 * plan — "Promo" matches Pro — but for the period it is the only one the
 * payload carries, and a variant called "Stydra Pro Yearly" or "Annual" is
 * billed by the year. A name that says neither is monthly, as before: the
 * reading that understates rather than overstates.
 *
 * And the name has to say the period, not merely contain the word. The rule
 * was "a word starting with year or annual", which a monthly variant called
 * "Pro – first year offer", "New Year promo" or "Back to school year 2026
 * monthly" meets: each of those sales would have been reported at $104.99
 * against the $13.99 charged. What counts now is a period written the way a
 * period is written — "yearly", "annual", "annually", "per year", "1-year",
 * "12 months", "/ year", "/yr" — or the bare word closing the name, as in
 * "Pro (year)". A name that also says "month" or "monthly" is a month,
 * whatever else is in it; "12 months" is not that, it is a year said in
 * months.
 *
 * The id list is asked either way, so an id in LS_VARIANT_PRO_YEARLY is yearly
 * under any name. That is the precedence this always had — either signal can
 * say yearly — and the list is the one the owner sets on purpose.
 */
const YEARLY_PERIOD = /\b(yearly|annual(ly)?|per year|1[- ]year|12[- ]months?)\b/i;
const YEARLY_RATE = /\/ ?(yr|year)\b/i;
const YEARLY_LAST_WORD = /\byear\s*[)\]]?\s*$/i;
const MONTHLY_NAME = /(?<!\b12[- ])\bmonth(ly)?\b/i;

function nameSaysYearly(name: string): boolean {
  if (MONTHLY_NAME.test(name)) return false;
  return YEARLY_PERIOD.test(name) || YEARLY_RATE.test(name) || YEARLY_LAST_WORD.test(name);
}

export function billingFromVariantId(
  variantId: unknown,
  env: Record<string, string | undefined> = process.env,
  variantName?: unknown
): Billing {
  if (typeof variantName === "string" && nameSaysYearly(variantName)) return "yearly";
  if (typeof variantId !== "number" && typeof variantId !== "string") return "monthly";
  const id = String(variantId).trim();
  if (!id) return "monthly";
  return variantIds(env.LS_VARIANT_PRO_YEARLY).includes(id) ? "yearly" : "monthly";
}

/**
 * When the subscription this event describes actually changed.
 *
 * Lemon Squeezy retries a failed delivery by re-sending the payload it already
 * sent, so arrival order says nothing about which state is current: an expiry
 * that failed an hour ago can land after the resubscription that replaced it,
 * and the account it lands on is a paying one. The payload's own `updated_at`
 * is the only ordering key in the message, and it is the right one — it is the
 * moment the subscription changed, not the moment we heard about it.
 *
 * Normalised through Date rather than passed along as sent. The result goes
 * into a PostgREST filter expression, and after this it is digits and
 * `-:.TZ` — no quote or comma to end the value early. Lemon Squeezy sends
 * microseconds, which this truncates to milliseconds; two events that close
 * together compare equal, and equal is refused, which is what an exact
 * re-delivery of a successful event should get anyway.
 *
 * Null for anything unparseable, which the caller treats as "apply it and say
 * so in the log". Refusing a write we can't order would leave someone who just
 * paid on the free tier, and that is the worse of the two mistakes.
 */
export function subscriptionUpdatedAt(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

/**
 * Which subscription this event is about.
 *
 * `updated_at` orders events within one subscription, and gets it wrong across
 * two — a student who bought Max from an upgrade wall while still on Pro has
 * two, and Pro's expiry then arrives with the later timestamp and cancels the
 * plan Max is paying for. So the id travels with the write, and a downgrade
 * from a subscription that isn't the one of record is refused. See
 * db/plan-subscription.sql.
 *
 * Lemon Squeezy sends numeric ids as JSON:API `data.id`, a string. Anything
 * else is null, which means "no ownership check" rather than "refuse": a
 * payload we can't read the id from must not cost somebody their upgrade.
 *
 * The shape is checked because the value is interpolated into a PostgREST
 * filter, where a comma or a quote ends it early. Wider than the digits Lemon
 * Squeezy actually sends — this is here to keep the expression intact, not to
 * predict their id format — and capped, because the filter goes in a URL.
 */
export function subscriptionRef(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return /^[\w-]{1,64}$/.test(raw) ? raw : null;
}

/**
 * The subscription an event is about, wherever this event keeps it.
 *
 * A `subscription_payment_*` event is a subscription invoice: its `data.id` is
 * the invoice's own id, and the subscription is `attributes.subscription_id`
 * (a number). Passing the invoice id to the ownership check would make every
 * refund look like it came from a subscription that doesn't own the plan.
 */
export function subscriptionRefFor(
  event: string,
  data: { id?: unknown; attributes?: { subscription_id?: unknown } } | undefined
): string | null {
  if (!event.startsWith("subscription_payment_")) return subscriptionRef(data?.id);
  const id = data?.attributes?.subscription_id;
  return subscriptionRef(typeof id === "number" ? String(id) : id);
}

export function planForSubscriptionEvent(
  event: string,
  status: string,
  variantName: string,
  variantId?: unknown
): PlanDecision {
  if (!event.startsWith("subscription_")) return { kind: "ignore" };

  // The subscription has fully ended — the grace period after a cancellation
  // is over — so the account drops to free regardless of what it was.
  if (event === "subscription_expired") return { kind: "set", plan: "free" };

  // The money came back, so the tier goes with it. Only a full refund: a
  // partial one is a goodwill credit on a subscription that is still paid for.
  // The payload is the invoice, whose status is "refunded" or "partial_refund".
  if (event === "subscription_payment_refunded") {
    return status === "refunded"
      ? { kind: "set", plan: "free" }
      : { kind: "keep", reason: `payment refunded with status ${status || "(none)"}` };
  }

  // Cancelled is not ended. They paid through the end of the period and keep
  // what they bought until subscription_expired arrives; downgrading here
  // would take away time somebody already paid for.
  if (event === "subscription_cancelled") {
    return { kind: "keep", reason: "cancelled — paid through the period" };
  }

  if (LIVE.includes(status)) {
    const plan = planFromVariantId(variantId) ?? planFromVariant(variantName);
    return plan ? { kind: "set", plan } : { kind: "unmapped", variantName };
  }

  if (DEAD.includes(status)) return { kind: "set", plan: "free" };

  // Anything else (any status Lemon Squeezy adds later) leaves the plan where
  // it is rather than guessing in either direction.
  return { kind: "keep", reason: `unhandled status ${status || "(none)"}` };
}

/**
 * The account a checkout's email belongs to, for a delivery that carries no
 * usable user id.
 *
 * A buy link opened outside the app (the storefront, a pasted bare URL) has no
 * `custom_data.user_id`, and the webhook used to answer those 200 with a log
 * line: the buyer paid, stayed on free, and Lemon Squeezy never retried. The
 * checkout's email is the one other thing that names them.
 *
 * `complete: false` means the user list could not be read to the end, so "no
 * match" is not an answer and the caller answers 500 for a retry. GoTrue's
 * admin API has no email filter, so this pages the list, comparing trimmed and
 * lowercased: GoTrue stores addresses lowercased and the checkout form keeps
 * whatever was typed.
 */
export async function findUserIdByEmail(
  admin: SupabaseClient,
  email: unknown
): Promise<{ userId: string | null; complete: boolean }> {
  const wanted = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!wanted) return { userId: null, complete: true };
  const users = await fetchAllPages<{ id: string; email?: string }>(async (page) => {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    return { data: data?.users?.map((u) => ({ id: u.id, email: u.email })) ?? null, error };
  }, PAGE_SIZE);
  const match = users.rows.find((u) => u.email?.trim().toLowerCase() === wanted);
  if (match) return { userId: match.id, complete: true };
  if (!users.complete) {
    console.error("[ls-webhook] could not read the user list to match a checkout email:", users.error);
  }
  return { userId: null, complete: users.complete };
}
