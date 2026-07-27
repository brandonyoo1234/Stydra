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
 * Swaps the favicon to the active theme's logo. Module scope, not a closure
 * inside ThemeProvider: it touches nothing from the component, and as a nested
 * function declaration it was being read by the mount effect above its own
 * declaration — legal by hoisting, but a temporal-dead-zone crash one reorder
 * away, and enough for React Compiler to flag the component.
 */
function applyFavicon(t: ThemeName) {
  try {
    // Tagged with the theme, not the clock. Each theme already has its own
    // file, so the tag only has to change when the theme does — with a
    // timestamp every single page load issued a URL nothing had ever seen,
    // which meant a fresh download every time and, behind the service worker,
    // another cached copy of the same PNG.
    const logo = `/${THEMES[t].logo}?v=${t}`;
    const existing = document.getElementById("app-favicon") as HTMLLinkElement | null;
    if (existing) {
      existing.href = logo;
    } else {
      const link = document.createElement("link");
      link.id = "app-favicon";
      link.rel = "icon";
      link.type = "image/png";
      link.href = logo;
      document.head.appendChild(link);
    }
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
      }
    } catch {
      // localStorage not available (incognito, etc.)
    }
  }, []);

  function setTheme(t: ThemeName) {
    setThemeState(t);
    document.documentElement.setAttribute("data-theme", t);
    applyFavicon(t);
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
