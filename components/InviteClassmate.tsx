"use client";

import { useEffect, useRef, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { friendInviteUrl } from "@/lib/friend-invite";
import { Icon } from "@/components/Icon";

/**
 * "Invite a classmate" — the way out of the three places the friends feature
 * used to end: the leaderboard with nobody on it, /friends with nobody on it,
 * and a username search that found no one. See lib/friend-invite.ts for why
 * those were one dead end and where the link goes.
 *
 * The sheet where there is one, the clipboard where there isn't, and a
 * cancelled sheet counts as handled — the same three rules as `shareCards` in
 * app/try/page.tsx. Checked at the press rather than at render: the label is
 * the same either way, so there is nothing a server render could disagree with
 * and no reason for an effect.
 *
 * A fragment, not a box, so it sits in whatever row the screen already has —
 * beside Find friends on the two empty states, on its own under the search.
 * The parent is a wrapping flex row; the field below takes a whole line of it.
 */
export function InviteClassmate() {
  const { locale, t } = useI18n();
  const [copied, setCopied] = useState<CopyState>("idle");
  /**
   * The link, once the clipboard has refused it — drawn in a read-only field so
   * it can be copied by hand. Unlike the pack page's share link this one is not
   * on screen until then, so "Copy failed" alone would be a report with nothing
   * to act on. Kept after the report clears: the failure is still true.
   */
  const [handCopy, setHandCopy] = useState<string | null>(null);
  // See lib/clipboard.ts: the report is withdrawn by the press that raised it.
  const copyTimer = useRef<number | null>(null);

  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);

  async function invite() {
    const text = t("friends.inviteText");
    const url = friendInviteUrl(window.location.origin, locale);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Stydra", text, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    const ok = await copyText(`${text}\n\n${url}`);
    if (!ok) setHandCopy(url);
    reportCopy(copyTimer, setCopied, ok ? "ok" : "failed");
  }

  return (
    <>
      <button onClick={() => void invite()} className="btn-ghost inline-flex items-center gap-2 px-4 py-2 text-sm">
        <Icon name="share" size={16} aria-hidden />
        {copied === "ok"
          ? t("friends.inviteCopied")
          : copied === "failed"
            ? t("pack.copyFailed")
            : t("friends.invite")}
      </button>
      {handCopy && (
        <input
          readOnly
          name="friend-invite-link"
          inputMode="none"
          aria-label={t("pack.inviteLink")}
          value={handCopy}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 basis-full rounded-lg px-3 py-2 text-sm"
          style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.accent }}
        />
      )}
    </>
  );
}
