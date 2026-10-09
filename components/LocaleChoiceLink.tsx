"use client";

import Link from "next/link";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { useI18n } from "@/app/language-provider";
import { LANG_PARAM, type Locale } from "@/lib/i18n/config";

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
 * So for that reader, and only for them, the link says its language the way
 * every button on a translated landing does, `/?lang=en`, and a press loads
 * that address as a document. The script in the head reads the parameter
 * before anything is drawn, so `/` arrives in English and stays there: stored
 * for the next page and the next visit. A press with a modifier key is left
 * to the browser, which opens the same address in a new tab.
 *
 * **A document, not a client-side navigation.** next/link would swap the page
 * under a provider that is still Korean, and the provider turns to the
 * address's language only after that page has been drawn. Measured on a build
 * with the plain link, 390 px: `/` painted once with its Korean h1 and then
 * became English, a layout shift of 0.07 from /ko and 0.19 from /si, which
 * some runs counted (0.48 by the end of the walk) and some excused as recent
 * input. One document for the one press that changes the language of every
 * word on the next page costs less than that, and it also answers a reader
 * who had picked a language in the selector, whom no link can move.
 *
 * **Not `setLocale`.** The first version of this handed the press to the
 * language selector's own door, and that door marks the reader as having
 * picked, for the life of the document, after which every `?lang=` link is
 * ignored. The row's other nine are plain links and cannot take a pick back.
 * So: /ko, "English", then "한국어" to go back, then any button on /ko (they
 * are all `?lang=ko`), and /try and /auth came up in English with `?lang=ko`
 * in the address, and a signup there was filed as an English account, the
 * column the reminder mails are written from. A row of links has to be a row
 * of links: the newest one followed wins, in either direction.
 *
 * The served `href` is still the bare path. Nobody's language is known on
 * the server or on the hydrating render (`wanted` is null and `locale` is the
 * English placeholder until the provider's effect has run), so the markup a
 * crawler is sent is the anchor it read before, and the parameter appears
 * only in a browser whose reader asked for another language. `/?lang=en`
 * carries the root's own canonical.
 *
 * Nothing is added for a reader whose language is already the link's: the
 * bare path, no handler, the client-side navigation it always was.
 * `wanted` is read before `locale`: when a language's words failed to arrive
 * the page is in English while the reader's stored language is still the
 * other one, and `/` would try that one again on the next load.
 *
 * A client component for this one entry only. The rest of the row has no
 * hook and renders on either side, as LocaleLinks says.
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
  /** The language this link leads to, which `href` alone does not say. */
  locale: Locale;
  href: string;
  hrefLang: string;
  lang: string;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  const { locale: shown, wanted } = useI18n();
  const elsewhere = (wanted ?? shown) !== locale;
  const named = `${href}?${LANG_PARAM}=${locale}`;
  const load = (e: MouseEvent<HTMLAnchorElement>) => {
    // The browser's own presses stay the browser's: a new tab, a download.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    window.location.assign(named);
  };
  return (
    <Link
      href={elsewhere ? named : href}
      hrefLang={hrefLang}
      lang={lang}
      prefetch={false}
      style={style}
      className={className}
      onClick={elsewhere ? load : undefined}
    >
      {children}
    </Link>
  );
}
