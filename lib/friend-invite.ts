import { shareLinkFor, type Locale } from "./i18n/config";

/**
 * Where an "Invite a classmate" link lands, and the two tags that say it was one.
 *
 * /friends and /leaderboard used to be a closed loop. The board's empty state
 * says "Add friends to see how you rank" and links to /friends; that page's
 * empty state sends the student to the search tab; and the search is a match on
 * a username that the other student's onboarding made up from their email —
 * for a classmate who has no account at all, the loop ends at "No one found
 * with that username." with nothing to press. The one moment a student has
 * named a specific person they want to study with was the one screen in the
 * app with no way to reach them.
 *
 * So the link is /try, which builds a pack with no account, and it carries
 * `utm_source` and `utm_medium` because that is all it needs to be counted:
 * `firstTouch` in lib/attribution.ts keeps both on the invitee's page view and
 * in `profiles.signup_utm_*`, so arrivals and sign-ups from an invite can be
 * read without a new funnel event (a CHECK-constraint change the owner has to
 * run) or a new column.
 *
 * The origin and the inviter's language are the only things it takes, and
 * that is deliberate. No `?ref`, no `utm_content` with the inviter's username:
 * a link that is forwarded on is a link that says who sent it to everyone it
 * reaches, and the one thing that would buy — sending the inviter a friend
 * request from the new account — is not built. Add the name when that is, and
 * not before. The language is not the sender: it is what the classmate reads,
 * and it is left off for English (see `shareLinkFor`).
 */
export function friendInviteUrl(origin: string, locale: Locale): string {
  return shareLinkFor(`${origin}/try?utm_source=friend_invite&utm_medium=friends`, locale);
}
