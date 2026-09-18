"use client";

import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import {
  PUSH_RESUBSCRIBE_MESSAGE,
  enablePush,
  pushDismissed,
  pushSupport,
  rememberPushDismissed,
  syncPush,
} from "@/lib/push-client";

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

  // Granted already: say nothing, but put the server back in step. An endpoint
  // rotates without asking anyone, and the page is the only thing holding a
  // bearer token. `syncPush` returns immediately unless permission is granted
  // and something has actually drifted.
  useEffect(() => {
    void syncPush(userId);
  }, [userId]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    // The worker re-subscribes on `pushsubscriptionchange` and cannot tell the
    // server, because /api/push/subscribe wants an Authorization header and a
    // worker has no session. It posts a message instead; this is the ear.
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === PUSH_RESUBSCRIBE_MESSAGE) void syncPush(userId);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [userId]);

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
