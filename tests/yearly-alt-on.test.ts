/**
 * The year, with a yearly variant configured: one link, to the yearly checkout,
 * labelled as the host that drew it.
 *
 * Its own file because NEXT_PUBLIC_CHECKOUT_PRO_YEARLY is read once, when
 * lib/checkout.ts loads, and node runs each test file in its own process. The
 * variable is set before anything that imports that module is loaded; every
 * such import below is dynamic for that reason. tests/yearly-alt.test.ts is the
 * unset half, which is every deploy until the owner sets it.
 *
 * The address is a placeholder on a name that resolves nowhere. Nothing here
 * requests it: the component is called as a function and its element read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { hookHost, elements } from "./hook-host";

const YEARLY = "https://yearly.localhost/checkout/buy/yearly-placeholder";
process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY = YEARLY;
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "test-key";

const load = async () => ({
  ...(await import("../components/YearlyAlt")),
  ...(await import("../lib/checkout")),
  CheckoutLink: (await import("../components/CheckoutLink")).CheckoutLink,
  translate: (await import("../lib/i18n")).translate,
  plan: await import("../lib/plan"),
});

/**
 * Answers the language context — which app/language-provider does not export —
 * by its shape: the one context whose default carries `setLocale`. Every other
 * context gets its own default, as hookHost does.
 */
class English extends Map<unknown, unknown> {
  constructor(private readonly value: unknown) { super(); }
  private isLanguage(ctx: unknown) {
    return typeof (ctx as { _currentValue?: { setLocale?: unknown } })?._currentValue?.setLocale === "function";
  }
  override has(ctx: unknown) { return this.isLanguage(ctx) || super.has(ctx); }
  override get(ctx: unknown) { return this.isLanguage(ctx) ? this.value : super.get(ctx); }
}

test("configured, each host's line is one yearly Pro checkout labelled <surface>_yearly", async () => {
  const { YearlyAlt, CheckoutLink, YEARLY_AVAILABLE, billingFor, translate, plan } = await load();
  assert.equal(YEARLY_AVAILABLE, true, "the placeholder variant was not read as configured");
  assert.equal(billingFor("pro", "yearly"), "yearly", "a configured year still falls back to the month");

  const t = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);
  const ctx = new English({ locale: "en", setLocale: () => {}, t, ready: true });
  const host = hookHost(YearlyAlt, ctx);

  for (const surface of ["quota_prompt", "last_free_pack", "nudge", "pack_offer", "wall"]) {
    const out = host.render({ surface, userId: "u-1", email: "s@example.test", className: "mt-5" });
    assert.ok(out, `${surface}: nothing drawn with a yearly variant configured`);
    const links = [...elements(out)].filter((e) => e.type === CheckoutLink);
    assert.equal(links.length, 1, `${surface}: ${links.length} checkouts in the line`);
    const { props } = links[0];
    assert.equal(props.plan, "pro");
    assert.equal(props.billing, "yearly");
    assert.equal(props.surface, `${surface}_yearly`);
    assert.equal(props.userId, "u-1", "the year does not carry the buyer");
    assert.equal(props.email, "s@example.test", "the year does not carry the buyer's email");
    assert.equal(props.className, "mt-5", "the host's placement did not reach the link");
    assert.equal(
      props.children,
      `or $${plan.PRICE_YEARLY_USD}/year — save ${plan.yearlySavingsPercent()}%`,
      `${surface}: the line does not say lib/plan.ts's year`,
    );
  }
});

test("configured, the yearly checkout goes to the yearly variant and nowhere else", async () => {
  const { checkoutUrl } = await load();
  const yearly = checkoutUrl("pro", "u-1", null, undefined, "yearly");
  assert.ok(yearly.startsWith(YEARLY), `the yearly checkout is not the yearly variant: ${yearly}`);
  const monthly = checkoutUrl("pro", "u-1");
  assert.ok(!monthly.startsWith(YEARLY), "the monthly checkout went to the yearly variant");
});
