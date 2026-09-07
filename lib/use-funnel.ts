"use client";

import { useEffect, useRef, useState } from "react";
import { track } from "./pixel-boot";
import { onConsentChange, readConsent } from "./funnel";
import type { FunnelEvent, FunnelPayload } from "./funnel";

/**
 * Report one funnel event the first time a screen means it, and never again.
 *
 * Every "this was shown" event in this app is a denominator — the number a
 * conversion rate is divided by — and a denominator that counts twice is worse
 * than no denominator at all, because it looks like an answer. Three separate
 * things would double one of these without this guard: React's StrictMode
 * mounts every component twice in development, a re-render with a changed
 * dependency re-runs an effect, and a screen that reveals a wall after a state
 * change renders it many times over.
 *
 * So the latch is a ref rather than a dependency array. `when` is what the
 * screen already computed to decide whether to draw the thing — the wall's own
 * condition, the nudge's own `nudgeShows` — so the event fires on the render
 * that shows it, not on the mount that might.
 *
 * The latch is set on a send that *happened*, not on one that was attempted.
 * That distinction is worth a paragraph, because it used to cost the campaign
 * its own optimisation event: `track` reports nothing at all while
 * `readConsent()` is "pending", which is the state every unanswered EEA and UK
 * visitor is in from the moment they land until the moment they tap the strip
 * in components/ConsentStrip.tsx. Latching before that check burned the event
 * on a call that did nothing, so a visitor who then said *yes* had already
 * permanently lost their `view_content` — and their `lead` too, if the demo
 * finished before they got to the bar, which for a non-modal bottom strip is
 * the usual order. Accepting recovers Meta's own PageView and nothing else.
 *
 * Hence the consent read here, and the subscription under it. The read is not
 * a duplicate of the gate inside `track`: consent is the only condition under
 * which `track` writes nothing anywhere — the first-party log is otherwise
 * unconditional — so it is exactly the condition this latch must not fire on.
 * The subscription is what re-arms the effect when the answer lands, since
 * nothing else in the tree re-renders because a cookie was written.
 *
 * A visitor who was consented all along never sees any of this: the read
 * answers "granted" on the first effect, the ref latches, and the listener
 * fires for no one, because `setConsent` only ever runs for the visitor who
 * was asked.
 */
export function useFunnelOnce(
  event: FunnelEvent,
  when: boolean = true,
  extra: Omit<FunnelPayload, "event"> = {},
): void {
  const fired = useRef(false);
  // A counter and not a boolean: the answer can go "pending" → "denied" today
  // and nothing more, but a counter is correct for any sequence of answers and
  // costs the same. It is only ever read as "something changed, look again".
  const [answered, setAnswered] = useState(0);
  useEffect(() => onConsentChange(() => setAnswered((n) => n + 1)), []);
  useEffect(() => {
    if (!when || fired.current) return;
    // Deliberately before the latch. See the note above: a "pending" visitor
    // is one whose event has not been reported and still can be.
    if (readConsent() !== "granted") return;
    fired.current = true;
    track(event, extra);
    // `extra` is a fresh object on every render, so this effect re-runs on
    // every render and returns on the first line of it. That is deliberate:
    // the alternative is a caller who has to memoise a payload in order to be
    // counted correctly, and a caller who forgets is a double-counted
    // denominator that reads like an answer. The latch is the guard; the
    // dependency list is just honest about what the effect reads.
  }, [event, when, extra, answered]);
}

/**
 * The same re-arm, for a claim a screen makes by hand.
 *
 * `useFunnelOnce` covers the events a render means. /try's `lead` is not one
 * of those: it is claimed at the end of a stream, from inside a callback, and
 * it is the single event this campaign optimises on. An EEA visitor who lets
 * the demo finish before answering the strip — which a non-modal bottom bar
 * makes the normal order, not the unlucky one — had that claim swallowed by a
 * `track` that reported nothing, and their yes came too late to matter.
 *
 * So the screen keeps its own "still owed" flag and hands the replay here.
 * `run` is called only on a change to "granted", and only the screen knows
 * whether anything is actually owed — this hook deliberately holds no idea of
 * what the claim is, so it cannot fire one twice on its own.
 *
 * The callback is held in a ref and refreshed every render, so the closure
 * that finally runs reads today's props rather than the ones that were on
 * screen at mount, and the subscription itself is made once.
 */
export function useConsentReplay(run: () => void): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(
    () =>
      onConsentChange(() => {
        if (readConsent() === "granted") latest.current();
      }),
    [],
  );
}
