# upload-box-in-reach — a new account's notes box on screen, and the green Paste notes tab answers

## Problem (verified in code on main; auditor measured)
app/upload/page.tsx:2441-2451: every mode tab runs `setMode(m.key); clearForNewInput();` and the
active one is drawn `btn-glow` — the brightest control on the screen. Pressing the already-active
"Paste notes" tab changes nothing visible (and clears input state). Between the tabs and the
notes box sit the photo hint (:2460-2466), the topic hint (:2484-2490) and, for an account that
owns no pack, the no-notes hint + `<DemoPackOffer>` (:2497-2503) — the block that pushes the box
below the bottom nav for exactly the new accounts onboarding sends here.
Auditor (local build, fake Supabase, fresh account, harness scratchpad/w41mob up.mjs): notes
textarea vs nav top at 320x568 — en 604-812 / si 700-908 / ko 560-768 vs nav 503: 0 px visible;
Generate 859-999. 360x740: only 43-115 px of the box visible. Tapping the active tab:
activeElement=BUTTON, scrollY 0, box still hidden.

## Who / cost
Every new signup on a small/budget phone, at the first-pack screen. The first own pack is the
activation every paywall depends on.

## Fix
1. Tapping the ACTIVE text tab (mode === "text" && m.key === "text"): do NOT clear input; focus
   `#upload-notes` with `focus({ preventScroll: true })` then `scrollIntoView({ block: "center" })`
   (respect reduced motion: no smooth behaviour). Inactive tabs keep switching as now. If topic
   mode is open, the active-tab tap goes to the topic input or closes topic mode — pick the one
   that matches the existing topic entry's own "back" control, and say which.
2. Below `sm` only, render the no-notes hint + DemoPackOffer block after the notes box and its
   Generate row instead of before them; at sm+ it stays where it is. Onboarding already offers the
   same DemoPackOffer (tests/demo-pack.test.ts:184), so the student who reached /upload chose the
   notes path. Use two renders with `sm:hidden` / `hidden sm:block` or order classes — but only one
   DemoPackOffer instance may be interactive/visible at a time (it writes a pack; never two
   buttons that both claim). Same conditions (`ownsPack === false && !carryLost && !carryNotYours`).
Keep the photo and topic hint lines where they are.

## Owned files
app/upload/page.tsx, new tests/upload-box-in-reach.test.ts.

## Tests that must fail on main
- Active text tab does not call clearForNewInput and focuses the notes box (extract a small pure
  decision `tabPress(mode, key)` -> "focus" | "switch" if it helps, else source pins).
- Below sm the offer block comes after the notes box in source order (or carries the phone-after
  ordering); one visible instance at any width. Mutation-check both.
- demo-pack, first-pack, claim-empty-handed, upload-draft, upload-offer-truth, tap-target green.

## Reproduce / measure (heavy steps under the flock lock)
Fake Supabase, fresh account (no packs), kill switch, never /api/generate. /upload at 320x568,
360x740 in en, si, ko. Before: box 0 px visible at 320; active-tab tap -> BUTTON, scrollY 0.
After: active-tab tap -> activeElement TEXTAREA#upload-notes, box fully between y=0 and nav top;
on arrival at 320x568 the box's top is above nav top. Account with packs: layout unchanged.
Photo/YouTube tabs and carry notices unchanged; typed draft not cleared by the active-tab tap.

## Must not change
DemoPackOffer component, the draft restore (lib/upload-draft.ts), tab labels, desktop layout,
the carry=lost / carry=notyours notices.
