"use client";

import { useEffect, useRef, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import {
  browserHintDismissed,
  browserHintReturnDismissed,
  rememberBrowserHintDismissed,
  rememberBrowserHintReturnDismissed,
} from "@/lib/webview";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { SITE_ORIGIN } from "@/lib/public-pages";
import { urlWithLangParam } from "@/lib/i18n/config";
import { copyLinkFor } from "@/lib/return-link";
import { ESCAPE_RESERVE_ATTR, ESCAPE_RESERVE_CSS, HINT_PREPAINT_ATTR, HINT_PREPAINT_CSS } from "@/lib/webview-prepaint";
import { fpLabel, fpText } from "@/lib/i18n/first-paint";
import { loadAuthHeaders } from "@/lib/supabase-lazy";
import { fetchWithDeadline } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { checkedHandoffUrl, escapeKind, escapeUrl, leaveFor, type EscapeKind } from "@/lib/handoff";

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

/**
 * Which of the three jobs this strip is doing on the page that drew it.
 *
 * `full` is the original and still the default: the four-line panel above a
 * demo, explaining the webview before anybody has spent anything on it.
 *
 * `line` is the same warning with the explanation taken out, for a page where
 * the strip is not the point. /auth led with the full panel, so an advert's
 * visitor — 77% of them arriving from Instagram — opened the signup form and
 * read a paragraph about browsers before reading the heading. The fix is not
 * to hide it: it is to let them sign up first and say it underneath, in one
 * sentence, where it is advice rather than an obstacle.
 *
 * `return` is the other half of the same problem and the one that costs the
 * most. A student who signed up inside the webview has an account whose
 * session lives in Instagram's cookie jar; the install prompt is suppressed
 * there (lib/install-boot.ts), so there is no icon either, and coming back
 * tomorrow in Safari means remembering a password they typed inside Instagram.
 * Nothing signed-in ever told them. So the home screen says it once, in the
 * language of getting back in rather than of staying signed in.
 */
export type BrowserHintVariant = "full" | "line" | "return";

export function BrowserHint({
  variant = "full",
  embedded = false,
  compact = false,
  required = false,
  prepaint = false,
  next,
  reviewDay,
}: {
  variant?: BrowserHintVariant;
  /**
   * Drawn as one section of a box somebody else already drew, rather than as
   * a panel of its own. The end-of-session block (components/SessionNextSteps)
   * is the case: it is a bordered box, and the strip dropped into it as-is
   * would be a second bordered box inside the first with a page's worth of
   * margin under it — the one thing globals.css says a panel never is. The
   * words are the same either way; only the frame changes.
   */
  embedded?: boolean;
  /**
   * The `return` strip cut to one sentence, the copy button and the ×, for an
   * account with nothing built yet. The signed-in home draws it under the
   * hero there (lib/return-hint-slot.ts), and whole it was still a panel:
   * heading, two paragraphs, the address and a full-width button, 331px from
   * y511 of an 844px Instagram view — about 39% of a new account's first
   * screen, beside the one thing that screen is for. That student has no packs
   * to come back to yet, so the reasons can wait for the day they do; what
   * stays is the way back itself, in 117px from the same y511 — 14%. The
   * heading is still the region's name, the dismissal is still the return
   * strip's own, and a copy that fails still puts the address on screen. Only
   * the `return` strip has a compact form; with any other variant this is
   * ignored.
   */
  compact?: boolean;
  /**
   * The `return` strip where it is the page's answer rather than a reminder,
   * which today is Live Notes. Inside an app's browser that page cannot
   * record — no recogniser on Android, no microphone on an iPhone — and it
   * says so in a red box that names another browser; this strip's press is
   * the only way there. But the strip's dismissal is one flag for every
   * screen (lib/webview.ts), so a student who closed it once on the home
   * page, where it is a suggestion, arrived here to the red box and nothing
   * to press. So here a dismissal made elsewhere does not count, and there
   * is no × to make one with: closing the answer would leave the question,
   * and would take the home page's strip away with it. The page still decides
   * when to draw it — /notes only does under the reason the recorder cannot
   * work. Only the `return` strip can be required; with any other variant
   * this is ignored.
   */
  required?: boolean;
  /**
   * Put the strip in the HTML, hidden, for a stylesheet to show before React
   * can decide — lib/webview-prepaint.ts has why and when. The server render
   * and the hydration pass draw it, marked; once the effect below has run the
   * guard decides as it always did, and a strip it keeps is the same element
   * with the mark taken off. For a page that sets the attributes that
   * stylesheet reads, which today is /auth.
   */
  prepaint?: boolean;
  /**
   * Where the real browser lands after the `return` strip's "Open in
   * Safari/Chrome". Omitted, it is the page this strip is on. The end of a
   * session passes its pack without `?study=1`: the student just finished a
   * session, and landing in another would start it again.
   */
  next?: string;
  /**
   * The next review day, so the page the real browser lands on can offer it
   * to the calendar — which is not drawn in here, where Google signs nobody in.
   */
  reviewDay?: string | null;
} = {}) {
  const { t, locale } = useI18n();
  const inApp = useInAppBrowser();
  const [closed, setDismissed] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  const [href, setHref] = useState("");
  // False until the effect below has run: the server render and the hydration
  // pass, which is the only time a prepainted strip draws before the guard.
  const [settled, setSettled] = useState(false);
  const copyTimer = useRef<number | null>(null);
  // The handoff: which way out this phone has (null for anything that isn't a
  // phone, where the strip is only the copy it always was), and how the press
  // went.
  const [kind, setKind] = useState<EscapeKind | null>(null);
  const [handoff, setHandoff] = useState<"idle" | "busy" | "stuck">("idle");
  const cancelLeave = useRef<(() => void) | null>(null);
  const leaveSignal = useLeaveSignal();

  // The signed-in strip keeps its own dismissal — `lib/webview.ts` says why.
  const ownDismissal = variant === "return";
  // A required strip is not closed by a × pressed on another screen, and has
  // none of its own. The flag is still read below, and still ignored here.
  const pinned = required && ownDismissal;
  const dismissed = closed && !pinned;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- both reads need a browser; neither exists on the server
    setDismissed(ownDismissal ? browserHintReturnDismissed() : browserHintDismissed());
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
    //
    // The signed-in strip copies the way back *in* instead: the sign-in page,
    // returning here. Its own address, pasted into a browser with no session,
    // told the pack's owner it was somebody else's — lib/return-link.ts.
    setHref(copyLinkFor(window.location.href, locale, ownDismissal));
    setKind(escapeKind(navigator.userAgent));
    // In the same batch as `useInAppBrowser`'s answer, so a prepainted strip
    // goes straight from the HTML's copy to the guard's verdict, with no
    // render between where it is neither.
    setSettled(true);
    // `locale` in the deps and not just on mount: the provider restores the
    // reader's language *after* the first render, so a link built once at mount
    // is a link that says `lang=en` to everyone.
  }, [locale, ownDismissal]);

  // A strip that goes away mid-press stops waiting to say it didn't work.
  useEffect(() => () => cancelLeave.current?.(), []);

  // The HTML's copy, while nothing on the client has run: hidden unless the
  // page's stylesheet shows it (see `prepaint`), and otherwise the strip below.
  const early = prepaint && !settled;
  if (!early) {
    if (!inApp || dismissed) return null;
  }

  // One sentence and one button when the strip is not what the page is for;
  // the whole panel otherwise. The heading is still the region's accessible
  // name in every variant — a landmark with no name is worse than a quiet one.
  //
  // The variant is read into booleans first and the keys chosen from those,
  // rather than comparing `variant` inside the `t()` argument: tests/i18n-vars
  // reads the key straight out of the source, and a `"return"` sitting in the
  // same parentheses reads to it as a third sentence being printed.
  const detailed = variant !== "line";
  const returning = variant === "return";
  const brief = returning && compact;
  const heading = t(returning ? "growth.webview.returnHeading" : "growth.webview.heading");
  // Its own call, not a fourth arm of the one below: the short sentence has no
  // `{host}` in it, and tests/i18n-vars holds every key a call can name to
  // the values that call sends.
  const body = brief
    ? t("growth.webview.returnShort")
    : t(returning ? "growth.webview.returnBody"
      : detailed ? "growth.webview.body"
      : "growth.webview.short", { host: SITE_HOST });
  // The prerendered line under /auth's form, marked for the first-paint
  // script (lib/i18n/first-paint.ts): it is the largest text on that screen,
  // and it was English for every reader until hydration. Only while `early`,
  // which is only the HTML.
  const fp = early && variant === "line";
  const copyLabel = copied === "ok"
    ? t("pack.copied")
    : copied === "failed"
      ? t("pack.copyFailed")
      : t("growth.webview.copyLink");

  async function copyLink() {
    reportCopy(copyTimer, setCopied, (await copyText(href)) ? "ok" : "failed");
  }

  // The one press out of the app's browser, on every strip, on a phone. The
  // signed-in strip's carries the account across (`handOff`, lib/handoff.ts
  // has the whole of it); a signed-out strip's has no account to carry, so it
  // is the copied address itself, handed to the phone's browser (`openOutside`).
  // That strip used to offer only the copy and "use the ⋯ menu", on /try and
  // under /auth's form, where a webview's visitor signs up less often than
  // one in a real browser and has no Google button. Everything that can go
  // wrong — no session in this webview, a refusal, a rate limit, an answer
  // that isn't our own link, an app that swallows the address — ends on the
  // same sentence beside the copy button, which is the route that always
  // works. What the copy copies is the tokenless address: a sign-in link
  // never goes to the clipboard.
  const handsOff = kind !== null;
  const android = kind === "android";
  const pressLabel = handoff === "busy"
    ? t("growth.handoff.opening")
    : t(android ? "growth.handoff.openChrome" : "growth.handoff.openSafari");

  async function handOff() {
    if (!kind || handoff === "busy") return;
    cancelLeave.current?.();
    setHandoff("busy");
    try {
      const auth = await loadAuthHeaders();
      if (!auth.Authorization) {
        setHandoff("stuck");
        return;
      }
      const res = await fetchWithDeadline("/api/handoff", {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          next: next ?? `${window.location.pathname}${window.location.search}`,
          day: reviewDay ?? null,
        }),
        signal: leaveSignal(),
      });
      const answer: unknown = res.ok ? await res.json().catch(() => null) : null;
      const link = checkedHandoffUrl((answer as { url?: unknown } | null)?.url, window.location.origin);
      if (!link) {
        setHandoff("stuck");
        return;
      }
      setHandoff("idle");
      cancelLeave.current = leaveFor(
        escapeUrl(kind, urlWithLangParam(link, locale), navigator.userAgent),
        () => setHandoff("stuck"),
      );
    } catch {
      setHandoff("stuck");
    }
  }

  // The signed-out press. No token, so no request and no session read: the
  // address is `href`, the one Copy link copies — this page with `?lang=` and
  // its query kept, so /auth?mode=signup opens as the signup form, in the
  // reader's language, still headed where `redirect` said. Synchronous, so
  // there is no 'busy' to show; an app that swallows it ends on the copy's
  // sentence, as the signed-in press does.
  function openOutside() {
    if (!kind || !href) return;
    cancelLeave.current?.();
    setHandoff("idle");
    cancelLeave.current = leaveFor(escapeUrl(kind, href, navigator.userAgent), () => setHandoff("stuck"));
  }

  const press = returning ? () => void handOff() : openOutside;

  function dismiss() {
    setDismissed(true);
    if (ownDismissal) rememberBrowserHintReturnDismissed();
    else rememberBrowserHintDismissed();
  }

  return (
    <div
      role="region"
      aria-label={heading}
      // Margin follows the placement, which follows the variant: the panel
      // sits above what the page is for, the line sits below it. Embedded, it
      // takes the host box's rhythm instead — the same top margin as the rows
      // around it and a hairline over it, which is how `.rows` separates like
      // things without boxing them.
      className={embedded ? "mt-3 pt-3" : `panel mx-auto ${detailed ? "mb-4" : "mt-8"} max-w-3xl px-4 py-3`}
      style={embedded ? { borderTop: `1px solid ${S.border}` } : undefined}
      {...(early ? { [HINT_PREPAINT_ATTR]: "" } : {})}
      {...(fp ? fpLabel("growth.webview.heading") : {})}
    >
      {/* Inside the strip, so the rule that hides it can't be missing
          wherever it is drawn, and leaves with the mark. */}
      {early && <style dangerouslySetInnerHTML={{ __html: HINT_PREPAINT_CSS }} />}
      {brief ? (
        <>
          {/* The sentence, the way back, and the way out of it — no heading
              on screen, no paragraph about the menu, no address until the
              clipboard refuses. The button sits under the sentence rather
              than beside it: at 320 wide the sentence has 194px with only the
              × beside it, and the 81px button there as well would leave it
              about 100 — two words a line. */}
          {/* The × draws 32px and answers 54 × 46: `.tap-tall` grows its
              30px padding box 12 up and down, since `.tap`'s 6 would leave 42.
              Down, that reaches 11px past its edge, and the copy button sits
              8px under the row when the sentence is one line; `relative` puts
              the button over the region there, so the way out keeps its own
              taps. */}
          <div className="flex items-start gap-3">
            <p className="min-w-0 flex-1 text-sm leading-snug" style={{ color: S.prose }}>
              {body}
            </p>
            {!pinned && (
              <button
                onClick={dismiss}
                aria-label={t("common.dismiss")}
                className="relative tap tap-tall btn-ghost h-8 w-8 shrink-0 flex items-center justify-center p-0"
              >
                <Icon name="x" size={16} weight={2} />
              </button>
            )}
          </div>
          {/* The way out, on its own line under the sentence: at 320 wide it
              and the copy do not fit side by side. `relative` for the reason
              the copy button has it, since this one now sits under the ×'s
              region. The copy stays, quieter, for the app that won't let the
              press through. */}
          {handsOff && (
            <button
              data-handoff
              onClick={press}
              disabled={handoff === "busy"}
              className="relative btn-ghost mt-2 min-h-11 w-full px-3 py-1.5 text-xs"
            >
              {pressLabel}
            </button>
          )}
          <button onClick={() => void copyLink()} className="relative btn-ghost mt-2 min-h-11 px-3 py-1.5 text-xs">
            {copyLabel}
          </button>
          {handoff === "stuck" && (
            <p role="status" className="mt-2 text-xs leading-snug" style={{ color: S.prose }}>
              {t("growth.handoff.fallback")}
            </p>
          )}
          {/* The fallback's fallback, kept: a refused clipboard would
              otherwise leave a button that said "Copy failed" and nothing
              to copy by hand. Under the button, so the one just pressed
              does not move. */}
          {copied === "failed" && (
            <p className="mono mt-2 break-all text-xs" title={href} style={{ color: S.accent }}>
              {shownLink(href)}
            </p>
          )}
        </>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {detailed && (
                <p className="text-sm font-semibold" style={{ color: S.text }}>
                  {heading}
                </p>
              )}
              <p
                className={`${detailed ? "mt-1" : ""} text-sm leading-snug`}
                style={{ color: S.prose }}
                {...(fp ? fpText("growth.webview.short") : {})}
              >
                {body}
              </p>
              {/* The easy route first — each of these webviews has a menu item
                  that opens the page in the real browser — and the copy as the
                  fallback for anyone who cannot find it. */}
              {detailed && (
                <p className="mt-2 text-sm leading-snug" style={{ color: S.prose }}>
                  {t("growth.webview.how")}
                </p>
              )}
              {/* The fallback's fallback, and the reason the copy button is
                  allowed to fail honestly: whatever the clipboard does, the page
                  being offered is named on screen. Shortened for reading, whole
                  in `title` for anything that can show it — `shownLink` above
                  says why. */}
              {detailed && (
                <p className="mono mt-2 break-all text-xs" title={href} style={{ color: S.accent }}>
                  {shownLink(href)}
                </p>
              )}
            </div>
            {!pinned && (
              <button
                onClick={dismiss}
                aria-label={t("common.dismiss")}
                {...(fp ? fpLabel("common.dismiss") : {})}
                className="relative tap tap-tall btn-ghost h-8 w-8 shrink-0 flex items-center justify-center p-0"
              >
                <Icon name="x" size={16} weight={2} />
              </button>
            )}
          </div>
          {/* A thumb's height, not the text's: this is the way out of the
              webview, and at `py-1.5 text-xs` it drew 28px under a panel
              of prose. The padding stays; the floor is stated. */}
          {handsOff && (
            <button
              data-handoff
              onClick={press}
              disabled={handoff === "busy"}
              className="btn-ghost mt-3 min-h-11 w-full sm:mr-2 sm:w-auto px-3 py-1.5 text-xs"
            >
              {pressLabel}
            </button>
          )}
          {/* The press's place in the HTML's copy, which cannot know yet
              whether there will be one: lib/webview-prepaint.ts shows it on a
              phone, so Copy link is already where it will stay. Gone with the
              mark, in the same render the press arrives in. A space, not the
              label, so its line sits the way the press's does and no English
              word is left for the first-paint script to miss. */}
          {early && (
            <span
              aria-hidden
              {...{ [ESCAPE_RESERVE_ATTR]: "" }}
              className="invisible btn-ghost mt-3 min-h-11 w-full px-3 py-1.5 text-xs"
            >
              <style dangerouslySetInnerHTML={{ __html: ESCAPE_RESERVE_CSS }} />
              {" "}
            </span>
          )}
          <button
            onClick={() => void copyLink()}
            className="btn-ghost mt-3 min-h-11 w-full sm:w-auto px-3 py-1.5 text-xs"
            {...(fp ? fpText("growth.webview.copyLink") : {})}
          >
            {copyLabel}
          </button>
          {handoff === "stuck" && (
            <p role="status" className="mt-2 text-xs leading-snug" style={{ color: S.prose }}>
              {t("growth.handoff.fallback")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
