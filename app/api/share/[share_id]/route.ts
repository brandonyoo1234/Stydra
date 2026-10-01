import { NextResponse, after } from "next/server";
import { authClient } from "@/lib/auth-api";
import { isTokenRejected } from "@/lib/supabase-errors";
import { countShareOpen, readShareOpens, readSharedPack } from "@/lib/shared-pack";

/**
 * Shared-pack access. The cards are for anyone holding the link.
 *
 * Packs are protected by RLS (owner-only), so the share page can't read them
 * with the visitor's credentials. The read lives in lib/shared-pack.ts, shared
 * with the page metadata and the OG image so one link can't have three
 * different answers. This route decides what the visitor gets:
 *   - any signed-in user (valid bearer token) → the pack, plus whether that
 *     reader is the pack's owner, because "Save to my packs" is a claim that
 *     they are not
 *   - anonymous visitor, or a token GoTrue read and refused → the title and
 *     the cards, 200, and `signedIn: false` so the page offers an account for
 *     Save instead of the Save button
 *   - unknown share_id → 404
 *   - a lookup we couldn't complete → 503, which is not the same as 404 and
 *     the page renders as "couldn't load, retry" rather than "no such pack"
 *
 * The anonymous answer used to be a 401 with the title and a card count, and a
 * "sign in to view" wall in front of the cards. A shared link is how most
 * people meet this app, and the wall asked a stranger for an account before
 * showing them the one thing their friend sent — so the loop that costs nothing
 * to run ended at a sign-up form. The link is a thing its owner chose to
 * publish; reading it needs no account, keeping it does.
 *
 * What an anonymous reader is handed is what the page draws: the title and the
 * cards. The study guide and key concepts go only to a verified reader, because
 * the only thing on this page that uses them is the copy Save makes, and Save
 * needs an account.
 *
 * The 503 line is about the pack lookup, and it has to cover the token check
 * too. Verifying the bearer token is a request to GoTrue, and a request we
 * never got an answer to is not a verdict on the token — answering it as an
 * anonymous read would show a signed-in student a "create a free account"
 * button for the account they are already signed in to. Which is the harm
 * lib/auth-api.ts was fixed for on the other thirty-eight routes; the
 * discrimination is `isTokenRejected` and it belongs here for the same reason.
 *
 * It is also the one place that can count an open honestly. The number belongs
 * to the sender and the sender is the one visitor who must not be in it — you
 * paste your own link and then open it to check it worked — and "is this the
 * owner" is decided here, from a verified id, and nowhere else. Every other
 * surface that answers for a shared link is reached by a crawler fetching the
 * preview, which is not a person opening anything. See lib/shared-pack.ts for
 * what the counter is for and why it reads as nothing until the owner runs one
 * statement.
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
  const { id, title, flashcards, studyGuide, keyConcepts, ownerId } = result.pack;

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
      const owner = userData.user.id === ownerId;
      // The sender's own visits are not opens. This is the only branch that
      // can tell, so it is the only branch that gets to skip the count.
      if (!owner) countLater(share_id);
      return NextResponse.json({
        pack: { id, title, flashcards, studyGuide, keyConcepts },
        owner,
        signedIn: true,
        // Only the owner is told, and only the owner pays the read. A second
        // query rather than a column on the pack read above, because a column
        // that does not exist yet fails the select it is named in — and named
        // in that one, it would take the whole pack down with it for every
        // visitor. Null when we don't know, which today is always.
        ...(owner ? { opens: await readShareOpens("share-api", share_id) } : {}),
      });
    }
    // The error this used to drop. A token GoTrue read and refused means the
    // visitor is signed out, which is the anonymous answer below. A GoTrue we
    // never reached means we don't know, and "signed out" is then a lie told to
    // somebody whose session is fine — a sign-up button offered under the pack
    // they were sent, for the account they already have.
    if (error && !isTokenRejected(error)) {
      console.error("[share-api] couldn't verify the token:", error.name, error.status, error.message);
      return unavailable();
    }
  }

  // A reader we could not identify is a reader, and the classmate who has no
  // account is the one this whole page exists for. Counted.
  countLater(share_id);

  // No `owner`: a reader the route could not identify is told nothing about
  // who wrote the pack, and the page reads a missing field as "not yours".
  // No `id` either. It is the pack's row number, the page uses it for one link
  // in the owner's own panel, and nobody without a session can be the owner —
  // so to an anonymous reader it was only ever a count of how many packs exist.
  return NextResponse.json({ pack: { title, flashcards }, signedIn: false });
}

/**
 * Count this open after the reader has their cards, never before.
 *
 * `after` and not an await: `countShareOpen` is a read and then a write, and
 * this is the request that draws the pack a stranger was sent. There is no
 * deadline on the service-role client (see lib/supabase-admin.ts), so an
 * awaited write is a share page that hangs for as long as Supabase does — on
 * the one screen where a first-time visitor decides what this app is. A
 * `void`ed promise would be the other mistake: the function is frozen the
 * moment the response is sent, so the write would usually never land and the
 * number would be quietly, unevenly wrong. `after` is the platform's answer to
 * exactly this.
 *
 * The throw it is wrapped in is real and documented: `after` raises E468 when
 * it is called outside a request scope, and this handler is called outside one
 * on purpose — tests/own-pack-is-not-offered-back.ts drives the real GET
 * against a local HTTP server standing in for PostgREST. Losing the count
 * there costs nothing; letting it become a 500 would cost a stranger their
 * friend's pack. Nothing about a counter is worth failing a page load for,
 * which is the same reason `countShareOpen` itself never throws.
 */
function countLater(shareId: string): void {
  try {
    after(() => countShareOpen("share-api", shareId));
  } catch {
    // Not in a request. Nothing to count, nothing to say.
  }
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
