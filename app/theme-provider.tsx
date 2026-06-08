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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>("forest");

  // Restore saved theme on mount (runs after the no-flash inline script in layout.tsx)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("stydra-theme") as ThemeName | null;
      if (saved && THEMES[saved]) {
        setThemeState(saved);
        document.documentElement.setAttribute("data-theme", saved);
        applyFavicon(saved);
      }
    } catch {
      // localStorage not available (incognito, etc.)
    }
  }, []);

  function applyFavicon(t: ThemeName) {
    try {
      const logo = `/${THEMES[t].logo}?v=${Date.now()}`;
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
    } catch (_) {}
  }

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
