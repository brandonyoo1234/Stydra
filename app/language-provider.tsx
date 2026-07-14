"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_LOCALE,
  STORAGE_KEY,
  detectLocale,
  isLocale,
  translate,
  type Locale,
} from "@/lib/i18n";

type I18nCtx = {
  locale: Locale;
  setLocale: (l: Locale) => void;
  /** Translate a dot-path key, e.g. t("landing.hero.title") */
  t: (key: string, vars?: Record<string, string | number>) => string;
  ready: boolean;
};

const LanguageContext = createContext<I18nCtx>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key) => key,
  ready: false,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [ready, setReady] = useState(false);

  // Restore locale on mount: localStorage first (instant, no flash),
  // else auto-detect from the browser language. Then sync from the
  // user's saved profile preference if they're signed in.
  useEffect(() => {
    let chosen: Locale = DEFAULT_LOCALE;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (isLocale(saved)) {
        chosen = saved;
      } else if (typeof navigator !== "undefined") {
        chosen = detectLocale(navigator.language);
      }
    } catch {
      // localStorage blocked (incognito) — fall back to detection
      if (typeof navigator !== "undefined") chosen = detectLocale(navigator.language);
    }
    applyLocale(chosen);
    setLocaleState(chosen);
    setReady(true);

    // Cross-device preference: profiles.language wins if it differs.
    (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;
        const { data: profile } = await supabase
          .from("profiles")
          .select("language")
          .eq("user_id", userData.user.id)
          .single();
        const remote = profile?.language;
        if (isLocale(remote) && remote !== chosen) {
          applyLocale(remote);
          setLocaleState(remote);
          try {
            localStorage.setItem(STORAGE_KEY, remote);
          } catch {}
        }
      } catch {
        // not signed in / column missing — local preference stands
      }
    })();
  }, []);

  function applyLocale(l: Locale) {
    try {
      document.documentElement.setAttribute("lang", l);
      document.documentElement.setAttribute("data-lang", l);
    } catch {}
  }

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    applyLocale(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {}
    // Persist to the profile in the background (best-effort).
    (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;
        await supabase.from("profiles").update({ language: l }).eq("user_id", userData.user.id);
      } catch {}
    })();
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  return (
    <LanguageContext.Provider value={{ locale, setLocale, t, ready }}>
      {children}
    </LanguageContext.Provider>
  );
}

export const useI18n = () => useContext(LanguageContext);
