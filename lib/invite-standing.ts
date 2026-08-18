/**
 * Where the person holding an invite link already stands with the pack.
 *
 * The invite screen draws one of three things under the invitation: "This is
 * your own pack" with a link into it, "You already have access" with the same
 * link, or a **Join pack** button. Which one is a claim about who has the pack,
 * and the route was raising that claim from two reads that are each allowed to
 * fail without saying so.
 *
 * `readViewer` answers `{ id: null, outage: true }` when GoTrue was never
 * reached — a deliberate distinction, because verifying a token is a network
 * call and a dropped one is not a verdict on the session. The GET handler then
 * compared that null id against the pack's owner, got false, skipped the
 * membership read, and reported `isOwner: false, alreadyMember: false`. The
 * membership read dropped its `error` on the floor besides, so a PostgREST
 * timeout came back as an empty list and read as "not a member".
 *
 * Both of those are the same mistake, and it is the one this codebase keeps
 * finding: nobody could read it is not there is nothing. What the owner of a
 * pack saw was an invitation to join the pack they wrote, with the link into it
 * gone; what a classmate already in it saw was **Join pack** where **Open pack**
 * had been, on the one screen whose entire job is a single press.
 *
 * So the answer is four-valued and the fourth value is the honest one. A screen
 * handed `unknown` is a screen that has been told nothing about who has this
 * pack, and it must say nothing about it — the one control that is correct in
 * every world it might be in is the one that opens the pack, since POSTing the
 * token joins an outsider, no-ops for the owner and is a unique violation the
 * route already treats as success for a member.
 */

/** What `readViewer` found out about the request's bearer token. */
export type Viewer = { id: string | null; outage: boolean };

/**
 * A `pack_members` read. `ok` is whether it landed at all; `member` is only
 * meaningful when it did, which is why they are two fields and not one
 * nullable boolean the caller can forget to unwrap.
 */
export type MembershipRead = { ok: boolean; member: boolean };

export type Standing = "owner" | "member" | "outsider" | "unknown";

/**
 * Is the membership read worth making?
 *
 * Exported so that the decision to skip it lives beside the decision that
 * consumes it. A caller that skips the read passes any `MembershipRead` it
 * likes, and `inviteStanding` is required to ignore it in exactly the cases
 * this returns false for — a property tests/invite-standing-is-known.test.ts
 * checks over the whole space rather than a caller having to be trusted.
 */
export function needsMembershipRead(viewer: Viewer, packOwner: unknown): boolean {
  return !viewer.outage && viewer.id !== null && viewer.id !== packOwner;
}

/**
 * The standing, from the two reads that decide it.
 *
 * Order matters and each line is a different kind of not-knowing:
 *
 *  - An outage is not an answer about anybody, so nothing below it can be
 *    trusted — `viewer.id` is null for the same reason a signed-out visitor's
 *    is, and only this flag tells them apart.
 *  - A null id with no outage *is* an answer: no token, or a token GoTrue read
 *    and refused. That visitor is signed out, which is an outsider who needs to
 *    sign in — the screen's own button says so.
 *  - Ownership is settled by the row the invite already carried, so it needs no
 *    second read and cannot come back unknown once the viewer is known.
 *  - Only then does membership matter, and a read that didn't land is unknown
 *    rather than "not a member". This is the line the defect was on.
 */
export function inviteStanding(
  viewer: Viewer,
  packOwner: unknown,
  membership: MembershipRead,
): Standing {
  if (viewer.outage) return "unknown";
  if (viewer.id === null) return "outsider";
  if (viewer.id === packOwner) return "owner";
  if (!membership.ok) return "unknown";
  return membership.member ? "member" : "outsider";
}
