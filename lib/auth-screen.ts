import { isTokenRejected } from "@/lib/supabase-errors";

/** What `/auth` knows about the reader before it draws an account form. */
export type AuthScreenState = "checking" | "failed" | "signedOut";

/** The outcomes of asking the auth server who is using this browser. */
export type AuthCheckResult = Exclude<AuthScreenState, "checking"> | "signedIn";

/**
 * Turn Supabase's combined user/error result into what the screen knows.
 *
 * No user is an answer only when the server answered. A rejected token is also
 * a signed-out answer: leaving it as "signed in" would send a revoked session
 * back and forth between this page and the protected-route gate forever. Every
 * other error means the question was never answered and must stay visibly
 * different from signed out.
 */
export function authCheckResult(hasUser: boolean, error: { status?: number } | null): AuthCheckResult {
  if (hasUser) return "signedIn";
  if (!error || isTokenRejected(error)) return "signedOut";
  return "failed";
}

/**
 * An account form says the reader is signed out. Draw it only after something
 * that can know has said so; "checking" and "failed" are not synonyms for no.
 */
export function showsAuthForm(state: AuthScreenState): boolean {
  return state === "signedOut";
}
