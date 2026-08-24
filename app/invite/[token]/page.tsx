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
import { loadFailure, loadFailureView, routeJoinFailure } from "@/lib/invite-join";
import { type Standing } from "@/lib/invite-standing";
import { packName } from "@/lib/pack-name";
import { Icon } from "@/components/Icon";

/**
 * What /api/invite/[token] answers with.
 *
 * The page used to read `pack_invites` itself and embed `packs(...)` — which
 * came back null under RLS for exactly the person an invite is for, because a
 * pack is readable by its owner and its members and an invitee is neither yet.
 * The invite loop has never worked from the outside. It's a server read now,
 * and the count arrives already counted: the visitor is being shown a door, so
 * they don't need the cards behind it.
 */
type InviteInfo = {
  packId: number;
  title: string;
  cardCount: number;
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
  const { t } = useI18n();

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

  async function joinPack() {
    if (!signedIn) {
      // Send them to auth, come back after. `signInHref` encodes the
      // destination into the query string; the segment inside it is encoded
      // here, for the same reason the two requests above encode it. The token
      // is whatever was in the address bar, and a `#` in it survives the query
      // string only to truncate the path again on the push back — landing the
      // reader on a different invite, or on none, having done what we asked.
      router.push(signInHref(`/invite/${encodeURIComponent(token)}`));
      return;
    }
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
          // The session expired between load and click. Encoded, as above.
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
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={32} />
          <span className="text-lg font-semibold tracking-tight">Stydra</span>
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
          <div className="text-center mt-16">
            <Icon name="link" size={46} weight={1.35} className="mb-5 mx-auto" style={{ color: S.primary }} />
            <h1 className="text-2xl font-semibold" style={{ color: S.text }}>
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
            <p role="alert" className="mt-3 text-sm" style={{ color: S.muted }}>{t(errorKey)}</p>
            <div className="mt-8 flex flex-col items-center gap-3">
              {/* First, and the primary of the two, whenever the link isn't
                  what went wrong. Everything this screen can fail at except an
                  expired or malformed token is a second request away from
                  working, and there was nothing here to make one with. */}
              {failure.retryable && (
                <button onClick={retryLoad}
                  className="inline-flex rounded-full px-6 py-3 text-sm font-medium transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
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
              <Link href={backToAppHref(signedIn)} className="inline-flex rounded-full px-6 py-3 text-sm font-medium"
                style={failure.retryable
                  ? { border: `1px solid ${S.border}`, color: S.accent }
                  : { background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                {signedIn ? t("invite.goToDashboard") : t("common.backHome")}
              </Link>
            </div>
          </div>
        ) : invite ? (
          <div className="text-center mt-8">
            <Icon name="book" size={46} weight={1.35} className="mb-5 mx-auto" style={{ color: S.primary }} />
            <p className="text-sm font-medium mb-2" style={{ color: S.muted }}>{t("invite.invitedToStudy")}</p>
            <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
              {packName(invite.title, t("upload.untitledPack"))}
            </h1>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {t("invite.meta", { count: invite.cardCount })}
            </p>

            <div className="mt-8 rounded-2xl p-5 text-left space-y-3"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.muted }}>{t("invite.whatYouGet")}</p>
              {["perkAccess", "perkProgress", "perkQuiz", "perkSync"].map((key) => (
                // `key` not `t` — the i18n `t` is in scope here and must not be shadowed.
                <div key={key} className="flex items-start gap-3 text-sm" style={{ color: S.accent }}>
                  <Icon name="check" size={16} weight={2.25} style={{ color: S.primary, marginTop: 1 }} />
                  {t(`invite.${key}`)}
                </div>
              ))}
            </div>

            {invite.standing === "owner" ? (
              <div className="mt-6 rounded-2xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.ownPack")}</p>
                <Link href={`/pack/${invite.packId}`} className="relative tap mt-2 inline-flex text-sm underline" style={{ color: S.accent }}>
                  {t("invite.openPack")}
                </Link>
              </div>
            ) : invite.standing === "member" ? (
              <div className="mt-6 space-y-3">
                <div className="rounded-2xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                  <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.alreadyAccess")}</p>
                </div>
                <Link href={`/pack/${invite.packId}`}
                  className="flex items-center justify-center rounded-full py-3.5 text-base font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {t("invite.openPack")}
                </Link>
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
                  className="w-full rounded-full py-3.5 text-base font-semibold transition disabled:opacity-60"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {joining
                    ? t("invite.joining")
                    : !signedIn
                      ? t("invite.signInToJoin")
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
                {!signedIn && (
                  <p className="text-xs text-center" style={{ color: S.muted }}>
                    {t("invite.redirectNote")}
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
