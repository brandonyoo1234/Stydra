### growth#0 [sev 5, effort S] Shared packs are hidden behind sign-up, so the only free acquisition loop fails before the visitor sees any cards

EVIDENCE: app/api/share/[share_id]/route.ts:80 returns `{ requiresAuth: true, title, cardCount }` with status 401 to any request without a token. app/share/[share_id]/SharePackView.tsx:344-366 then shows a gate with only the title, card count and 'Create free account' / 'Log in'. The copy (lib/i18n/dictionaries/en.ts:739) reads "Sign in to view this pack...". This isn't an RLS limit: lib/shared-pack.ts:86 already reads `id, user_id, title, flashcards` with the service role, and the gate was a deliberate choice in commit b691c67 (2026-07-10). Business context: 27/27 paid visitors who hit an account wall before any value did nothing.

SUGGESTED FIX: In route.ts, return `{ pack: { id, title, flashcards }, owner: false }` to signed-out callers too, keeping the token branch only to work out `owner`. In SharePackView, render the card list whenever `pack` is set, whether or not the visitor is signed in, and delete the `gate` branch. In runSavePack (SharePackView.tsx:254), send a signed-out visitor to `signUpHref`, not `logInHref`, so 'Save to my packs' becomes the sign-up moment. Leave noindex as it is. The share link is already something the owner chose to hand out.

### market#3 [sev 4, effort S] A shared pack link shows the classmate a sign-up wall with zero cards

EVIDENCE: app/api/share/[share_id]/route.ts:80 answers anonymous readers `{ requiresAuth: true, title, cardCount }` with 401. app/share/[share_id]/SharePackView.tsx:341-372 renders only 'Create free account' / 'Log in'. app/robots.ts:9-11 calls the group-chat share 'the one acquisition surface this app has'. Quizlet: without an account 'you can still use all of the same study modes' (https://quizlet.com/blog/dont-have-a-quizlet-account-heres-why-wed-like-you-to-create-one). Knowt's free tier leads with 'Browse 5 million resources' (https://knowt.com/plans). Stydra's own /try proves value-before-signup works for its funnel.

SUGGESTED FIX: In the share route, return the pack's flashcards to anonymous readers (the owner already chose to share the link) and render the existing flip-card list in SharePackView. Move the signup gate to the actions that need an account: 'Save to my packs', quiz/recall grading and tutor. Keep index:false for now.

### growth#2 [sev 4, effort S] No share-page CTA leads to /try, the no-signup demo

EVIDENCE: SharePackView.tsx:313: the nav button is `signedIn ? "/dashboard" : signUpHref`. Lines 355-366: the gate's buttons are signup and login only. Line 469: the closing CTA 'Make my own pack — free' links to `/upload`. Live counts on the homepage show `/try` is the funnel's demo path (4 links on /, 3 on each use-case page), and the 2026-09-13 decision chose /try as the destination because it puts value before the account.

SUGGESTED FIX: Once the cards are visible to signed-out visitors (finding 1), a signed-out visitor should get a closing CTA linking to `/try?utm_source=share&utm_medium=pack`, labelled with the existing string share.ctaButton. Keep '/upload' only for signed-in visitors. Point the nav logo link (line 308) at /try when signed out.

### growth#16 [sev 1, effort S] Unknown share IDs return HTTP 200 instead of 404

EVIDENCE: `curl -s -o /dev/null -w '%{http_code}' https://stydra.xyz/share/abc123xyz` gives 200, with the title "This study pack isn't available" and noindex. It's a soft 404, harmless while noindex but wrong once public packs are indexed.

SUGGESTED FIX: In app/share/[share_id]/page.tsx Page, call readSharedPack and `notFound()` when status is 'missing'. Do this together with finding 2, which already moves the pack read into the server component.

### growth#12 [sev 2, effort S] Share and invite actions aren't tracked, so the viral rate can't be measured

EVIDENCE: lib/funnel.ts:40-60: the `FunnelEvent` union covers page_view through first_pack, with no share or invite events. generateShareLink (app/pack/[id]/page.tsx:1662) and runSavePack (SharePackView.tsx) fire nothing. Only the landing path is kept, as `/share/*` (lib/attribution.ts:286).

SUGGESTED FIX: Add "share_created" and "share_saved" to FunnelEvent and FUNNEL_EVENTS, and fire them from generateShareLink and from runSavePack's success branch. Then viral rate = share_saved per share_created per pack-maker.

### growth#11 [sev 2, effort S] Saving a shared pack gives a flashcards-only copy with no connection to the sharer

EVIDENCE: SharePackView.tsx:266 inserts the copy with `study_guide: []`, `key_concepts: []`. lib/shared-pack.ts:86 selects only `id, user_id, title, flashcards`. No friend request or `referred_by` link to the pack owner is created, although the route knows `ownerId`.

SUGGESTED FIX: Add `study_guide, key_concepts` to the select in readSharedPack and to the share API's response, and copy them into the insert. After a successful save, send a friend request from the saver to ownerId so the two start with a leaderboard rival.

### growth#9 [sev 2, effort S] Invite links get no rich preview: robots.txt blocks /invite/ and the title is generic

EVIDENCE: Live robots.txt has `Disallow: /invite/`. app/robots.ts:8-11 itself says a Disallow is honoured by Facebook, X and Discord and "would kill the link preview in the group chat", which is why /share is left fetchable. app/invite/[token]/layout.tsx has static metadata only: title "Study group invite", no pack title, no OG image.

SUGGESTED FIX: Remove "/invite/" from robots.ts's disallow list; the layout already sets `index: false`. Update tests/crawl-contract.test.ts to match. Add a generateMetadata to an app/invite/[token]/page wrapper that loads the invite and uses its pack title and card count, the same way app/share/[share_id]/page.tsx does.

### growth#6 [sev 3, effort S] KakaoTalk in-app browser isn't detected, so Google sign-in is shown there and fails with 403

EVIDENCE: lib/webview.ts:59-63 `IN_APP_TOKENS` covers only FB/Instagram/Threads/TikTok, with no 'KAKAOTALK' or LINE token. app/auth/page.tsx:134 `showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser`, so a share or invite link opened inside KakaoTalk shows the Google button. Google blocks OAuth there with '403 disallowed_useragent' (devtalk.kakao.com/t/oauth-403/117012). KakaoTalk is the default way links get shared in Korea.

SUGGESTED FIX: Add "KAKAOTALK" (and " Line/") to IN_APP_TOKENS so the Google button is hidden and BrowserHint shows. Optionally, when the UA contains KAKAOTALK, send the auth page to `kakaotalk://web/openExternal?url=` + encodeURIComponent(location.href) so it reopens in the system browser.

### growth#8 [sev 2, effort S] llms.txt tells AI assistants that shared packs open without an account, which is false

EVIDENCE: lib/llms-txt.ts:210 "A share link that opens a pack for classmates without an account." The line is live at https://stydra.xyz/llms.txt, but route.ts:80 returns 401 to anonymous visitors. This breaks SEO-PLAN.md rule 1: every claim must be one the app can be held to today.

SUGGESTED FIX: Ship finding 1, which makes the line true. Otherwise change it to "A share link classmates can open after a free sign-up."
