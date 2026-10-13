"use client";

import { useState, useSyncExternalStore } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { scopedKey } from "@/lib/user-scope";

/**
 * Asked once, and then never again for this account. A share is a thing you do
 * or don't do; a card that comes back on every pack after being ignored is an
 * advert. Scoped like every other per-student key, because the shared school
 * computer is the machine this app was built for and the next student's first
 * pack is still their first.
 */
export const SHARE_PROMPT_KEY = "stydra-share-prompt";

/** The one call this card makes of a store: what is under `key`, or null. */
export type ShareAskRead = (key: string) => string | null;

/**
 * Has this account been asked? One answer, from one read, with no "not yet":
 *
 * - `null`: there is nobody to ask. No account has resolved, and the answer
 *   would have nowhere to go, so nothing is drawn.
 * - `true`: asked, on this browser, and answered either way. Nothing is drawn.
 * - `false`: never asked. The card is drawn.
 *
 * A store that throws (private mode, a webview with none) is `false`: ask. It
 * is one line, and the alternative is a browser in which this never appears.
 */
export function shareAsked(userId: string | null, read: ShareAskRead): boolean | null {
  const key = scopedKey(SHARE_PROMPT_KEY, userId);
  if (!key) return null;
  try {
    return read(key) !== null;
  } catch {
    return false;
  }
}

/** The browser's store. `localStorage` itself can throw on being named. */
const readStore: ShareAskRead = (key) => localStorage.getItem(key);
/** Nothing announces a change to this key; `done()` below holds its own. */
const neverChanges = () => () => {};
/** On the server there is no store and no student: draw nothing. */
const nobody = () => null;

/**
 * "Send this to whoever you're studying with."
 *
 * Nothing in the app had ever suggested it. Sharing existed — a ghost-styled
 * Share in the header that mints a link and draws it in a field — and it was a
 * control you had to already want. Meanwhile a shared pack opens without an
 * account, which makes the link the cheapest route this product has to a second
 * student, and mobile is most of the traffic, where a link in a field is two
 * more steps than the sheet every other app hands you.
 *
 * So: one line, one button, one dismiss, on the pack screen. The button is the
 * existing share path — the same row write, the same `share_created` — followed
 * by `navigator.share`, which is what puts it into WhatsApp or Instagram in one
 * press. Where there is no sheet (desktop, most webviews) it copies, which is
 * what the header button has always done.
 *
 * Deliberately not on the session-complete screens as well. Those now end with
 * the next review date and a calendar link, and a third thing to press there
 * would be the wall of widgets they exist instead of.
 */
export function SharePromptCard({
  userId,
  busy,
  onShare,
}: {
  /** Whose "already asked" this is. Null until the session has resolved. */
  userId: string | null;
  /** The share link is being minted — the same flag the header's Share uses. */
  busy: boolean;
  /**
   * Hand the pack over, however this device does that. True once the student
   * has been given the link in some form, which is what retires this card —
   * false means the write failed and the page is already saying so, so the
   * card stays and the button can be pressed again.
   */
  onShare: () => Promise<boolean>;
}) {
  const { t } = useI18n();
  /**
   * Asked before? Read in the render that would draw the card, not in an
   * effect after it. The effect's answer arrived a render behind the pack it
   * sits above (over a second behind, on a throttled phone with 180 cards),
   * and a card inserted there moved the study guide and everything under it
   * down 138 px, under a thumb already on its way to a button.
   */
  const stored = useSyncExternalStore(neverChanges, () => shareAsked(userId, readStore), nobody);
  /**
   * Who answered in this visit. Held beside the store, not instead of it:
   * where the write below is refused the card must still go, and an account
   * that is not this one has answered nothing.
   */
  const [answeredBy, setAnsweredBy] = useState<string | null>(null);
  const asked = userId !== null && answeredBy === userId ? true : stored;

  /** Answered, either way. */
  function done() {
    setAnsweredBy(userId);
    const key = scopedKey(SHARE_PROMPT_KEY, userId);
    if (!key) return;
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* private mode — worst case it asks again next load */
    }
  }

  async function share() {
    if (busy) return;
    if (await onShare()) done();
  }

  if (asked !== false) return null;

  return (
    <div
      className="mb-6 flex flex-wrap items-center gap-3 rounded-xl p-4"
      style={{ background: S.surface, border: `1px solid ${S.border}` }}
    >
      <p className="min-w-0 flex-1 text-sm" style={{ color: S.prose }}>
        {t("pack.sharePrompt")}
      </p>
      <button
        onClick={() => void share()}
        disabled={busy}
        className="btn-ghost flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
      >
        <Icon name="share" size={16} aria-hidden /> {busy ? t("common.loading") : t("pack.share")}
      </button>
      {/* Full opacity on the glyph: a dismiss is a control, and a `--muted`
          icon at `opacity-60` is under what WCAG 1.4.11 asks of one. */}
      <button onClick={done} aria-label={t("common.dismiss")} className="rounded-lg p-1.5" style={{ color: S.muted }}>
        <Icon name="x" weight={2.25} aria-hidden size={15} />
      </button>
    </div>
  );
}
