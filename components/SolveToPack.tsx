"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/app/language-provider";
import { startOnce, watchPress } from "@/components/TopicStart";
import { stripEmphasis } from "@/lib/markdown-inline";
import { looksLikeTopic } from "@/lib/notes-limits";

/** A model's line as the solver's chip shows it: emphasis marks off, ends trimmed. */
function shown(text: string | null): string {
  if (!text) return "";
  return text.split("\n").map((line) => stripEmphasis(line)).join("\n").trim();
}

/**
 * What a pack about this solved problem would be on, or nothing.
 *
 * The solver's model names a subject ("Calculus") and restates the question in
 * a line. The subject is the better name for a pack, so it goes first; the
 * restated question stands in only when the model named no usable subject and
 * the question itself reads as one.
 *
 * "Usable" is `looksLikeTopic`, the rule /upload and /try already offer a
 * topic pack on (lib/notes-limits.ts) — it holds `topicFits`, which is what
 * the route refuses on, so a button drawn from this is never one that
 * `startFromTopic` would silently drop; and it stops at a dozen words and one
 * line, so a model that answered the subject with a paragraph is not quoted
 * back inside a button.
 */
export function solveTopic(subject: string | null, problem: string | null): string | null {
  for (const candidate of [shown(subject), shown(problem)]) {
    if (looksLikeTopic(candidate)) return candidate;
  }
  return null;
}

/**
 * "Make flashcards on Calculus", under a problem the solver has just worked.
 *
 * The solver's result ended on one button, "Try another problem". A student
 * who came for one answer left with it and with nothing to come back to: no
 * pack, so no due cards and no reminder. This is the way from the answer to a
 * pack on the same subject — the handoff the sample's summary already uses
 * (components/TopicStart): the subject is stashed for this account and
 * /upload?draft=topic builds from it at once.
 *
 * The label says it makes flashcards because the press is the whole request:
 * /upload starts without a second one, and the pack counts against a free
 * account's month.
 *
 * Drawn only when there is a subject the route would take — see `solveTopic`.
 * One press leaves, as TopicStart's does, and for the same reasons a press is
 * handed back when the page is restored from the browser's cache or the push
 * is dropped with this page still up.
 */
export function SolveToPack({ userId, subject, problem }: {
  userId: string | null;
  subject: string | null;
  problem: string | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const leaving = useRef(false);
  const [going, setGoing] = useState(false);
  const topic = solveTopic(subject, problem);

  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      leaving.current = false;
      setGoing(false);
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  useEffect(() => {
    if (!going) return;
    return watchPress(() => {
      leaving.current = false;
      setGoing(false);
    });
  }, [going]);

  if (!topic) return null;
  return (
    <button
      type="button"
      disabled={going}
      onClick={() => {
        if (startOnce(leaving, userId, topic, (to) => router.push(to))) setGoing(true);
      }}
      className="btn-glow w-full px-5 py-3 text-sm break-words disabled:opacity-60">
      {t("solve.makePack", { subject: topic })}
    </button>
  );
}
