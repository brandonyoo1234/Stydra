# invite-preview-prose — the invite page's preview cards are drawn without LaTeX and markdown marks

Size S. Base: main 112a1b29.

## Problem (verified on main)
`app/invite/[token]/InviteView.tsx:583` renders `{card.question}` and :593
`{card.answer}` as bare strings. The shared-pack page draws the same cards
through `<ModelProse text=... />` with `wrap-anywhere`
(`app/share/[share_id]/SharePackView.tsx:165,171`;
components/ModelProse.tsx is a plain-text cleaner, no KaTeX, no extra
chunk), and so does the pack page since w47/w48. Auditor's walk, signed
out, en/ko/si at 390x844 and 320x568: the invite shows
"$\frac{d[P]}{dt} = k[Nu^-][RX]$" and "**Define** `nucleophile`" where
/share and /pack show "(d[P])/(dt) = k[Nu⁻][RX]" and "Define nucleophile".
Shot: scratchpad/w58/share/shots/cold-invite-en-390.png.

## Who and cost
Every classmate invited to a maths, chemistry or physics pack, or any pack
the model formatted. The three preview cards are the only proof on the page
that is not Stydra's own claim, directly above "Create a free account". On
a STEM pack the proof looks broken at the moment a stranger decides whether
to sign up. Invites are the cheapest users the product gets.

## Fix
In `InviteView.tsx` import `ModelProse` and render
`<ModelProse text={card.question} />` and `<ModelProse text={card.answer} />`
at those two places, adding `wrap-anywhere` to both `<p>` so a long formula
or URL cannot leave the panel at 320 px. Keep the "Answer" label span and
its `fpText` attribute exactly where they are (first paint is pinned by
tests/invite-first-paint.test.ts). Check what `ModelProse` renders
(inline spans vs block elements): the answer sits inside a `<p>` after a
`<span>`; if ModelProse emits block elements, a `<p>` inside a `<p>` is a
hydration error, so use the same wrapper element the share card uses.

## Owned files
- app/invite/[token]/InviteView.tsx
- tests/invite-preview-prose.test.ts (new; tests/invite-preview.test.ts is
  about the page head and stays as it is)

## Reproduce before / measure after
Local production build, fake Supabase, signed out, an invite whose first
card has `$\frac{a}{b}$`, `**bold**` and a backticked word, and whose second
has a 200-character URL. Before: `document.body.innerText` contains "$\frac"
and "**". After: neither, the text equals what /share/<id> shows for the
same card, in en, ko and si at 390x844 and 320x568; no horizontal scroll
(`scrollWidth <= clientWidth`); no hydration warning or console message; the
server HTML already has the clean text (view-source, not only after
hydration); the invite route's first-load size has not grown by more than
the cleaner (report the number).

## Tests that must fail on main
tests/invite-preview-prose.test.ts: source-level, both card faces go through
`ModelProse` and both paragraphs carry `wrap-anywhere`; and a render-level
or cleaner-level check that the two sample strings come out without `$`,
`\frac`, `**` or backticks. Mutation: put `{card.answer}` back; the test
fails; restore by shasum.

## Do not change
- components/ModelProse.tsx and its cleaners (lib), the invite route and its
  preview slice, the join flow, the dictionaries, SharePackView.tsx (another
  item owns it).
- Run tests/invite-*.test.ts, tests/friend-invite.test.ts,
  tests/pack-invite.test.ts, tsc, eslint.
- Hard rules: fake Supabase, kill switch, no production browser.
