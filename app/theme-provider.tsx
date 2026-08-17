"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { THEMES, type ThemeName } from "@/lib/themes";
import {
  DEFAULT_THEME,
  FAVICON_ID,
  THEME_ATTR,
  THEME_COLOR_ID,
  THEME_STORAGE_KEY,
  faviconHref,
  storedTheme,
} from "@/lib/theme-boot";

type ThemeCtx = {
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
  /**
   * Whether `theme` is the student's, or still the default nobody chose.
   *
   * The server cannot know which theme this is, so the first render is always
   * DEFAULT_THEME — and the HTML that render produces is what a phone looks at
   * for the whole of hydration, and all a crawler or a browser with JavaScript
   * off ever sees. The *page* is not guessing during that window: the script in
   * lib/theme-boot settled `data-theme` before the first paint. Only React is.
   * So anything drawn from `theme` that would name, mark or tick a theme has to
   * wait for this; anything that just needs the colour reads it from CSS.
   */
  ready: boolean;
};

const ThemeContext = createContext<ThemeCtx>({
  theme: DEFAULT_THEME,
  setTheme: () => {},
  ready: false,
});

/**
 * Swaps the favicon to the active theme's icon. Module scope, not a closure
 * inside ThemeProvider: it touches nothing from the component, and as a nested
 * function declaration it was being read by the mount effect above its own
 * declaration — legal by hoisting, but a temporal-dead-zone crash one reorder
 * away, and enough for React Compiler to flag the component.
 */
function applyFavicon(t: ThemeName) {
  try {
    // The URL comes from lib/theme-boot, which is also what the pre-hydration
    // script builds its href from. Two spellings of it meant the script and
    // this line could name the same file two ways — and the browser treats
    // that as two icons, fetched twice and cached twice.
    const icon = faviconHref(t);
    const existing = document.getElementById(FAVICON_ID) as HTMLLinkElement | null;
    // The link is created by that script, so it is normally already here.
    // Rebuilt rather than assumed for the client whose script never ran.
    if (existing) {
      existing.href = icon;
    } else {
      const link = document.createElement("link");
      link.id = FAVICON_ID;
      link.rel = "icon";
      link.type = "image/png";
      link.href = icon;
      document.head.appendChild(link);
    }
  } catch {}
}

/**
 * Repaints the browser chrome — the Android Chrome address bar, an installed
 * PWA's status bar, desktop Safari's window tint — with the theme's page
 * colour. The pre-hydration script creates the tag and sets it for the saved
 * theme; this is the same job for a theme picked mid-session, which otherwise
 * kept whatever colour the page loaded with.
 */
function applyThemeColor(t: ThemeName) {
  try {
    const meta = document.getElementById(THEME_COLOR_ID) as HTMLMetaElement | null;
    if (meta) meta.content = THEMES[t].bg;
  } catch {}
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(DEFAULT_THEME);
  const [ready, setReady] = useState(false);

  // Restore saved theme on mount, after the pre-hydration script in
  // lib/theme-boot has already put it on the document. This is what gets the
  // value into React, so the picker opens on the theme the page is wearing.
  useEffect(() => {
    try {
      // `storedTheme`, not `THEMES[saved]`. The script matches the whole name
      // against the list of names and this has to reach the same answer, or
      // the same key read a moment apart names two different themes — and
      // `THEMES["constructor"]` is truthy, so the lookup answered for four
      // strings that name no theme and put one of them on <html> as one.
      const saved = storedTheme(localStorage.getItem(THEME_STORAGE_KEY));
      if (saved) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restores localStorage once on mount; the server has no theme to render
        setThemeState(saved);
        document.documentElement.setAttribute(THEME_ATTR, saved);
        applyFavicon(saved);
        applyThemeColor(saved);
      }
    } catch {
      // localStorage not available (incognito, etc.)
    }
    // Outside the try, and outside the `if`: `ready` does not mean "a theme
    // was found", it means React has now read the same thing the head script
    // read. Nothing saved and a blocked read are both answers — the script
    // fell back to DEFAULT_THEME for exactly those two reasons — so by here
    // `theme` is the theme the page is wearing either way, and a control that
    // was holding its tongue can speak.
    setReady(true);
  }, []);

  function setTheme(t: ThemeName) {
    setThemeState(t);
    document.documentElement.setAttribute(THEME_ATTR, t);
    applyFavicon(t);
    applyThemeColor(t);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, t);
    } catch {}
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme, ready }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
