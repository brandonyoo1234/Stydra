# share-link-language: links the app hands out carry the sharer's language (?lang=), except English

## Problem (verified in code)
No share link the app builds carries `?lang=`:
- app/pack/[id]/page.tsx:2609 `${origin}/share/${shareId}` (generateShareLink) and :1917 the
  rebuild from share_id; :2050 and :2709 the study-group invite `${origin}/invite/${token}`.
- lib/result-card.ts:82-84 resultShareUrl -> `/try?utm_source=quiz_result&utm_medium=share`
  (caller app/quiz/[id]/page.tsx:551).
- lib/friend-invite.ts:26-28 friendInviteUrl -> `/try?utm_source=friend_invite&utm_medium=friends`
  (caller components/InviteClassmate.tsx:43).
- app/try/page.tsx:1258 and :1271 demo share `${origin}${pathname}?utm_source=demo_share…`, which
  also drops the `?lang=si` the ad visitor arrived with.
The friend's language then comes from storage or navigator.language (lib/i18n/pre-hydration.ts).
HANDOFF-CONVERSION.md:1403-1409 says why that fails: English-set phones are normal for Sinhala and
Hindi readers; that is why the ads use ?lang=. Auditor: /share/<id> as handed out stayed English
for the whole visit on an en-US Android context; with ?lang=si it ended Sinhala.

## Who / cost
Every classmate of a non-English sharer (the ad markets) on an English-set phone: English chrome,
English signup, English /try, and an account whose reminder mail is English. Share is the only
free channel at ~33 visitors a week.

## Fix
Add `shareLinkFor(href, locale)` in lib/i18n/config.ts beside urlWithLangParam: returns href
unchanged for DEFAULT_LOCALE, else sets `lang`. Use it at every site above (pack share and its
share_id rebuild, both invite URLs, resultShareUrl and friendInviteUrl — give them a locale
argument, callers pass `locale` from useI18n — and both /try demo-share URLs). Added at render
time, so stored share_ids need no data change.

## Owned files
lib/i18n/config.ts, app/pack/[id]/page.tsx, lib/result-card.ts, app/quiz/[id]/page.tsx,
lib/friend-invite.ts, components/InviteClassmate.tsx, app/try/page.tsx,
tests/friend-invite.test.ts (pins keys = [utm_source, utm_medium] at :106 and arity 1 at :89 —
update for the locale arg and lang), tests/result-card.test.ts (:176, :238), new
tests/share-link-language.test.ts.

## Reproduce / measure (fake Supabase, kill switch, /api/try and /api/generate intercepted;
heavy steps under flock)
Unit: every builder returns no `lang` for en and `lang=si` for si; utm tags unchanged. Browser: a
si-locale owner presses Share on /pack/<id> -> URL holds ?lang=si (before: none); open it in a fresh
en-US Android context: before English throughout, after Sinhala by hydration and Create free
account opens a Sinhala /auth. /try demo share from /try?lang=si keeps lang=si.

## Tests that must fail on main
The builder results above, and source pins that each call site uses the helper with the locale.
Mutation: make the helper always skip `lang` -> tests fail (shasum backup, exact restore).

## Must not change
app/share/[share_id]/SharePackView.tsx and lib/i18n/first-paint-script.ts (the share-first-paint
item owns them), the utm values (funnel tables read them), share_id minting, the OG card URLs
(lib/result-card.ts resultCardPath), /try's other logic. Do not touch app/dashboard/page.tsx.
