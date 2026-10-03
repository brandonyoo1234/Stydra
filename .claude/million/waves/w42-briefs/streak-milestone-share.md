# streak-milestone-share: the streak milestone modal (3/7/14/30… days) offers a Share

## Problem (verified in code)
app/dashboard/page.tsx:143-176 `MilestoneModal` draws a flame, "{count}-day streak!", a line of
praise and one button (dashboard.milestoneCta, "Keep the streak alive →") that only closes. It
fires once per milestone (claimMilestoneOnce; STREAK_MILESTONES = [3,7,14,30,50,100,200,365] at
lib/daily.ts:125). No streak share exists anywhere (no key in en.ts; lib/og-card.tsx and
lib/result-card.ts draw only the quiz result). The other success moments ask for a share
(components/SharePromptCard.tsx, quiz results, the /try demo). SharePromptCard.tsx:33-35 keeps
sharing off session-complete screens; this once-per-milestone dialog is a different moment.

## Who / cost
The most engaged students at their proudest moment, a handful a week; each share is a free warm
visitor from a trusted classmate, tagged so the funnel can count it.

## Fix
Add a ghost "Share" button under the CTA in MilestoneModal. On press: `navigator.share({ title:
"Stydra", text: t("dashboard.milestoneShareText", { count: days }), url })` with
url = `${origin}/try?utm_source=streak&utm_medium=share`, plus `lang` via urlWithLangParam
(lib/i18n/config.ts, import only) when locale != DEFAULT_LOCALE. Fallback: copyText + reportCopy
(lib/clipboard) with a visible "copied" state; AbortError counts as handled — the same three rules
as components/InviteClassmate.tsx:44-54. Text only, nothing fetched inside the tap (keeps the user
activation). Sharing does not close the modal; the CTA still does. Button >= 44 px.
One new key `dashboard.milestoneShareText` ({count}) in all ten dictionaries (and a label key only
if no existing "Share" key fits — prefer reusing pack.share or similar).

## Owned files
app/dashboard/page.tsx, new tests/streak-share.test.ts; the ten dictionaries (new key(s)).

## Reproduce / measure (fake Supabase whose study_sessions give a 7-day streak, empty
localStorage; kill switch; heavy steps under flock)
Before: modal with one button. After: Share present; with navigator.share stubbed, recorded args
have text containing "7" and url with utm_source=streak&utm_medium=share (and lang=si in si);
without navigator.share the copy path reports copied; a cancel (AbortError) leaves the modal open
and shows no error. Check 320x568 that the modal fits with both buttons. i18n parity green.

## Tests that must fail on main
The URL builder (pure helper, e.g. streakShareUrl(origin, locale)) and a source pin that the modal
calls it and handles AbortError. Mutation-check the utm tag (shasum backup, exact restore).

## Must not change
claimMilestoneOnce / milestone timing, useFullscreenDialog focus handling, the rest of the
dashboard (morning re-read, banners, library reads from w39-w41), lib/i18n/config.ts.
