# w62 plan (run wf_8a37bfe3-dcb)

The planner's briefs were written to the run's session scratchpad, which was cleared before
the integration was finished by hand in Session 72, so the briefs themselves are gone. This is
the planner's returned plan, from the run's journal: each item's title, owned files and why.

## upgrade-stranger-no-sdk

/upgrade shows a signed-out visitor the buy buttons without downloading the auth SDK first

Owned: `app/upgrade/page.tsx`, `lib/auth-hint.ts`, `tests/upgrade-stranger-no-sdk.test.ts`

Verified at app/upgrade/page.tsx:169-231: the effect always awaits loadSupabase() and sharedGetUser before setSignedOut(true), and the buy controls at :680/:697 wait on it, while /try, the landing and the loading wrapper already short-circuit on the local auth hint. Auditor measured Get Pro at 3.48 s vs 2.73 s with the shortcut and 60 kB less JS. Last screen before money; highest-confidence pick. Brief requires falling through to the old path when storage throws so a subscriber never sees a buy button.

## paid-forget-any-read

A paid plan read on any screen ends the receipt's record, and a refused Copy-link press re-asks

Owned: `lib/use-plan-refresh.ts`, `components/CheckoutLink.tsx`, `lib/paid-arrival.ts`, `lib/paid-pending.ts`, `tests/paid-arrival.test.ts`, `tests/paid-pending-no-buy.test.ts`, `tests/paid-forget-any-read.test.ts`

Verified: forgetPaidArrival has one caller (app/signed-in-home.tsx:308), so a buyer who leaves the receipt home before the webhook sees 'Payment received' in place of every Max button for up to an hour (PAID_ARRIVAL_TTL_MS = MARK_TTL_MS); CopyCheckoutLink.copy at CheckoutLink.tsx:525 returns without reaskPaidPending; the docstring at paid-arrival.ts:214 claims a sign-out forget that does not exist. Session 71 (c) and (d) 4 both list it. Brief demands a dynamic import and a named same-tab event, and forbids moving the /upgrade budget (298 bytes spare).

## pack-share-prompt-shift

The pack page's share prompt stops arriving late and pushing the study content down 138 px

Owned: `components/SharePromptCard.tsx`, `tests/share-prompt.test.ts`

Verified the mechanism the auditor did not pin: components/SharePromptCard.tsx:57-73 starts asked=null, returns null, and an effect's localStorage read then inserts an mb-6 p-4 card above the pack content (mounted at app/pack/[id]/page.tsx:4523). That is the measured CLS 0.0439 on the screen a new user lands on after a first generation. The fix lives in the card, not the 4,500-line page; the brief tells the implementer to confirm the shift source first and stop if it is something else.

## nav-logo-first-paint

The nav's brand mark is drawn from CSS in the first paint instead of ~2 s after it

Owned: `components/NavLogo.tsx`, `app/globals.css`, `tests/first-load-budget.test.ts`

Verified: components/NavLogo.tsx:32-36 renders an empty span until the theme provider is ready, then mounts an img nothing in the HTML names. globals.css:103-172 already carries --logo per data-theme pointing at the same 224 px WebP files, and the splash draws from it; role=img with aria-label answers the component's only objection to CSS. Hits every ad-landing page. It owns tests/first-load-budget.test.ts only for the one test (:83-95) that pins the img shape.

## continue-names-account

/continue names the account it just signed the browser into

Owned: `lib/handoff.ts`, `app/continue/page.tsx`, `tests/handoff.test.ts`

Verified: lib/handoff.ts:315-343 redeems silently for a signed-out browser and the ready Arrival carries no email; the SignedIn panel (app/continue/page.tsx:166-251) says 'You're signed in here' and never as whom. Unlike the confirm-tap version w61 dropped, this adds no step and no dictionary key: a bare address under the heading. Small, plainly right, and on the in-app-browser to Safari path that ad traffic takes before paying.

## Dropped by the planner

share-cards-offscreen (content-visibility on 180 flip cards): the mechanism is real (SharePackView.tsx:153-175, :988-994) but the gain only exists for very large packs, the auditor could not validate scroll or the flip end to end (their page swapped to 'pack doesn't exist'), paint containment would clip the 3D flip mid-rotation on the perspective element, and this repo already removed content-visibility once for mis-aimed layout (tests/a-jump-lands-on-its-heading.test.ts). Needs measurement to justify; near-zero share traffic.
budget-comment correction (tests/first-load-budget.test.ts:261-274, the 19th /upgrade script is a Turbopack re-chunk): a not-a-fix by the auditor's own sizing; the 278/892 split was not re-derived here, and the file's one editable test goes to nav-logo-first-paint. Record in the session notes instead: both budgets cannot return to 231,500 / 253,800, and nobody should spend a wave trying.
owner items / what the loose-ends lens left alone: nothing to ship in code. Anthropic credit is still first (production /api/health/ai is ok:false per Session 71); the deep dive gate failing open, a hand-typed /?upgraded=1, and the reviewer notes (upgrade-started mark on a refused press, lazy PaidPendingLine null after a failed chunk, tutor failCode, share comment, newShareId RangeError, 'Your plan has ended') stay owner calls or not worth a worktree.
/upgrade follow-ons from the slow-phone lens (signed-out link in server HTML under html[data-auth=out]; the 8 px MAIN shift when the signed-out state lands): not briefed, they share app/upgrade/page.tsx with upgrade-stranger-no-sdk and should follow its measure.
Five picked of a possible 14: two lenses returned eight candidates, two of them not-a-fix.
