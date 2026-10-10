"use client";

/**
 * The offline page's two lines, in the reader's language when it is there.
 *
 * app/offline/page.tsx is the one cached page the service worker shows for a
 * navigation the network refused. Its words are English in the HTML, because
 * that HTML has to read as a page with no script at all. But it is drawn
 * inside the root layout, whose language provider is running: a Korean reader
 * saw a Korean tab bar around an English page, with the Korean dictionary
 * already in the worker's cache — the provider had just read it from there.
 *
 * So these two components take the server's English as `children` and hand
 * back the reader's words instead once the provider says they are in memory.
 * `locale` is that claim: it leaves English only after a dictionary has
 * arrived (see `adoptLocale` in app/language-provider.tsx), and it is English
 * on the server and on the first client render, so hydration sees the markup
 * the server sent. Until then, and for good when the dictionary is not cached,
 * the English stays — never a key, never an empty line.
 *
 * No new words: `errors.offline` and `common.retry` are in all ten
 * dictionaries. The translated line stands in for the heading and the
 * paragraph both, since there is one sentence and two English ones would be
 * left beside it otherwise.
 */
import type { ReactNode } from "react";

import { useI18n } from "@/app/language-provider";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** The reader's words for `key`, or null while English is what the page has. */
function useReaderWords(pick: (t: (key: string) => string) => string, key: string): string | null {
  const { locale, ready, t } = useI18n();
  if (!ready || locale === DEFAULT_LOCALE) return null;
  const words = pick(t);
  return words && words !== key ? words : null;
}

/** Wraps the server's `<h1>` and `<p>`; one translated heading in their place. */
export function OfflineCopy({ children }: { children: ReactNode }) {
  const line = useReaderWords((t) => t("errors.offline"), "errors.offline");
  if (line === null) return children;
  return (
    <h1
      className="font-display text-xl sm:text-2xl font-bold leading-snug max-w-[var(--measure)]"
      style={{ color: "var(--text)" }}
    >
      {line}
    </h1>
  );
}

/** Wraps the words inside the retry link; the link itself stays the server's. */
export function OfflineRetryLabel({ children }: { children: ReactNode }) {
  const label = useReaderWords((t) => t("common.retry"), "common.retry");
  return label ?? children;
}
