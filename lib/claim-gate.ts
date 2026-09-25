import type { SessionVerdict } from "@/lib/shell-session";

/**
 * When /claim may send a visitor to sign in, and when it has to say it couldn't
 * tell.
 *
 * /claim used to ask one question four seconds after it opened: has anybody
 * turned up? If not, it replaced itself with /auth?redirect=/claim. That is the
 * right answer for a visitor with no session, and the wrong one for a visitor
 * whose session couldn't be read. /auth reads it again, finds it, and sends
 * them back here, where it can't be read again. Measured in Chrome posing as
 * Instagram's browser, with the stored token unreadable on /claim alone: four
 * trips to /auth in 20 seconds, one every lap of the timer, on the screen a
 * brand-new account from the demo lands on.
 *
 * So the four seconds now wait for an answer rather than stand in for one, the
 * same line lib/shell-session.ts draws for the shell:
 *
 *  - "out", a session read that answered with nobody, goes to sign in. After
 *    the four seconds, still, because the OAuth round trip can land a session
 *    after the first read says there is none, and exactly once.
 *  - `null`, a read that threw or failed without an answer, sends nobody
 *    anywhere. The page says it couldn't check and offers to ask again.
 *  - "in" is the claim's business. Anyone who arrived is never sent to sign
 *    in, whatever a later read says.
 *
 * `arrived` is the page's own "somebody turned up", read at the moment it
 * matters.
 */
export type ClaimGateStep = "sign-in" | "unchecked" | null;

export function claimGate(arrived: () => boolean) {
  let out = false;
  let graceOver = false;
  let sent = false;
  const leave = (): ClaimGateStep => {
    if (!out || !graceOver || sent || arrived()) return null;
    sent = true;
    return "sign-in";
  };
  return {
    /** A session read came back with this verdict. */
    answered(verdict: SessionVerdict): ClaimGateStep {
      if (verdict === "out") {
        out = true;
        return leave();
      }
      if (verdict === null && !arrived()) return "unchecked";
      return null;
    },
    /** The four seconds are up. */
    graceOver(): ClaimGateStep {
      graceOver = true;
      return leave();
    },
  };
}
