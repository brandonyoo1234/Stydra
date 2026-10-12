"use client";

import Link from "next/link";
import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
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
import { ModelProse } from "@/components/ModelProse";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useSingleFlight } from "@/lib/single-flight";
import { addressCarriesSignIn, authHint, readerBeforeAsking, subscribeAuthHint } from "@/lib/auth-hint";
import { DEAD_INVITE_TRY, failureDoors, keepsInvitation, needsOwnRead, startFrom, type InviteInitial } from "./first-paint";
import { claimAutoJoin, hasJoinIntent, releaseAutoJoin, wantsAutoJoin, withJoinIntent, withoutJoinIntent } from "./join-intent";
import { inviteCounts } from "./invite-counts";
import { fpText, settleFirstPaint } from "@/lib/i18n/first-paint";

/**
 * The auth SDK, fetched when a reader with a session needs it and not before.
 *
 * It used to be a static import at the top of this file, which put supabase-js
 * in the scripts every visitor downloads before the page can respond — and the
 * visitor an invite link is for is signed out, has no session to read, and
 * (now that the server sends the invitation) has no request to make with one.
 * A dynamic import is its own chunk (node_modules/next/dist/docs/01-app/
 * 02-guides/lazy-loading.md), so that reader never fetches it at all.
 * tests/invite-first-paint.test.ts holds the static import out.
 */
const loadSupabase = () => import("@/lib/supabase");

/**
 * Where an account made from an invitation says it came from.
 *
 * On the /auth hop and not on the way back, for the reason
 * app/share/[share_id]/SharePackView.tsx gives at SHARE_SIGNUP_TAG:
 * `signup_utm_source` is written from the first touch at the moment the account
 * is created, which is before the reader is sent anywhere. Only on the door
 * that offers an account — the other one's label says the reader has one.
 * It names the kind of link and nothing about this one: the token is the
 * credential, and it goes in no event and no tag.
 */
const INVITE_SIGNUP_TAG = "utm_source=share&utm_medium=invite_signup";

/**
 * May this reader be signed in? — from storage, with no request.
 *
 * True when a session token is stored, or when the address is carrying a
 * sign-in the client has yet to finish (see `addressCarriesSignIn` for why
 * "nothing in storage" is the wrong answer for exactly that visitor). It is a
 * guess in one direction only: a stored token may be expired, and the route is
 * what says so. "No token" is not a guess — there is no session to send.
 */
function readerHere(): boolean | null {
  return authHint() === "in" || addressCarriesSignIn();
}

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
  /**
   * Absent on the invitation the server rendered, along with `standing`: that
   * read is the anonymous one, and neither is the page's to print for a reader
   * nobody has identified. Both arrive with the reader's own read, and the two
   * panels that link to the pack are drawn only for a standing that came with
   * an id.
   */
  packId?: number;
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
  standing?: Standing;
};

/**
 * The invite screen: drawn on the server from what ./page.tsx read, and taken
 * over here.
 *
 * Keyed on the token by the page that renders it, so a second link is a second
 * screen — every piece of state below is about one invitation. See ./page.tsx
 * and tests/route-state-reset.test.ts.
 *
 * `initial` is the server's anonymous read. For the reader this page exists for
 * — signed out, holding a good link — it is the whole screen: the title, the
 * cards and the two doors are in the HTML, nothing is requested and the auth
 * SDK is never loaded. A reader who may be signed in gets the same HTML and
 * then one request of their own, because where they stand with the pack is an
 * answer the route gives to a session. See ./first-paint.ts.
 */
export default function InviteScreen({ token, initial }: { token: string; initial: InviteInitial }) {
  const leaveSignal = useLeaveSignal();
  const router = useRouter();
  const { t, locale, ready } = useI18n();

  const [invite, setInvite] = useState<InviteInfo | null>(() => startFrom(initial).invite);
  const [joining, setJoining] = useState(false);
  // The key, not the sentence. Holding the translated string meant `t` had to
  // be a dependency of the load effect, so changing language mid-invite
  // refetched the invite and re-read the session to say the same thing again.
  //
  // Two of them, because there are two failures and only one of them is the
  // end of the invitation — see lib/invite-join.ts. The load's error *is* the
  // screen; the press's is a line under the button that failed, and the
  // invitation it was for stays where it is.
  const [errorKey, setErrorKey] = useState<string | null>(() => startFrom(initial).errorKey);
  const [joinErrorKey, setJoinErrorKey] = useState<string | null>(null);
  // Whether the session read found a token to send. Null until it has been
  // made — which, for a reader with nothing in storage, is never.
  const [verified, setVerified] = useState<boolean | null>(null);
  // The route has answered this reader's own request: `invite` now carries
  // their standing and the pack's id. The join a reader asked for before they
  // had an account waits on this — see ./join-intent.ts.
  const [answered, setAnswered] = useState(false);
  // The reader's own read has finished, whichever way it went.
  const [readDone, setReadDone] = useState(false);
  // Bumped by the retry, and the load effect's only other dependency that can
  // change. A load that failed on a deadline or a 502 has nothing wrong with
  // its link, so running the same request again is the whole fix — and until
  // there was a control for it the only way to make it happen was knowing to
  // reload a page that had just called the link invalid.
  const [attempt, setAttempt] = useState(0);

  // The guess, read the way lib/auth-hint.ts says an after-mount reader should:
  // null on the server and through hydration, so the HTML and the first client
  // render agree, then storage's answer before the browser paints again.
  const hinted = useSyncExternalStore(subscribeAuthHint, readerHere, readerBeforeAsking);
  const ownRead = needsOwnRead({ reader: hinted, initial: initial.status, attempt });
  // Who is reading, or null while that is still being found out. A reader with
  // a token is not called signed in until their own read is back: the control
  // under the invitation is a claim about them ("Join pack", "You already have
  // access"), and the half second before the route answers is not the time to
  // make one. With no read to wait for — a dead link — the guess is the answer.
  const reader: boolean | null = hinted === true ? (ownRead ? (readDone ? verified : null) : true) : hinted;
  const signedIn = reader === true;
  // Nothing to draw yet: no invitation and no verdict. Only a link the server
  // could not read starts here, and a retry returns to it.
  const loading = !invite && !errorKey;
  // What the reader arrived at is not settled until we know who they are.
  const settling = hinted === null || (ownRead && !readDone);
  // The server's invitation is on screen, and this is the first read after it.
  const held = initial.status === "ok" && attempt === 0;

  const authHeaders = useCallback(async () => {
    const { getAuthHeaders } = await loadSupabase();
    const headers = await getAuthHeaders();
    // One read for both jobs: the header is the session. Asking auth a second
    // time to find out whether someone is signed in is a round trip for an
    // answer already in hand.
    setVerified(Boolean(headers.Authorization));
    return headers;
  }, []);

  useEffect(() => {
    if (!ownRead) return;
    let cancelled = false;
    /**
     * A read that did not come back with an invitation.
     *
     * Over an invitation the server already drew, a failure of ours leaves it
     * where it is with the standing nobody learned — see `keepsInvitation`. The
     * reader was guessed signed in to be asked at all, so if the session read
     * never said otherwise the guess stands, and the button under an unknown
     * standing sorts out the rest when it is pressed.
     */
    function settle(key: string) {
      if (keepsInvitation(held, key)) {
        setInvite((was) => (was ? { ...was, standing: "unknown" } : was));
        setVerified((was) => was ?? true);
        return;
      }
      setInvite(null);
      setErrorKey(key);
    }
    async function load() {
      // Both requests on this page used to reject into nothing. A classmate
      // opening the link on a phone that had just lost signal got the spinner
      // and kept it: no message, no Join button, no reason.
      try {
        // A reader with nothing in storage has no session to send, so there is
        // no reason to fetch the SDK that reads one.
        const headers: Record<string, string> = hinted ? await authHeaders() : {};
        // The token is a path segment, so it gets encoded rather than trusted
        // to be URL-safe — it's whatever was in the address bar.
        const res = await fetchWithDeadline(`/api/invite/${encodeURIComponent(token)}`, {
          headers,
          signal: leaveSignal(),
        });
        const result = await readApi<InviteInfo>(res);
        if (cancelled) return;

        if (!result.ok) settle(loadFailure(result.status));
        else {
          setInvite(result.data);
          setAnswered(true);
        }
      } catch (err) {
        if (cancelled) return;
        console.error("[invite] the link never resolved:", err);
        // The shared reading of a throw, not this screen's own. Both say
        // "common.timedOut" for a deadline today; two spellings of one decision
        // is how they come to disagree, and the heading is now derived from
        // whichever key this lands on.
        settle(thrownMessageKey(err));
      }
      setReadDone(true);
    }
    // The try inside covers both requests and the setReadDone below it, so this
    // is the belt to that pair of braces. The rule it satisfies has no
    // exceptions on purpose — see tests/loader-crash.test.ts.
    load().catch((err) => {
      if (cancelled) return;
      console.error("[invite] the link never resolved:", err);
      settle("common.error");
      setReadDone(true);
    });
    return () => {
      cancelled = true;
    };
  }, [token, attempt, ownRead, hinted, held, authHeaders, leaveSignal]);

  /**
   * Ask again. The spinner goes back up, so a press that is still in flight
   * looks like one, and the sentence it replaces is cleared first — otherwise
   * the failure from the attempt before sits over a load that is under way.
   */
  function retryLoad() {
    setErrorKey(null);
    setReadDone(false);
    setAttempt((n) => n + 1);
  }

  /**
   * Join, for a reader who is signed in. The signed-out reader never gets here
   * by pressing — though the one who pressed "Create a free account" under the
   * invitation gets here on their return, once: see the effect below this.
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
          // The browser held a session the server no longer accepts. `signInHref`
          // and not `signupPath`: a session that lapsed is evidence of an
          // account, so the signup form would greet this reader with "Create
          // your account" and then reject their own address as already taken.
          //
          // With the join intent on the way back. This request was the join —
          // the reader pressed "Join pack", or arrived through one of the two
          // doors that say so — and it was refused for want of a session, not
          // answered. Without the intent the reader signed in, landed here and
          // was asked to press Join again. The claim an automatic join made
          // before this request is given back first, or it would refuse the
          // return it was made for; see `releaseAutoJoin`. /auth verifies a
          // session with the server before it forwards one, so a token that is
          // still refused shows the form and does not come straight back.
          // Encoded, as above.
          if (typeof invite.packId === "number") releaseAutoJoin(() => window.sessionStorage, invite.packId);
          router.push(signInHref(withJoinIntent(`/invite/${encodeURIComponent(token)}`)));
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

  /**
   * `?join=1`, read once from the address this page was opened at and then
   * taken off it — at once, not after the join; see `withoutJoinIntent`. The
   * native `replaceState` rather than `router.replace`: the router would fetch
   * this page's server render again to change nothing but the query, and Next
   * keeps its own state in step with the native call
   * (01-app/01-getting-started/04-linking-and-navigating.md).
   */
  const joinIntent = useRef<boolean | null>(null);
  const autoJoinRan = useRef(false);
  useEffect(() => {
    if (joinIntent.current !== null) return;
    const { pathname, search, hash } = window.location;
    joinIntent.current = hasJoinIntent(search);
    if (joinIntent.current) window.history.replaceState(null, "", `${pathname}${withoutJoinIntent(search)}${hash}`);
  }, []);

  // The join the reader asked for before they had an account, run once the
  // route has said who they are and that they are not in the pack. See
  // `wantsAutoJoin` for every condition and `claimAutoJoin` for the one that
  // outlives this mount: the intent is still in the tab's history on /auth's
  // entry, and Back replays it. Through the same `joinPack` a press runs, so a
  // failure lands under the button it would have landed under.
  const autoJoin = useSingleFlight(joinPack);
  const standing = invite?.standing ?? null;
  const packId = invite?.packId;
  useEffect(() => {
    if (!wantsAutoJoin({ intent: joinIntent.current === true, answered, signedIn: reader, standing, ran: autoJoinRan.current })) return;
    autoJoinRan.current = true;
    if (typeof packId !== "number") return;
    if (!claimAutoJoin(() => window.sessionStorage, packId)) return;
    void autoJoin();
  }, [answered, reader, standing, packId, autoJoin]);

  // The server's HTML is English, and ./layout.tsx's script has written the
  // reader's stored language into every element marked `fpText` before this
  // code arrived. Once the page's language is known, that goes back to English
  // if English is what the page turned out to be in — a reader whose
  // dictionary never arrived. See settleFirstPaint.
  useEffect(() => {
    if (ready) settleFirstPaint(locale);
  }, [ready, locale]);

  // The heading and whether there is anything to press, both read off the
  // sentence rather than decided here — see lib/invite-join.ts. Deciding it at
  // the point of drawing it is what put "Invalid invite" over a thirty-second
  // deadline of ours.
  const failure = errorKey ? loadFailureView(errorKey) : null;
  // The failure heading's first-paint mark: the key the sentence chose.
  const failureMark = failure ? fpText(failure.title) : {};

  // The opening of the pack, and what is left behind it. Both derived rather
  // than held: how much of a pack a link holder is shown is the route's
  // decision, and this screen's only job is to say honestly what it was handed
  // and what it wasn't. `Math.max` because the two numbers come from one row
  // but not from one expression — the count is the stored array's length and
  // the sample is what survived being read as cards, so a pack of three cards
  // with one unreadable shows two and has one left, while a body from before
  // this field existed shows none and has all of them.
  //
  // Counted in ./invite-counts.ts, which the first-paint table reads too, so
  // the numbers written before hydration are these.
  const preview = invite?.previewCards ?? [];
  const counts = invite ? inviteCounts(invite) : null;
  const restCount = counts?.rest ?? 0;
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
  // has not arrived at anything, and neither has one that has the server's
  // invitation but does not yet know whether its reader already owns the pack
  // (`settling`) — and once per mount, which is once per token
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
  useFunnelOnce("page_view", !loading && !settling && !alreadyIn, { locale, refusalCode: arrival });

  // The signed-out controls are in the server's HTML, where nobody knows who
  // is reading. For a reader who may be signed in they would be the wrong
  // offer for the moment it takes to find out, so they keep their room and are
  // not shown: before hydration by the `data-auth` mark app/layout.tsx's inline
  // script writes from storage, and after it by the same guess read here. A
  // signed-out reader — nearly everyone who opens an invite — never sees them
  // hidden at all.
  const doorsGuess = hinted === null ? "[html[data-auth=in]_&]:invisible" : reader === null ? "invisible" : "";
  // The same guess for the failure card's "Make my own pack", which is also an
  // offer for a reader with no account. Taken out of the layout rather than
  // kept as a gap: nothing is drawn in its place for a signed-in reader, so the
  // room would close under their eyes when the page found out.
  const makeGuess = hinted === null ? "[html[data-auth=in]_&]:hidden" : reader === null ? "hidden" : "";
  const doors = failureDoors({ signedIn, retryable: failure?.retryable === true });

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
          // reading about nowhere in sight. No join intent on this one — a
          // press on "Sign in" up here did not say "join".
          <Link href={signInHref(`/invite/${encodeURIComponent(token)}`)} className={`relative tap text-sm font-medium ${doorsGuess}`} style={{ color: S.accent }} {...fpText("common.signIn")}>{t("common.signIn")}</Link>
        )}
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-lg px-6 pb-24 pt-8">
        {errorKey && failure ? (
          <div className="panel mt-16 p-8 text-center sm:p-10">
            <Icon name="link" size={28} weight={2} className="mb-4 mx-auto" style={{ color: S.primary }} />
            <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }} {...failureMark}>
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
            <p role="alert" className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }} {...fpText(errorKey)}>{t(errorKey)}</p>
            <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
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
              {/* And "Back to home" was all that classmate got: they tapped an
                  invite to study, the link was over, and the front page was the
                  whole answer. A shared pack ends on the generator that needs
                  no account, in the same words; so does this, above the way
                  home, and bright unless a retry already is. Not for a reader
                  with an account: see `failureDoors`. */}
              {doors.make && (
                <Link href={DEAD_INVITE_TRY}
                  className={`${doors.bright === "make" ? "btn-glow" : "btn-ghost"} inline-flex items-center justify-center px-5 py-2.5 text-sm ${makeGuess}`}
                  {...fpText("share.ctaButton")}>
                  {t("share.ctaButton")}
                </Link>
              )}
              <Link href={backToAppHref(signedIn)}
                className={`${doors.bright === "exit" ? "btn-glow" : "btn-ghost"} inline-flex items-center justify-center px-5 py-2.5 text-sm`}
                {...(signedIn ? {} : fpText("common.backHome"))}>
                {signedIn ? t("invite.goToDashboard") : t("common.backHome")}
              </Link>
            </div>
          </div>
        ) : invite ? (
          <div className="mt-8 text-center">
            <Icon name="book" size={28} weight={2} className="mb-4 mx-auto" style={{ color: S.primary }} />
            <p className="label mb-2" {...fpText("invite.invitedToStudy")}>{t("invite.invitedToStudy")}</p>
            {/* Marked only when the heading is our word for a pack with no
                name. A pack's own name is the owner's, in whatever language
                they wrote it, and nothing rewrites it. */}
            <h1 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: S.text }} {...(counts?.untitled ? fpText("upload.untitledPack") : {})}>
              {packName(invite.title, t("upload.untitledPack"))}
            </h1>
            <p className="mt-2 text-sm tnum" style={{ color: S.muted }} {...fpText("invite.meta")}>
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
                <p className="label pb-3" {...fpText("invite.previewCount")}>{t("invite.previewCount", { count: preview.length })}</p>
                {preview.map((card, index) => (
                  // Keyed by position, like the shared pack view: these cards
                  // are a fixed slice that arrives once and never reorders, so
                  // the index is the identity. Nothing here is editable and
                  // nothing is removed from the middle.
                  //
                  // Both faces go through ModelProse, as they do on the shared
                  // pack and on the pack itself. These three cards are the only
                  // thing on the page that is not our own claim, and on a maths
                  // or chemistry pack they read "$\frac{a}{b}$" and
                  // "**Define** `x`" right above the button. ModelProse draws
                  // spans, so it is valid inside these paragraphs; a field of
                  // several lines is a block per line under the label.
                  // `wrap-anywhere` because a formula or an address has no
                  // space to break at and the panel is 256 px on a small phone.
                  <div key={index} className="py-3">
                    <p className="text-sm font-medium wrap-anywhere" style={{ color: S.text }}><ModelProse text={card.question} /></p>
                    <p className="mt-1.5 text-sm leading-relaxed wrap-anywhere" style={{ color: S.prose }}>
                      {/* Labelled, because a question and an answer set in the
                          same block are two sentences until something says
                          which is which — and on a pack in a language the
                          reader is still learning, that is not obvious. The
                          answer is shown rather than hidden behind a tap: this
                          is not the study screen, and a card the reader has to
                          work for is not evidence. */}
                      <span className="label mr-2" {...fpText("pack.answer")}>{t("pack.answer")}</span>
                      <ModelProse text={card.answer} />
                    </p>
                  </div>
                ))}
                {restCount > 0 && (
                  <p className="pt-3 text-xs tnum" style={{ color: S.muted }} {...fpText("invite.previewMore")}>
                    {t("invite.previewMore", { count: restCount })}
                  </p>
                )}
              </div>
            )}

            {!alreadyIn && (
              <p className="mx-auto mt-6 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }} {...fpText("invite.previewRest")}>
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
              <div className={`mt-6 space-y-3 ${doorsGuess}`}>
                {/* In the server's HTML, so they are real links before any
                    script has run: a classmate on a slow phone can press
                    "Create a free account" as soon as they have read the cards.
                    Hidden (in place, so nothing moves) only for a reader who
                    may be signed in — see `doorsGuess`.

                    A link, not a button that decides. Being invited is what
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
                {/* The way back carries `?join=1`, so the join this press asks
                    for happens when the reader returns with an account instead
                    of waiting on a second press — ./join-intent.ts. The tag is
                    appended after `signupPath`, which always opens its query
                    with `mode=signup`, so the encoded `redirect=` cannot
                    swallow it. */}
                <Link href={`${signupPath(withJoinIntent(`/invite/${encodeURIComponent(token)}`))}&${INVITE_SIGNUP_TAG}`}
                  className="btn-glow flex items-center justify-center px-5 py-3 text-sm" {...fpText("invite.joinFree")}>
                  {t("invite.joinFree")}
                </Link>
                <p className="text-xs text-center" style={{ color: S.muted }} {...fpText("invite.redirectNote")}>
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
                  <Link href={signInHref(withJoinIntent(`/invite/${encodeURIComponent(token)}`))}
                    className="relative tap underline" style={{ color: S.accent }} {...fpText("auth.haveAccount")}>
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
