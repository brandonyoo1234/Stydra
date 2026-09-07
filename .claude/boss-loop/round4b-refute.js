export const meta = {
  name: 'round4b-refute',
  description: 'Round 4 batch B: re-judge the 26 recovered findings with three independent adversarial refuters each; two kills retire a finding, fewer than two answers leaves it unjudged',
  phases: [{ title: 'Refute', detail: 'three lenses per finding; two kills retire it' }],
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'
// The 26 batch-B findings, recovered from wf_e65e3009-6a6's journal after 71 of
// its 78 refuters died on a session limit. Baked in rather than passed as args
// so re-running this costs no orchestrator context.
const FINDINGS = [
 {
  "lens": "what-would-you-cut",
  "severity": 4,
  "title": "The notes the visitor pasted die at the demo boundary, so the funnel's only in-session checkout link sits behind a second act of retrieval in the Instagram webview",
  "evidence": "lib/pending-pack.ts:18-22 — `export type PendingPack = { title: string; flashcards: Flashcard[]; savedAt: number; };` — the source text is not carried. app/pack/[id]/page.tsx:2388-2390 (comment on the demo bridge) — \"No notes travel: the demo never kept them, and this is a link to /upload, not a claim that they are waiting there.\" app/upload/page.tsx:395 `const offersUpgrade = saved && packId !== null && !streaming && plan === \"free\";` and app/upload/page.tsx:1319-1327 `{offersUpgrade && (<p …>{t(\"upload.proWouldMake\", { count: PLAN_CARDS.pro })} <CheckoutLink plan=\"pro\" …>` — that CheckoutLink is the only checkout control anywhere on the ad path (/try → /auth → /claim → /onboarding → /pack has none; see the second finding), and it only exists after a *completed generation on /upload*. lib/pending-pack.ts:38-40 states the design assumption out loud: \"the cost of refusing is a visitor pasting their notes again — the notes are still theirs, still in their hands.\"",
  "cost": "Touches 100% of the signups the $100 buys. The ad session's shape is: paste once on /try, sign up, land on /pack, and then be asked to produce the same material a second time — in an in-app webview, after an email round trip that may have moved browsers. On 50",
  "fix": "Carry the notes in the same browser the pack is already carried in. Add `notes?: string` to `PendingPack` (lib/pending-pack.ts:18), write it in app/try/page.tsx:477 alongside `flashcards`, keep the existing `savedAt`/`accountCreated`/7-day rules so it is refused exactly when the pack is, and have /claim pass a flag to /upload that prefills the textarea from it. Nothing leaves the browser, so `growth.try.trustLine` (\"We don't keep what you paste here\") stays literally true — it is about our servers; label the prefill \"the notes you pasted on the demo, kept in this browser only\" so the reader can see that too. That turns the bridge from \"go find your notes again\" into one tap, which is the only cheap way to get a first-session visitor to the `proWouldMake` CheckoutLink."
 },
 {
  "lens": "what-would-you-cut",
  "severity": 3,
  "title": "Every ad signup is deliberately landed on /pack/<id>, and that screen contains no price, no upgrade control and no mention that Stydra is a paid product",
  "evidence": "app/claim/page.tsx:204 `await land(userId, `/pack/${claimed}`);` and app/claim/page.tsx:314 `const username = await land(userId, `/pack/${packId}`);` → lib/safe-path.ts:120-123 `landingFor` → `/onboarding?next=/pack/<id>` → /pack. Grep of app/pack/[id]/page.tsx for `/upgrade`, `CheckoutLink`, `PLAN_CARDS` returns nothing: the only imports from lib/plan.ts are `planRank` (page.tsx:7), used solely for the \"Pro\" pill on the tutor button at app/pack/[id]/page.tsx:2048-2062 — and in the Instagram webview `speechSupported` is false, so app/pack/[id]/page.tsx:2037-2046 renders a non-interactive `<span>` instead. The one paid affordance on the screen is not a link, and there is no other.",
  "cost": "100% of the accounts the $100 creates end their session here. The screen the campaign's whole spend converges on is the one screen in the product with nothing to buy. A visitor who finishes the demo, signs up, confirms email and keeps their pack — the campaign",
  "fix": "Under the demo-bridge section (app/pack/[id]/page.tsx:2391-2405), for `isOwner && plan === \"free\"`, render one honest line built from the plan tables the way /upgrade already does: `t(\"upgrade.freeStrip\", { packs: PLAN_PACK_QUOTA.free, cards: PLAN_CARDS.free })` followed by a `<CheckoutLink plan=\"pro\" userId email>` labelled with `t(\"landing.pricing.pricePro\")` and `PLAN_CARDS.pro`. No urgency, no scarcity, no new claim — the same two numbers /upgrade already states, on the screen that actually gets the traffic. Fire `upgrade_shown` there through `useFunnelOnce` so the panel can see whether it is read."
 },
 {
  "lens": "what-would-you-cut",
  "severity": 3,
  "title": "The pre-account copy says \"free\" five times and never once says the product is paid, so the ad installs the exact frame the upgrade has to overturn",
  "evidence": "On the happy path a /try visitor reads, in order: lib/i18n/dictionaries/en.ts:1616 `eyebrow: \"One free pack — no signup, no card\"`; :1644-1645 `saveHeading: { other: \"Save my {count} cards — free.\" }`; :1647 `saveBody: \"Create a free account and this pack lands in your library…\"`; :1651 `saveReassure: \"Free account. No card. About 20 seconds.\"`; :1682 `uploadNudgeCta: \"create a free account\"`. No string reachable before the account mentions a plan, a price, or that a paid tier exists — `PRICE_USD` (lib/plan.ts:320) and `DISCOUNT_PERCENT` (lib/checkout.ts:122) are not imported by app/try/page.tsx at all. The first time the word Pro or the number 7.99 can appear is after signup, after onboarding, on a screen the visitor has to go looking for.",
  "cost": "100% of ad traffic. Three rounds of \"every claim literally true\" produced a page that is true and silent: the visitor's model at signup is \"free tool I found on Instagram\", and the upgrade conversation then starts from surprise rather than from a decision they",
  "fix": "One added sentence, not a redesign, and no dark pattern in it — state the whole truth once where the eyebrow already sits (en.ts:1616): \"One free pack — no signup, no card. Free plan after that; Pro is $7.99 a month.\" Interpolate the price from `PRICE_USD.pro` so tests/price-truth.test.ts keeps it honest, and make \"$7.99 a month\" a link to /upgrade. This is strictly more informative than the current line, raises the quality of the lead Meta learns from, and gives the already-sold visitor the route to a price that this page does not currently have."
 },
 {
  "lens": "what-would-you-cut",
  "severity": 2,
  "title": "The bridge into the only upgrade surface leads with what the student did not get and promises a completion the next screen does not perform",
  "evidence": "lib/i18n/dictionaries/en.ts:1522-1524 — `demoBridgeTitle: \"Only the flashcards, so far\"`, `demoBridgeBody: \"A pack built from your own notes also gets a study guide and key concepts. This one has the flashcards — and the quiz runs on them right now. Paste or upload your notes and Stydra builds the rest.\"`, `demoBridgeCta: \"Build the full pack\"`. Rendered at app/pack/[id]/page.tsx:2396-2402 with `<Link href=\"/upload\">` at :2400 — /upload creates a *new* pack (app/upload/page.tsx:395 sets `packId` from a fresh save); nothing is ever added to the pack the reader is looking at. So \"builds the rest\" and \"the full pack\" describe an operation the product does not have, and the student who obeys ends the session with two packs, one of them a 6-card orphan, having spent one of the three `PLAN_PACK_QUOTA.free` (lib/plan.ts:130) generations they get that month.",
  "cost": "Every ad signup that claims a demo pack — i.e. the campaign's whole converting population — reads this as the first headline inside their own account, and it is a deficiency notice at the exact moment of delivery. The half that is untrue-in-effect (\"builds the",
  "fix": "Rewrite both strings in all ten dictionaries, keeping every fact: title → \"Your cards are saved. Now the full pack.\"; body → \"A pack built from your notes also gets a study guide and key concepts — the quiz already runs on these cards. Paste or upload the same notes and Stydra builds you the full pack.\" (\"a full pack\", not \"the rest\" of this one). Pair it with the notes carry-over from the first finding and the CTA becomes a tap instead of an errand."
 },
 {
  "lens": "what-would-you-cut",
  "severity": 2,
  "title": "The same fact is written twice — forward-facing for the signed-in reader, deficit-facing for the paid stranger — and the stranger gets the version that undercuts the demo they just watched",
  "evidence": "lib/i18n/dictionaries/en.ts:1668-1669, shown only when `accountId` is set (app/try/page.tsx:1035): `signedInNotice: \"You're already signed in. In the app the same notes make a fuller pack — more cards, a study guide and key concepts — and it saves itself.\"` versus en.ts:1685-1686, the last sentence a stranger reads under their cards (app/try/page.tsx:1517-1521): `footnote: { other: \"This demo wrote {count} cards with a fast model. Inside the app, packs are built with a stronger one — more cards, plus a study guide and key concepts.\" }`. Identical facts; the paid visitor's version opens by telling them the demonstration they just watched was run on the cheap model.",
  "cost": "Every ad visitor who completes a demo — the campaign's optimised `lead` event — reads it. It is the page's last word before the decision to sign up, and it is spent devaluing the proof rather than describing the upgrade. The information is the strongest argume",
  "fix": "Give the stranger the sentence that already exists for the signed-in reader. Replace the footnote with: \"In the app the same notes make a fuller pack — more cards, plus a study guide and key concepts.\" Every clause is already true and already shipped in ten languages at en.ts:1668; it drops \"with a fast model\", which is an implementation detail the buyer can only read as an apology, and it keeps the plural/singular split the count needs."
 },
 {
  "lens": "positioning",
  "severity": 4,
  "title": "The ad funnel's terminal screen is /pack/[id], and the one moment the product proves it beats Quizlet — the AI-graded recall summary — is followed by no offer, no price, and no plan at all",
  "evidence": "app/claim/page.tsx:314 `const username = await land(userId, \\`/pack/${packId}\\`);` — every claimed ad signup ends the session on /pack/[id], not /dashboard. In that file, app/pack/[id]/page.tsx:578-605 renders the payoff — `t(\"pack.recallComplete\")`, `t(\"pack.recalledFromMemory\", { correct, total })`, `t(\"pack.cardsToRevisit\")` — after /api/grade (line 489) has marked answers the student typed from memory. /api/grade is in no `enforcePlanFeature` call (the only three are app/api/chat/route.ts:48, app/api/deepdive/route.ts:23, app/api/podcast/route.ts:31), so the free ad signup genuinely feels the differentiator. Nothing follows it: `grep -rln \"UpgradePrompt|UpgradeWall|UpgradeNudge|CheckoutLink\" app` returns eleven files and app/pack/[id]/page.tsx is not one of them. The screen's single mention of a paid tier is a padlock — app/pack/[id]/page.tsx:2066 `<Icon name=\"lock\" .../> Pro` — on the voice tutor, the one feature the Instagram webview cannot run. Meanwhile both surfaces built to make the ceiling felt are structurally off for this cohort: lib/upgrade-nudge.ts:22 `return plan === \"free\" && packsCount >= threshold` with the deployed threshold 2 (RESUME.md:100), and lib/upgrade-nudge.ts:112-113 `const remaining = quota - used; return remaining === 1` — an account holding exactly one claimed pack satisfies neither.",
  "cost": "Touches 100% of the people on a $100 spend who could ever pay — roughly 8-12 accounts out of ~130 clicks — and it touches them at the highest-intent second in the whole funnel. Every other ask in the app (dashboard, settings, profile, upload, or a feature wall",
  "fix": "Under the recall summary at app/pack/[id]/page.tsx:605, for `plan === \"free\"` only and only after a session where cards were actually graded, render one honest line plus a `CheckoutLink plan=\"pro\"` and fire `upgrade_shown`: numbers straight from lib/plan.ts — \"That grading is the whole system. Free gives you {PLAN_PACK_QUOTA.free} packs a month at {PLAN_CARDS.free} cards each; Pro is unlimited packs at {PLAN_CARDS.pro} — {PRICE_USD.pro}/mo.\" No deadline, no scarcity, dismissible, once per session."
 },
 {
  "lens": "positioning",
  "severity": 3,
  "title": "None of the 19 bullets on the three pricing cards names a single thing Quizlet, Anki or ChatGPT cannot do — Pro's only two non-quantity bullets describe what the visitor already gets free",
  "evidence": "lib/i18n/dictionaries/en.ts:320-324 is the entire feature argument, reused verbatim by app/upgrade/page.tsx:235/244/264. Pro is `proF1: \"Everything in Free, plus:\"`, `proF2: \"25 flashcards per pack\"`, `proF3: \"Unlimited study packs\"`, `proF4: \"40 photo problem solves a month\"` — four slots of quantity — then the only two capability claims: `proF5: \"AI tutor on every page — text or live voice\"` and `proF6: \"Deep-dive articles\"`. A chatbot and AI-written articles are precisely what a student's free ChatGPT already is. The product's own matrix says its real differentiators are elsewhere: en.ts:301-303 `r5: \"Free-recall grading — type it from memory, AI marks it\"`, `r6: \"Explains why your wrong answer was wrong\"`, `r7: \"Weak-spots session built from cards you missed\"` — the rows lib/comparison.ts:104-105 calls \"the genuine differentiators, all of which are built in this repo\". Those three strings appear in zero pricing bullets. The claim that would separate proF5 from ChatGPT is true and unused: app/api/chat/route.ts:91-110 builds `packsContext` from the student's own packs and line 154 instructs \"Reference their actual flashcard content and terms whenever relevant\".",
  "cost": "Reaches everyone who gets to a price — the /upgrade page, and every wall and nudge that reuses `landing.pricing.*`. A visitor who has already decided \"Quizlet does this free\" reads a card that agrees with them: more cards, more packs, a chatbot. On a $100 test",
  "fix": "Rewrite two strings in all ten dictionaries, no code change: proF5 → \"AI tutor that answers from your own packs, on every page\" (true per app/api/chat/route.ts:91-110), and proF6 → replace \"Deep-dive articles\" with the capability that has no free equivalent, e.g. \"Deep-dive explainers on any subject you've studied\". Then move one differentiator into `proDesc` (en.ts:321) so the card's first sentence says what nothing free does: type the answer from memory and the AI marks it against your own material."
 },
 {
  "lens": "positioning",
  "severity": 3,
  "title": "The launch discount is stated as a percentage the buyer has to compute; the real first-month price ($5.59) is never printed anywhere in the product",
  "evidence": "lib/i18n/dictionaries/en.ts:1154 `discountLine: \"First month {percent}% off — applied automatically at checkout.\"`, rendered at app/upgrade/page.tsx:214 with `{ percent: DISCOUNT_PERCENT }`. The discount is real and unconditional — lib/checkout.ts:114 `DISCOUNT_CODE = … ?? \"LAUNCH30\"`, lib/checkout.ts:122-124 `DISCOUNT_PERCENT = … ?? \"30\"`, lib/checkout.ts:144 `params.set(\"checkout[discount_code]\", DISCOUNT_CODE)` — so 30% off $7.99 is $5.59 and off $24.99 is $17.49, both derivable from `PRICE_USD` (lib/plan.ts:320) at build time. What the phone actually shows is `$7.99` in `font-display text-4xl font-bold` (app/upgrade/page.tsx:349) and, in 12px under it, a percentage. The single strongest true price sentence this product owns — \"$5.59 for your first month\" — is not on the card, not on the button, not in `upgrade.anchor` (en.ts:1151, which quotes the full $7.99), and not in `upgradeWall.upgradePro` (en.ts:1140, \"Upgrade to Pro — $7.99/mo\").",
  "cost": "Every visitor who reaches a price sees a 43% higher opening ask than the one the checkout will actually charge. On a $100 test where a single conversion is the whole result, printing the number the buyer will really be charged is the cheapest lift available an",
  "fix": "Add a `firstMonth` key alongside `discountLine` (en.ts:1154, ten locales) reading \"First month {first} — {percent}% off, applied automatically. {price}/month after.\" and compute `first` in app/upgrade/page.tsx from `PRICE_USD[plan] * (1 - DISCOUNT_PERCENT / 100)` via the existing `statePrice` helper, guarded by the same `DISCOUNT_PERCENT > 0` that already gates line 213. Extend tests/price-truth.test.ts to hold the computed value to PRICE_USD so the two cannot drift."
 },
 {
  "lens": "positioning",
  "severity": 2,
  "title": "On the phone, /upgrade's Get Pro button renders above the feature list, so the $7.99 ask is made after a twelve-word description and before a single reason",
  "evidence": "app/upgrade/page.tsx:354 `<ul className=\"order-3 sm:order-2 …\">` holds the six Pro bullets, while app/upgrade/page.tsx:361 `<div className=\"order-2 sm:order-3\">{p.cta}</div>` holds the button — so on any viewport below `sm` (the Instagram webview is ~375px) the mobile reading order is: name, `$7.99`, discount percentage, `proDesc` = \"The full study system, for one exam season or all of them.\" (en.ts:321), [Get Pro], refund and payment-trust paragraphs, and only then the reasons to press it. The desktop grid keeps the persuasive order; the phone — which is ~100% of ad traffic — inverts it. The docblock at app/upgrade/page.tsx:49-51 gives fold height as the rationale, which is a layout argument, not an argument about what a stranger needs to have read before a price is asked of them.",
  "cost": "Hits every mobile visitor who reaches /upgrade. The one line standing between the price and the button is a description that could describe any study app, so the button is pressed — or not pressed — on no information. Worth a measurable share of an already thi",
  "fix": "Keep the list where it is and hoist the two load-bearing bullets into the header block that already sits above the CTA (app/upgrade/page.tsx:344-353), or fold them into `proDesc` so the phone reads: $7.99 · unlimited packs at 25 cards, and an AI tutor that answers from your own packs · [Get Pro]. No layout rewrite and no extra fold height."
 },
 {
  "lens": "edge-states",
  "severity": 4,
  "title": "An expired or already-used confirmation link lands on /claim, which lies for four seconds and then dumps the visitor on a sign-in form that dead-ends",
  "evidence": "Supabase's verify endpoint redirects a bad link to `emailRedirectTo` with `#error=access_denied&error_code=otp_expired`. That URL is `${origin}${signupDestination(redirect)}` = `/claim` (app/auth/page.tsx:384, lib/safe-path.ts:97-101). Nothing in the app reads it: `grep -rn \"error_code|error_description\" app/ lib/` returns only a comment in lib/recovery-link.ts:30. So /claim renders `<div role=\"status\">` with `growth.claim.saving` = \"Saving your pack…\" and `savingSub` = \"One moment — putting it in your library.\" (app/claim/page.tsx:453-459, en.ts:1691-1692) while nothing is being saved, then app/claim/page.tsx:384-386 `setTimeout(() => { if (!arrived.current) router.replace(signInHref(\"/claim\")); }, 4000)` sends them to `/auth?redirect=/claim` — no intent param, so /auth opens on the SIGN IN form with no message about what happened. Signing in with the account they just made returns `email_not_confirmed` → `auth.errUnconfirmed` = \"Confirm your email first — we sent you a link when you signed up.\" (lib/auth-errors.ts:44, en.ts:396), pointing at the dead link. `grep -rn resend app/auth lib/auth-errors.ts en.ts` → zero hits: there is no resend control. /reset-password owns exactly this state properly (lib/recovery-link.ts:35 `RecoveryPhase = \"ready\" | \"expired\" | ...`); the money path does not.",
  "cost": "Every ad signup finishes through this one email link. Reached by a link tapped twice, opened past its expiry, opened on a device with no session, or consumed by a mail-security scanner before the student ever taps it — a real single-digit-to-low-double-digit p",
  "fix": "In /claim's mount effect, parse `window.location.hash` with `URLSearchParams` before anything else (lib/recovery-link.ts already does this and its comment names `error_description` as the reason). If `error_code`/`error` is present, never render \"Saving your pack…\": `router.replace(\"/auth?intent=signup&redirect=/claim&expired=1\")` immediately, and have /auth show the sentence /reset-password already writes for this — \"that link has expired or has already been used; enter your email and we'll send a fresh one\" — on the SIGNUP tab, where re-submitting the same address makes Supabase re-send the confirmation. One new translated key, one fragment read."
 },
 {
  "lens": "edge-states",
  "severity": 3,
  "title": "The visitor whose pack was lost in the browser hop is then silently charged for that lost pack, so their first real pack costs two of their three free ones",
  "evidence": "app/api/generate/route.ts:151 `await claimAnonPack(user.id, hashIp(clientIp(request)), existingAnonId(request));` runs BEFORE `enforceGenerateQuota` (:155) and `enforceRateLimit` (:161), and claimAnonPack ends with `chargeUsage(supabase, userId, \"generate\")` (lib/anon-quota.ts:409). lib/anon-quota.ts:396-397 falls back to the IP when the cookie is absent: `let id = anonId ? await oldestUnclaimed(supabase, \"anon_id\", anonId) : undefined; if (id === undefined) id = await oldestUnclaimed(supabase, \"ip_hash\", ipHash);`. The `carry=lost` visitor is by definition the one whose browser changed between the demo and the signup, so `existingAnonId(request)` is null and the IP path always fires — on Instagram traffic that IP is a carrier NAT. They land on app/upload/page.tsx:1011-1013 reading `upload.carryLost` = \"Your pack didn't make it through signup — this browser didn't keep it.\" (en.ts:479-480), paste again, and the one generate spends two of `PLAN_PACK_QUOTA.free = 3` (lib/plan.ts:129-130). The counter beside them (app/upload/page.tsx:432 `readAllowance(... PLAN_PACK_QUOTA)`) drops 3→1 for one pack, and the refusal they hit a pack early reads \"You've used all 3 free packs this month.\" (lib/rate-limit.ts:503) — false for someone who made two.",
  "cost": "Touches every signup that completes in a different browser from the demo — the hop CheckoutLink and lib/anon-quota.ts both document as this funnel's normal shape — plus any signup sharing a carrier IP with an unclaimed demo row. Those users hit the paywall hav",
  "fix": "Do not charge the fold when the pack was never delivered. /claim already knows: it routes to `/upload?carry=lost` and `?carry=notyours` precisely when the demo did not reach the account. Have those two exits mark the anon row claimed WITHOUT the `chargeUsage` call (an extra `charge: boolean` argument on claimAnonPack, passed false when the generate request carries `?carry=lost|notyours`), or simply drop the IP fallback when `existingAnonId` is null — the cookie is the only evidence that this account made that demo, and the comment at lib/anon-quota.ts:150 already concedes an unmatched demo going uncounted is \"fine\"."
 },
 {
  "lens": "edge-states",
  "severity": 3,
  "title": "In the Instagram webview the checkout replaces the app and nothing brings the buyer back, contradicting the comment that says it does",
  "evidence": "components/CheckoutLink.tsx:219-225 renders the in-app branch as a plain same-tab `<a href={href}>`, and the comment above it at :212-214 asserts \"Same-tab is the boring path and the one that survives: the visitor comes back to this page, the poll above notices, and the plan updates in front of them.\" Nothing causes that return. `checkoutUrl` (lib/checkout.ts:126-146) sets `checkout[custom][user_id]`, `checkout[email]`, the three Meta keys and `checkout[discount_code]` — and no success/redirect URL at all; `grep -rn \"success_url|redirect_url\" .` across the repo and all docs returns zero hits. So the last screen a paying customer sees is lemonsqueezy.com's own confirmation, inside a webview whose only control is a back chevron that walks back into the checkout form, not into Stydra. `usePlanRefresh` (app/upgrade/page.tsx:68) fires on `pageshow`/`visibilitychange` for a page nobody navigates back to.",
  "cost": "This is ~100% of the campaign's buyers, since inApp is exactly the Instagram webview the ad opens in. It does not lose the charge, but it loses the moment after it: no \"Pro is live\", no route into the product they just bought, no first paid pack. A buyer stran",
  "fix": "Set a post-purchase return in `checkoutUrl` alongside the discount code — `params.set(\"checkout[success_url]\", \"https://stydra.xyz/dashboard?upgraded=1\")` if the store honours the URL param, otherwise set the product's \"Redirect to URL after purchase\" in Lemon Squeezy to the same path and record it in HANDOFF-CONVERSION.md as a launch gate. Then have /dashboard read `?upgraded=1` and show the plan it just bought. Either way, delete or correct the comment at CheckoutLink.tsx:212-214, which currently states a behaviour the code does not produce."
 },
 {
  "lens": "edge-states",
  "severity": 3,
  "title": "A stream that dies after the 200 burns the visitor's one lifetime demo, and the retry tells them they already used it",
  "evidence": "app/api/try/route.ts:285-291 declines to refund on purpose: \"No `keeps`, deliberately, and no refund after it: the line above says a demo that starts and then dies stays counted… 'refund me when the output was empty' is the lever an abuser pulls.\" The refund calls at :229, :271 and :306 are all before the Response is handed back, so a relay that emits zero bytes — Anthropic dropping after headers, or iOS suspending the backgrounded Instagram webview mid-stream — leaves the `anon_try_usage` row charged. The client throws `stream carried no usable card` (app/try/page.tsx:727) and shows `growth.try.failed` = \"That didn't work. Please try again in a moment.\" (en.ts:1641), which invites the retry. That retry hits `ANON_PACKS_PER_IP = 1` (lib/anon-quota.ts:43) and is answered with `demo_ip_used` → \"You've already used your free demo pack.\" (en.ts:1638) — for a demo they never saw. HANDOFF-CONVERSION.md:23 calls that exact sentence \"the most expensive sentence in the funnel and it is shown to someone whose click was paid for.\"",
  "cost": "Hits the share of paid clicks whose stream dies after headers — mobile webview, backgrounded app, upstream hiccup. Each one permanently loses that visitor's demo, the campaign's optimisation event (Lead never fires: reportLead is gated on `acc.cards.length > 0",
  "fix": "Refund only on server-observed emptiness, which an abuser cannot exploit because it hands them nothing: lib/sse-relay.ts:25-33 already returns `kept`, and app/api/generate/route.ts:225-229 already bills on it. Pass the same `isKeptItem` predicate into /api/try's `relayTextDeltas` call (route.ts:291) and `await refundDemo(claim.attemptId)` inside the stream's `start` when `kept === false`. The comment's objection is to a client-asserted empty output; this is the server counting its own bytes."
 },
 {
  "lens": "non-english",
  "severity": 3,
  "title": "The ad's ?lang= never reaches profiles.language, so the language dies at the email-confirmation browser hop and every retention email goes out in English",
  "evidence": "app/language-provider.tsx:55-57 — a link that names a language sets state directly (`chosen = asked; localStorage.setItem(STORAGE_KEY, asked)`) and never goes through `setLocale`, which at app/language-provider.tsx:161 is the ONLY line in the app that writes the column: `await saveProfile(supabase, userData.user.id, { language: l })` (the other writer is app/settings/page.tsx:499). The signup call deliberately builds a cross-hop carrier and puts only the campaign in it — app/auth/page.tsx:384-393: `emailRedirectTo: `${window.location.origin}${signupDestination(redirect)}`` (no lang) and `data: attributionFields(firstTouch())` under the comment \"the one store that survives the hop this funnel has in the middle of it\". app/onboarding/page.tsx:218-223 then reads it back and writes `{ username: name }` + `attributionFields(attribution)` — no `language`. Consequence at app/api/cron/reminders/route.ts:370: `const locale = isLocale(prof?.language) ? prof.language : DEFAULT_LOCALE;` under the comment \"in the language the student chose inside it\". /claim writes attribution only (app/claim/page.tsx:301).",
  "cost": "$0 on batch 1, which is ?lang=en (META-ADS-BATCH-1.md:293). The moment any row of the runbook's own locale table is used (META-ADS-RUNBOOK.md:157-166, `hi`→IN, `si`→LK), it costs the entire back half of the funnel for 100% of that ad set's signups: the confirm",
  "fix": "Two lines, both beside code that already does exactly this for the campaign. In app/auth/page.tsx:391 add `language: locale` to the `data` object next to `attributionFields(firstTouch())`, and build `emailRedirectTo` with the lang param appended (`signupDestination` returns either `/claim` or `/onboarding?next=…`, so append with `?`/`&` chosen from whether the string already contains `?`). In app/onboarding/page.tsx:222 add `language` to the object already being written in the same `saveProfileWithOptional` call, resolved from user_metadata the way `attributionFromMetadata` resolves the campaign — one write, no second profiles row."
 },
 {
  "lens": "non-english",
  "severity": 3,
  "title": "Chinese sells a free trial in the pricing block — 零风险试用 sits between the $7.99 price and the plan cards — and the test that exists to forbid it cannot see that namespace or that script",
  "evidence": "lib/i18n/dictionaries/zh.ts:246 `riskTitle: \"零风险试用。\"` — literally \"zero-risk trial\" — printed immediately after zh.ts:244-245 `pricePro: \"$7.99\"` / `priceMax: \"$24.99\"`. Also zh.ts:98 `tryFree: \"免费试用\"` (nav), zh.ts:108 `ctaSecondary: \"免费试用——无需账号\"` (hero), zh.ts:1396 `honestCta: \"免费试用——无需账号\"`. 免费试用 is the standard Chinese SaaS label for a time-limited free trial of a paid plan; English source is \"Try it risk-free.\" / \"Try it free\". The guard is tests/try-message-match.test.ts:99-107, `test(\"no locale offers a trial\")`: it reads only `(dict.growth).try` — so it cannot see `landing.pricing`, `landing.nav`, `landing.hero`, or even `growth.proof` — and it matches only four Latin substrings, `[\"free trial\", \"trial period\", \"essai gratuit\", \"prueba gratuita\"]`. Nothing in the suite can spell 试用. The honest phrasing already exists two lines above the violation: zh.ts:107 `ctaPrimary: \"免费开始\"`.",
  "cost": "$0 on batch 1 (English-only), but it breaks the product's one absolute copy rule, and it breaks it in the one place a buyer looks before paying. On the day the runbook's `zh` row (META-ADS-RUNBOOK.md:164) is used it costs that ad set's refund rate outright: a ",
  "fix": "zh.ts:246 → `riskTitle: \"零风险。\"` (the following riskBody already explains the 7-day refund, so the word does no work); zh.ts:98/108/1396 → `免费开始` / `免费开始——无需账号`, matching zh.ts:107. Then widen tests/try-message-match.test.ts:99 to `JSON.stringify(dict)` rather than `dict.growth.try`, and extend the word list past Latin script: `试用`, `体验版`, `無料トライアル`, `無料体験`, `무료 체험`, `평가판`, `kostenlose Testversion`, `Testphase`, `teste grátis`, `período de teste`, `ट्रायल`, `නොමිලේ අත්හදා බැලීමේ කාලය`. Without that widening the rule is unenforced in six of ten languages."
 },
 {
  "lens": "non-english",
  "severity": 2,
  "title": "The runbook tells the operator to point the Chinese ad set at Taiwan, and the Chinese dictionary is Simplified",
  "evidence": "META-ADS-RUNBOOK.md:164 — `| `zh` | Chinese | TW, SG, MY |` — under the rule at line 148, \"**Ad language = `?lang=` code = ad-set geo. Always, no exceptions.**\" lib/i18n/dictionaries/zh.ts is Simplified throughout: zh.ts:104 `titleLine1: \"别再重读。\"`, zh.ts:270 `\"你的笔记和学习包属于你。绝不出售…\"` — 别/笔记/学习/绝 are Simplified forms (Traditional: 別/筆記/學習/絕). There is no zh-Hant dictionary; LOCALES in lib/i18n/config.ts has a single `zh`, and the pre-hydration script (lib/i18n/pre-hydration.ts:34) truncates `zh-TW` to `zh`, so a Taiwanese visitor is served Simplified with no way to get anything else.",
  "cost": "$0 today — no zh ad set exists. It costs one whole ad set's budget the first time someone follows this row: a Taiwanese student lands on a page in the wrong script with mainland vocabulary (学习包), which reads as an ad aimed at somebody else, and bounces before ",
  "fix": "Change META-ADS-RUNBOOK.md:164 to `| `zh` | Chinese (Simplified) | SG, MY |` and add one sentence saying the dictionary is Simplified, so TW needs a zh-Hant locale before it can be advertised to. One line of documentation, no code."
 },
 {
  "lens": "non-english",
  "severity": 2,
  "title": "BrowserHint tells the visitor in their own language that the copied link keeps their language — and on /auth and /voice-tutor it copies a URL with no lang in it",
  "evidence": "components/BrowserHint.tsx:83 `setHref(window.location.href)` — whatever is in the address bar, nothing appended. The copy it sits under promises otherwise: en.ts:1612 `how: \"…copy the link below and paste it there — it keeps your language and the page you're on:\"`; si.ts:1368 `\"…එය ඔබේ භාෂාවත් ඔබ දැන් සිටින පිටුවත් එලෙසම තබා ගනී\"`; hi.ts:1356 `\"…इससे आपकी भाषा और आप जिस पेज पर हैं, दोनों वैसे ही बने रहते हैं\"`. The promise holds at app/try/page.tsx:1587, where `?lang=si` is still in the URL from the ad. It is false at app/auth/page.tsx:485 and app/voice-tutor/page.tsx:1219: nothing in the funnel re-appends the param (langLink in components/LocalizedLanding.tsx:70 is only used by the /es-style landing routes), so those URLs are bare, the destination browser has an empty localStorage, and the pasted page opens in English.",
  "cost": "Small but real on a locale ad set: the /auth hint is suppressed when a stash exists (app/auth/page.tsx:485 `!midClaim && !holdsStash`), so the pack-carrying ad visitor is spared — this hits the /auth arrival with no pack and the /voice-tutor visitor, who does ",
  "fix": "In components/BrowserHint.tsx:83, append the current locale to the copied URL before storing it: read `locale` from the `useI18n()` the component already imports at line 5, and set the `LANG_PARAM` on a `new URL(window.location.href)` when it is absent. One expression, and it makes the sentence true on all three render sites."
 },
 {
  "lens": "non-english",
  "severity": 2,
  "title": "French flips between vous and tu inside the same funnel — including the same sentence written twice, and both of the screens that ask for money",
  "evidence": "The identical sentence, two registers: lib/i18n/dictionaries/fr.ts:22 `loadFailed: \"Impossible de charger ceci pour le moment. Vérifiez votre connexion et réessayez.\"` (vous) against fr.ts:624 `offline: \"Tu sembles hors ligne. Vérifie ta connexion et réessaie.\"` (tu). The two money asks disagree the same way: fr.ts:954 `freeStrip: \"Vous êtes sur Free : {packs} packs d'étude par mois, {cards} cartes chacun.\"` on /upgrade against fr.ts:627 `quotaSolveFree: \"Tu as utilisé les {quota} résolutions… Passe à Pro pour en avoir 40 par mois…\"`, which is the upgrade prompt on /solve. The split is not by surface — both pairs are the same kind of string — it is a 240-to-70 vous/tu mix inside one file (growth.* and landing.* are cleanly vous; upload.*, dashboard.*, errors.*, reset.* are tu). No other locale does this: de is `du` throughout (de.ts:275 \"wir sehen deine Kartennummer nie\", \"Du bist auf Free\"), es is `tú` throughout.",
  "cost": "$0 on batch 1. On a French ad set — which the runbook permits at META-ADS-RUNBOOK.md:165 for CA-Québec, MA, SN — the register flip is the single clearest tell of machine translation to a French reader, and it happens on the pricing page and on the quota wall, ",
  "fix": "Pick vous (it is already what every marketing and growth surface uses, and what /upgrade uses) and rewrite the tu-form strings in fr.ts — the namespaces are contiguous: upload.* (fr.ts:375-395), dashboard.* (547-548), invite.* (565-581), errors.* (610-631), reset.* (350-360), tutor.* (77-90). Roughly 70 strings, mechanical, no claim changes. Then add a test beside tests/i18n.test.ts asserting fr contains no standalone `\\btu\\b|\\bton\\b|\\btes\\b|toi\\b` so it cannot drift back."
 },
 {
  "lens": "compliance",
  "severity": 3,
  "title": "Opting out of measurement does not stop the purchase report to Meta: the two Meta cookies survive the opt-out, are read without a consent check at checkout, and the webhook relays them plus a hashed email, hashed name and account id to Meta anyway",
  "evidence": "app/privacy/page.tsx:116-119 (§13) promises \"From the moment you press it, no further report goes to Meta and no further row is written to our log from this browser\", and :111 promises EEA/UK visitors \"Until you accept, the Meta pixel is not loaded, nothing is sent to Meta\". The code has no such gate on the purchase path. lib/funnel.ts:213-227 `setConsent(\"denied\")` writes the cookie and the localStorage copy and touches nothing else — `_fbp` and `_fbc` are still in the jar. components/CheckoutLink.tsx:28 reads them unconditionally: `return { fbp: readCookie(\"_fbp\"), fbc: readCookie(\"_fbc\"), ua: userAgent() };`. lib/checkout.ts:135-136 puts them on the Lemon Squeezy URL as `checkout[custom][fbp]`/`[fbc]`. lib/purchase.ts:191-249 `reportPurchase` then calls `relayToMeta` with `identity: { email, userId, fbp, fbc, fbclid, userAgent, firstName, lastName }` — grep for `consent` in lib/purchase.ts returns nothing. lib/capi.ts:231-243 turns that into `em`, `external_id`, `fn`, `ln`, `fbp`, `fbc`, and lib/purchase.ts:228-229 adds `value: PRICE_USD[plan]`. The only other `relayToMeta` call site, app/api/events/route.ts:383, IS gated (route.ts:317). Privacy §12 at :309 additionally states those cookies are \"never [set] for anyone who has opted out or whose browser sends GPC\".",
  "cost": "Direct revenue on $100 of spend: near zero — it touches only the visitors who decline (EEA/UK who never answer, GPC browsers, anyone who uses the /privacy switch), which on English-language Instagram traffic is a small slice. What it costs is the campaign itse",
  "fix": "Three small changes, all in the direction of less. (1) components/CheckoutLink.tsx:28 — return `{ fbp: null, fbc: null, ua: userAgent() }` unless `readConsent() === \"granted\"`. (2) lib/checkout.ts:126 — set one more custom field, `checkout[custom][consent]`, from `readConsent()` at click time, and in lib/purchase.ts:220 skip the `relayToMeta` block (keeping the `funnel_events` insert at :203, which is ours) when that field is not \"granted\"; the webhook has no other way to know, so the answer has to travel with the checkout. (3) In components/PrivacyChoices.tsx's decline handler and ConsentStrip's, expire `_fbp` and `_fbc` (`document.cookie = \"_fbp=; Path=/; Max-Age=0\"`) so §12:309 is true of the state and not only of the writing."
 },
 {
  "lens": "compliance",
  "severity": 3,
  "title": "Section 4 tells the reader the Meta pixel loads on a fixed list of nine pages; app/layout.tsx loads it on every page in the app, and the file's own comments say so",
  "evidence": "app/privacy/page.tsx:247 (§4): \"A Meta measurement tool (the \\\"Meta pixel\\\") may load in your browser on a fixed list of pages — the homepage, our marketing and comparison pages, the free demo, sign-up, the page where a demo pack is claimed, and the first-run setup that follows sign-up\". lib/pixel-boot.ts:186-188 says the opposite in terms: \"A path outside that list still gets the library, initialised and quiet, so that a client-side navigation onto a funnel page has an `fbq` to call.\" `PIXEL_PAGE_VIEW_PATHS` (lib/pixel-boot.ts:102-110) governs only the `track PageView` at the end of the snippet (:255-257); the fbevents.js `<script>` insert and `fbq('init',P)` at :237-249 run first and unconditionally. app/layout.tsx:271-272 renders that script from the ROOT layout — so on /dashboard, /settings, /pack/*, /upgrade, /terms and /privacy itself, a consented visitor's browser fetches connect.facebook.net and initialises the pixel. lib/pixel-boot.ts:213-215 states the consequence in the repo's own words: \"Denied and pending both mean no library and no `fbq` at all, which also means no `_fbp` — Meta's cookie is written by fbevents.js\". So the library that writes `_fbp` runs on pages §4 says it is not on.",
  "cost": "Zero revenue on the ad path — the pixel is doing its job. The exposure is that the most checkable factual sentence in the notice is wrong in the direction that flatters us, and it is wrong by inspection: open /settings with devtools and there is a request to c",
  "fix": "One sentence, no code change: in app/privacy/page.tsx:247 replace \"may load in your browser on a fixed list of pages — …\" with \"loads in your browser on every page of the site, and reports a page view from a fixed list of pages — …\". If the narrower statement is the one you want to keep, move the `if(OK)` gate in lib/pixel-boot.ts:266 to also require `p` to be in `A`, and accept that a client-side navigation onto /try mid-visit then has no `fbq` (call `bootPixel()` from that page's mount to recover it)."
 },
 {
  "lens": "compliance",
  "severity": 3,
  "title": "Both documents tell a buyer that closing the account ends things; lib/cancel-first.ts documents that the Lemon Squeezy subscription keeps charging and that deletion destroys the only route to cancel it",
  "evidence": "lib/cancel-first.ts:4-19: \"Not one line of it touches Lemon Squeezy, and none of it could: the only Lemon Squeezy credential this app has is `LEMONSQUEEZY_WEBHOOK_SECRET` … There is no API key, so there is no call that ends a subscription. … the app's whole route to cancelling is `profiles.customer_portal_url` … and the deletion destroys the `profiles` row it lives on and the auth user needed to sign in and read it.\" The in-app Danger Zone was fixed for this; the two documents a buyer reads before entering a card were not. app/terms/page.tsx:191 (§16 By you): \"You may stop using the Service and close your account at any time by contacting us at [email].\" app/privacy/page.tsx:297 (§10): \"Upon your request to terminate your account, we will deactivate or delete your account and information from our active databases.\" Neither mentions the standing charge. app/terms/page.tsx:112 states cancellation as a separate act but never warns that the two are ordered.",
  "cost": "This is the chargeback. A student deletes the account, is charged $24.99 the following month, cannot sign in to reach the portal, and the issuer reads Terms §16 — which told them closing the account was a thing they could do at any time by email — and rules fo",
  "fix": "Add one clause to each. app/terms/page.tsx:191 — \"Closing your account does not cancel a paid subscription: cancel it first from Manage billing in Settings, or email us and we will cancel it for you.\" app/privacy/page.tsx:297 — the same sentence, since §10 is the one a data-request reader lands on. Both are literally true today and neither needs code. (The stronger version, if an LS API key is ever added, is to refuse the deletion until `billingOutlivesDeletion` is false.)"
 },
 {
  "lens": "compliance",
  "severity": 3,
  "title": "All three ads are written as second-person assertions about the viewer's ability and situation, which is the shape Meta's Personal Attributes review rejects — and there is no fourth ad to fall back on",
  "evidence": "META-ADS-BATCH-1.md:249 — \"You reread the same page four times and still can't answer one question on it.\" :262 — \"Still highlighting your notes? That's colouring, not studying.\" :275 — \"11pm, exam at 9. You don't have to reread all of it.\" Each asserts, in the second person, something the advertiser cannot know about the person seeing it: how many times they reread, what they do with their notes, when their exam is and that they are behind on it. META-ADS-BATCH-1.md:293-299 puts all three in one campaign and one ad set, so they are reviewed together and there is no variant written in a different voice.",
  "cost": "A Personal Attributes rejection is decided by automated review before delivery, so the failure mode is not a poor CTR — it is $0 delivered and a brand-new ad account (no Page, no verified phone yet, per PRE-FLIGHT.md) collecting its first policy strike. All th",
  "fix": "Move the assertion off the reader and onto the behaviour, which keeps every hook intact and costs no specificity. Ad 1: \"Rereading a page four times is not the same as knowing it. Paste those notes — flashcards in seconds.\" Ad 2 is nearly there already — drop \"your\": \"Highlighting notes is colouring, not studying. Paste them instead — real flashcards in seconds.\" Ad 3: \"11pm the night before an exam. Rereading all of it is not the plan. Paste it and get real flashcards in seconds.\" Same length, same voice, no claim about the viewer."
 },
 {
  "lens": "compliance",
  "severity": 2,
  "title": "Section 7 promises nothing is kept longer than the life of an account; lib/account-delete.ts deliberately keeps a salted hash of the visitor's IP forever, and no purge job exists for the anonymous funnel rows either",
  "evidence": "app/privacy/page.tsx:272 (§7): \"No purpose in this notice will require us keeping your personal information for longer than the period of time in which users have an account with us.\" lib/account-delete.ts:61-66 `KEPT_TABLES` says the opposite on purpose: `anon_try_usage: \"belongs to a visitor with no account; a claim outlives the account it fed\"`, with the comment \"`claimed_by` is deliberately not a foreign key and is deliberately not cleared here either\". That row carries `hashIp` — lib/anon-quota.ts:157-160, `createHash(\"sha256\").update(`${salt}:${ip}`)` with a salt that lib/anon-quota.ts:153-155 admits is \"public knowledge\" by default, over a space small enough to walk. lib/account-delete.ts:31-38 makes the same call for the anonymous half of `funnel_events` (\"The anonymous rows are not \\\"kept about them\\\"; there is nobody in them to keep\"), and there is no expiry: app/api/cron/ contains only `reminders`, and no SQL in db/ deletes by age.",
  "cost": "No revenue cost. It is a paragraph that a complaint can disprove out of the repository's own comments, on the one document where being caught overstating is most expensive. It also makes the honest answer to a US state \"right to know\" request harder than it ne",
  "fix": "Replace the absolute sentence at :272 with the two exceptions the code actually has and give each a window: \"Two things outlive an account. The record that a browser has used its one free demo is kept indefinitely so the demo cannot be reset by closing an account; it holds a salted hash of an IP address and nothing else. Funnel rows written before anyone signed in name a random visitor id and are kept for 24 months.\" Then add the 24-month delete (a single `delete from funnel_events where user_id is null and created_at < now() - interval '24 months'` on the existing cron) so the second half is true. Also set `ANON_IP_SALT` in Vercel — the default salt is in the source."
 },
 {
  "lens": "compliance",
  "severity": 2,
  "title": "Nothing anywhere tells the buyer that Lemon Squeezy is the merchant of record and that the charge on their statement will not read \"Stydra\" — the code comment on /upgrade knows, the copy does not",
  "evidence": "app/upgrade/page.tsx:169-170 in a comment: \"Lemon Squeezy is merchant of record, and it adds or extracts VAT/GST by billing country on the form itself.\" The user-facing sentences stop short of that: lib/i18n/dictionaries/en.ts:1153 `paymentTrust` — \"Payments are handled securely by Lemon Squeezy — we never see your card number. Taxes are calculated at checkout.\" app/terms/page.tsx:108 — \"Payments are processed securely by Lemon Squeezy.\" Both say \"processes\"/\"handles\", which a buyer reads as a gateway, not as the party the contract and the statement line belong to. No string in app/, components/ or lib/ contains \"statement\", \"descriptor\" or \"merchant of record\" outside that one comment.",
  "cost": "\"I don't recognise this charge\" is the top dispute reason for small digital subscriptions, and it is entirely preventable with one clause. The first ten paying customers this campaign buys are the whole denominator of a new Lemon Squeezy store's dispute ratio,",
  "fix": "Confirm the exact descriptor in the Lemon Squeezy dashboard (Settings → Store), then append it to `paymentTrust` in all ten dictionaries and to app/terms/page.tsx:108: \"Lemon Squeezy is the merchant of record; the charge on your statement will read <the descriptor>.\" It costs one line and it is the sentence that stops the dispute before it is filed."
 },
 {
  "lens": "compliance",
  "severity": 2,
  "title": "Terms §1 claims compliance with the Korean e-commerce act, and §20 gives the identification that act requires as a first name's Gmail address and a city",
  "evidence": "app/terms/page.tsx:61 (§1): \"These Terms apply to all users worldwide, including users based in the Republic of Korea, and comply with applicable laws including the Act on the Consumer Protection in Electronic Commerce (전자상거래 등에서의 소비자보호에 관한 법률) and relevant Korean consumer protection regulations.\" §17 at :197-199 then picks Korean law and Seoul courts, so that Act is the one the document invokes against itself. The identification it requires — trade name, representative, business address, telephone, business registration number, mail-order registration number — is not there: app/terms/page.tsx:212-215 renders the whole of §20 as `<strong>Stydra</strong>`, a `<CopyEmail />` (brandonyoo3147@gmail.com), and \"Seoul, Republic of Korea\". Privacy §17 (app/privacy/page.tsx:~392) is the same address alone, with no controller identity beside it, which is also what GDPR Art. 13(1)(a) asks for first.",
  "cost": "For a $24.99/month recurring subscription sold to teenagers off an Instagram ad, \"who am I paying\" has exactly one answer on the site and it is a personal Gmail address. That is a live objection at the buy button, a question mark in an ad review that looks at ",
  "fix": "Pick the true version. If there is no registered business yet: drop the compliance claim in §1 (keep §17's choice of Korean law, which is fine) and state plainly in §20 that Stydra is operated by an individual based in Seoul, that Lemon Squeezy is the merchant of record for all payments, and give a contact address you would put on an invoice. If a 통신판매업 registration exists, add the number, the representative's name and a street address to §20 and mirror the controller identity into Privacy §17."
 },
 {
  "lens": "cold-start",
  "severity": 3,
  "title": "The money button on /try ships to the phone with `disabled=\"\"` and stays dead for the whole hydration window — the same window the file's own comment says is \"long enough to paste into\"",
  "evidence": "app/try/page.tsx:1136 — `disabled={streaming || notes.trim().length === 0}`. The prerendered HTML at .next/server/app/try.html contains it literally: `<button disabled=\"\" class=\"btn-glow w-full sm:w-auto rounded-full px-7 py-3 text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed\" style=\"background:var(--primary);color:var(--primary-dark)\">Get my 6 flashcards</button>`. The page already knows this window exists — app/try/page.tsx:396-406 says \"The textarea is server-rendered and usable before this component hydrates, and on a phone over cellular that gap is long enough to paste into\" — and the rescue at app/try/page.tsx:407-416 (`const early = notesRef.current?.value; setNotes((current) => current || early)`) restores the *value* on mount but nothing restores the *button*, which is derived from the same `notes` state at 1136. Measured cold-start weight of that window on this build: /try pulls 18 script files, 824,493 bytes raw / 257,374 gz; subtract the `noModule` polyfill (112,594 raw / 39,490 gz, confirmed `noModule=\"\"` in try.html) and a modern phone still downloads 711,899 raw / 217,884 gz of JS, plus 67,894/12,283 of CSS and 70,524 bytes of preloaded woff2, before `notes` can become non-empty. The HTML itself is only 27,774 bytes (6,868 gz), so the page paints looking finished long before any of that lands. And a `disabled` button dispatches no click at all, so React's post-hydration discrete-event replay — which does rescue a tap on the enabled sample bu",
  "cost": "On a $100 Instagram spend (~85-165 clicks at a $0.60-$1.20 mobile CPC) this touches the fast subset of the paste path: the visitor who arrives with notes already on the clipboard, long-presses and taps within the ~2-4 seconds between first paint and hydration ",
  "fix": "Two lines. At app/try/page.tsx:1136 drop the notes clause: `disabled={streaming}`. At the top of `runGenerate` (app/try/page.tsx:562) read the box rather than only the state — `const typed = notes || notesRef.current?.value || \"\"` — then use `typed` for the `demoTooShort` check at 563, for the `isSampleNotes` check at 582, and in the request body at 656, and `setNotes(typed)` so the UI agrees. Nothing new has to be written for the empty case: the existing branch at 563-577 already answers a short box with the translated, counted `growth.try.needMore` message and scrolls it into view, which is a truer answer than a button that looks broken. No urgency, no claim, no new copy."
 }
]

const VERDICT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['refuted', 'reason', 'confidence'],
  properties: {
    refuted: { type: 'boolean', description: 'true = this finding is wrong, already fixed, or unreachable for an ad visitor. NOT for findings that are true but small — lower those with severity_correction and leave this false.' },
    reason: { type: 'string', description: 'Your verdict with file:line evidence. Max 900 chars.' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    severity_correction: { type: 'number', description: 'Optional 1-4. The severity you believe is right, if you think the claim is overstated but true.' },
  },
}

const REFUTER_LENSES = [
  {
    key: 'reproduce',
    ask: `Does this actually happen? Reach the claimed code path yourself: read the file at the
cited line and the branches that lead to it, and establish whether a real visitor on the
described device and state hits it. Refute if the cited line does not say what the finding
says, if the path is unreachable, if a guard elsewhere already prevents it, or if the finding
describes an intention rather than a behaviour.`,
  },
  {
    key: 'already-fixed',
    ask: `Is this already handled? Three rounds of uncommitted fixes are in this tree, so a critic
reading stale code or a stale summary can report work that has landed. Check the CURRENT
source at the cited path (git diff -- <file>, read in ranges), the tests that pin it
(grep -ln for the path under tests/), and any sibling guard. Refute if the current code
already does what the fix asks, or if a test already enforces it.`,
  },
  {
    key: 'revenue',
    ask: `Is the money story true, and is the proposed fix legitimate?

You may refute on exactly three grounds. (1) The revenue claim is not supported by how this
funnel actually works - the finding invents a cost, or attributes to this defect a loss that
something else on the path already causes. (2) The path is not merely rare but UNREACHABLE for
an Instagram ad visitor - not "few people take it", but "no one arriving from this ad can get
there", which you must show from the code. (3) The proposed fix requires a dark pattern, a
claim that is not literally true of the product today, or a number not sourced from
lib/plan.ts or lib/checkout.ts - a fix that would make the product lie refutes its finding.

You may NOT refute a true finding for being small. If the defect is real and reachable but you
think it costs less than claimed, that is severity_correction, and the finding survives at the
lower number. "Low impact" is a measurement, not a defence.`,
  },
]

const REFUTER_BASE = `
You are an ADVERSARIAL REFUTER on Stydra, working in the git worktree at ${W} - the ONLY
directory you may read or run commands in; /Users/brandon/memora belongs to another session.
You are READ-ONLY: no edits, no commits, no staging.

Twelve critics have filed findings against this funnel before the owner spends $100 on
Instagram ads. Your job is to KILL this one. You are not a second opinion and not a judge -
you are the defence, and the finding survives only if you cannot honestly refute it. Default
to refuted=true when the evidence is thin, when the cited line does not say what the finding
claims, or when you cannot reach the path. But refuting a real defect costs the owner money,
so refute with evidence, never with an opinion: every verdict cites file:line.

ONE THING YOU MAY NEVER DO: kill a finding for being minor. A defect that is real, reachable
and correctly cited SURVIVES, however small you judge it. If you think its severity is
overstated, lower it with severity_correction and leave refuted=false. Killing true findings
for smallness is how a funnel gets scored 10/10 while still losing the owner money, and this
round exists precisely to stop that.

BOSS NOTES - facts already established this round, which you may rely on without re-deriving:
- Supabase Auth "Confirm email" is OFF during paid traffic (META-ADS-RUNBOOK.md:86, decided
  2026-08-25). A signup from the ad returns a live session immediately. So any finding whose
  premise is that the ad visitor must complete an email round trip is working from a false
  premise - but note the app still HANDLES the confirmed-email branch
  (app/auth/page.tsx:420), and a path being off today is not the same as it being dead code.
  Judge which of those the finding actually depends on.
- The funnel is: Instagram ad -> in-app webview, ~375x600 -> /try -> paste -> 6 streamed
  flashcards, no signup -> signup panel -> /auth -> /claim -> /onboarding -> /pack or
  /dashboard. Pro $7.99/mo, Max $24.99/mo, Lemon Squeezy, LAUNCH30 auto-applied. There is NO
  free trial and never has been - a fix that says "trial" is refuted on ground (3).

TOKEN ECONOMY: grep -n first, then read at most 200 lines around the hit. Never cat a large
file. Answer the one finding you were given and stop.
`

phase('Refute')
log('Re-judging ' + FINDINGS.length + ' recovered batch-B findings with ' + REFUTER_LENSES.length + ' refuters each.')

const verdicts = await parallel(FINDINGS.map((f, i) => () =>
  parallel(REFUTER_LENSES.map((rl) => () => agent(
    REFUTER_BASE + `\nYOUR REFUTATION LENS: ${rl.ask}\n\nTHE FINDING (lens: ${f.lens}, claimed severity ${f.severity}):\nTITLE: ${f.title}\nEVIDENCE: ${f.evidence}\nCLAIMED COST: ${f.cost}\nPROPOSED FIX: ${f.fix}`,
    { label: 'refute:' + rl.key + ':B' + (i + 1), phase: 'Refute', schema: VERDICT_SCHEMA },
  )))
    .then((vs) => {
      const live = vs.filter(Boolean)
      const kills = live.filter((v) => v.refuted).length
      const corrections = live.map((v) => v.severity_correction).filter((s) => typeof s === 'number')
      // Three-way, not two. A finding needs two kills to be retired and at least
      // two answers to be judged at all; the earlier run counted 22 findings as
      // killed when in truth their refuters had died on a session limit and
      // nobody had looked at them.
      const judged = live.length >= 2
      return {
        id: 'B' + (i + 1),
        lens: f.lens,
        severity: f.severity,
        title: f.title,
        evidence: f.evidence,
        cost: f.cost,
        fix: f.fix,
        verdict: !judged ? 'unjudged' : kills >= 2 ? 'killed' : 'survives',
        kills,
        refuters_answered: live.length,
        severity_final: corrections.length >= 2 ? Math.min(f.severity, Math.max(...corrections)) : f.severity,
        verdicts: live.map((v) => ({ refuted: v.refuted, confidence: v.confidence, reason: v.reason })),
      }
    })))

const done = verdicts.filter(Boolean)
const dropped = FINDINGS.length - done.length
const survivors = done.filter((v) => v.verdict === 'survives')
const killed = done.filter((v) => v.verdict === 'killed')
const unjudged = done.filter((v) => v.verdict === 'unjudged')
const bySev = (n) => survivors.filter((s) => s.severity_final === n).length

log('Survived ' + survivors.length + ', killed ' + killed.length + ', UNJUDGED ' + unjudged.length + ', stage dropped ' + dropped + '. Survivors by severity — 4:' + bySev(4) + ' 3:' + bySev(3) + ' 2:' + bySev(2) + ' 1:' + bySev(1))
if (unjudged.length) log('UNJUDGED (fewer than two refuters answered — these are NOT killed): ' + unjudged.map((u) => u.id).join(' '))

return {
  counts: { filed: FINDINGS.length, survived: survivors.length, killed: killed.length, unjudged: unjudged.length, stage_dropped: dropped, sev4: bySev(4), sev3: bySev(3), sev2: bySev(2), sev1: bySev(1) },
  survivors: survivors.sort((a, b) => b.severity_final - a.severity_final),
  unjudged,
  killed: killed.map((k) => ({ id: k.id, lens: k.lens, severity: k.severity, title: k.title, kills: k.kills, why: k.verdicts.filter((v) => v.refuted).map((v) => v.reason).join(' || ').slice(0, 600) })),
}
