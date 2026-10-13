import { addressCarriesSignIn, isAuthTokenKey } from "@/lib/auth-hint";

/**
 * Is this reader certainly signed out, by what the browser holds alone?
 *
 * /upgrade used to fetch the whole auth SDK (about 60 kB over the wire) to be
 * told so. Its two buy buttons are drawn only once somebody has answered, and
 * for a reader with no account that answer was a chunk away: on a throttled
 * phone the cards stood with a grey bar where Get Pro goes for the length of
 * that download, on the last screen before the money.
 *
 * `true` is a claim, and a wrong one is a buy button in front of a subscriber,
 * which is the one thing that page must not draw. So this is narrower than
 * `authHint() === "out"` in lib/auth-hint.ts, which answers "out" when it
 * cannot tell because everything chosen on it has a signed-out form that is
 * right for anybody. Here, three things must all be seen:
 *
 *  - the address is not finishing a sign-in (`?code=`, `#access_token=`): that
 *    reader's token is written when the client reads the address, and a page
 *    that never creates the client never signs them in;
 *  - localStorage can be enumerated. A store that throws is not an empty one:
 *    in a webview that refuses storage a session made by a sign-in in this
 *    same document lives in the client's memory and nowhere else;
 *  - it holds no key of the shape supabase-js writes.
 *
 * Anything else is `false`, and the page asks the auth client as it always
 * did. A stale token is `false` too: the client is what finds out it is stale.
 *
 * In a file of its own, beside the page, so the lines are in /upgrade's first
 * scripts and no other page's; lib/auth-hint.ts is in all of them. `keys` and
 * `where` are arguments so the answer is checkable without a browser; passing
 * `null` for `where` says there is no address, as `addressCarriesSignIn` has it.
 */
export function knownStranger(
  keys: () => readonly string[] = () => Object.keys(localStorage),
  where?: { search: string; hash: string } | null,
): boolean {
  if (addressCarriesSignIn(where)) return false;
  try {
    return !keys().some(isAuthTokenKey);
  } catch {
    return false;
  }
}
