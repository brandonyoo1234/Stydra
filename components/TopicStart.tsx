"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { isSubmitEnter } from "@/lib/keyboard";
import { TOPIC_MAX_CHARS, topicFits } from "@/lib/notes-limits";
import { savePendingTopic } from "@/lib/pending-topic";
import { choseNotes } from "@/lib/try-topic";
import { S } from "@/lib/theme-tokens";

/**
 * Send a subject to the screen that can build from it: onboarding's
 * `buildFromTopic`, less the exam date, which the sample's summary never asks.
 *
 * /upload does the building, and `?draft=topic` tells it the subject is
 * waiting and to start. The subject itself goes through lib/pending-topic.ts
 * and never the address: `funnel_events.path` keeps the query string of every
 * page view, and what a student typed into this box is theirs.
 *
 * A stash the browser would not keep sends them to plain /upload rather than
 * to a mark with nothing behind it — the notes form, which still has "Start
 * from a topic" on it, and is not a screen that says "starting" and then does
 * nothing. A subject the route would refuse goes nowhere: the button is
 * disabled for it, and this is the half a stale render can't get around.
 */
export function startFromTopic(userId: string | null, topic: string, go: (to: string) => void): void {
  if (!topicFits(topic)) return;
  const waiting = savePendingTopic(userId, topic);
  go(waiting ? "/upload?draft=topic" : "/upload");
}

/**
 * `startFromTopic`, once. True when it left for /upload, and from then on
 * every later press is refused: a double tap, or Enter and a tap together, was
 * two stashes and two pushes, and /upload opened twice on the history stack.
 *
 * Held only by a press that went. A subject the route refuses goes nowhere and
 * holds nothing, and a push that throws lets go before the throw reaches the
 * page, so the next press can try again. `router.push` says nothing when it
 * finishes; a soft navigation that fails becomes a hard one, and the page
 * this was on is gone — unless the browser kept it and Back brings it back,
 * which the component watches for, as it does for a soft navigation dropped
 * with the page still up (`watchPress`).
 */
export function startOnce(
  held: { current: boolean },
  userId: string | null,
  topic: string,
  go: (to: string) => void,
): boolean {
  if (held.current) return false;
  held.current = true;
  let went = false;
  try {
    startFromTopic(userId, topic, (to) => {
      go(to);
      went = true;
    });
  } finally {
    if (!went) held.current = false;
  }
  return went;
}

/**
 * How long a press that went waits for its push to take this page away before
 * it lets go — the fallback for a navigation that never lands and never says
 * so. From this box to /upload took about a second on a throttled Slow 4G
 * connection (954 and 1043 ms), so a press still on its way is not handed
 * back to be pressed again; short enough that a student with an arrow that
 * did nothing is not left looking at it for long.
 */
export const PRESS_GRACE_MS = 8_000;

/** What a press is watched through, handed in so a test can drive it. */
export type PressWatch = {
  /** The address's path now. */
  path: () => string;
  /** Calls `fn` on every `popstate` until the returned function is called. */
  onPop: (fn: () => void) => () => void;
  /** Calls `fn` once after `ms`, unless the returned function is called first. */
  later: (fn: () => void, ms: number) => () => void;
};

const browserWatch: PressWatch = {
  path: () => window.location.pathname,
  onPop: (fn) => {
    window.addEventListener("popstate", fn);
    return () => window.removeEventListener("popstate", fn);
  },
  later: (fn, ms) => {
    const handle = window.setTimeout(fn, ms);
    return () => window.clearTimeout(handle);
  },
};

/**
 * Watches a press that went, and calls `release` once, when the push it made
 * has evidently been dropped with this page still on screen.
 *
 * `router.push` says nothing when a soft navigation is abandoned, and Next
 * abandons one whenever another navigation starts before it lands — Back or
 * Forward among them. On the sample's summary that is a live case: the
 * session's Back guard (lib/session-back-guard.ts) leaves an entry with this
 * same address in the history, so a Forward onto it while /upload is still on
 * its way keeps the student on this page, with the press held and the arrow
 * off until they leave. So:
 *
 * - **A `popstate`** is a traverse, and a traverse ends whatever push was
 *   pending. If this page is still here to hear it, the press is over.
 * - **`PRESS_GRACE_MS` on the address the press left from** covers the rest:
 *   a navigation that stalled, or was dropped without a traverse. A press
 *   whose address has moved on is left alone; the page is on its way out.
 *
 * Returns a cancel, after which it never calls `release`: the component's
 * effect cleanup, when the page goes (the push landed) or the press is freed.
 */
export function watchPress(release: () => void, watch: PressWatch = browserWatch): () => void {
  const from = watch.path();
  let stopPop = () => {};
  let stopLater = () => {};
  const stop = () => {
    stopPop();
    stopLater();
  };
  // Stopped before it lets go, so neither the other trigger nor a second
  // `popstate` can let the same press go twice.
  const free = () => {
    stop();
    release();
  };
  stopPop = watch.onPop(free);
  stopLater = watch.later(() => {
    if (watch.path() === from) free();
  }, PRESS_GRACE_MS);
  return stop;
}

/**
 * "What are you studying?", asked where the sample's session ends.
 *
 * The student who reaches this has an account, has just rated a deck of our
 * cards, and owns no pack of their own. The way on used to be one button to
 * /upload's notes box, which is empty unless /try left notes in this browser
 * and wants 200 characters of them — and a student on a phone inside
 * Instagram rarely has 200 characters to paste. Onboarding asks this question
 * of a brand-new account; this asks it at the moment the sample has shown them
 * what a pack is, and the answer is the whole of what /upload needs.
 *
 * The notes box is still one tap away, under the button, for the student who
 * does have notes: the same link, and the same `?draft=try`, as before.
 *
 * One row, the box and an arrow, where onboarding stacks a full-width button
 * under its box. This sits on a session summary that already fills an 844px
 * Instagram view, and under it is the return block whose "Copy link" is the
 * only way back out of Instagram to the pack (components/SessionNextSteps).
 * Stacked, the question was 166px where the button it replaced was 39, and
 * it pushed that Copy link below the fold in 14 of the 16 summaries measured
 * (sample finished and paused, recall finished and paused; en and si; 390 and
 * 320 wide). As a row it is 104: the label, a 44px row, and the notes link.
 * The rest comes back on the summary, which drops its 48px icon while this is
 * drawn — see `bridgeAsksTopic` on the pack page. "Build my first pack on
 * this" is 190px of text in English and more in Sinhala, so it cannot share
 * a row with the box at 320; it is the button's accessible name instead, the
 * way the tutor's send arrow is named.
 *
 * Enter submits only when the button would, with an input method's Enter left
 * to the input method. Not focused on arrival: a phone would raise its
 * keyboard over the summary the student is reading.
 *
 * The id is a literal, as onboarding's `onboarding-topic` is, because the
 * label and keyboard censuses (tests/labels-attached.test.ts,
 * tests/keyboard-hints.test.ts) read it from the source. One is safe: /pack
 * shows one summary at a time, so this renders at most once a page.
 */
export function TopicStart({ userId }: { userId: string | null }) {
  const { t } = useI18n();
  const router = useRouter();
  const [topic, setTopic] = useState("");
  // One press leaves — see `startOnce` — and the button says so while it does.
  const leaving = useRef(false);
  const [going, setGoing] = useState(false);
  const build = () => {
    if (startOnce(leaving, userId, topic, (to) => router.push(to))) setGoing(true);
  };
  // Back to this page as the browser kept it, after the push became a full
  // navigation: the press that left is over, so the next one may go.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      leaving.current = false;
      setGoing(false);
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  // A push the router dropped with this page still up — see `watchPress`.
  useEffect(() => {
    if (!going) return;
    return watchPress(() => {
      leaving.current = false;
      setGoing(false);
    });
  }, [going]);

  return (
    <div className="text-left">
      <label htmlFor="summary-topic" className="mb-2 block text-sm font-medium" style={{ color: S.text }}>
        {t("uploads.topicLabel")}
      </label>
      {/* Both 44px tall: the box's `py-2` is 16 + 24 + 2 of border = 42, and
          `min-h-11` does the rest, as it does the arrow's. `min-w-0` lets the
          box shrink past its placeholder's width, which a flex item will not
          do by default — and at 320 wide the English example is 224px in a
          box with 202 for it, so it ends on an ellipsis, not a cut letter. */}
      <div className="flex gap-2">
        <input
          id="summary-topic"
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={TOPIC_MAX_CHARS}
          enterKeyHint="go"
          onKeyDown={(e) => { if (isSubmitEnter(e) && topicFits(topic)) build(); }}
          placeholder={t("uploads.topicPlaceholder")}
          className="min-h-11 min-w-0 flex-1 text-ellipsis rounded-lg px-4 py-2 text-base outline-none"
          style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
        />
        <button
          type="button"
          onClick={build}
          disabled={going || !topicFits(topic)}
          aria-label={t("onboarding.buildFromTopic")}
          className="btn-glow inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center px-3 disabled:opacity-50">
          <Icon name="arrowRight" size={18} weight={2} />
        </button>
      </div>
      {/* Same tab, as the button it replaces was. `text-sm` on the line, not
          only the link, so the line is 20px and not the body's 24. `.tap-tall`
          grows the link 12px up and down; the 12px above the line keeps that
          clear of the row, and the summary's 32px below keeps it clear of the
          return block.

          The press drops a subject typed on /try within the hour, which this
          same mark would otherwise open /upload's topic field on: they have
          said notes. Notes carried from /try still come back — `choseNotes`
          in lib/try-topic.ts. */}
      <p className="mt-3 text-center text-sm">
        <Link
          href="/upload?draft=try"
          onClick={() => choseNotes()}
          className="relative tap tap-tall text-sm underline underline-offset-4"
          style={{ color: S.primary }}>
          {t("pack.haveNotesToPaste")}
        </Link>
      </p>
    </div>
  );
}
