/**
 * Master theme definitions. Each key maps to a data-theme attribute value.
 *
 * `logo` is the display mark (512x512, used through next/image and as the
 * splash background). `icon` is the favicon and nothing else — a separate,
 * much smaller file because the browser fetches it on every page load and
 * paints it at 16-32px.
 */
export const THEMES = {
  forest: {
    name: "Forest",
    emoji: "🌿",
    logo: "logo.png",
    icon: "icon-forest.png",
    bg: "#0A1510",
    surface: "#111D16",
    border: "#1E3028",
    primary: "#10B981",
    primaryDark: "#0A1510",
    text: "#F0FDF4",
    muted: "#4B7A5E",
    accent: "#86EFAC",
  },
  ocean: {
    name: "Ocean",
    emoji: "🌊",
    logo: "logo1.png",
    icon: "icon-ocean.png",
    bg: "#08111F",
    surface: "#0D1A2E",
    border: "#162A48",
    primary: "#3B82F6",
    primaryDark: "#08111F",
    text: "#EFF6FF",
    muted: "#2E5A8B",
    accent: "#93C5FD",
  },
  dusk: {
    name: "Dusk",
    emoji: "🌆",
    logo: "logo2.png",
    icon: "icon-dusk.png",
    bg: "#0C0917",
    surface: "#13102A",
    border: "#231A42",
    primary: "#8B5CF6",
    primaryDark: "#0C0917",
    text: "#F5F3FF",
    muted: "#5B4A8A",
    accent: "#C4B5FD",
  },
  ember: {
    name: "Ember",
    emoji: "🔥",
    logo: "logo3.png",
    icon: "icon-ember.png",
    bg: "#130900",
    surface: "#1E1005",
    border: "#35190A",
    primary: "#F97316",
    primaryDark: "#130900",
    text: "#FFF7ED",
    muted: "#7A4520",
    accent: "#FDBA74",
  },
  arctic: {
    name: "Arctic",
    emoji: "🧊",
    logo: "logo4.png",
    icon: "icon-arctic.png",
    bg: "#03111A",
    surface: "#071C27",
    border: "#0D2E40",
    primary: "#06B6D4",
    primaryDark: "#03111A",
    text: "#ECFEFF",
    muted: "#155E75",
    accent: "#67E8F9",
  },
} as const;

export type ThemeName = keyof typeof THEMES;
export type ThemeTokens = (typeof THEMES)[ThemeName];
