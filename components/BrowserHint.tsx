"use client";

import { useEffect, useRef, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { browserHintDismissed, rememberBrowserHintDismissed } from "@/lib/webview";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { SITE_ORIGIN } from "@/lib/public-pages";
import { urlWithLangParam } from "@/lib/i18n/config";

/**
 * "Open this in your browser", shown only inside Instagram's and Facebook's
 * in-app browsers.
 *
 * Why it exists is in `lib/webview.ts`: a webview is a throwaway session that
 * Google will not sign anyone in from, and this app's paid traffic arrives in
 * one. This is the honest half of the answer — there is no reliable way to
 * push an iOS visitor out of Meta's webview from inside it, so the offer is
 * the webview's own "open in browser" menu, pointed at, and under it the link
 * itself, copied, with the address visible in case the clipboard is refused.
 *
 * The link is the whole current URL, query string and all. It used to be
 * trimmed to origin and path on the theory that a campaign tag is not
 * something to hand a visitor, and that theory cost every visitor who did
 * what the strip asked: they re-arrived in Safari with no `?lang=`, no
 * `utm_*`, and on `/auth` no `?mode=signup&redirect=/claim` — a login page in
 * the wrong language that no longer led to the pack they had just built, and
 * a funnel readout that counted the advert's best clicks as organic. The tags
 * are the site's own strings, not the visitor's data; somebody pasting a link
 * to themselves is the same advert click carrying on in a better browser.
 *
 * Deliberately not a modal. Nobody arrived here to be told about browsers;
 * they arrived to see the demo, and everything below this line still works
 * exactly as it did. It is one dismissible strip above the page.
 */
/**
 * The address the body names. Read off SITE_ORIGIN and handed to the sentence
 * as `{host}` rather than spelled into ten dictionaries: the app has one
 * address, and tests/site-origin.test.ts holds the tree to a single copy.
 */
const SITE_HOST = new URL(SITE_ORIGIN).host;

/**
 * What the strip prints, which is not what it copies.
 *
 * A paid click's address is 250-350 characters of `utm_*`, `fbclid` and
 * `lang`, and printing it raw put a wall of machine text on the screen
 * immediately above the signup panel — the visitor's eye landed on a hex
 * string where the reassurance should have been, on the one page bought
 * traffic sees. Origin and path is what a person reads a link for anyway:
 * this site, this page.
 *
 * The ellipsis is the honest part. Whatever comes back from the copy button
 * is longer than the line above it, and a link that silently differed from
 * the one on screen would be the same lie in the other direction — see the
 * note above for why the tags are worth carrying.
 */
function shownLink(url: string): string {
  try {
    const u = new URL(url);
    return u.search || u.hash ? `${u.origin}${u.pathname}…` : `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

export function BrowserHint() {
  const { t, locale } = useI18n();
  const inApp = useInAppBrowser();
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  const [href, setHref] = useState("");
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- both reads need a browser; neither exists on the server
    setDismissed(browserHintDismissed());
    // The address bar is hidden in a webview, so this is the only place the
    // visitor can see what they would be opening. Whole URL, not a tidied
    // one: the query string is what keeps the pasted page in their language,
    // in signup mode, and headed for /claim — see the note above.
    //
    // With `?lang=` written in rather than merely preserved. `growth.webview.how`
    // promises, in the reader's own language, that the copied link "keeps your
    // language and the page you're on", and the raw address only kept it on
    // /try, where the advert's own parameter was still sitting. This strip also
    // renders on /auth and /voice-tutor, which are one and two navigations
    // further in — nothing in the funnel re-appends the parameter — so the
    // Sinhala reader who did what the strip asked landed on an English login
    // page in a browser whose localStorage had never heard of them.
    setHref(urlWithLangParam(window.location.href, locale));
    // `locale` in the deps and not just on mount: the provider restores the
    // reader's language *after* the first render, so a link built once at mount
    // is a link that says `lang=en` to everyone.
  }, [locale]);

  if (!inApp || dismissed) return null;

  async function copyLink() {
    reportCopy(copyTimer, setCopied, (await copyText(href)) ? "ok" : "failed");
  }

  function dismiss() {
    setDismissed(true);
    rememberBrowserHintDismissed();
  }

  return (
    <div
      role="region"
      aria-label={t("growth.webview.heading")}
      className="mx-auto mb-4 max-w-3xl rounded-2xl px-4 py-3"
      style={{ background: S.surface, border: `1px solid ${S.border}` }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" style={{ color: S.text }}>
            {t("growth.webview.heading")}
          </p>
          <p className="mt-1 text-xs leading-snug" style={{ color: S.muted }}>
            {t("growth.webview.body", { host: SITE_HOST })}
          </p>
          {/* The easy route first — each of these webviews has a menu item
              that opens the page in the real browser — and the copy as the
              fallback for anyone who cannot find it. */}
          <p className="mt-2 text-xs leading-snug" style={{ color: S.muted }}>
            {t("growth.webview.how")}
          </p>
          {/* The fallback's fallback, and the reason the copy button is
              allowed to fail honestly: whatever the clipboard does, the page
              being offered is named on screen. Shortened for reading, whole
              in `title` for anything that can show it — `shownLink` above
              says why. */}
          <p className="mt-2 break-all text-xs" title={href} style={{ color: S.accent }}>
            {shownLink(href)}
          </p>
        </div>
        <button
          onClick={dismiss}
          aria-label={t("common.dismiss")}
          className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center"
          style={{ color: S.muted, border: `1px solid ${S.border}` }}
        >
          <Icon name="x" size={16} weight={2} />
        </button>
      </div>
      <button
        onClick={() => void copyLink()}
        className="btn-glow mt-3 w-full rounded-full px-5 py-2 text-xs font-semibold sm:w-auto"
        style={{ background: S.primary, color: S.primaryDark }}
      >
        {copied === "ok"
          ? t("pack.copied")
          : copied === "failed"
            ? t("pack.copyFailed")
            : t("growth.webview.copyLink")}
      </button>
    </div>
  );
}
