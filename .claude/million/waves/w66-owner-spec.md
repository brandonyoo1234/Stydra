# Owner requests for the waves after w65 (given 2026-10-21, during w65)

Put ALL three in the end-of-session prompt with an explicit wave split (small waves, owner on Pro).

1) TUTOR WHITEBOARD (main feature). The whiteboard IS the tutor (app/ai-tutor-chrome.tsx, app/voice-tutor/page.tsx, /solve answers). Neat handwriting-style text, tidy diagrams, good spacing.
- No extra AI call: the existing reply also returns per-step drawing instructions from a FIXED set: line, arrow, circle, box, triangle, angle mark, label, highlight/circle-this, underline, axes, plotted function, number line. Validate; invalid step -> plain text.
- App computes graphs/geometry to scale from named function/range or shapes/lengths/angles. Never trust AI coordinates.
- Animated stroke-by-stroke SVG synced to voice (lib/speech.ts): pause, replay, prev/next step. Clean maths (fractions, powers). 360px, TikTok/IG webviews, all ten locales.
- Gating (owner decided): Pro/Max inside existing quotas (lib/plan.ts PLAN_SOLVE_QUOTA etc.). Free: 1 full whiteboard, then first step + "Unlock with Pro" -> w64 plans screen or /upgrade. No price/allowance/trial changes.
- Strong areas first: algebra steps, graphs, triangles/angles, number lines, simple force diagrams; complex -> simple or text.
- LIVE TEST approved, small budget, this feature only: 1-token balance check first, then 20-30 real maths/physics/chemistry problems on a LOCAL build (never production /api/generate or /api/try); report drawing quality and extra tokens/cost per reply. Stop if balance looks low.

2) VOICE TUTOR REDESIGN. app/voice-tutor is ugly: calm layout, clear speaking/listening states, whiteboard at centre, big obvious controls, no clutter. Keep every behaviour (mic-blocked, webview strip, paid walls) and their tests.

3) LANDING REDESIGN. app/landing-page.tsx looks "AI slop": fewer gradients/glows/emoji/buzzwords, real screenshots or a short clip of the tutor drawing, one headline, one CTA. REMOVE the scroll animation (components/ScrollStoryMotion.tsx and whatever drives it). Keep SEO text, JSON-LD, hreflang, ten locales, webview prepaint, /try path, first-load budgets (or say plainly which moves and why). Before/after screenshots at 360 and 1280 from the local harness only.

Usual rules: fake Supabase in every harness, curl-only production, no /api/generate or /api/try on production, Co-Authored-By line.
