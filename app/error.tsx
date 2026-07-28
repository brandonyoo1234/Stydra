"use client";

/**
 * Route-level error boundary. Wraps every page under the root layout, so any
 * uncaught render error shows this instead of Next's bare "Application error"
 * screen — which, in production, is an unstyled white page with no way out.
 *
 * Deliberately does NOT use `useI18n()`. This component has to render when the
 * tree below the layout is broken, and reaching into React context for copy is
 * exactly the kind of dependency that turns a recoverable error into a blank
 * page. It resolves the locale straight from localStorage and calls
 * `translate()` directly instead.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  DEFAULT_LOCALE,
  STORAGE_KEY,
  isLocale,
  loadDictionary,
  translate,
  type Locale,
} from "@/lib/i18n";

export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  // Start at the default locale so server and first client paint agree, then
  // upgrade once mounted. Avoids a hydration mismatch on a page whose whole job
  // is to not explode.
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    let cancelled = false;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      // localStorage blocked (incognito) — English is a fine fallback here.
    }
    if (!isLocale(saved)) return;
    // Non-English dictionaries are code-split, so the chunk has to land before
    // translate() can return anything but English. If the fetch fails we simply
    // stay on English rather than leaving the error page half-rendered — and
    // the catch is load-bearing, not tidiness: a chunk that won't load is one
    // of the reasons this boundary is on screen in the first place, and without
    // it that becomes an unhandled rejection thrown from the error page.
    loadDictionary(saved)
      .then(() => {
        if (!cancelled) setLocale(saved as Locale);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Vercel captures console output, so the digest is recoverable in logs.
    console.error("[stydra] route error", { digest: error.digest, message: error.message });
  }, [error]);

  const t = (key: string) => translate(locale, key);

  return (
    <main
      id="main"
      tabIndex={-1}
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: "var(--bg)", color: "var(--text)" }}
    >
      <div
        className="h-14 w-14 rounded-2xl flex items-center justify-center mb-6 text-2xl"
        style={{
          background: "color-mix(in srgb, var(--primary) 10%, transparent)",
          border: "1px solid var(--border)",
        }}
        aria-hidden
      >
        ⚠️
      </div>

      <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: "var(--text)" }}>
        {t("errors.title")}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
        {t("errors.body")}
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={() => unstable_retry()}
          className="btn-glow rounded-full px-6 py-3 text-sm"
          style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
        >
          {t("errors.retry")}
        </button>
        <Link
          href="/dashboard"
          className="btn-ghost rounded-full px-6 py-3 text-sm font-medium"
          style={{ border: "1px solid var(--border)", color: "var(--accent)" }}
        >
          {t("errors.myPacks")}
        </Link>
      </div>

      {/* The digest is the only handle support has to find this in the logs —
          which means the student has to be able to read it off the screen and
          type it into the feedback form. At 11px it is the smallest text in the
          app, and it carried `opacity: 0.7` on top of `--muted`, putting it at
          3.3:1 where 11px needs 4.5:1. */}
      {error.digest && (
        <p className="mt-8 text-[11px] font-mono" style={{ color: "var(--muted)" }}>
          {t("errors.reference")}: {error.digest}
        </p>
      )}
    </main>
  );
}
