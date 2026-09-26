"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/app/language-provider";
import { isSubmitEnter } from "@/lib/keyboard";
import { TOPIC_MAX_CHARS, topicFits } from "@/lib/notes-limits";
import { savePendingTopic } from "@/lib/pending-topic";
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
  const build = () => startFromTopic(userId, topic, (to) => router.push(to));

  return (
    <div className="text-left">
      <label htmlFor="summary-topic" className="mb-2 block text-sm font-medium" style={{ color: S.text }}>
        {t("uploads.topicLabel")}
      </label>
      <input
        id="summary-topic"
        type="text"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        maxLength={TOPIC_MAX_CHARS}
        enterKeyHint="go"
        onKeyDown={(e) => { if (isSubmitEnter(e) && topicFits(topic)) build(); }}
        placeholder={t("uploads.topicPlaceholder")}
        className="min-h-11 w-full rounded-lg px-4 py-2.5 text-base outline-none"
        style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
      />
      <button
        type="button"
        onClick={build}
        disabled={!topicFits(topic)}
        className="btn-glow mt-2 w-full min-h-11 px-4 py-2 text-sm disabled:opacity-50">
        {t("onboarding.buildFromTopic")}
      </button>
      {/* Same tab, as the button it replaces was. `.tap-tall` grows the line's
          region 12px up and down to 44px; the 16px above it keeps that clear
          of the button, and the summary's 32px below keeps it clear of the
          return block. */}
      <p className="mt-4 text-center">
        <Link
          href="/upload?draft=try"
          className="relative tap tap-tall text-sm underline underline-offset-4"
          style={{ color: S.primary }}>
          {t("pack.haveNotesToPaste")}
        </Link>
      </p>
    </div>
  );
}
