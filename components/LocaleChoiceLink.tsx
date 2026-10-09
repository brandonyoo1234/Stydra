"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/app/language-provider";
import type { Locale } from "@/lib/i18n/config";

/**
 * A language link whose URL cannot say the language it leads to.
 *
 * Nine of the ten links in the language row carry their answer in the path:
 * `/ko` is Korean for whoever opens it. English's landing is `/`, and `/` is
 * drawn in the reader's language, the stored one or else the browser's. So a
 * reader on /ko whose phone is set to Korean, or who had pressed one of that
 * page's own `?lang=ko` buttons, pressed "English" and got `/` in Korean: the
 * one link in the row that did nothing. Measured on a build of main, browser
 * set to ko-KR, nothing stored: /ko, "English", and the h1 on `/` was still
 * "다시 읽지 마세요. 이제 기억하세요.", as were /try and /auth after it.
 *
 * The press is the reader choosing, so it is handed to the same `setLocale`
 * the language selector calls: stored, shown, and from then on ahead of any
 * link and of the account's saved language. The `href` stays the bare path
 * (`/?lang=en` would be a second URL for the root in served HTML), so a
 * crawler reads exactly the anchor it read before.
 *
 * `onClick` and not `onNavigate`: a press with a modifier key opens `/` in a
 * new tab, which reads the same storage, and `onNavigate` does not run for it
 * (node_modules/next/dist/docs, components/link.md). next/link calls
 * `onClick` before it starts the navigation.
 *
 * Nothing is done for a reader whose language is already the link's. That
 * visit used to store nothing and fetch nothing beyond the page, and
 * `setLocale` would load the account client to save the pick. `wanted` is
 * read before `locale`: when a language's words failed to arrive the page is
 * in English while the reader's stored language is still the other one, and
 * that reader pressing "English" is choosing too.
 *
 * A client component for this one entry only. The rest of the row has no
 * handler and renders on either side, as LocaleLinks says.
 */
export function LocaleChoiceLink({
  locale,
  href,
  hrefLang,
  lang,
  style,
  className,
  children,
}: {
  /** The language a press chooses. */
  locale: Locale;
  href: string;
  hrefLang: string;
  lang: string;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  const { locale: shown, wanted, setLocale } = useI18n();
  return (
    <Link
      href={href}
      hrefLang={hrefLang}
      lang={lang}
      prefetch={false}
      style={style}
      className={className}
      onClick={() => {
        if ((wanted ?? shown) !== locale) setLocale(locale);
      }}
    >
      {children}
    </Link>
  );
}
