/**
 * Two things nothing else was checking.
 *
 * 1. Text has to be readable. `--muted` is the colour of almost every sentence
 *    on the site that isn't a heading, and it had been picked by eye: 3.8:1
 *    against the page in forest, 2.5:1 in ocean, dusk, ember and arctic. WCAG
 *    AA wants 4.5:1 for text at these sizes, and at 2.5:1 the ember and arctic
 *    body copy is a shade away from the background — the marketing pages that
 *    explain why to pay for this were the copy in question.
 *
 * 2. The palette is written down twice — as CSS custom properties in
 *    app/globals.css, which is what the browser renders with, and as a TS
 *    object in lib/themes.ts, which the theme picker and the pre-hydration
 *    favicon script read. Nothing tied them together, so fixing a colour in
 *    one and not the other was a silent half-fix.
 *
 * The ratios below are computed the way WCAG defines them (sRGB relative
 * luminance), against every background a token is actually painted on — which
 * includes the primary tint over `--surface`, the lightest of them and
 * therefore the one that decides the answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THEMES, type ThemeName } from "../lib/themes";
import { sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

/** The CSS var block for one theme, as a map of custom property to hex. */
function cssVars(theme: ThemeName): Record<string, string> {
  const block = new RegExp(`\\[data-theme="${theme}"\\][^{]*\\{([^}]*)\\}`).exec(css);
  assert.ok(block, `app/globals.css has no [data-theme="${theme}"] block`);
  return Object.fromEntries(
    [...block[1].matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(([, k, v]) => [k, v.toUpperCase()])
  );
}

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => channel(c / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `color-mix(in srgb, <a> <share>%, <b>)`, the way the browser resolves it. */
function mix(a: string, b: string, share: number): string {
  const [x, y] = [a, b].map((h) => parseInt(h.slice(1), 16));
  const channelMix = (shift: number) =>
    Math.round((((x >> shift) & 255) * share + ((y >> shift) & 255) * (1 - share)));
  return "#" + [16, 8, 0].map((s) => channelMix(s).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * The share of `--text` in `--prose`, read out of the declaration itself
 * rather than copied here. Copying it would recreate, inside the file whose
 * whole job is catching that, the drift this suite exists to catch.
 */
const PROSE_TEXT_SHARE = (() => {
  const decl = /--prose:\s*color-mix\(in srgb,\s*var\(--text\)\s*(\d+)%,\s*var\(--muted\)\s*\)/.exec(css);
  assert.ok(decl, "app/globals.css no longer declares --prose as a text/muted color-mix");
  return Number(decl[1]) / 100;
})();

const themeNames = Object.keys(THEMES) as ThemeName[];

/**
 * Two files paint forest by hand, and both have a good reason to.
 *
 * app/global-error.tsx replaces the root layout when the root layout itself
 * throws, so it can assume neither globals.css nor any module it would import
 * — a module that fails to evaluate is one of the reasons it is on screen.
 *
 * app/share/[share_id]/opengraph-image.tsx renders a PNG in the OG runtime,
 * where there is no document, no custom properties, and no reader whose theme
 * could be consulted anyway.
 *
 * So they hold copies, and copies drift: both were still carrying the --muted
 * from before the contrast fix, a colour that no longer existed anywhere else
 * in the app. Nothing catches that except a test that reads the files.
 */
test("the two files that hardcode forest still agree with forest", () => {
  const forest = THEMES.forest;
  for (const [file, tokens] of [
    ["../app/global-error.tsx", ["bg", "text", "border", "primary", "muted"]],
    ["../app/share/[share_id]/opengraph-image.tsx", ["bg", "primary", "text", "muted"]],
  ] as const) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    const hexes = new Set(
      [...src.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase())
    );
    for (const token of tokens) {
      const want = forest[token].toUpperCase();
      assert.ok(
        hexes.has(want),
        `${file} no longer contains forest's ${token} (${want}). It holds ${[...hexes].join(", ")} — one of them is a stale copy of a colour that has since moved.`
      );
    }
  }
});

for (const name of themeNames) {
  const theme = THEMES[name];
  const vars = cssVars(name);

  test(`${name}: globals.css and lib/themes.ts describe the same palette`, () => {
    for (const [token, prop] of [
      ["bg", "--bg"],
      ["surface", "--surface"],
      ["border", "--border"],
      ["primary", "--primary"],
      ["text", "--text"],
      ["muted", "--muted"],
      ["accent", "--accent"],
    ] as const) {
      assert.equal(
        vars[prop],
        theme[token].toUpperCase(),
        `${name}.${token} is ${theme[token]} in lib/themes.ts but ${vars[prop]} in app/globals.css`
      );
    }
  });

  /**
   * Every background a text token is painted on. The two tints are the
   * pill/chip treatment used across the landing and comparison pages
   * (`color-mix(in srgb, var(--primary) N%, transparent)`), which lands on
   * whatever is behind it — the page on the landing hero, a card everywhere
   * else. The tint over `--surface` is the lightest background in the app and
   * therefore the one that decides every threshold below; it is also the one
   * that was missing here, which is how `--muted` on a tinted card sat at
   * 4.23:1 in three themes with this suite passing.
   */
  const backgrounds = {
    "--bg": theme.bg,
    "--surface": theme.surface,
    "--surface-hover": vars["--surface-hover"] ?? theme.surface,
    "a 10% primary tint on --bg": mix(theme.primary, theme.bg, 0.1),
    "a 12% primary tint on --surface": mix(theme.primary, theme.surface, 0.12),
  };

  for (const [where, bg] of Object.entries(backgrounds)) {
    test(`${name}: body text is readable on ${where}`, () => {
      const ratio = contrast(theme.muted, bg);
      assert.ok(
        ratio >= 4.5,
        `${name}: --muted ${theme.muted} on ${bg} is ${ratio.toFixed(2)}:1, under the 4.5:1 normal-size text needs. Raise the lightness, keep the hue.`
      );
    });
  }

  const worstOn = (fg: string) =>
    Object.values(backgrounds).reduce((a, bg) => Math.min(a, contrast(fg, bg)), Infinity);

  test(`${name}: headings clear their threshold`, () => {
    // --text carries headings and the emphasis inside body copy, so it is held
    // to the normal-size bar even though most of what wears it is large.
    const worst = worstOn(theme.text);
    assert.ok(worst >= 4.5, `${name}: --text is only ${worst.toFixed(2)}:1 at worst`);
  });

  /**
   * --primary is held to the body-text bar, not the large-text one, because
   * that is how it is actually used: ~225 call sites set it as `color` on
   * eyebrow labels, step numerals, inline stats and "7-day free trial", nearly
   * all of them under 18px. It used to clear only 3:1 — 3.86:1 in dusk, 4.08:1
   * in ocean on a tinted card — and the fix was to move the two colours rather
   * than to audit 225 call sites (see lib/themes.ts). Holding it here is what
   * stops the next palette tweak from quietly undoing that.
   *
   * --accent stays the lighter tint of the same hue and clears the same bar
   * with room to spare, so it remains the right pick where brand-coloured text
   * sits on the lightest surfaces — /privacy's table of contents, for one.
   */
  test(`${name}: --primary is safe for text at body size`, () => {
    const worst = worstOn(theme.primary);
    assert.ok(
      worst >= 4.5,
      `${name}: --primary ${theme.primary} is ${worst.toFixed(2)}:1 at worst, under the 4.5:1 the ~225 places that use it as a text colour need. Raise the lightness, keep the hue.`
    );
  });

  test(`${name}: the primary CTA's label survives hover`, () => {
    // .btn-glow paints --primary-dark on --primary and swaps the fill to
    // --primary-hover on hover. Only the resting state was ever checked, so
    // ocean and dusk dropped their button labels to 3.66:1 and 3.45:1 the
    // moment a cursor touched them.
    const hover = cssVars(name)["--primary-hover"];
    assert.ok(hover, `${name}: no --primary-hover in app/globals.css`);
    const ratio = contrast(vars["--primary-dark"] ?? theme.bg, hover);
    assert.ok(
      ratio >= 4.5,
      `${name}: the button label is ${ratio.toFixed(2)}:1 on --primary-hover ${hover}`
    );
  });

  test(`${name}: --accent is safe for brand-coloured text at body size`, () => {
    const worst = worstOn(theme.accent);
    assert.ok(
      worst >= 4.5,
      `${name}: --accent is ${worst.toFixed(2)}:1 at worst, so inline links wearing it no longer clear 4.5:1`
    );
  });

  test(`${name}: legal-page prose sits between muted and text`, () => {
    // --prose is declared once, in :root, as a mix of two per-theme tokens
    // (see app/globals.css). That means it can't be checked by reading a hex
    // out of a theme block — it has to be computed the way the browser
    // computes it, which is what this does.
    const prose = mix(theme.text, theme.muted, PROSE_TEXT_SHARE);
    for (const [where, bg] of Object.entries(backgrounds)) {
      const ratio = contrast(prose, bg);
      assert.ok(
        ratio >= 4.5,
        `${name}: --prose resolves to ${prose}, which is ${ratio.toFixed(2)}:1 on ${where}`
      );
    }
    // The point of the token is the gap on either side of it: brighter than a
    // caption, dimmer than a heading. If either end closes it stops earning
    // its place and one of the two existing tokens should be used instead.
    const [p, m, t] = [prose, theme.muted, theme.text].map((c) => contrast(c, theme.bg));
    assert.ok(p > m * 1.15, `${name}: --prose (${p.toFixed(2)}:1) is barely above --muted (${m.toFixed(2)}:1)`);
    assert.ok(p < t * 0.95, `${name}: --prose (${p.toFixed(2)}:1) has caught up with --text (${t.toFixed(2)}:1)`);
  });

  test(`${name}: muted still reads as secondary, not as body`, () => {
    // The point of raising it was legibility, not promotion. If it ever gets
    // within striking distance of --text the hierarchy the page is built on
    // stops existing.
    const mutedRatio = contrast(theme.muted, theme.bg);
    const textRatio = contrast(theme.text, theme.bg);
    assert.ok(
      textRatio / mutedRatio >= 2,
      `${name}: --muted (${mutedRatio.toFixed(2)}:1) is too close to --text (${textRatio.toFixed(2)}:1) to read as secondary`
    );
  });
}

/**
 * Everything above this line checks a colour. This checks that the colour
 * checked above is the colour that reaches the screen.
 *
 * `opacity` composites an element over its background, so it multiplies the
 * contrast of every ratio computed here. Twelve places painted text in a
 * palette token and then set an opacity on it or on its wrapper, and every one
 * of them landed under the 4.5:1 the token had just been raised to clear:
 *
 *   app/loading-wrapper.tsx  the four bottom-nav labels, at 0.5 → 2.25:1
 *   app/loading-wrapper.tsx  the tutor tab, at 0.7            → 3.23:1
 *   app/signed-in-home.tsx   the locked upgrade cards, at 0.55 → 2.45:1
 *   app/error.tsx            the support reference, at 0.7    → 3.31:1
 *   app/landing-page.tsx     the line under the CTA, at 0.7   → 3.31:1
 *   app/settings/page.tsx    "(optional)", at 0.7             → 3.31:1
 *   app/pack/[id]/page.tsx   three shortcut numerals, at 0.5  → 2.23:1
 *   components/ReviewSession three shortcut numerals, at 0.6  → 2.64:1
 *
 * The rule is therefore not "faded text must still clear 4.5:1" — a source scan
 * cannot know what an element is painted on, and in all twelve cases the right
 * answer was to delete the opacity rather than to tune it. The rule is that
 * text does not get one at all. Hierarchy is what `--muted`, `--prose`, size
 * and weight are for, and those are the levers this file can actually check.
 *
 * The first version of this scan looked for two shapes: a style object setting
 * a colour and an opacity together, and a Tailwind `opacity-N` on an element
 * that also carried a text size. Both are real, and between them they missed
 * five more sites, because a fade does not have to sit on the thing it fades:
 *
 *   app/dashboard/page.tsx   the achievement strip, 0.55 on the card  → 2.47:1
 *   app/profile/page.tsx     the same strip, 0.7 on the card          → 3.31:1
 *   app/dashboard/page.tsx   the ✕ closing an error banner, 0.7       → 3.25:1
 *   app/pack/[id]/page.tsx   the same banner's ✕                      → 3.25:1
 *   app/landing-page.tsx     the — for a row TurboLearn lacks, 0.5    → 2.25:1
 *
 * The first two put the opacity on a card and the colour on its children. The
 * next two carry no size class, so nothing in the className says "text". The
 * last is an icon component taking `color` as a prop, so its style object holds
 * the opacity alone.
 *
 * What all five have in common with the original twelve is not their shape but
 * their subject: every one of them fades something a person is meant to read.
 * So the scan asks that instead. An element with a partial opacity is a defect
 * when it has children or carries a colour, and decoration otherwise — which is
 * exactly the difference between `<div style={{ opacity: 0.5 }}>text</div>` and
 * the eleven self-closing gradient washes, ping rings, heat-map cells and
 * progress fills that legitimately have one. Nothing is listed by name now.
 */

/**
 * Every value an `opacity:` is set to in some source, as numbers.
 *
 * A ternary is a fade too, and it is the shape the bottom nav's bug had:
 * `opacity: active ? 1 : 0.5` reads as full opacity right up until you notice
 * the other branch. So this takes the whole declaration and pulls every number
 * out of it, rather than the first one.
 */
function opacities(source: string): number[] {
  return [...source.matchAll(/\bopacity:\s*([^,}\n]+)/g)]
    .flatMap((m) => [...m[1].matchAll(/\d*\.?\d+/g)].map((n) => Number(n[0])));
}

/** Fully transparent and fully opaque are the two ends of a fade, not a fade. */
const partial = (n: number) => n > 0 && n < 1;

/** The partial opacity a JSX opening tag sets, by any route, or null. */
function fade(openTag: string): number | null {
  const inline = opacities(openTag).find(partial);
  if (inline !== undefined) return inline;
  // Tailwind. `opacity-0` and `opacity-100` are the ends of a fade, and
  // `hover:opacity-100` restores rather than fades, so only the bare utility
  // counts.
  for (const m of openTag.matchAll(/className="([^"]*)"/g)) {
    for (const c of m[1].split(/\s+/)) {
      const n = /^opacity-(\d+)$/.exec(c);
      if (n && partial(Number(n[1]) / 100)) return Number(n[1]) / 100;
    }
  }
  return null;
}

/**
 * Whether a faded element is showing somebody something, as against decorating
 * what is already there.
 *
 * Children is the stronger half: a wrapper with content inside it fades that
 * content, however the content is coloured, which is the case a scan looking
 * only at the wrapper's own colours cannot see. Colour is the other half, for
 * the leaf that paints itself — including an icon component that takes `color`
 * as a prop rather than a CSS key, which is how the comparison table's "—" hid.
 */
function carriesContent(openTag: string): boolean {
  if (!openTag.trimEnd().endsWith("/>")) return true;
  return /\bcolor[:=]/.test(openTag);
}

/** Every JSX tag in the app that fades something legible, as the places it is. */
function fadedContent(): string[] {
  const out: string[] = [];
  for (const [rel, raw] of sources()) {
    const s = withoutComments(raw);
    // Components as well as host elements: <Minus color=… style={{ opacity }} />
    for (const m of s.matchAll(/<[A-Za-z][\w.]*/g)) {
      const openTag = tag(s, m.index);
      const f = fade(openTag);
      if (f === null || !carriesContent(openTag)) continue;
      out.push(`${rel}:${s.slice(0, m.index).split("\n").length} (${f})`);
    }
  }
  return out;
}

test("nothing legible is faded", () => {
  assert.deepEqual(fadedContent(), []);
});

test("the scan still allows the decoration that legitimately fades", () => {
  // The counterpart to the test above, and the reason it can be trusted: a rule
  // that flagged every opacity would pass just as green once the five sites
  // were fixed, and would then be a rule nobody could keep. These are the
  // gradient washes, ping rings, heat-map cells and progress fills — every one
  // self-closing, painting a background and nothing else — that must stay
  // legal, or the next person deletes the guard instead of the fade.
  const decorative: string[] = [];
  for (const [rel, raw] of sources()) {
    const s = withoutComments(raw);
    for (const m of s.matchAll(/<[A-Za-z][\w.]*/g)) {
      const openTag = tag(s, m.index);
      if (fade(openTag) !== null && !carriesContent(openTag)) decorative.push(rel);
    }
  }
  // A floor rather than a census: decoration comes and goes, and the thing
  // being asserted is that `carriesContent` still discriminates. Eleven today.
  assert.ok(decorative.length >= 8,
    `only ${decorative.length} decorative fades left — the scan is flagging everything, ` +
    `or it stopped finding tags`);
});

test("the bottom nav says which tab is the page you are on", () => {
  // Colour alone is not a cue: it is silent to a screen reader, and it is two
  // greys to anyone whose display or vision does not separate primary from
  // muted. WCAG 1.4.1 and 4.1.2.
  const s = withoutComments(readFileSync(new URL("../app/loading-wrapper.tsx", import.meta.url), "utf8"));
  const nav = s.slice(s.indexOf("function BottomNav"));
  assert.match(nav, /aria-current=\{active \? "page" : undefined\}/);
  // The second <nav> on every screen it appears on. Two unnamed navigation
  // landmarks are one landmark as far as a rotor is concerned.
  assert.match(nav, /<nav aria-label=\{t\("nav\.sections"\)\}/);
});

/**
 * A near-black `background:` written as a literal hex is one theme's page
 * colour, copied by hand into a component that five themes render.
 *
 * There were four: the Hard and Medium buttons in the review session (#1A0A0A,
 * #1A1000), the wrong-answer panel in the quiz (#1A0A0A) and the streak notice
 * on the profile (#1A0F00). Each is a tint — a red or amber wash over the page
 * — and each had the wash baked into a single frozen black. On ember, whose
 * page is warm brown, the review's Hard button was a cold red-black tile beside
 * an Easy button that tinted correctly; on arctic and ocean, both were warm
 * against a blue-black page. Nothing was unreadable, so nothing complained.
 *
 * The fix each time is the idiom the rest of the app already uses:
 * `color-mix(in srgb, <hue> 12%, var(--bg))`, which is the same wash computed
 * against whatever page it lands on. This test is what keeps the next one from
 * being typed as a hex.
 *
 * Bright literals are left alone deliberately — a solid #F87171 delete button
 * and the #38BDF8 live dot are one colour on purpose, not a surface standing in
 * for the page.
 */
test("no component hardcodes a theme's page colour", () => {
  // Roughly the luminance of the lightest theme's `--surface`; anything at or
  // below it is a dark surface rather than a colour of its own.
  const SURFACE_MAX = Math.max(...themeNames.map((n) => luminance(THEMES[n].surface)));
  const frozen: string[] = [];
  for (const [rel, raw] of sources()) {
    // The one file that has to hold its own palette, for the reason above.
    if (rel === "app/global-error.tsx") continue;
    for (const m of withoutComments(raw).matchAll(/background: "(#[0-9A-Fa-f]{6})"/g)) {
      if (luminance(m[1]) <= SURFACE_MAX) frozen.push(`${rel}: ${m[1]}`);
    }
  }
  assert.deepEqual(frozen, [], "use color-mix(in srgb, <hue> 12%, var(--bg)) so it follows the theme");
});

test("the tinted buttons stay readable on every theme", () => {
  // The washes replacing those literals are computed per theme now, so the
  // ratio is too. `text-sm font-semibold` is normal-size text: 4.5:1.
  for (const [label, hue] of [
    ["danger", "#F87171"],
    ["warning", "#F59E0B"],
  ] as const) {
    for (const name of themeNames) {
      const bg = mix(hue, THEMES[name].bg, 0.12);
      const ratio = contrast(hue, bg);
      assert.ok(
        ratio >= 4.5,
        `${label} text on its own 12% wash is ${ratio.toFixed(2)}:1 in ${name}`,
      );
    }
  }
});
