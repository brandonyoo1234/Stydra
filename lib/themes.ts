/**
 * Master theme definitions. Each key maps to a data-theme attribute value.
 *
 * `logo` is the display mark as it was drawn (512x512, 80-142 KB) and
 * `logo224` is the same mark at 224 px as WebP (6-12 KB): the file the nav
 * and the splash actually fetch, enough for the largest box either draws it
 * in (56 px) on a 4x screen. `icon` is the favicon and nothing else — a
 * separate, much smaller file because the browser fetches it on every page
 * load and paints it at 16-32px.
 *
 * The runtime copy of these colours is in app/globals.css, as the CSS custom
 * properties everything actually renders with; tests/theme-contrast.test.ts
 * asserts the two agree, because nothing else does.
 *
 * `muted` and `primary` are not decorative choices.
 *
 * `muted` is the colour of nearly every sentence on the site that isn't a
 * heading — 350-odd call sites — and it used to be picked by eye: 3.8:1
 * against the background in forest and 2.5:1 in the other four, i.e. below the
 * 4.5:1 that normal-size text needs and, in ember and arctic, barely a shade
 * off the page.
 *
 * `primary` is the brand colour, and it is worn by ~225 pieces of *text*
 * across 32 files — eyebrow labels, step numerals, inline stats, "7-day free
 * trial". At the original blue and violet that text was 3.86:1 in dusk and
 * 4.08:1 in ocean, so a quarter of the app's brand-coloured copy sat under AA
 * on the very themes people pick for looks. Fixing it at the call sites would
 * have been 225 edits; the colour was the thing that was wrong, so the colour
 * moved. `primary-hover` moved with it, for the same reason on the pressed
 * state of the CTA.
 *
 * Every value here is the original hue and saturation with the lightness
 * raised to the first point that clears 4.6:1 against the lightest thing it
 * ever sits on — which is not `bg` but a 12% primary tint over `--surface`,
 * the chip/card treatment. Change one and the test will tell you.
 */
export const THEMES = {
  forest: {
    name: "Forest",
    emoji: "🌿",
    logo: "logo.png",
    logo224: "logo-224.webp",
    icon: "icon-forest.png",
    bg: "#0A1510",
    surface: "#111D16",
    border: "#1E3028",
    primary: "#10B981",
    primaryDark: "#0A1510",
    text: "#F0FDF4",
    muted: "#629F7A",
    accent: "#86EFAC",
  },
  ocean: {
    name: "Ocean",
    emoji: "🌊",
    logo: "logo1.png",
    logo224: "logo1-224.webp",
    icon: "icon-ocean.png",
    bg: "#08111F",
    surface: "#0D1A2E",
    border: "#162A48",
    primary: "#4E8EF7",
    primaryDark: "#08111F",
    text: "#EFF6FF",
    muted: "#6193CB",
    accent: "#93C5FD",
  },
  dusk: {
    name: "Dusk",
    emoji: "🌆",
    logo: "logo2.png",
    logo224: "logo2-224.webp",
    icon: "icon-dusk.png",
    bg: "#0C0917",
    surface: "#13102A",
    border: "#231A42",
    primary: "#9A71F7",
    primaryDark: "#0C0917",
    text: "#F5F3FF",
    muted: "#9081BC",
    accent: "#C4B5FD",
  },
  ember: {
    name: "Ember",
    emoji: "🔥",
    logo: "logo3.png",
    logo224: "logo3-224.webp",
    icon: "icon-ember.png",
    bg: "#130900",
    surface: "#1E1005",
    border: "#35190A",
    primary: "#F97316",
    primaryDark: "#130900",
    text: "#FFF7ED",
    muted: "#CB7539",
    accent: "#FDBA74",
  },
  arctic: {
    name: "Arctic",
    emoji: "🧊",
    logo: "logo4.png",
    logo224: "logo4-224.webp",
    icon: "icon-arctic.png",
    bg: "#03111A",
    surface: "#071C27",
    border: "#0D2E40",
    primary: "#06B6D4",
    primaryDark: "#03111A",
    text: "#ECFEFF",
    muted: "#239EC4",
    accent: "#67E8F9",
  },
} as const;

export type ThemeName = keyof typeof THEMES;
export type ThemeTokens = (typeof THEMES)[ThemeName];
