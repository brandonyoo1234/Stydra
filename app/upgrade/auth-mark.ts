import { authAttrFor } from "@/lib/auth-hint";

/**
 * Ask again whether a session is stored, and write the answer on <html>.
 *
 * `data-auth` is written once per document, by the inline script in
 * app/layout.tsx, and app/globals.css gives `.payer-reserve` its room only
 * under `data-auth="in"`. /upgrade is reached by the router as often as by a
 * document load, and the visit that matters most is one of those: a visitor
 * opens /upgrade signed out, presses Get Pro, signs in on /auth, and is sent
 * back here with `router.push`. No script runs again, so the mark still said
 * "out", the reserve held nothing, and when the plan read landed the copy-link
 * block arrived into no room: the refund line under Get Pro went from 403 to
 * 520 on a 390 px phone (a layout shift of 0.057), on the page that takes the
 * money, for the visitor who had just made an account in order to pay.
 *
 * So the page asks the question the script asked, of the same storage, by the
 * same rule the home uses (`authAttrFor(null)`): supabase-js has written the
 * token before /auth navigates. A hard load gets the answer it already had. A
 * stale "out" after a sign-in becomes "in", and a stale "in" after a sign-out
 * becomes "out", so nobody signed out holds a gap either.
 *
 * A store that cannot be read is not an answer. `authHint` calls that "out",
 * which is right for a page choosing what to draw and wrong for a page
 * correcting somebody else's mark: in a webview with no localStorage the
 * script wrote nothing, and whatever is on the element was put there by a
 * screen that asked the auth server. This leaves it alone, the same way the
 * script's own `catch` does. The keys are therefore read here, where a throw
 * can be told from an empty list, and handed to `authAttrFor` as they are.
 *
 * `root` and `store` are arguments so this is checkable without a browser.
 */
export function restampAuthMark(
  root: Pick<Element, "setAttribute"> = document.documentElement,
  store: () => Pick<Storage, "length" | "key"> | null | undefined = () => window.localStorage,
): void {
  const keys: string[] = [];
  try {
    const held = store();
    if (!held) return;
    for (let i = 0; i < held.length; i++) {
      const key = held.key(i);
      if (key) keys.push(key);
    }
  } catch {
    return;
  }
  root.setAttribute("data-auth", authAttrFor(null, () => keys));
}
