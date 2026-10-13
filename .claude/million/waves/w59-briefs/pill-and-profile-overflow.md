# pill-and-profile-overflow — a long pack title no longer makes a deep dive scroll sideways, and the profile header's buttons keep their words whole at 320 px

Two small class-only fixes in two files, one worktree.

## 1. Deep dive title pill (main 8725da3e, app/deepdive/page.tsx:523)
`<div className="mb-4 inline-block rounded-full px-3 py-1 text-xs font-medium" …>{article.packTitle}</div>` inside `section.panel.p-8`.
An inline-block shrink-to-fit box does not go below its min-content, so one unbroken token sets its width. Auditor measured with a 90-character unbroken
title: at 320x568 the pill spans x=57..665 and `document.documentElement.scrollWidth` is 665 against 320 (305 px out at 360). Same in all ten locales
(it is user data). Shot: scratchpad/w59of/shots/dd-opened.de.320.png.
Who: rare (a pasted filename like `Organic_Chemistry_Lecture_07_final_v2.pdf`, a URL, CJK without spaces), on a paid screen; when it happens the whole
article slides sideways under the thumb.
Fix: `max-w-full` plus a break rule on the pill (`wrap-anywhere`, the class this app already uses for user data, or `truncate` with `title={article.packTitle}`
to keep it one line; pick truncate only if the full title is shown elsewhere on the screen). tests/deepdive-overflow.test.ts exists: read it and extend it.

## 2. Profile header (app/profile/page.tsx:438-441)
`<div className="relative flex items-center gap-3">` holding two links `className="px-4 py-2 btn-ghost text-sm"` (Settings, My packs). Auditor measured at 320 in de:
the Settings link is squeezed to x=58..180, 122x68, "Einstellungen" broken mid-word; pt ("Configurações") the same; not seen at 360.
Shot: scratchpad/w59of/shots/top.profile.de.320.png.
Fix: both links `px-3 sm:px-4 whitespace-nowrap`; if the two no longer fit beside the logo at 320, let the group wrap (`flex-wrap justify-end`) so the second
link drops under the first rather than crushing it. Keep `relative` on the group (the comment above it explains: they must paint over the logo's tap region)
and keep both links >= 44 px tall with no overlap of the logo's tap area.

## Owned files
app/deepdive/page.tsx · app/profile/page.tsx · tests/deepdive-overflow.test.ts · a new tests/profile-header-fits.test.ts

## Reproduce before / measure after (local build, fake Supabase; the deep dive reply answered in-page by a canned article, no model call)
- Deep dive, pack titled with a 60+ character unbroken string, 320x568 and 360x740: before scrollWidth 665 > 320 and pill right edge 665; after
  scrollWidth === innerWidth and the pill's right edge <= the panel's content edge. A normal title renders as before (same pill rect).
- /profile at 320x568 in de, pt, si, fr and en: before Settings 68 px high on two lines; after both links one line, 44 px, right edge <= 296, no horizontal
  page scroll, logo still tappable (elementFromPoint at its centre is the logo link). 360 and 1280 unchanged.

## Tests that must fail on main
Source pins (comments stripped): the pill's class list carries `max-w-full` and a break/truncate class; both profile header links carry `whitespace-nowrap`.
Note in each test header that the browser measurement is the proof.

## Do not change
The deep dive request, its wall, article rendering (lib/article-blocks.ts belongs to another item this wave: do not touch it), the profile's badges and its
upgrade_shown call (:417), any dictionary. Lean wave: tsc + your two test files + eslint on touched files. Hard rules: fake Supabase only, kill switch on, never push.
