import { NextResponse } from "next/server";
import { authClient } from "@/lib/auth-api";
import { isTokenRejected } from "@/lib/supabase-errors";
import { readSharedPack } from "@/lib/shared-pack";

/**
 * Shared-pack access, gated by sign-in.
 *
 * Packs are protected by RLS (owner-only), so the share page can't read them
 * with the visitor's credentials. The read lives in lib/shared-pack.ts, shared
 * with the page metadata and the OG image so one link can't have three
 * different answers. This route decides what the visitor gets:
 *   - any signed-in user (valid bearer token) → the full pack, plus whether
 *     that reader is the pack's owner, because "Save to my packs" is a claim
 *     that they are not
 *   - anonymous visitor → 401 with a teaser (title + card count) so the page
 *     can render a "sign in to view" gate
 *   - unknown share_id → 404
 *   - a lookup we couldn't complete → 503, which is not the same as 404 and
 *     the page renders as "couldn't load, retry" rather than "no such pack"
 *
 * That last line is about the pack lookup, and it has to cover the token check
 * too. Verifying the bearer token is a request to GoTrue, and a request we
 * never got an answer to is not a verdict on the token — but the only way out
 * of this handler used to be the 401 teaser, so an auth server having a bad
 * minute showed a signed-in student the locked pack and a "create a free
 * account" button, for the account they are already signed in to. Which is the
 * harm lib/auth-api.ts was fixed for on the other thirty-eight routes; the
 * discrimination is `isTokenRejected` and it belongs here for the same reason.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ share_id: string }> }
) {
  const { share_id } = await params;
  const result = await readSharedPack("share-api", share_id);

  if (result.status === "unavailable") return unavailable();
  if (result.status === "missing") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const { id, title, cardCount, flashcards, ownerId } = result.pack;

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token) {
    // The same cached client the other routes verify against — one per warm
    // function. Verifying a token is an auth-server call, not a table read, so
    // it needs no privilege beyond the publishable key, and this route built a
    // second client of its own on every request to say so.
    const { data: userData, error } = await authClient().auth.getUser(token);
    if (userData?.user) {
      // Whether this reader is the person who wrote the pack, decided here
      // because here is the only place that knows both halves: the owner
      // column never leaves the server, and the reader's id has just been
      // verified rather than claimed. A boolean, not the uuid — the page only
      // needs to know which of two screens to draw, and handing a stranger's
      // account id to every visitor of a link pasted into a group chat would
      // be the wrong way to answer that.
      //
      // Nothing below it is ever "we don't know": this line is inside the
      // branch where GoTrue answered, and a GoTrue we never reached leaves by
      // `unavailable()` further down instead. So false here means "not the
      // owner", never "we couldn't find out" — which is what lets the page
      // treat it as a fact. See lib/invite-standing.ts for the shape of the
      // same question on the invite side, where a membership read can fail and
      // the answer really does have a fourth value.
      return NextResponse.json({ pack: { id, title, flashcards }, owner: userData.user.id === ownerId });
    }
    // The error this used to drop. A token GoTrue read and refused means the
    // visitor needs to sign in, which is the gate below. A GoTrue we never
    // reached means we don't know, and the gate is then a lie told to somebody
    // whose session is fine — sitting on top of the pack they were sent, with
    // its cards hidden and a sign-up button as the way out.
    if (error && !isTokenRejected(error)) {
      console.error("[share-api] couldn't verify the token:", error.name, error.status, error.message);
      return unavailable();
    }
  }

  return NextResponse.json({ requiresAuth: true, title, cardCount }, { status: 401 });
}

/**
 * "We couldn't complete this", whichever half of it failed.
 *
 * One answer for the pack read and the token check because the page has one
 * response to it — SharePackView treats every non-404 failure as "couldn't
 * load, retry" — and because the difference between them is ours, not the
 * visitor's. `Retry-After` matches lib/auth-api.ts: this is a moment, not an
 * outage, and the button under that sentence is a retry.
 */
function unavailable(): Response {
  return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "5" } });
}
