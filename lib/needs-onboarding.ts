/**
 * Whether the dashboard is looking at a signup that never finished: an account
 * with no username and no pack, which is exactly what /onboarding's first
 * screen was left as.
 *
 * /onboarding is where an account gets its name, where `complete_registration`
 * is sent (the event the advert's ad set is optimised for) and where the sample
 * pack and the topic box are offered. It is reached once, by the `router.push`
 * after sign-up, and nothing asked again: Back from its first screen, a closed
 * tab, or a confirmation link opened on another device all leave a signed-in
 * account that /auth forwards straight to /dashboard, which greeted it by the
 * front of its email address over an empty library. The advert was never told
 * about that signup and the student never saw the offers.
 *
 * Both reads have to have LANDED for the answer to be yes. A profile read that
 * failed looks the same as "no name" (`row` is null either way) and a packs
 * read that failed or stopped short looks the same as "no packs", and sending a
 * student with a library to "pick a username" over one dropped request is worse
 * than the gap this closes. Unknown is always no: the dashboard then does what
 * it did before, banner and all.
 *
 * Any pack keeps them here, shared ones and the sample included: an account
 * that already has something to study is past the screen whose second half
 * exists to hand it a first pack, and /upload lets an account build before it
 * ever names itself.
 *
 * It cannot loop. /onboarding leaves for /dashboard only when the same read
 * finds a username, and that is the one answer this refuses on.
 */
export function needsOnboarding(read: {
  /** The profile read came back without an error (a missing row is still an answer). */
  profileOk: boolean;
  /** The username on the row, if there is a row and it has one. */
  username: string | null | undefined;
  /** The packs read came back whole: no error, no page cut short. */
  packsOk: boolean;
  /** Every pack this account can study: its own and the ones shared with it. */
  packCount: number;
}): boolean {
  if (!read.profileOk || !read.packsOk) return false;
  if (read.username) return false;
  return read.packCount === 0;
}

/** Where such an account is sent: the screen it left. */
export const ONBOARDING_PATH = "/onboarding";
