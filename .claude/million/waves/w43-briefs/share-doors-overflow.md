# share-doors-overflow — /share's signed-out "Create free account / Log in" doors run off a phone screen

## Problem (verified on main c0345c2)
- app/share/[share_id]/SharePackView.tsx:811 wraps the doors in `<div className="grid shrink-0">`;
  the doors sit in a `flex flex-wrap gap-2` row inside it (:812-813). The parent row (:781) is
  `flex flex-wrap items-center justify-between gap-3`. As a shrink-0 flex item with basis auto, the
  slot is as wide as both buttons side by side (max-content), so it moves to its own line but never
  shrinks below that width and the inner flex-wrap never wraps.
- Auditor's measurement (w42 server HTML, current CSS, headless Chromium, no JS): scrollWidth
  en-US 320 -> 322, si 320 -> 335, es 320 -> 383, es 360 -> 376, de 320/360 -> 418, fr 320 -> 411,
  fr 390 -> 411. pt, hi, ko 0. Overflowing elements: DIV.grid.shrink-0, its flex row, A.btn-ghost
  "Log in" / "Anmelden" / "Se connecter" / "Iniciar sesión". Session 52 (d)5 recorded "9-15 px" in en.
- Who: every signed-out reader of a shared pack on a phone in de/fr/es at common widths (fr at 390 =
  iPhone 12-15), en/si at 320. /share is the referral landing; this panel is its signup conversion.
  The page scrolls sideways and "Log in" is half off-screen.

## Fix
- Add `max-w-full` to the slot: `grid shrink-0 max-w-full` (SharePackView.tsx:811). Keep `shrink-0`
  (tests/share-page-live.test.ts:225 and :274 pin it, and the slot must still hold the doors' room
  before the route answers — read the comment at :786-809 and ./first-paint.ts first).
- If max-w-full alone leaves a single long door (de "Kostenloses Konto erstellen") wider than 288 px,
  let the door's text wrap (no `whitespace-nowrap` on it) rather than shrink the font.
- Add a pin in tests/share-page-live.test.ts next to :225 that the slot carries `max-w-full` (or
  otherwise cannot exceed its container), with a comment naming the overflow.

## Owned files
- app/share/[share_id]/SharePackView.tsx
- tests/share-page-live.test.ts

## Reproduce before / measure after
- Local production build with a fake Supabase (never the real one; kill switch on every non-local
  request) serving one shared pack; open /share/<id> signed out at 320, 360, 390 in en-US, de-DE,
  fr-FR, es-ES, si-LK, pt-BR. Record documentElement.scrollWidth vs clientWidth and the "Log in"
  door's getBoundingClientRect().right. Before: de 360 = 418, fr 390 = 411. After: scrollWidth ==
  viewport in every cell and both doors fully inside.
- Also run with JS blocked (first paint, the w42 share-first-paint path) and with JS: CLS stays 0
  (si 360 and hi 390 were the sensitive ones in w42), and the "held" and signed-in-guess states keep
  the same box (no tree change on hydration).
- Desktop 1280: screenshot before/after, doors still beside the sentence.

## Tests that must fail on main
- The new max-w-full pin.

## Do not change
- The slot's one-tree-for-every-state design, `doorSlotClass`, first-paint.ts, the doors' hrefs and
  save intent, or the signed-in Save / Open my copy buttons.
- Heavy steps (build, full suite, Chrome) only under
  `flock /tmp/claude-0/-home-user-Stydra/24b36ffa-f628-50bc-b835-facd0977b989/scratchpad/heavy.lock -c '<cmd>'`.
- Run the four AGENTS.md checks before done.
