import { retired, type SessionState } from "./review-session";

/**
 * The headline over the mistake journal's summary.
 *
 * It was "Weak spots crushed" whatever happened, over a subtitle that counts
 * what was retired — so a student who rated every card Forgot read "Weak spots
 * crushed" above "…and retired 0 from your weak spots", on the screen meant for
 * the cards they find hardest. "Crushed" now needs at least one card to have
 * left the list (`retired`: every rating but Forgot); otherwise the headline
 * says only that they were drilled, which is true either way.
 */
export function weakSpotsTitle(
  session: SessionState,
  t: (key: "weakSpots.crushed" | "weakSpots.drilled") => string,
): string {
  return retired(session) > 0 ? t("weakSpots.crushed") : t("weakSpots.drilled");
}
