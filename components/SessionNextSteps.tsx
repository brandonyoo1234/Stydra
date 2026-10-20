"use client";

import { useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { BrowserHint } from "@/components/BrowserHint";
import { Icon } from "@/components/Icon";
import { NewTabLink } from "@/components/NewTabLink";
import { PushAsk } from "@/components/PushAsk";
import { pushDismissed, pushSupport } from "@/lib/push-client";
import { browserOffersCalendarFile, googleCalendarUrl, reviewCalendarLink } from "@/lib/calendar-link";
import { isIOSAgent } from "@/lib/install-boot";
import { SITE_ORIGIN } from "@/lib/public-pages";
import { reviewDayLabel, type ScheduledReview } from "@/lib/next-review";
import { isInAppBrowser } from "@/lib/webview";

/**
 * The end of a session, and how the student hears about the next one.
 *
 * Both summaries used to finish the same way: a tally, "spaced repetition will
 * resurface them when they're due", and two buttons. The schedule was real —
 * every rating writes a `next_review` — and the screen never named the day, so
 * the promise landed as a slogan. 25 of the first 37 accounts built one pack
 * and never came back, and this is the screen they were last on.
 *
 * So the block says the day out loud and then offers the two things that
 * survive the tab being closed: an exam date, which the study plan and the
 * countdown already run on, and a calendar event, which is the only reminder
 * this app can currently put on a phone. Web push is wave 2 and would be the
 * better channel; a `calendar.google.com` link is a string, works today, and
 * keeps working if this app never ships a service worker at all.
 *
 * Nothing here is new machinery — `nextReview` reads rows the overlay's parent
 * already holds, and the date goes through the same save path the pack page's
 * own prompt uses, passed in as `onSaveExam` so this component knows nothing
 * about Supabase.
 */
export function SessionNextSteps({
  userId,
  packId,
  packTitle,
  next,
  examDate,
  onSaveExam,
  sample = false,
  className,
}: {
  /** Whose reminders these would be — see components/PushAsk. */
  userId: string | null;
  packId: number;
  /** For the calendar event's title, so it doesn't read "Review:" in a diary. */
  packTitle: string;
  /** The soonest day this deck comes back, or null if nothing is scheduled. */
  next: ScheduledReview | null;
  /** The stored exam date, or null. */
  examDate: string | null;
  /**
   * Store a date through the pack page's existing exam-date path. Resolves
   * true when it landed — false leaves the panel open, because the page raises
   * its own banner over this overlay and the student's next move is a retry.
   */
  onSaveExam: (date: string) => Promise<boolean>;
  /**
   * The ready-made sample: the day it comes back and the way back, and neither
   * the exam date nor the calendar. Nobody sits an exam on our deck, and an
   * event in their diary would book them back into ours — while the thing the
   * sample's summary is for, the way to a pack of their own, sat under both.
   */
  sample?: boolean;
  className?: string;
}) {
  const { locale, t } = useI18n();
  const [setting, setSetting] = useState(false);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  // A lazy initializer rather than an effect: this block only ever exists after
  // a student has finished a session in the browser, so there is no server
  // render of it to disagree with. The questions are InstallPrompt's, and
  // asked for the same reason — the hint is useless to somebody who already
  // installed the app, and untrue for everyone not on iOS. The in-app browser
  // is canOfferInstall's (lib/install-boot.ts), asked of the same detector:
  // the share sheet inside Instagram or TikTok has no "Add to Home Screen", so
  // the sentence was an instruction nobody could follow, read by three
  // quarters of paid traffic. What is true there is the way-back strip, under
  // the date — see `inApp` below.
  const [iosHint] = useState(
    () =>
      typeof navigator !== "undefined" &&
      isIOSAgent(navigator.userAgent) &&
      !isInAppBrowser(navigator.userAgent) &&
      !(
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true
      ),
  );
  // Inside an app's browser the calendar links are not drawn, and the way back
  // takes their place under the date. Google signs nobody in there, so "Add to
  // calendar" was a link to a login page; and it sat between the date and the
  // strip that is true there, which put Copy link at y901 of an 844px Instagram
  // view at 390 and y1052 at 320 — below the fold on the last screen of the
  // day. Asked of the same detector BrowserHint asks, in a lazy initializer for
  // the reason `iosHint` gives.
  const [inApp] = useState(() => typeof navigator !== "undefined" && isInAppBrowser(navigator.userAgent));
  // Safari on an iPhone or iPad gets the review as a calendar file instead of
  // Google's page: there the Google link opens a sign-in for anyone whose diary
  // is Apple's, and the file opens the phone's own "Add to Calendar" sheet with
  // an alarm already on the event. `offersCalendarFile` says which browsers and
  // why not the rest. A lazy initializer for the reason `iosHint` gives, so the
  // row is drawn once, as the link it is going to stay.
  const [appleFile] = useState(browserOffersCalendarFile);
  // Whether the reminder offer is drawn at all: PushAsk's own first question,
  // asked again here so its row can hold its height (see the wrapper below)
  // and so no wrapper is drawn where it would draw nothing. A lazy initializer
  // for the reason `iosHint` gives.
  const [pushOffered] = useState(() => !!userId && pushSupport() === "ready" && !pushDismissed(userId));
  const [pushHeld, setPushHeld] = useState<number | null>(null);

  // Where the calendar event sends them back to: the canonical origin rather
  // than `window.location.origin`, because the press happens days later and
  // quite possibly on the other device — and `?study=1` so it opens the deck
  // rather than a page about the deck.
  const backPath = `/pack/${packId}?study=1`;
  const back = `${SITE_ORIGIN}${backPath}`;
  const name = packTitle.trim() || "Stydra";
  // The file where the browser reads one, Google's page everywhere else — the
  // one decision /continue and the daily review's summary make too
  // (`reviewCalendarLink`). The file takes the path, which the route checks and
  // puts this site's origin in front of itself.
  const review = next
    ? reviewCalendarLink(
        { title: t("pack.calendarReviewTitle", { pack: name }), day: next.day, path: backPath, origin: SITE_ORIGIN, locale },
        appleFile,
      )
    : null;
  const examUrl = examDate
    ? // The whole day: an exam is a date, not fifteen minutes at the hour
      // somebody happened to finish a deck.
      googleCalendarUrl({ title: t("pack.calendarExamTitle", { pack: name }), day: examDate, details: back, allDay: true })
    : null;

  async function save() {
    if (!input || saving) return;
    setSaving(true);
    try {
      if (!(await onSaveExam(input))) return;
      setSetting(false);
      setInput("");
    } finally {
      // The save can throw — the page's own path reaches Supabase — and a
      // `setSaving(false)` on the happy line only would leave Save disabled
      // with nothing said and no way back but a reload.
      setSaving(false);
    }
  }

  return (
    <div
      className={`rounded-xl p-4 text-left ${className ?? ""}`}
      style={{ background: S.surface, border: `1px solid ${S.border}` }}
    >
      {next && (
        <p className="tnum flex items-center gap-2 text-sm" style={{ color: S.text }}>
          <Icon name="calendar" size={16} style={{ color: S.primary }} />
          {t("pack.nextReviewCards", { count: next.count, date: reviewDayLabel(locale, next.day) })}
        </p>
      )}

      {/* The in-app browser's half of the iOS line below, and never drawn with
          it: both ask lib/webview.ts, so wherever this one draws, that one has
          already said no.
          An account made inside Instagram has a session that lives in
          Instagram's cookie jar, and nothing else on this screen reaches it —
          PushAsk draws nothing without a Push API, and the calendar links,
          which open Google where Google signs nobody in, are not drawn there.
          A finished session's Done stays on the pack page, so for an advert's
          student this is the last screen of the day, and the home screen that
          says this is never reached.
          Straight under the date, because it is how that date is kept: at the
          bottom of the block it sat under an exam-date button and a calendar
          link, past the fold at every width. Compact — one sentence and the
          button — since the date above it is the reason. Unconditional because
          it decides for itself; embedded because this block is already a box,
          and a panel inside it would be a second one. */}
      <BrowserHint
        variant="return"
        compact
        embedded
        next={`/pack/${packId}`}
        reviewDay={sample ? null : (next?.day ?? null)}
      />

      {/* The reminder offer, straight under the day it would remind them of:
          this is the moment a student has a next review and no way to hear
          about it, and push is the one reminder that reaches an Android phone.
          Under the exam row and the calendar links it stood at y704 of a
          740px view at 360, past the fold under two secondary actions. Under
          the way-back strip, which is never drawn with it — PushAsk draws
          nothing in an app's browser, an iOS tab, or after a no or a grant —
          so wherever one shows, the other has already said no.
          The wrapper holds the row's height once pressed, the way the home's
          ReminderAsk does: "Not now" or the grant would otherwise pull the
          exam-date button up under the finger. Every press inside it is seen
          on the way down, before PushAsk's own handler has changed anything,
          and the row is pinned at what it measures then. No wrapper at all
          where there is no offer, so nothing leaves an empty margin. */}
      {pushOffered && (
        <div
          className="mt-3"
          style={pushHeld === null ? undefined : { minHeight: pushHeld }}
          onClickCapture={(e) => setPushHeld(e.currentTarget.getBoundingClientRect().height)}
        >
          <PushAsk userId={userId} />
        </div>
      )}

      {/* No countdown pill here on purpose. The pack screen and the dashboard
          both draw one off this same date, and this block is two lines and a
          link — a third copy of the countdown would make it the wall of
          widgets it exists instead of. What an exam date buys on this screen
          is the calendar link below, so once there is one this row is done and
          stops taking up a margin. */}
      {!sample && (!examDate || setting) && (
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!examDate && !setting && (
          <button onClick={() => setSetting(true)} className="btn-ghost px-4 py-2 flex items-center gap-2 text-sm">
            <Icon name="calendar" size={16} /> {t("pack.setExamPrompt")}
          </button>
        )}
        {setting && (
          <>
            <input
              type="date"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label={t("common.examDate")}
              className="rounded-lg px-3 py-2 text-sm"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }}
            />
            <button onClick={() => void save()} disabled={saving} className="btn-glow px-4 py-2 text-sm">
              {t("common.save")}
            </button>
            <button
              onClick={() => setSetting(false)}
              aria-label={t("common.cancel")}
              className="btn-ghost px-3 py-2 text-sm"
            >
              <Icon name="x" size={16} weight={2} />
            </button>
          </>
        )}
      </div>
      )}

      {!sample && !inApp && (review || examUrl) && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {/* NewTabLink, not a bare anchor: it is the only thing in this app
              allowed to open a tab, and it drops `_blank` inside the in-app
              browsers — where a second webview with no address bar is a dead
              end rather than a calendar. This row is not drawn in the ones
              lib/webview.ts knows (see `inApp`); that is for the rest. */}
          {/* A plain anchor in this tab for the file: Safari answers a
              text/calendar response with its own sheet over this page, and a
              new tab would be a blank one left behind it. 44px tall because
              on that phone it is the one reminder this screen can set; the
              height is decided before first paint (`appleFile`), so nothing
              below it moves. */}
          {review?.kind === "file" && (
            <a href={review.href} className="relative tap flex min-h-11 items-center gap-1.5 text-sm underline" style={{ color: S.primary }}>
              <Icon name="plus" size={14} /> {t("pack.addReviewToAppleCalendar")}
            </a>
          )}
          {review?.kind === "google" && (
            <NewTabLink href={review.href} className="relative tap flex items-center gap-1.5 text-sm underline" style={{ color: S.primary }}>
              <Icon name="plus" size={14} /> {t("pack.addReviewToCalendar")}
            </NewTabLink>
          )}
          {examUrl && (
            <NewTabLink href={examUrl} className="relative tap flex items-center gap-1.5 text-sm underline" style={{ color: S.primary }}>
              <Icon name="plus" size={14} /> {t("pack.addExamToCalendar")}
            </NewTabLink>
          )}
        </div>
      )}

      {iosHint && (
        <p className="mt-3 text-xs" style={{ color: S.muted }}>
          {t("pwa.getTheApp")} — {t("pwa.iosHint")}
        </p>
      )}
    </div>
  );
}
