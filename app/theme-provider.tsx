"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { THEMES, type ThemeName } from "@/lib/themes";

type ThemeCtx = {
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
};

const ThemeContext = createContext<ThemeCtx>({
  theme: "forest",
  setTheme: () => {},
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
    // `icon`, not `logo`. The logo is the 512x512 display mark — 79 KB for
    // forest, 126 KB for ocean — and this line was hanging it in the tab bar
    // to be painted at 16px. Every returning visitor with a saved theme (which
    // is every returning visitor, forest included) replaced the 9 KB favicon
    // the document had already loaded with a display asset ten times its size.
    // That is what `icon` is for; see lib/themes.
    //
    // Tagged with the theme, not the clock. Each theme already has its own
    // file, so the tag only has to change when the theme does — with a
    // timestamp every single page load issued a URL nothing had ever seen,
    // which meant a fresh download every time and, behind the service worker,
    // another cached copy of the same PNG.
    const icon = `/${THEMES[t].icon}?v=${t}`;
    const existing = document.getElementById("app-favicon") as HTMLLinkElement | null;
    if (existing) {
      existing.href = icon;
    } else {
      const link = document.createElement("link");
      link.id = "app-favicon";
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
 * colour. layout.tsx renders the tag and its pre-hydration script sets this
 * for a saved theme; this is the same job for a theme picked mid-session,
 * which otherwise kept whatever colour the page loaded with.
 */
function applyThemeColor(t: ThemeName) {
  try {
    const meta = document.getElementById("app-theme-color") as HTMLMetaElement | null;
    if (meta) meta.content = THEMES[t].bg;
  } catch {}
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>("forest");

  // Restore saved theme on mount (runs after the no-flash inline script in layout.tsx)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("stydra-theme") as ThemeName | null;
      if (saved && THEMES[saved]) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restores localStorage once on mount; the server has no theme to render
        setThemeState(saved);
        document.documentElement.setAttribute("data-theme", saved);
        applyFavicon(saved);
        applyThemeColor(saved);
      }
    } catch {
      // localStorage not available (incognito, etc.)
    }
  }, []);

  function setTheme(t: ThemeName) {
    setThemeState(t);
    document.documentElement.setAttribute("data-theme", t);
    applyFavicon(t);
    applyThemeColor(t);
    try {
      localStorage.setItem("stydra-theme", t);
    } catch {}
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
