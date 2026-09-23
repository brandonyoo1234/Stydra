"use client";

import { useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { enablePush, pushDismissed, pushSupport, rememberPushDismissed } from "@/lib/push-client";

/**
 * The one place this app asks to send notifications.
 *
 * It is drawn only on a session summary, which is the whole design. A
 * permission prompt on arrival is the fastest way to a permanent "denied" —
 * the student has no idea yet what the notifications would be about, the
 * browser remembers the no forever, and only they can undo it, in settings
 * they will never open. After a finished session the question answers itself:
 * the next review has a date, and this is how they hear about it.
 *
 * So: never on first load (nothing renders this but the two summaries), never
 * twice (a no is written to localStorage and honoured for good — see
 * `pushDismissed`), and nothing at all when the browser already granted or
 * already refused, because in both cases the question has an answer.
 *
 * iOS in a tab gets nothing here either. Safari has push only for a site on
 * the home screen, and the install hint that fixes that is already on this
 * screen (components/SessionNextSteps.tsx) and in components/InstallPrompt —
 * a second copy of it under a reminders heading is the same sentence twice.
 *
 * And nothing at all without an account. A subscription is stored against a
 * user — /api/push/subscribe wants a bearer token — so there is nowhere to put
 * one, and the "no" would be written to a key with nobody's name in it.
 */
type Shown =
  /**
   * Nothing to ask: unsupported, already granted, already refused, or
   * dismissed. Not spelt "hidden": the word `hidden` in a control's markup is how
   * tests/panel-has-a-way-in.test.ts recognises a button a phone cannot see,
   * and the dismiss button below carries this value in its `onClick`.
   */
  | "nothing"
  /** The offer. */
  | "ask"
  /** Just granted, this render — the confirmation for the press. */
  | "on"
  /** The browser said no while we were asking. */
  | "blocked";

export function PushAsk({ userId, className }: { userId: string | null; className?: string }) {
  const { t } = useI18n();
  // A lazy initializer rather than an effect, the same way
  // components/SessionNextSteps.tsx reads its iOS hint: nothing renders this
  // but a finished session in a browser, so there is no server render of it
  // for the first paint to disagree with — and asking in an effect would draw
  // the offer one frame late, after the panel has settled.
  const [shown, setShown] = useState<Shown>(() =>
    // "ready" is the only state with a question in it. "on" and "denied" are
    // already answered, "unsupported" and iOS-in-a-tab have nothing to offer.
    userId && pushSupport() === "ready" && !pushDismissed(userId) ? "ask" : "nothing",
  );
  const [busy, setBusy] = useState(false);

  // Keeping the server in step with a rotated endpoint used to happen here,
  // and that was the wrong roof for it. This draws on a session summary and
  // nowhere else, so the browser it had to reach — one that granted
  // permission months ago and opens the app to a dashboard — is exactly the
  // browser that never mounts it. It lives in app/loading-wrapper.tsx now,
  // which runs on every app open. Nothing about *asking* moved.

  async function ask() {
    if (busy || !userId) return;
    setBusy(true);
    try {
      const result = await enablePush(userId);
      // "unavailable" is a deployment with no VAPID keys or a subscribe that
      // failed. Nothing the student can do about either, so the offer goes
      // away rather than blaming them for it.
      setShown(result === "on" ? "on" : result === "denied" ? "blocked" : "nothing");
    } finally {
      setBusy(false);
    }
  }

  if (shown === "nothing") return null;

  if (shown === "on") {
    return (
      <p className={`flex items-center gap-1.5 text-sm ${className ?? ""}`} style={{ color: S.primary }}>
        <Icon name="check" size={16} weight={2} /> {t("pwa.remindersOn")}
      </p>
    );
  }

  if (shown === "blocked") {
    return (
      <p className={`text-xs ${className ?? ""}`} style={{ color: S.muted }}>
        {t("pwa.remindBlocked")}
      </p>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      <button onClick={() => void ask()} disabled={busy} className="btn-ghost px-4 py-2 flex items-center gap-2 text-sm">
        <Icon name="clock" size={16} /> {t("pwa.remindMe")}
      </button>
      <button
        onClick={() => { rememberPushDismissed(userId); setShown("nothing"); }}
        className="tap relative text-xs underline"
        style={{ color: S.muted }}
      >
        {t("pwa.remindNotNow")}
      </button>
    </div>
  );
}
