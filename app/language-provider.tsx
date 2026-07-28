"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { loadSupabase } from "@/lib/supabase-lazy";
import { readProfile, saveProfile } from "@/lib/profile";
import {
  DEFAULT_LOCALE,
  STORAGE_KEY,
  detectLocale,
  isLocale,
  loadDictionary,
  localeFromSearch,
  translate,
  type Locale,
} from "@/lib/i18n";

type I18nCtx = {
  locale: Locale;
  setLocale: (l: Locale) => void;
  /** Translate a dot-path key, e.g. t("landing.hero.subtitle") */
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

  // Restore locale on mount: localStorage first, else auto-detect from the
  // browser language. Then sync from the user's saved profile preference if
  // they're signed in.
  //
  // Non-English dictionaries are code-split, so each switch awaits its chunk
  // before flipping state. That way the UI transitions once, straight from the
  // English first paint to the target language — never through a half-English
  // intermediate render.
  useEffect(() => {
    let cancelled = false;
    let chosen: Locale = DEFAULT_LOCALE;
    // A link that names a language wins over both. The order here has to match
    // the pre-hydration script in lib/i18n/pre-hydration.ts exactly: where they
    // disagree, the page paints in one language and hydrates into another.
    const asked = typeof window !== "undefined" ? localeFromSearch(window.location.search) : null;
    if (asked) {
      chosen = asked;
      // So the choice survives the first click off the landing page.
      try {
        localStorage.setItem(STORAGE_KEY, asked);
      } catch {}
    } else {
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
    }

    (async () => {
      await loadDictionary(chosen);
      if (cancelled) return;
      applyLocale(chosen);
      setLocaleState(chosen);
      setReady(true);

      // Cross-device preference: profiles.language wins if it differs — but
      // not over a link that named a language. Someone who just followed
      // `?lang=si` watching the page flip back a second later would read as
      // the app ignoring them, and the picker is still there if they disagree.
      if (asked) return;
      try {
        // After the dictionary is applied, deliberately: this is a
        // cross-device refinement, and the page must not wait on an auth SDK
        // to render in the language localStorage already told us to use.
        const supabase = await loadSupabase();
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;
        const { row: profile } = await readProfile<{ language?: string }>(
          supabase, userData.user.id, "language");
        const remote = profile?.language;
        if (isLocale(remote) && remote !== chosen) {
          await loadDictionary(remote);
          if (cancelled) return;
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

    return () => {
      cancelled = true;
    };
  }, []);

  function applyLocale(l: Locale) {
    try {
      document.documentElement.setAttribute("lang", l);
      document.documentElement.setAttribute("data-lang", l);
    } catch {}
  }

  const setLocale = useCallback((l: Locale) => {
    // Persist the choice straight away — it must survive even if the user
    // navigates away before the dictionary chunk finishes downloading.
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {}

    (async () => {
      // Awaiting the chunk keeps the switch atomic: the whole page changes
      // language at once instead of tearing through a partially-English frame.
      await loadDictionary(l);
      setLocaleState(l);
      applyLocale(l);

      // Persist to the profile in the background (best-effort).
      //
      // saveProfile rather than a bare update: an UPDATE matching no rows is
      // not an error, so a user whose profile row didn't exist yet had their
      // language reset on every new device, with nothing reporting a failure.
      try {
        const supabase = await loadSupabase();
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;
        await saveProfile(supabase, userData.user.id, { language: l });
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
