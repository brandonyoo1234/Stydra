"use client";

import { supabase } from "@/lib/supabase";
import { readOutbox, withQueuedRatings } from "@/lib/rating-outbox";
import { sharedGetUser } from "@/lib/shared-user";
import { fetchAllRows } from "@/lib/paged";
import { readExamDates } from "@/lib/exam-dates";
import { flattenCards, ratedCardsByPack } from "@/lib/review-queue";
import { readStudyPacks } from "@/lib/study-packs";
import { isSessionOutage } from "@/lib/supabase-errors";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { SessionNavLink } from "@/components/SessionNavLink";
import { ReviewSession, useSessionWarnings, type SessionCard } from "@/components/ReviewSession";
import { retired } from "@/lib/review-session";
import { weakSpotsTitle } from "@/lib/weak-spots-title";
import { hasRatedCard, weakSpotsDoor, weakSpotsEmpty } from "@/lib/weak-spots-empty";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";


import { type Flashcard } from "@/lib/pack-shape";
import { toEase, type Ease } from "@/lib/spaced-repetition";
import { Icon } from "@/components/Icon";
type Pack = { id: number; title: string; flashcards: Flashcard[] };
// `ease` is read back and `ratedCardsByPack` decides what a weak card is, for
// this screen and for the dashboard button that opens it. The read is every
// rating of the account, as /review and the dashboard read them, and no longer
// only the hard ones: with those alone an empty list could not tell a student
// who has cleared it from an account that has never rated a card, and both
// were told how the feature works. See lib/weak-spots-empty.ts.
// `next_review` rides along into the queue so the session grades with it: these
// cards were rated hard and are usually due tomorrow, and an Easy on one now is
// the early success `gradeCard` holds rather than climbs (see `gradeQueuedCard`).
type CardProgress = {
  pack_id: number;
  card_index: number;
  review_count: number;
  next_review: string | null;
  ease: Ease | null;
};

export default function WeakSpotsPage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<SessionCard[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  // Whether this account has rated any card a pack still holds: what tells a
  // student who cleared the list from one who never had one. See
  // lib/weak-spots-empty.ts.
  const [rated, setRated] = useState(false);
  // How many packs the account holds, owned or joined; `null` until they have
  // been read. Zero is what turns the empty list's bright button from Daily
  // Review to making a pack. See `weakSpotsDoor`.
  const [packCount, setPackCount] = useState<number | null>(null);
  // Pack -> exam date, for the clamp in `gradeCard`. Its own state and not
  // part of `loadFailed`: see `readExamDates`.
  const [examDates, setExamDates] = useState<ReadonlyMap<number, string>>(new Map());
  const [reloadKey, setReloadKey] = useState(0);
  // Held here rather than inside the session, because the Retry below is
  // what destroys the session. See `useSessionWarnings`.
  const warnings = useSessionWarnings();

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // The spinner did clear here, but on a failed session read the screen
      // then said the student has no weak spots — congratulating them on an
      // outage. Signed out is the gate's job and still says nothing.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[weak-spots] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      // What a review done offline is still waiting to send, as it stood
      // before the rows below were asked for. See `withQueuedRatings` below.
      const waiting = readOutbox(userData.user.id);
      const [packsRes, progressRes, exams] = await Promise.all([
        // Owned packs and joined ones — see lib/study-packs.ts. A weak card is
        // a rating joined to the pack that holds it, and the ratings below are
        // read for the whole account, so filtering this side to `user_id` meant
        // every card a student had rated Hard in a pack somebody shared with
        // them was missing from the one list they came here for.
        //
        // Paged like the ratings beside it, for the same reason: a pack past
        // the 1000-row cut-off takes its weak cards off this list without a word.
        readStudyPacks(supabase, userData.user.id),
        fetchAllRows<CardProgress>(() =>
          supabase.from("card_progress")
            .select("pack_id, card_index, review_count, next_review, ease")
            .eq("user_id", userData.user.id), "id",
        ),
        // Last, and unlike the two above it this one cannot fail the load.
        // A missing exam date costs a longer interval on cards that are on the
        // list either way; it does not make the list wrong. `readExamDates`
        // answers an empty Map rather than rejecting, which also keeps a
        // dropped connection here from taking the whole `Promise.all` down.
        readExamDates(supabase, userData.user.id),
      ]);
      if (!alive) return;

      setExamDates(exams);

      // A failed read is an empty queue, and an empty queue here reads as
      // "no weak spots" — congratulating a student for having fixed nothing,
      // about the cards they got wrong, which is the list they came to see.
      setLoadFailed(!!packsRes.error || !packsRes.complete || !progressRes.complete);

      const packs = packsRes.rows as Pack[];
      // Narrowed at the read like every other screen that takes `ease` back
      // out of the column: `ratedCardsByPack` compares against an `Ease`, not
      // against a string.
      //
      // Then as the outbox will leave them (lib/rating-outbox.ts): a card rated
      // Good or Easy in a tunnel still has its Forgot row until the flush lands,
      // and was listed here to be done again; one rated Forgot there with no
      // such row was missing. `ratedCardsByPack` keeps the rows that say hard,
      // so an entry that says otherwise takes its card off the list. Both
      // boxes, the one from before the read and the one as it stands, for the
      // reason given at /review's deal.
      const progress = withQueuedRatings(
        progressRes.rows.map((row) => ({ ...row, ease: toEase(row.ease) })),
        waiting,
        readOutbox(userData.user.id),
      );

      // Through the same function the dashboard's "Practice N weak spots"
      // button counts, so this page cannot hold a different list from the one
      // that was advertised to open it. One entry per card —
      // db/one-row-per-key.sql has been applied and stops a new duplicate on
      // (user, pack, card), but this page runs against whatever database it is
      // served from, and a duplicate row is the same weak card asked twice in a
      // row — and every card is one a pack still holds with both sides to ask
      // with.
      //
      // `isNew` comes back false for all of them: every card here came from a
      // progress row, so the rating updates that row and never inserts.
      const weak: SessionCard[] = flattenCards(ratedCardsByPack(packs, progress, "hard"));

      // Shuffle so you don't memorise the order
      for (let i = weak.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [weak[i], weak[j]] = [weak[j], weak[i]];
      }

      setQueue(weak);
      setRated(hasRatedCard(packs, progress));
      setPackCount(packs.length);
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[weak-spots] couldn't load the journal:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  // Same retry as every other screen that can fail to load: clear the banner,
  // put the spinner back, and run the effect again.
  const retry = () => {
    setLoadFailed(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  // A student who has rated cards and has none on the list is told that, not
  // how the feature works. Both sentences name the rating, once or twice, and
  // both are drawn through the one split that keeps the word red. A failed
  // load is neither student: `empty` below draws the could-not-load screen
  // for it and this panel is never shown.
  const cleared = weakSpotsEmpty({ failed: loadFailed, rated }) === "cleared";
  // With no pack there is nothing for Daily Review to deal: it offers the
  // dashboard, whose quick action leads back here. The bright button then
  // goes to the one screen that makes a pack, under the words the quiz
  // picker already uses for the same door.
  const door = weakSpotsDoor({ failed: loadFailed, packs: packCount });
  const emptyState = (
    <div className="panel mt-12 p-6">
      <h1 className="font-semibold font-display text-2xl sm:text-3xl">{t("weakSpots.noWeakSpots")}</h1>
      <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>
        {t(cleared ? "weakSpots.clearedSub" : "weakSpots.noWeakSpotsSub")
          .split(/(\{hard\})/)
          .map((part, i) => (part === "{hard}" ? <span key={i} style={{ color: "#F87171" }}>{t("weakSpots.hard")}</span> : <span key={i}>{part}</span>))}
      </p>
      <div className="mt-6 flex flex-col sm:flex-row gap-3">
        {door === "upload" ? (
          <Link href="/upload" className="btn-glow min-h-11 text-sm px-5 py-2.5"
            >{t("quiz.noPacksCta")}</Link>
        ) : (
          <Link href="/review" className="btn-glow min-h-11 text-sm px-5 py-2.5"
            >{t("weakSpots.goToReview")}</Link>
        )}
        <Link href="/dashboard" className="btn-ghost min-h-11 text-sm px-5 py-2.5"
          >{t("weakSpots.backToDashboard")}</Link>
      </div>
    </div>
  );

  /*
   * What this list is, said above the card being asked.
   *
   * Handed to the session rather than drawn around it: it is a claim about a
   * queue that is being emptied, and the page never learns that the session
   * ended. Sitting out here, gated on the load-time `queue.length`, it stayed
   * on screen over the summary — "12 cards you've marked Hard" directly above
   * "you retired 12 from your weak spots", which reads as the work not having
   * taken. `/review` makes no standing claim of this kind and had nothing to
   * contradict.
   */
  const journalBanner = (
    <div className="mb-5 rounded-xl p-4 flex items-start gap-3"
      style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171" }}>
      <Icon name="target" size={20} className="shrink-0" style={{ color: S.primary }} />
      <div>
        <p className="text-sm font-semibold" style={{ color: "#F87171" }}>{t("weakSpots.mistakeJournal")}</p>
        <p className="text-xs mt-0.5 tnum" style={{ color: S.muted }}>
          {t("weakSpots.journalSub", { count: queue.length })}
        </p>
      </div>
    </div>
  );

  /*
   * Everything said above the card, in one slot.
   *
   * The load failure is the same kind of claim as the journal line under it —
   * about the queue, true only while the queue is on screen — and it was drawn
   * around the session for the same reason and with the same result: "We
   * couldn't load this" standing over "Weak spots crushed 💪". Its retry was
   * the worse half, because pressing it there throws the summary away and
   * starts the session again.
   *
   * The `queue.length > 0` it used to carry is now the slot's own meaning: the
   * session draws nothing until it has a card, and an empty queue gets `empty`.
   */
  const sessionBanner = (
    <>
      {loadFailed && <LoadFailed onRetry={retry} />}
      {journalBanner}
    </>
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <SessionNavLink href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={36} />
          <span className="truncate text-lg sm:text-xl font-semibold tracking-tight">Stydra</span>
        </SessionNavLink>
        <SessionNavLink href="/dashboard" className="btn-ghost text-sm px-4 py-2"
          >{t("review.dashboardNav")}</SessionNavLink>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-2xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {/* Nothing is drawn around the session: the session is the only thing
            that knows when it ended, so anything out here outlives it. In place
            of the trophy when nothing arrived, though — "no weak spots" is a
            claim about data we don't have.

            `queueIncomplete` carries the load failure past the point where the
            banner comes down. A journal built from the pages that did arrive
            is one a student can work to the end of, and working to the end of
            it printed "Weak spots crushed 💪" over the entries that were never
            fetched — the same screen, one summary later, telling them the list
            is clear while the list still has things in it. */}
        {/* `retired`, not `easy`: this list is every card whose last rating was
            Hard, so Medium takes one off it exactly as Easy does. The summary
            used to report `easy`, and told a student who rated eight cards
            Medium that they had retired none of them — over a journal that
            was, by then, empty. */}
        <ReviewSession
          userId={userId}
          cards={queue}
          title={t("weakSpots.mistakeJournal")}
          completionIcon="barbell"
          completionTitle={(s) => weakSpotsTitle(s, t)}
          completionSubtitle={(s) => t("weakSpots.crushedSub", { rated: s.rated, retired: retired(s) })}
          // The same count the sentence above carries, on the tile under it:
          // the default tile is Easy presses over "mastered", and it printed
          // "0 mastered" beneath "retired 2" for two cards rated Got it.
          secondTile={(s) => ({ value: retired(s), label: t("weakSpots.clearedTile") })}
          empty={loadFailed ? <LoadFailed onRetry={retry} /> : emptyState}
          banner={sessionBanner}
          queueIncomplete={loadFailed}
          warnings={warnings}
          examDates={examDates}
        />
      </main>
    </div>
  );
}
