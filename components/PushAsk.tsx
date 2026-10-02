"use client";

import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { enablePush, primePushKey, pushDismissed, pushSupport, rememberPushDismissed } from "@/lib/push-client";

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
 * Nor does an app's own browser — Instagram's, Facebook's, TikTok's. On
 * Android those can report every push API and then never raise the prompt, so
 * the press ended in the "blocked" line, directly under the "Open in Chrome"
 * strip that does lead to a reminder. That rule is not here: `pushSupport()`
 * answers "unsupported" there (lib/push-client.ts), so no screen that draws
 * this has to remember to check.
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
  /**
   * A press that got as far as the browser and came back with nothing.
   *
   * Beside `shown` rather than inside it, because it is not a state of the
   * question — the offer is still standing and still worth pressing. A
   * deployment with no VAPID keys will say this every time; a subscribe POST
   * that failed on a train will not.
   */
  const [failed, setFailed] = useState(false);

  // The permission prompt has to be the first thing the press does, and it
  // cannot be while the VAPID key is still being fetched — a browser counts
  // the click as over at the first await that reaches the network. So the
  // fetch happens here, on mount, while nothing is waiting for it. See
  // `primePushKey`: without it Safari raised no prompt at all and this panel
  // disappeared on press, having neither asked nor recorded a no.
  useEffect(() => {
    if (shown === "ask") primePushKey();
  }, [shown]);

  // Keeping the server in step with a rotated endpoint used to happen here,
  // and that was the wrong roof for it. This draws on a session summary and
  // nowhere else, so the browser it had to reach — one that granted
  // permission months ago and opens the app to a dashboard — is exactly the
  // browser that never mounts it. It lives in app/loading-wrapper.tsx now,
  // which runs on every app open. Nothing about *asking* moved.

  async function ask() {
    if (busy || !userId) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await enablePush(userId);
      // "dismissed" is the student closing the browser's own prompt without
      // choosing one of its buttons. Nothing is stored, the browser will ask
      // again, and so will we — it is the one answer that leaves the offer
      // exactly as it was. It used to arrive here as "denied", which drew the
      // go-and-fix-your-browser-settings line at a browser that had refused
      // nothing.
      if (result === "dismissed") return;
      // "unavailable" is a deployment with no VAPID keys or a subscribe that
      // failed on the way out. Neither is the student's doing, and the second
      // is worth pressing again — the offer used to vanish here, silently,
      // which is also what a gesture-expired prompt looked like.
      if (result === "unavailable") {
        setFailed(true);
        return;
      }
      setShown(result === "on" ? "on" : "blocked");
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
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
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
      {failed && (
        <p role="alert" className="mt-1.5 text-xs" style={{ color: S.muted }}>{t("pwa.remindFailed")}</p>
      )}
    </div>
  );
}
