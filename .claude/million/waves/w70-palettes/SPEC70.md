# SPEC70 — w70 colour comfort: four calmer forest palettes (variants only, nothing ships)

## Token map (forest = the default theme; ocean/dusk/ember/arctic are NOT touched)
The app is dark-only (`colorScheme: "dark"` in app/layout.tsx viewport, `color-scheme: dark` in :root, both pinned by
tests/theme-contrast.test.ts), so every variant is a dark palette. A light "Paper" would be a behaviour change; Paper here
is the lightest, warmest dark.

| token | current | where it is defined |
|---|---|---|
| --bg / --primary-dark | #0A1510 | app/globals.css `:root,[data-theme="forest"]` + lib/themes.ts `forest.bg`/`primaryDark` |
| --surface | #111D16 | same two files |
| --surface-hover | #162318 | globals.css only |
| --border | #1E3028 | both |
| --primary | #10B981 | both |
| --primary-hover | #059669 | globals.css only |
| --text (= --text-primary) | #F0FDF4 | both (alias in CSS) |
| --muted (= --text-muted) | #629F7A | both |
| --accent (= --text-secondary) | #86EFAC | both |
| --prose | color-mix(text 75%, muted) | derived, :root; do not edit |

Text-on-background pairs in use (what contrast.mjs checks, mirroring tests/theme-contrast.test.ts): --text, --muted,
--primary, --accent, --prose on bg, surface, surface-hover, 10% primary on bg, 12% primary on surface (chips, the lightest
ground); --primary-dark on --primary and --primary-hover (CTA label); --text/--muted on the 12% subject-card washes;
danger/warning/Max/subject label hues on their 12% washes over bg. Guards: text/muted on bg >= 2, prose between muted and
text, BACKGROUND_MAX threshold, no component hex colliding with a palette hex. UI edges: --border is 1.3:1 today (decorative
card edge, not a control boundary); every variant raises it (1.4-1.7:1) but none reaches 3:1, by design (a 3:1 border
on every card would add glare, the opposite of the brief).

Hard-coded forest copies outside the tokens (exact hexes of the old palette):
app/global-error.tsx (10: bg, text, border, primary, muted), lib/og-card.tsx (5 consts: BG, SURFACE, BORDER, PRIMARY, TEXT),
lib/og-pack-card.tsx (4 consts: BG, PRIMARY, TEXT, MUTED), public/manifest.json (background_color, theme_color = bg).
No themeColor in the viewport export; app/opengraph-image.tsx draws through lib/og-card.tsx.
Other hex/rgb in components (pack 54, upload 28, notes 26, knowledge 25, dashboard 19, settings 17, quiz 13, ReviewSession 10,
…) are semantic hues (red/amber/indigo/subject colours, white overlays) and the suite already forbids palette copies there.
Emails (lib/reminders.ts 37, lib/unsub.ts 5) paint #10B981 on white and are exempt. Confetti.tsx names forest only in a comment.

## Variants (dark; ratios: text on bg = glare, weakest = worst body pair; numbers from contrast.mjs)

| key | bg | surface | text | muted | primary (accent fill) | primary-dark (CTA label) | accent | border | text/bg | muted worst | primary worst | accent worst | CTA rest/hover |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| current | #0A1510 | #111D16 | #F0FDF4 | #629F7A | #10B981 | #0A1510 | #86EFAC | #1E3028 | 17.79 | 4.60 | 5.63 | 10.17 | 7.34 / 4.94 |
| sage | #121A16 | #19221D | #D6E0D9 | #81A090 | #5FA986 | #121A16 | #B8DBC7 | #304038 | 13.10 | 4.74 | 4.83 | 9.00 | 6.33 / 5.16 |
| paper | #1F201D | #262924 | #E6E6DE | #9EA494 | #87AC94 | #1F201D | #C6D9C9 | #42463E | 13.05 | 4.64 | 4.74 | 8.03 | 6.52 / 5.49 |
| lowglare | #161D1A | #1C2421 | #D3DBD7 | #879D94 | #70A491 | #161D1A | #A4C5B7 | #323E39 | 12.15 | 4.56 | 4.64 | 7.05 | 6.05 / 4.99 |
| moss | #121513 | #191D1A | #E0E2DF | #91978E | #5FAD76 | #121513 | #B0D1B6 | #2F3732 | 14.11 | 4.74 | 5.21 | 8.53 | 6.76 / 5.57 |

surface-hover / primary-hover: sage #1E2924/#529877, paper #2D2F2A/#759F83, lowglare #222A27/#5F9582, moss #1E2420/#519D67.
Every body pair passes AA in all four; every guard passes. "By a hair": lowglare muted on a tinted chip 4.56 and primary 4.64
(floor 4.5); lowglare and paper text/muted hierarchy 2.04 (suite floor 2.00); paper danger text on its wash 4.95.

What each trades:
- **sage** — muted sage fill, off-black with a clear green cast, off-white text. Closest to today, glare down a quarter.
- **paper** — lifted warm charcoal, greige text, grey-green fill. Least "black hole"; the green is the faintest, the
  CTA is the least vivid (it may read as less clickable on the landing).
- **lowglare** — lowest contrast the suite allows (text 12.15:1 is the floor set by muted>=4.5 on chips and text>=2x muted);
  desaturated mint. Calmest; several pairs sit at the AA edge, so small text in bright sun is the risk.
- **moss** — near-neutral grey ground and text, a deeper calm moss green carries the brand alone. Most contrast left
  (14.1), the green is only in the fills and links.

## Shots (harness /Users/brandon/.stydra-waves/w70/harness, viewport only, DPR 2)
landing (/ signed out), dashboard (signed in Free), voice-tutor (board drawn, /api/chat faked), study (/pack/41),
upgrade (/upgrade signed out); each at 360x740 and 1280x800 → `<out>/<screen>-<width>.png`. Baseline: base/shots/.
Run: `harness/build.sh <src> <fakePort>` (NODE_OPTIONS 3072, fake Supabase URL baked in, AI keys disabled), then
`harness/run.sh <src> <outDir> <appPort> <fakePort> <dbgPort>` — starts fake, `next start`, headless Chrome with its own
temp profile and `--host-resolver-rules` kill switch, CDP Fetch fails every non-local request and /api/generate|try|handoff,
shoots, stops all three, prints JSON (`blocked` should be []). Logs in `<outDir>/../run-logs/`.

## How a render agent applies a variant (identical for all four)
1. app/globals.css, the `:root,[data-theme="forest"]` block only: set --bg, --surface, --surface-hover, --border, --primary,
   --primary-dark, --primary-hover, --text, --muted, --accent and the three aliases (--text-primary = text,
   --text-secondary = accent, --text-muted = muted) from variants/<key>.json, UPPERCASE hex, no comments inside the block.
2. lib/themes.ts `forest`: bg, surface, border, primary, primaryDark, text, muted, accent to the same values. Touch no
   other theme and no comment numbers except where they quote a forest ratio.
3. Hard-coded rule: in app/global-error.tsx, lib/og-card.tsx, lib/og-pack-card.tsx replace each OLD forest hex by the
   NEW hex of the same token (1:1, nothing else); public/manifest.json background_color and theme_color = new --bg.
   Do NOT route anything new through tokens, do NOT touch emails, Confetti, the semantic hues or any other file.
4. Check: `node /Users/brandon/.stydra-waves/w70/contrast.mjs variants/<key>.json <worktree>` exits 0;
   `npx tsx --test tests/theme-contrast.test.ts tests/splash-logo.test.ts tests/docs.test.ts` pass.
