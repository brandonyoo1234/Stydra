"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { useI18n } from "@/app/language-provider";
import { useInAppBrowser } from "@/lib/use-in-app-browser";

/**
 * A link that leaves this tab, and says so.
 *
 * Every billing link in the app is `target="_blank"` — the customer portal and
 * the Lemon Squeezy checkout both open beside the app rather than over it, so a
 * student who abandons a purchase still has the page they were on. That is a
 * deliberate choice and it is not visible in a single one of those controls.
 * "Manage billing", "Switch to Max", "Upgrade to Pro": each of those labels is
 * the whole of what the control claims, and none of them claims a new tab.
 *
 * A control is a claim, and the claim was short. Somebody on VoiceOver or
 * TalkBack presses "Manage billing", hears nothing change, and is now reading a
 * page that is not the one they were on — with no back button, because a new
 * tab has no history to go back through. Somebody with thirty tabs open loses
 * the one they were working in. Somebody who simply expected the page to
 * navigate goes looking for what they pressed and finds it unchanged.
 *
 * So the disclosure is part of the control rather than something each screen
 * remembers: the sentence lives inside the anchor, after the label, where an
 * assistive technology reads it as part of the accessible name and a sighted
 * reader never sees it. `sr-only` and not `hidden` — `display: none` is not
 * announced either, which would make this a comment rather than a disclosure.
 *
 * `rel="noopener noreferrer"` rides along for the same reason. It was written
 * out by hand at all eight call sites, and a ninth site written without it
 * hands the opened page a live `window.opener` back into the app.
 *
 * tests/new-tab-disclosure.test.ts holds the rule: this is the only JSX the app
 * is built from that is allowed to carry `target="_blank"` at all.
 *
 * Except inside Meta's in-app browser, where it opens nothing worth having.
 * components/CheckoutLink states the failure in full and drops the attribute
 * for exactly this reason: depending on the app and the version, `_blank`
 * there opens a second webview with no address bar and no way back, or is
 * ignored, or hands the visitor to the system browser where there is no
 * session. Every one of those is worse for a billing link than for a checkout
 * link, because the billing link is the cancel route: `landing.pricing.riskBody`
 * promises "Cancel any time from your account" on /upgrade, and the control
 * that has to keep that promise is a NewTabLink to the Lemon Squeezy portal
 * (app/settings and app/signed-in-home). A subscriber who presses it in the
 * browser the adverts deliver and lands nowhere is a chargeback, and the
 * sentence on the money screen was not true for them.
 *
 * So the same-tab branch is here rather than at each call site, and the
 * disclosure goes with the tab that no longer opens — the control now does
 * what its label says, which is the whole of what the disclosure existed to
 * repair.
 */
export function NewTabLink({
  href,
  onClick,
  className,
  style,
  children,
}: {
  href: string;
  /**
   * Fired on the press, before the browser opens the tab.
   *
   * Only for work that has to happen at the moment of the click and cannot be
   * done from the page being opened — components/CheckoutLink.tsx records the
   * checkout here, because the tab that opens is Lemon Squeezy's and nothing
   * of ours runs in it. It must not do anything a slow or failed call could
   * delay: the navigation is the browser's and it does not wait.
   *
   * It is handed the event, because the one thing it may do about the
   * navigation is refuse it: CheckoutLink stops a press on a link that was
   * drawn before the account paid.
   */
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const inApp = useInAppBrowser();

  if (inApp) {
    return (
      <a href={href} onClick={onClick} className={className} style={style}>
        {children}
      </a>
    );
  }

  return (
    <a href={href} onClick={onClick} target="_blank" rel="noopener noreferrer" className={className} style={style}>
      {children}
      {/* Leading space: an accessible name is the text nodes run together, and
          without it the label and the disclosure arrive as one word. */}
      <span className="sr-only"> {t("common.opensNewTab")}</span>
    </a>
  );
}
