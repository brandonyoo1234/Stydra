/**
 * Where a brand-new account lands.
 *
 * /auth's sign-up handler sends a new account to onboarding, through
 * `signupDestination`. That is where it picks a username, where its language
 * and the advert that brought it are written to the profile, and where
 * complete_registration fires, the event the advert optimises for. The session
 * check on the same page sends a reader who was *already* signed in to
 * /dashboard.
 *
 * The two met when the form moved into the static HTML. The check began to wait
 * on a storage hint read through `useSyncExternalStore`, whose snapshot React
 * reads on every render; the sign-up stores the new session in that storage;
 * and the next render (the button's own `setLoading(null)`) woke the check for
 * a reader the page had just signed up itself. It asked the server, heard
 * "signed in", and `router.replace`d the new account to /dashboard over the
 * handler's `router.push` to onboarding. Production has Confirm email off, so
 * that was every email sign-up. A local build against a faked Supabase landed
 * on /dashboard on Slow 4G every time.
 *
 * There is no DOM in this suite, so this runs the page's decision (the hint,
 * `asksServer`, `authScreen`) through the order of events a sign-up produces,
 * with storage the test controls, and then checks that the page is wired to
 * that decision and not to a fresh read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTH_TOKEN_MARKER, AUTH_TOKEN_PREFIX } from "../lib/auth-hint";
import { asksServer, authScreen, sessionHint, sessionHintAtOpen, type SessionHint } from "../lib/auth-screen";
import { signupDestination } from "../lib/safe-path";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TOKEN = `${AUTH_TOKEN_PREFIX}abcdefghijkl${AUTH_TOKEN_MARKER}`;
const clean = { search: "?mode=signup", hash: "" };
const hintOver = (storage: string[]) => sessionHintAtOpen(() => sessionHint(() => storage, clean));

test("a sign-up on this page does not wake the session check", () => {
  const storage: string[] = [];
  const hint = hintOver(storage);
  // Hydration, and the first render after it: a stranger, signed out without
  // asking anybody.
  assert.equal(hint(), "none");
  assert.equal(asksServer(hint()), false);
  assert.equal(authScreen(hint(), true, "checking"), "signedOut");

  // supabase.auth.signUp, with Confirm email off, stores the new session.
  storage.push(TOKEN);

  // Every render after it.
  for (let render = 0; render < 3; render++) {
    assert.equal(
      asksServer(hint()),
      false,
      "the session check asks the server about the account this page just made, and sends it to /dashboard",
    );
    assert.equal(
      authScreen(hint(), true, "checking"),
      "signedOut",
      "the form turns into the checking panel under a sign-up that worked",
    );
  }
  // So the handler's own navigation stands, and it is onboarding's.
  assert.equal(signupDestination(null), "/onboarding");
  assert.equal(signupDestination("/upload"), `/onboarding?next=${encodeURIComponent("/upload")}`);
});

test("a token holder is still asked about, and a later visit reads again", () => {
  const held = hintOver([TOKEN]);
  assert.equal(held(), "held");
  assert.equal(asksServer(held()), true);

  // A client-side navigation back to /auth after signing in is a new mount,
  // and a new mount reads storage again. Kept per page, never per module.
  const storage: string[] = [];
  assert.equal(hintOver(storage)(), "none");
  storage.push(TOKEN);
  assert.equal(hintOver(storage)(), "held", "a second visit was answered with the first visit's storage");
});

test("storage is read once, and not until the browser asks", () => {
  let reads = 0;
  const hint = sessionHintAtOpen((): SessionHint => {
    reads++;
    return "none";
  });
  // Made in a useState initialiser, which also runs in the prerender, where
  // there is no storage to read.
  assert.equal(reads, 0);
  hint();
  hint();
  hint();
  assert.equal(reads, 1);
});

const PAGE = withoutComments(src("app/auth/page.tsx"));

test("the page acts on the hint it read when it opened, not on a fresh read", () => {
  assert.match(PAGE, /const \[hintAtOpen\] = useState\(\(\) => sessionHintAtOpen\(\)\);/);
  assert.match(PAGE, /const hint = useSyncExternalStore\(unsubscribed, hintAtOpen, \(\) => null\);/);
  assert.doesNotMatch(PAGE, /\bsessionHint\(/, "a fresh read of storage on this page sees the page's own sign-up");
  // A storage listener re-reads it too, and races the handlers' navigation.
  assert.doesNotMatch(PAGE, /subscribeAuthHint|onAuthStateChange/);
});
