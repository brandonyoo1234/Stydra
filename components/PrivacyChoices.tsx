"use client";

import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { bootPixel, readConsent, setConsent, type ConsentState } from "@/lib/pixel-boot";

/**
 * The standing control, for everyone the strip never asks.
 *
 * components/ConsentStrip.tsx appears once, in the EEA and the UK, and goes
 * away for good the moment it is answered. That leaves two people with no way
 * back: the visitor who pressed Decline and changed their mind, and the reader
 * outside the EEA whose consent this app assumes — a US reader has an opt-out
 * right rather than an opt-in one, and an opt-out right with no control behind
 * it is a sentence in a policy.
 *
 * So this is the control the policy points at, and it is deliberately the
 * whole of it: one sentence saying which way the switch currently sits, and
 * one button that moves it. Nothing here is a preference centre with rows
 * nobody reads — there is exactly one thing to decide, and lib/funnel.ts's
 * `ConsentState` has exactly three values to say about it.
 *
 * "for this browser" is not hedging. The answer lives in a cookie and a
 * localStorage key on this device; it is not attached to an account, because
 * most of the people who need it do not have one.
 */
export function PrivacyChoices() {
  const { t, locale } = useI18n();
  const [state, setState] = useState<ConsentState | null>(null);

  // /privacy is a prerendered page and `readConsent()` answers "granted" on
  // the server, so rendering the sentence during SSR would tell somebody who
  // opted out that they had not. Nothing is drawn until the browser has read
  // its own answer.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the cookie once on mount; nothing renders until then
    setState(readConsent());
  }, []);

  if (state === null) return null;

  const on = state === "granted";
  // Spelled out rather than assembled, because tests/i18n.test.ts finds the
  // keys this app uses by reading `t("…")` literals out of the source. A key
  // built from a variable is a key nothing checks resolves.
  const status = on
    ? t("consent.status.on")
    : state === "denied"
      ? t("consent.status.off")
      : t("consent.status.pending");

  const flip = () => {
    if (on) {
      setConsent("denied");
      setState("denied");
      // No teardown call: Meta's library cannot be unloaded once the head
      // script has installed it. What stops it mattering is that every caller
      // re-reads consent first — `track` and `setPixelIdentity` in
      // lib/pixel-boot.ts both do, so the installed `fbq` is never handed
      // another event or another match key after this.
      return;
    }
    setConsent("granted");
    bootPixel();
    setState("granted");
  };

  return (
    // `lang`, because this is the one translated thing on an English page.
    // app/loading-wrapper.tsx marks the whole page `lang="en"` on /privacy —
    // eighteen sections of policy that really are English — so without this
    // attribute a screen reader announces a Sinhala sentence and a Sinhala
    // button in an English voice. WCAG 3.1.2, the same rule the wrapper cites
    // for the chrome, applied one level down. tests/lang-link.test.ts is what
    // holds the two facts together: it lets /privacy stay an English page
    // *because* this control declares its own language.
    <div lang={locale} className="flex flex-wrap items-center gap-3">
      {/* Polite, because the sentence is the only confirmation the button
          gives and a screen reader would otherwise hear nothing happen. */}
      <p aria-live="polite" className="text-sm" style={{ color: S.text }}>
        {status}
      </p>
      <button
        type="button"
        onClick={flip}
        className="rounded-full px-4 py-3 text-sm font-semibold transition hover:opacity-80"
        style={{
          background: S.bg,
          color: S.text,
          border: `1px solid ${S.border}`,
        }}
      >
        {on ? t("consent.optOut") : t("consent.allow")}
      </button>
    </div>
  );
}
