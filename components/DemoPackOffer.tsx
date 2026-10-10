"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/app/language-provider";
import { demoPack } from "@/lib/demo-pack";
import { useSingleFlight } from "@/lib/single-flight";
import { insertDemoPack } from "@/lib/open-demo-pack";

/**
 * "Study a ready-made pack" — one tap from nothing to flipping real cards.
 *
 * Instant activation: about half of the accounts this app creates never make a
 * pack, so they never feel the product at all. Everything else on offer ends
 * in a wait and a generation that can fail; this ends in a complete pack, in
 * the reader's own language, in about a second, with no API call and no
 * failure mode but the insert itself.
 *
 * A component rather than a function each screen calls because there are two
 * screens now and they have to be the same offer. The second is /upload with
 * `?carry=lost` — the visitor who watched the demo build a pack, made an
 * account to keep it, and arrived without it, which is the ordinary outcome of
 * signing up inside Instagram's browser. They are looking at an empty form
 * having just been promised the opposite, and the honest thing to put in front
 * of them is a pack they can have right now. A copy of this button over there
 * would drift from this one within a release: a different label, a different
 * locale story.
 *
 * It does NOT fire `first_pack`. That event is the readout of how many accounts
 * ever held material of their own, and a canned sample one tap away would
 * count everybody who pressed it — the number would look healthy while the
 * people it was meant to find never made a pack. Their first real pack, from
 * /upload or /claim, still fires it, because nothing here set the latch.
 *
 * `useSingleFlight`, not a state guard: state reads false for a frame after
 * the first call, and two taps is a brand-new library that opens with the same
 * pack in it twice — on the screen whose entire job is the first impression.
 *
 * `onOpen` is the screen's own last word before the press takes the student
 * away. Onboarding asks one question, when the exam is, and its other two
 * doors each keep the answer on the way out (lib/exam-intent.ts). This door
 * left without it, so the student who typed a date and had no notes found no
 * countdown, no study plan and no exam reminder on the pack they built later,
 * and was asked the same question again. It runs before the insert and not
 * after it: a sample that fails to save is retried from this same button, and
 * an answer kept twice is still one answer. The date is not written onto the
 * sample row. It is for their exam, and this pack is our biology.
 *
 * Called inside its own `try`: what a screen does on the way out must never be
 * the reason the pack does not open.
 */
export function DemoPackOffer({ userId, onOpen }: { userId: string | null; onOpen?: () => void }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);

  async function runOpenDemoPack() {
    if (!userId) return;
    try {
      onOpen?.();
    } catch (e) {
      console.error("[demo-pack] the screen's onOpen threw:", e);
    }
    setOpening(true);
    setFailed(false);
    try {
      // In their language, and awaited before the insert rather than resolved
      // into it: this row is the account's library from here on, and a pack
      // written in English is written in English for good. Resolving it inside
      // the insert object would also fetch the chunk once per field.
      const pack = await demoPack(locale);
      // The insert itself is lib/open-demo-pack.ts, shared with /upload's
      // sample-notes press so the sample row is written one way everywhere.
      const { data, error: insErr } = await insertDemoPack(supabase, userId, pack);
      if (insErr || !data) {
        // Not insErr.message: PostgREST's text is English whatever the reader
        // speaks, and it names our columns and our policies.
        console.error("[demo-pack] insert failed:", insErr);
        setFailed(true);
        return;
      }
      // Into the cards, and marked as the sample it is.
      //
      // `?study=1` because this is the one flow built for an account that has
      // never made anything: the overview is a page *about* a pack, and the
      // student who lands there rates nothing, so no `card_progress` row is
      // written, so components/SessionNextSteps — the only screen in the
      // product that names a day to come back on, offers the calendar link and
      // raises the push prompt — never draws, and `noPackNudge` then leaves the
      // account out of the reminder cron entirely. Half of all accounts arrive
      // through this button; they were being sent to the one destination that
      // ends the loop on arrival.
      //
      // `?sample=1` because the pack is ours, not theirs. The share prompt on
      // the pack screen is asked once per account ever and latches on either
      // answer, and with this row being the first pack the account owns it was
      // firing here — retiring the product's only unsolicited share on a canned
      // biology deck the student did not write, before they have written one.
      // The same marker ends each session on the sample with the way to their
      // own first pack instead of a price, and the later visits that arrive
      // without it are recognised by the row's title (lib/demo-packs/titles.ts).
      // A marker on the link rather than a look at localStorage: the webview
      // this funnel actually runs in answers a partitioned store with null, not
      // a throw, so "no first-pack mark" would read as "not theirs" for every
      // returning student on a second device.
      router.push(`/pack/${data.id}?study=1&sample=1`);
    } catch (e) {
      // A throw used to leave the button disabled with "Opening…" on it — and
      // on the last screen of signup that is the only thing to press, so the
      // account was finished before it started.
      console.error("[demo-pack] insert threw:", e);
      setFailed(true);
    } finally {
      // Cleared even on the path that navigates away: the push is a promise
      // this doesn't wait on, and the screen is still here until it lands.
      setOpening(false);
    }
  }

  const openDemoPack = useSingleFlight(runOpenDemoPack);

  return (
    <>
      <button
        onClick={() => void openDemoPack()}
        disabled={opening || !userId}
        className="btn-ghost w-full min-h-11 px-4 py-2 text-sm disabled:opacity-50"
      >
        {opening ? t("onboarding.openingSample") : t("onboarding.studyReadyMade")}
      </button>
      {failed && (
        <p role="alert" className="mt-3 text-sm" style={{ color: "#F87171" }}>{t("onboarding.demoFailed")}</p>
      )}
    </>
  );
}
