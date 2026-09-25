"use client";

import { getAuthHeaders } from "@/lib/supabase";
import Link from "next/link";
import { useState, useEffect, use, useCallback } from "react";
import { useRouter } from "next/navigation";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readApi } from "@/lib/api-response";
import { fetchWithDeadline, thrownMessageKey } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { backToAppHref } from "@/lib/protected-routes";
import { signInHref } from "@/lib/safe-path";
import { signupPath } from "@/lib/auth-intent";
import { type Flashcard } from "@/lib/pack-shape";
import { loadFailure, loadFailureView, routeJoinFailure } from "@/lib/invite-join";
import { type Standing } from "@/lib/invite-standing";
import { packName } from "@/lib/pack-name";
import { Icon } from "@/components/Icon";
import { useFunnelOnce } from "@/lib/use-funnel";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * What /api/invite/[token] answers with.
 *
 * The page used to read `pack_invites` itself and embed `packs(...)` — which
 * came back null under RLS for exactly the person an invite is for, because a
 * pack is readable by its owner and its members and an invitee is neither yet.
 * The invite loop has never worked from the outside. It's a server read now.
 */
type InviteInfo = {
  packId: number;
  title: string;
  cardCount: number;
  /**
   * The opening of the pack, capped by the route — see PREVIEW_CARDS there.
   *
   * Optional because a page can outlive the deployment that answered it: a tab
   * opened before this field existed, or a client transition landing on an
   * older instance, gets a body without it. Absent means "nothing to show", not
   * "an empty pack", and the panel simply doesn't draw — the same direction
   * SharePackView falls in, where a missing field costs a panel and never
   * invents one. `?? []` at the point of use rather than a default here,
   * because a default would make an absent field indistinguishable from a pack
   * whose every card was unreadable, and those deserve the same screen but for
   * different reasons.
   */
  previewCards?: Flashcard[];
  /**
   * Where this reader already stands with the pack — and "we couldn't find
   * out" is one of the four answers. The two panels below claim the reader has
   * the pack already, so each is drawn only for the value that says so; any
   * other answer, including a body this page can't read, falls through to the
   * button, which claims nothing. See lib/invite-standing.ts.
   */
  standing: Standing;
};

/**
 * Keyed on the token, so a second link is a second screen.
 *
 * Every piece of state below is about one invitation — the pack it names, the
 * error the load settled on, whether this reader already joined. React reuses a
 * component across a route change when the element type is the same, so without
 * the key a client transition from one invite link to another would run the load
 * again while the previous invitation was still on screen, and the reader would
 * see one pack's title above the other's Join button. `/pack/[id]` and
 * `/quiz/[id]` are keyed for the same reason. See tests/route-state-reset.test.ts.
 */
export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return <InviteScreen key={token} token={token} />;
}

function InviteScreen({ token }: { token: string }) {
  const leaveSignal = useLeaveSignal();
  const router = useRouter();
  const { t, locale } = useI18n();

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  // The key, not the sentence. Holding the translated string meant `t` had to
  // be a dependency of the load effect, so changing language mid-invite
  // refetched the invite and re-read the session to say the same thing again.
  //
  // Two of them, because there are two failures and only one of them is the
  // end of the invitation — see lib/invite-join.ts. The load's error *is* the
  // screen; the press's is a line under the button that failed, and the
  // invitation it was for stays where it is.
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [joinErrorKey, setJoinErrorKey] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  // Bumped by the retry, and the load effect's only other dependency that can
  // change. A load that failed on a deadline or a 502 has nothing wrong with
  // its link, so running the same request again is the whole fix — and until
  // there was a control for it the only way to make it happen was knowing to
  // reload a page that had just called the link invalid.
  const [attempt, setAttempt] = useState(0);

  const authHeaders = useCallback(async () => {
    const headers = await getAuthHeaders();
    // One read for both jobs: the header is the session. Asking auth a second
    // time to find out whether someone is signed in is a round trip for an
    // answer already in hand.
    setSignedIn(Boolean(headers.Authorization));
    return headers;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      // Both requests on this page used to reject into nothing. A classmate
      // opening the link on a phone that had just lost signal got the spinner
      // and kept it: no message, no Join button, no reason.
      try {
        const headers = await authHeaders();
        // The token is a path segment, so it gets encoded rather than trusted
        // to be URL-safe — it's whatever was in the address bar.
        const res = await fetchWithDeadline(`/api/invite/${encodeURIComponent(token)}`, {
          headers,
          signal: leaveSignal(),
        });
        const result = await readApi<InviteInfo>(res);
        if (cancelled) return;

        if (!result.ok) setErrorKey(loadFailure(result.status));
        else setInvite(result.data);
      } catch (err) {
        if (cancelled) return;
        console.error("[invite] the link never resolved:", err);
        // The shared reading of a throw, not this screen's own. Both say
        // "common.timedOut" for a deadline today; two spellings of one decision
        // is how they come to disagree, and the heading is now derived from
        // whichever key this lands on.
        setErrorKey(thrownMessageKey(err));
      }
      setLoading(false);
    }
    // The try inside covers both requests and the setLoading below it, so this
    // is the belt to that pair of braces. The rule it satisfies has no
    // exceptions on purpose — see tests/loader-crash.test.ts.
    load().catch((err) => {
      if (cancelled) return;
      console.error("[invite] the link never resolved:", err);
      setErrorKey("common.error");
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [token, attempt, authHeaders, leaveSignal]);

  /**
   * Ask again. The spinner goes back up, so a press that is still in flight
   * looks like one, and the sentence it replaces is cleared first — otherwise
   * the failure from the attempt before sits over a load that is under way.
   */
  function retryLoad() {
    setErrorKey(null);
    setLoading(true);
    setAttempt((n) => n + 1);
  }

  /**
   * Join, for a reader who is signed in. The signed-out reader never gets here.
   *
   * This used to open with `if (!signedIn) router.push(signInHref(...))`: the
   * one button on the screen sent a stranger to "Welcome back" and asked them
   * for a password they had never set. The destination was wrong — being
   * invited is what having no account looks like — but so was the shape. The
   * fix is not the same push with the signup mark on it: a handler that decides
   * for itself which of /auth's two jobs this reader came for is the app making
   * a claim about somebody who pressed nothing that said so, and it would be
   * wrong for every classmate in the group chat who does have an account.
   *
   * So the signed-out half of this screen is a link now, with its own label,
   * and the mark rides on a destination whose words the reader read first.
   * tests/auth-label-matches-intent.test.ts holds both halves of that rule.
   */
  async function joinPack() {
    if (!invite) return;
    // Whatever the last press said is about the last press.
    setJoinErrorKey(null);
    setJoining(true);

    // Expiry is re-checked by the route on the way in, not here: a page left
    // open past its expiry had a working Join button, and the clock this
    // decision hangs on shouldn't be the visitor's.
    try {
      const res = await fetchWithDeadline(`/api/invite/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: await authHeaders(),
      });
      const result = await readApi<{ packId: number }>(res);

      if (!result.ok) {
        if (result.status === 401) {
          // The session expired between load and click. Unmarked `signInHref`
          // and not `signupPath`, and this is the one place on the screen where
          // that is the right way round: a session that lapsed is evidence of
          // an account, so the signup form would greet this reader with "Create
          // your account" and then reject their own address as already taken.
          // A navigation the app performs still may not claim otherwise — see
          // the note on joinPack. Encoded, as above.
          router.push(signInHref(`/invite/${encodeURIComponent(token)}`));
          return;
        }
        // Which of the two states this failure belongs in is not decided here:
        // fatal means the invitation is over — the link expired or stopped
        // existing while this page was open — and only then does the screen
        // become the message. Anything else leaves the invitation and the
        // button, because pressing it again is the retry.
        routeJoinFailure(result.status, setErrorKey, setJoinErrorKey);
        return;
      }
      router.push(`/pack/${result.data.packId}`);
    } catch (err) {
      // Without this the Join button stayed disabled and said nothing, on the
      // one screen whose entire job is one press. A thrown request is always
      // the retryable kind: nothing about the invitation changed, the phone's
      // connection did.
      console.error("[invite] the join request never got an answer:", err);
      setJoinErrorKey(thrownMessageKey(err));
    } finally {
      setJoining(false);
    }
  }

  // The heading and whether there is anything to press, both read off the
  // sentence rather than decided here — see lib/invite-join.ts. Deciding it at
  // the point of drawing it is what put "Invalid invite" over a thirty-second
  // deadline of ours.
  const failure = errorKey ? loadFailureView(errorKey) : null;

  // The opening of the pack, and what is left behind it. Both derived rather
  // than held: how much of a pack a link holder is shown is the route's
  // decision, and this screen's only job is to say honestly what it was handed
  // and what it wasn't. `Math.max` because the two numbers come from one row
  // but not from one expression — the count is the stored array's length and
  // the sample is what survived being read as cards, so a pack of three cards
  // with one unreadable shows two and has one left, while a body from before
  // this field existed shows none and has all of them.
  const preview = invite?.previewCards ?? [];
  const restCount = invite ? Math.max(0, invite.cardCount - preview.length) : 0;
  // The two panels below that claim the reader already has this pack are drawn
  // for exactly these two answers, and the line selling the rest of it is for
  // everyone else. "Joining gives you the whole pack" reads as a bug to the
  // person who made the pack, and as an offer of something they already have
  // to the classmate who joined last week. The sample above it is still worth
  // drawing for both — it is how either of them confirms which pack this link
  // is, which is the one thing a bare title has never settled.
  const alreadyIn = invite?.standing === "owner" || invite?.standing === "member";

  // The arrival, which this screen never reported. Nothing here wrote to
  // funnel_events, and an untagged link records no first touch, so the one URL
  // whose job is turning one account into two was the one the log could not
  // see. Counted on the render that settled the load — a mount still spinning
  // has not arrived at anything — and once per mount, which is once per token
  // because of the key above. A retry that succeeds after a failed load is not
  // a second arrival, so the row keeps the first answer.
  //
  // Not for the owner or a member: they opened a link to a pack they already
  // have, and that is not an invitation working. The same `alreadyIn` the
  // panels are drawn from, so the count and the screen can't disagree about
  // who was invited.
  //
  // The label says what they arrived at, read off the load's own verdict
  // rather than re-decided here: `retryable` false is the page saying the link
  // itself is dead (expired, or never resolved), and any other failure is ours
  // — the reader got here and we couldn't show them the invite. `refusalCode`
  // is the column that carries what a row is about; see lib/funnel.ts. `path`
  // is already /invite/* by the time it is sent. First-party only: `page_view`
  // has no Meta name.
  const arrival = invite ? "invite_live" : failure && !failure.retryable ? "invite_dead" : "invite_unreached";
  useFunnelOnce("page_view", !loading && !alreadyIn, { locale, refusalCode: arrival });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-lg items-center justify-between px-6 py-5">
        <Link href="/" className="relative tap tap-tall flex min-w-0 items-center gap-2">
          <NavLogo size={32} />
          <span className="truncate text-lg font-semibold tracking-tight">Stydra</span>
        </Link>
        {!signedIn && (
          // The redirect, like the two automatic pushes above: signing in from
          // here used to land on the homepage, with the invite they were
          // reading about nowhere in sight.
          <Link href={signInHref(`/invite/${encodeURIComponent(token)}`)} className="relative tap text-sm font-medium" style={{ color: S.accent }}>{t("common.signIn")}</Link>
        )}
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-lg px-6 pb-24 pt-8">
        {errorKey && failure ? (
          <div className="panel mt-16 p-8 text-center sm:p-10">
            <Icon name="link" size={28} weight={2} className="mb-4 mx-auto" style={{ color: S.primary }} />
            <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }}>
              {/* "Invalid invite" over "something went wrong" sends someone
                  back to whoever invited them to argue about a link that's
                  fine. The heading has to agree with the sentence under it, so
                  the sentence is what chooses it. */}
              {t(failure.title)}
            </h1>
            {/* role="alert" — this used to be a screen you only ever arrived
                at, so the page load announced itself. With a Retry beside it
                the same screen can be replaced in place by the same sentence a
                second time, and without a live region a reader hears nothing
                back from the press. */}
            <p role="alert" className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>{t(errorKey)}</p>
            <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              {/* First, and the primary of the two, whenever the link isn't
                  what went wrong. Everything this screen can fail at except an
                  expired or malformed token is a second request away from
                  working, and there was nothing here to make one with. */}
              {failure.retryable && (
                <button onClick={retryLoad}
                  className="btn-glow inline-flex items-center justify-center px-5 py-2.5 text-sm">
                  {t("common.retry")}
                </button>
              )}
              {/* The other way out, and it said "Go to dashboard" to the one
                  person an invite link is for: a classmate who has no account,
                  because that is what being invited means. The gate bounces
                  /dashboard to /auth, so a dead link handed them a sign-up form
                  as the sole way out — and `signedIn` was sitting right here,
                  already read, unasked. Outlined once there is a retry above
                  it, so the two controls don't ask for the same press. */}
              <Link href={backToAppHref(signedIn)}
                className={`${failure.retryable ? "btn-ghost" : "btn-glow"} inline-flex items-center justify-center px-5 py-2.5 text-sm`}>
                {signedIn ? t("invite.goToDashboard") : t("common.backHome")}
              </Link>
            </div>
          </div>
        ) : invite ? (
          <div className="mt-8 text-center">
            <Icon name="book" size={28} weight={2} className="mb-4 mx-auto" style={{ color: S.primary }} />
            <p className="label mb-2">{t("invite.invitedToStudy")}</p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: S.text }}>
              {packName(invite.title, t("upload.untitledPack"))}
            </h1>
            <p className="mt-2 text-sm tnum" style={{ color: S.muted }}>
              {t("invite.meta", { count: invite.cardCount })}
            </p>

            {/* What used to be here was four ticks: full access, your own
                progress, AI quiz mode, synced updates. Every one of them true,
                and all four of them a promise made by the party asking for the
                signup — which is the one party whose word a stranger has no
                reason to take. The pack itself is the only evidence on this
                page that isn't ours, and it was sitting one column away in a
                read the route was already making.

                So: the first few cards, as they are, question and answer both.
                A reader who recognises the subject knows in one glance whether
                this is their module or somebody else's, and a reader who
                doesn't has learned something before being asked for anything.
                The claim under it is the four ticks compressed to one line,
                which is the right weight for a claim once there is proof above
                it.

                Drawn only when there is something to draw. A pack whose cards
                the route couldn't read, and a body from a deployment that
                didn't send them, both land here with an empty list and get the
                page as it was — a title, a count and a button — rather than an
                empty panel headed "The first 0 cards". */}
            {preview.length > 0 && (
              <div className="panel rows mt-8 p-5 text-left">
                <p className="label pb-3">{t("invite.previewCount", { count: preview.length })}</p>
                {preview.map((card, index) => (
                  // Keyed by position, like the shared pack view: these cards
                  // are a fixed slice that arrives once and never reorders, so
                  // the index is the identity. Nothing here is editable and
                  // nothing is removed from the middle.
                  <div key={index} className="py-3">
                    <p className="text-sm font-medium" style={{ color: S.text }}>{card.question}</p>
                    <p className="mt-1.5 text-sm leading-relaxed" style={{ color: S.prose }}>
                      {/* Labelled, because a question and an answer set in the
                          same block are two sentences until something says
                          which is which — and on a pack in a language the
                          reader is still learning, that is not obvious. The
                          answer is shown rather than hidden behind a tap: this
                          is not the study screen, and a card the reader has to
                          work for is not evidence. */}
                      <span className="label mr-2">{t("pack.answer")}</span>
                      {card.answer}
                    </p>
                  </div>
                ))}
                {restCount > 0 && (
                  <p className="pt-3 text-xs tnum" style={{ color: S.muted }}>
                    {t("invite.previewMore", { count: restCount })}
                  </p>
                )}
              </div>
            )}

            {!alreadyIn && (
              <p className="mx-auto mt-6 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
                {t("invite.previewRest")}
              </p>
            )}

            {invite.standing === "owner" ? (
              <div className="mt-6 rounded-xl p-4" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
                <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.ownPack")}</p>
                <Link href={`/pack/${invite.packId}`} className="relative tap mt-2 inline-flex text-sm underline" style={{ color: S.accent }}>
                  {t("invite.openPack")}
                </Link>
              </div>
            ) : invite.standing === "member" ? (
              <div className="mt-6 space-y-3">
                <div className="rounded-xl p-4" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
                  <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.alreadyAccess")}</p>
                </div>
                <Link href={`/pack/${invite.packId}`}
                  className="btn-glow flex items-center justify-center px-5 py-3 text-sm">
                  {t("invite.openPack")}
                </Link>
              </div>
            ) : !signedIn ? (
              <div className="mt-6 space-y-3">
                {/* A link, not a button that decides. Being invited is what
                    having no account looks like — this reader heard of Stydra
                    ninety seconds ago in a group chat — so the offer is an
                    account, and `signupPath` carries the `?mode=signup` mark
                    that opens /auth as the form that makes one rather than as
                    "Welcome back", which is the wrong greeting for the only
                    person an invite link is ever for.

                    The mark rides on a destination the reader can read the
                    label of, which is the whole reason this is an anchor. A
                    press on a word that says "Create a free account" is the
                    reader saying they have none; the same jump made by a
                    handler under a word that said "Join" would be the app
                    deciding that on their behalf, and it would be wrong for
                    every classmate in the group who already has one.

                    The segment is encoded, for the same reason the two requests
                    above encode it: the token is whatever was in the address
                    bar, and a `#` in it survives the query string only to
                    truncate the path again on the way back — landing the reader
                    on a different invite, or on none, having done what we
                    asked. */}
                <Link href={signupPath(`/invite/${encodeURIComponent(token)}`)}
                  className="btn-glow flex items-center justify-center px-5 py-3 text-sm">
                  {t("invite.joinFree")}
                </Link>
                <p className="text-xs text-center" style={{ color: S.muted }}>
                  {t("invite.redirectNote")}
                </p>
                {/* The other door, and it has to be visible without being the
                    offer. The link above says "create an account", which is
                    right for nearly everyone who opens an invite and wrong for
                    the member of the same study group who already has one — and
                    they had no way through this screen that didn't start by
                    telling them to sign up. Unmarked `signInHref`, so it lands
                    on "Welcome back" and comes back here; `auth.haveAccount` is
                    the sentence /auth already uses for this exact swap, in all
                    ten languages, rather than an eleventh way of saying it. The
                    nav carries the same link — this one is here because a reader
                    who has just decided is looking at the button, not at the top
                    of the page. */}
                <p className="text-xs text-center">
                  <Link href={signInHref(`/invite/${encodeURIComponent(token)}`)}
                    className="relative tap underline" style={{ color: S.accent }}>
                    {t("auth.haveAccount")}
                  </Link>
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                {/* "Join pack" is a claim that the reader is not in this pack,
                    and it may only be made when the route actually found that
                    out. When it didn't, the label is the one that is true
                    whichever of the three worlds this is: pressing it POSTs the
                    token, which joins an outsider, no-ops for the owner and
                    lands on the unique violation the route already reads as
                    success for a member — and then opens the pack either way. */}
                <button onClick={joinPack} disabled={joining}
                  className="btn-glow w-full px-5 py-3 text-sm disabled:opacity-60">
                  {joining
                    ? t("invite.joining")
                    : invite.standing === "outsider"
                      ? t("invite.joinPack")
                      : t("invite.openPack")}
                </button>
                {joinErrorKey && (
                  // role="alert" — nothing here moves focus and the button
                  // doesn't move, so without it a screen reader gets no word
                  // that the press did anything at all. common.error already
                  // ends "Please try again", which is exactly what the button
                  // above it is still there for.
                  <p role="alert" className="text-sm text-center" style={{ color: "#F87171" }}>
                    {t(joinErrorKey)}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
