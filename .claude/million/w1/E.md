### risk#1 [sev 3, effort S, OWNER] Paid but never upgraded: checkouts with no user_id or a bad user_id get a 200 and only a log line

EVIDENCE: app/api/webhooks/lemonsqueezy/route.ts:87-91 returns {ok:true, unmatched:true} when custom user_id is missing, and :106-111 logs 'PAID BUT NOT MATCHED' and returns 200 for a non-UUID. Because of the 200, Lemon Squeezy never retries and nobody is alerted. The buy URLs in lib/checkout.ts (stydra.lemonsqueezy.com/checkout/buy/863b1269-..., /45142fc4-...) are public, so buying from the Lemon Squeezy storefront or from a pasted bare link carries no user_id. user_email is already in the payload type (route.ts:59) but is never used for matching.

SUGGESTED FIX: When user_id is missing or invalid, look up the account by data.attributes.user_email with the admin client and grant the plan to that user. If nothing matches, return 500 so Lemon Squeezy retries and the failure shows up in its dashboard. Also turn off the public storefront/product page in Lemon Squeezy.

### risk#2 [sev 3, effort S] Quotas check the count before inserting, so parallel requests get unlimited Sonnet packs

EVIDENCE: lib/rate-limit.ts:331-334 counts the last minute and the month in parallel, :340/:345 compare, and only then does :351 insert the api_usage row. enforcePlanQuota counts separately at :585-598. In app/api/generate/route.ts the quota check runs at :165 and the rate limit at :173, before a claude-sonnet-4-6 call with max_tokens outputTokens(8000) (:200; lib/ai-error.ts:60). If a free user fires 50 requests at once, every one sees 0 of 3 packs and 0 of 4 per minute, so all 50 run: about $0.18 each for up to 80k characters in and 8k tokens out. The same race applies to solve, chat, extract and youtube.

SUGGESTED FIX: Insert first: write the api_usage row, then count including that row, and if the count is over the limit, void the row and return 429/403. That is a small reorder inside meterRequest and enforcePlanQuota. It can also be done atomically in one Postgres function using pg_advisory_xact_lock(hashtext(user_id||route)).

### risk#5 [sev 2, effort S] Anyone can post fake purchase and complete_registration events to the public /api/events endpoint

EVIDENCE: app/api/events/route.ts:155-172: rowFrom accepts any FUNNEL_EVENTS value, including 'purchase' (lib/funnel.ts:68), and takes any UUID user_id from the body. It inserts with the service-role client (:398-400) without authentication. :422-458 passes complete_registration, lead and initiate_checkout (lib/capi.ts:117-122) to Meta CAPI with an email and fbc taken from the body. The caps are in memory per server instance and keyed on the client's anon_id (:80-82, :99). Real purchases are already written on the server (lib/purchase.ts:371, :399).

SUGGESTED FIX: Remove 'purchase' from the events the public route accepts. For complete_registration and initiate_checkout, require a Bearer token and take user_id from requireAuth, not from the body.

### risk#6 [sev 2, effort S] Pro and Max usage ceilings were sized for Haiku, but packs run on Sonnet, so one subscriber can cost more than their price

EVIDENCE: lib/rate-limit.ts:114 reads 'generate: { perMinute: 4, perMonth: 50 }, // study packs (Haiku...)', but generate uses claude-sonnet-4-6 with 8000 output tokens (lib/ai-error.ts:60, generate/route.ts:200). With FAIR_USE_HEADROOM pro 3 / max 8 (lib/plan.ts:213-216), Pro gets 150 packs a month at up to about $0.18 each, roughly $27 against $7.99 ($5.59 with LAUNCH30). Max gets 400, roughly $72 against $24.99. Chat allows 300×3 turns, each with up to 150k characters of context (lib/input-limits.ts:158), about $0.04 per turn on Haiku.

SUGGESTED FIX: Set the generate caps so the worst case costs less than the price: for example, a per-plan generate perMonth of Pro 60 and Max 200 (the youtube limit already has a paidPerMonth pattern). Enable prompt caching on the tutor's pack context.

### risk#9 [sev 2, effort S, OWNER] Lemon Squeezy variant names are matched by substring to pick the plan, so renaming a variant breaks upgrades

EVIDENCE: lib/subscription.ts:45-48: planFromVariant lowercases variant_name and checks includes('max'), then includes('pro'). If neither matches, webhook/route.ts:122-127 logs 'PAID BUT NOT UPGRADED' and returns 500. A variant named 'Default', 'Monthly' or 'Annual' leaves a payer on free, and a name like 'Promo' maps to Pro.

SUGGESTED FIX: Map data.attributes.variant_id using LS_VARIANT_PRO and LS_VARIANT_MAX env vars, and use the name only as a fallback.

### risk#10 [sev 2, effort S] Deleting an account does not cancel the Lemon Squeezy subscription, so the user keeps being billed for a deleted account

EVIDENCE: app/api/delete-account/route.ts:75 loops over USER_SCOPED_TABLES and :146 calls auth.admin.deleteUser, with no Lemon Squeezy API call and no plan check. The only safeguard is a warning line (lib/i18n/dictionaries/en.ts:917 cancelBillingFirst, app/settings/page.tsx:1026). Later renewal webhooks carry a user_id that no longer exists. This invites refund requests and chargebacks.

SUGGESTED FIX: Before deleting, read the profile. If plan != 'free' and the subscription is still active, return 409 with code cancel_billing_first and a link to MANAGE_SUBSCRIPTION. An alternative is to cancel through the Lemon Squeezy API with LS_API_KEY.

### risk#13 [sev 1, effort S, OWNER] No check for test_mode on Lemon Squeezy events

EVIDENCE: grep -rn test_mode --include='*.ts' app lib returns nothing. The payload type at webhooks/lemonsqueezy/route.ts:59 never reads meta.test_mode. If a test-mode webhook points at production with the same secret, a test-card checkout grants a real plan.

SUGGESTED FIX: Add: if (payload.meta?.test_mode && process.env.LS_ALLOW_TEST_MODE !== '1') return 200 {ignored:'test_mode'}. Confirm in Lemon Squeezy that the test webhook does not use the production URL and secret.

### risk#14 [sev 1, effort S] Paused subscriptions and refunded payments keep the paid plan

EVIDENCE: lib/subscription.ts:33 LIVE=['active','past_due'] and :35 DEAD=['expired','unpaid']. :129 says 'Anything else (paused, ...) leaves the' plan unchanged, so a paused subscription or a subscription_payment_refunded event keeps Pro or Max.

SUGGESTED FIX: Add 'paused' to DEAD, and downgrade to free on the subscription_payment_refunded event.

### risk#15 [sev 1, effort S, OWNER] The IP hash salt has a public default, so stored IP hashes can be reversed

EVIDENCE: lib/anon-quota.ts:158: const salt = process.env.ANON_IP_SALT ?? 'stydra-anon-try'. The salt is in the public code, so if the env var is unset, all 4 billion IPv4 hashes in anon_try_usage can be brute-forced, and they are effectively stored personal data.

SUGGESTED FIX: Set ANON_IP_SALT to a random secret in Vercel, and make hashIp log an error when it is missing in production.

### risk#16 [sev 1, effort S, OWNER] The unsubscribe token key falls back to the service-role key or a hardcoded dev key

EVIDENCE: lib/reminders.ts:65: return process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'insecure-dev-key'. If both are unset, anyone can mint unsubscribe tokens. Otherwise the service-role secret is reused for a second purpose.

SUGGESTED FIX: Use a dedicated UNSUB_SECRET env var and refuse to create links when it is unset.

### risk#17 [sev 1, effort S] The cron secret is compared with a plain !== instead of a constant-time compare

EVIDENCE: app/api/cron/reminders/route.ts:195: if (auth !== `Bearer ${secret}`) return 401. The webhook already uses timingSafeEqual.

SUGGESTED FIX: Compare with crypto.timingSafeEqual on equal-length buffers, the same way the webhook route does.

### product#20 [sev 1, effort S] Stale comments label generate as Haiku although it runs on Sonnet 4.6

EVIDENCE: lib/rate-limit.ts:114 reads 'generate: { perMinute: 4, perMonth: 50 }, // study packs (Haiku, core feature)', but app/api/generate/route.ts:199 uses AI_GENERATE_MODEL = 'claude-sonnet-4-6' (lib/ai-error.ts:60). Anyone sizing caps from the comment underestimates per-pack cost about 3x.

SUGGESTED FIX: Change the comment at rate-limit.ts:114 to '(Sonnet 4.6, core feature)'.

### product#19 [sev 1, effort S] cache_control on the generate and /try prompts is a no-op (below the cache minimum)

EVIDENCE: generate's system prompt is about 2832 chars (~700 tokens), under Sonnet 4.6's 1024-token minimum cacheable prefix, and /try's DEMO_SYSTEM is 1601 chars (~400 tokens), under Haiku 4.5's 4096 minimum. Both still set cache_control (generate/route.ts:203). The comment at generate/route.ts:82-87 justifies keeping the card count out of the system prompt to protect a cache entry that never forms.

SUGGESTED FIX: No cost action needed; the savings would be under $0.002 per pack. Correct the comment at generate/route.ts:82-87 so future decisions aren't built on caching that doesn't happen.
