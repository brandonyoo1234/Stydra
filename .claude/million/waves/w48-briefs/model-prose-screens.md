# model-prose-screens (M) — the just-generated pack without markdown marks on /upload, /notes and the shared-pack page
See _common.md. Owned: components/ModelProse.tsx (new), app/upload/page.tsx, app/notes/page.tsx,
app/share/[share_id]/SharePackView.tsx, tests/model-prose-screens.test.ts (new). No dictionary key.
Do NOT edit app/pack/[id]/page.tsx (it keeps its local ModelProse; another item owns that file), lib/model-prose.ts
(another item is improving it; just import proseLinesOf), or components/ExamplePack.tsx (draws only lib/demo-packs,
which hold no marks).

## Problem
w47 cleaned the pack page only: ModelProse is a local function at app/pack/[id]/page.tsx:415-419 over proseLinesOf
(lib/model-prose.ts). The same stored fields are still drawn as bare strings at:
- app/upload/page.tsx:3382-3383 (step.heading, step.content), :3413-3414 (concept.term, concept.definition),
  :3447 and :3449 (card.question, card.answer) — the screen a new account watches its FIRST OWN pack stream onto;
- app/notes/page.tsx:1445-1446, :1459-1460, :1474, :1476;
- app/share/[share_id]/SharePackView.tsx:162 and :168 (card faces on the public shared-pack page).
Server side only card math is cleaned (lib/card-repair.ts:452-463); emphasis, headings and bullets are not, and steps
and concepts are not touched at all. Who: every new pack owner (the activation wall is the first own pack) and every
share-link visitor deciding whether to sign up. "### heading" and "**term**" on that screen read as a broken product.
How often a real pack carries marks is unproven; this is first-impression insurance.

## Fix
components/ModelProse.tsx: export the six-line component (one line -> the bare string; several -> a `block` span per
line; no margin, no wrapper, the caller's type and colour). Use it at every read-only draw site listed. The click-to-edit
buttons on /upload keep showing the cleaned text, but the edit inputs/textareas must bind the RAW stored value exactly
as the pack page does; saving must store what the student typed, never the cleaned text. While a pack is streaming on
/upload the component is redrawn per chunk: it must not throw on undefined/partial fields (proseLinesOf takes unknown).
SharePackView: the flip card's two faces occupy one grid cell; several lines must not change which face is taller in a
way that moves the page (measure). Keep `wrap-anywhere` and the fpText attributes where they are.

## Not in scope
/upload's notes box at 320x568 (the w48 overflow sweep measured it clean), any copy, any layout class.

## Tests that must fail on main (tests/model-prose-screens.test.ts)
Source pins: each listed draw site goes through ModelProse (name the six /upload, six /notes and two share sites);
the edit inputs still bind the raw field; components/ModelProse.tsx renders one line bare and several as block spans
(render with react-dom/server if the suite already does that elsewhere, otherwise pin the source).
Keep green: tests/upload*, notes*, share*, pack-page-prose*, model-prose*.
## Measure (harness, en 320 and 390)
/api/generate intercepted with a canned stream whose step content is
'### The quadratic formula\n**Complete the square**\n- case one\n- case two' and a card 'What is **x**?':
before, innerText of the /upload result holds "###" and "**"; after, neither, lines kept; opening an edit shows the raw
text. Same canned row on /notes and /share/<id>. CLS 0 and scrollWidth === innerWidth at 320 and 390.
