# w64 / webview-escape-signed-out — give signed-out webview readers on /try and /auth the one-tap "Open in Safari / Open in Chrome"

## Problem (verified on main 56336719)
- components/BrowserHint.tsx:283 has `const handsOff = returning && kind !== null;`. Only the signed-in ("return") strip offers the
  escape press, because that press mints a sign-in token through /api/handoff. The signed-out strips ('line' on
  /auth at app/auth/page.tsx:1196, 'full' on /try at app/try/page.tsx:3539) offer only Copy link and "use the ⋯ menu".
- A signed-out reader needs no token. `escapeUrl(kind, url, ua)` (lib/handoff.ts:219) builds intent:// (Chrome),
  instagram://extbrowser, or x-safari-https on any plain address. The owner reported the device test of those escapes done (SESSIONS.md ~8306).
- Who hits it: 34 of 131 visitors in 30 days are in webviews. Of 28 webview /auth arrivals, 4 registered (about 14%), against
  6 of 32 (about 19%) in normal browsers. The Google button is hidden in webviews, and half of all signups use Google.
  The cost is a lost signup or an account signed in only inside the app's browser, which loses the checkout tab and the next visit.

## Fix
In components/BrowserHint.tsx:
- Offer the press when `kind !== null` in every variant, not only `returning`.
- Signed-out press handler: no /api/handoff and no loadAuthHeaders. Call
  `leaveFor(escapeUrl(kind, href, navigator.userAgent), () => setHandoff('stuck'))` with the same `href` that copyLinkFor
  already built (tokenless, keeps ?lang= and the query, e.g. mode=signup and redirect). Reuse the existing 'busy'/'stuck'
  states, the 'stuck' sentence and Copy link as the fallback. The signed-in path stays byte-for-byte the same.
- Label it with the existing growth.handoff.openChrome / openSafari keys. No new strings. Copy link stays.
- It is hidden wherever the strip is already hidden (the parents gate midClaim/holdsStash on /auth and hasPack/accountId/draftStashed
  on /try). Do not change those gates.
- lib/webview-prepaint.ts: if the 'line' strip's prepainted HTML copy would otherwise grow when React adds the button,
  reserve the button's height there so that CLS on /auth stays 0. Keep the /auth first load under tests/first-load-budget.test.ts's
  234,000 budget (Session 73 measured 231,568) and /try under 256,200 (254,578). escapeUrl should already be in this bundle,
  so check that and do not pull /api/handoff code into the signed-out path.

## Owned files
components/BrowserHint.tsx, lib/webview-prepaint.ts, tests/browser-hint-escape.test.ts (new). Existing
tests/browser-hint.test.ts and tests/try-browser-hint.test.ts may be extended if their asserts encode the old "signed-in only" rule.

## Tests that must fail on main
tests/browser-hint-escape.test.ts: (a) in a non-return variant with an escape kind, the press is rendered (source or
render-level assert, following browser-hint.test.ts's style); (b) the signed-out handler never references /api/handoff or
auth headers; (c) the URL it leaves for is escapeUrl(kind, href, ua) with the tokenless copyLinkFor href, and a
sample /auth?mode=signup&lang=si address yields intent://…/auth?mode=signup&lang=si#Intent;scheme=https;package=com.android.chrome;end
for Android Chrome-kind UAs; (d) the return variant still posts to /api/handoff.

## Reproduce before / measure after (harness per the wave's hard rules; never follow the escape, capture it)
With TikTok iOS/Android, Instagram Android and Facebook iOS UAs at 360x740 and 390x844, on /try and /auth?mode=signup:
before, the strip has only Copy link. After, 'Open in Chrome' (Android) or 'Open in Safari' (iOS) appears, and pressing it attempts
a navigation to the escape URL, which is captured with a navigation listener or Fetch interception and never opened. There is no /api/handoff request.
After 1.5 s without leaving, the stuck line shows beside Copy link. A normal Chrome UA shows no strip, and /auth with a stashed pack shows no strip.
Check that CLS on /auth stays 0 in the webview.

## Do not change
lib/handoff.ts semantics, /api/handoff, the signed-in return strip's behaviour, the Copy link text or what it copies, or the parents' visibility gates.
