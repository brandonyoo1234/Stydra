import { NextResponse } from "next/server";
import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { authClient } from "@/lib/auth-api";
import { isReadFailure, isTokenRejected } from "@/lib/supabase-errors";
import { arrayItems, displayText } from "@/lib/model-json";
import { coerceCard, type Flashcard } from "@/lib/pack-shape";
import { sharedCardCount } from "@/lib/shared-deck";
import { inviteIsOwners } from "@/lib/pack-invite";
import {
  inviteStanding,
  needsMembershipRead,
  type MembershipRead,
  type Viewer,
} from "@/lib/invite-standing";
import { deadlinePassed } from "@/lib/dates";

/**
 * An invite link, read and redeemed on the server.
 *
 * The page did both from the browser with the visitor's own credentials, and
 * neither worked the way it looked like it did:
 *
 *  - `packs` is owner-and-member-only under RLS, so the embedded
 *    `packs(title, flashcards, user_id)` came back as null for exactly the
 *    person an invite exists for. Verified against the live project with the
 *    publishable key: the invite row reads fine, `packs` is null. Every
 *    invitee got a crash on `pack.title`, so the collaboration loop has never
 *    worked from the outside.
 *  - `pack_invites` itself was readable by anyone holding that key, which
 *    ships inside the client bundle. Every token in the project could be
 *    listed and redeemed by a stranger who had never been sent a link.
 *
 * So the token is only ever handled here. GET answers with what the page
 * renders — a title, a card count, and the first few cards; see PREVIEW_CARDS
 * for where that last one stops and why it stops there. POST decides
 * membership itself instead of trusting the browser to have held a valid token
 * at all.
 *
 * db/invite-tokens.sql closes the read on the table; this route is what makes
 * closing it possible.
 */

/** The service-role client, or null when the deployment has no key for it. */

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
const expired = () => NextResponse.json({ error: "expired" }, { status: 410 });

/**
 * Who is asking, and whether we actually found out.
 *
 * `id` is null for two unrelated reasons and the caller has to be able to tell
 * them apart. A visitor with no token, or one whose token GoTrue read and
 * refused, is signed out — that is an answer. A GoTrue we never reached is not:
 * verifying a token is a network call, and this used to read only `{ data }`,
 * so a dropped connection came back as "signed out" with nothing to say it was
 * a guess. `outage` is that distinction, and the two verbs below want opposite
 * things from it.
 *
 * Through `authClient()` rather than the service-role client this used to be
 * handed. Checking a token needs no privilege beyond the publishable key, the
 * cached client is one per warm function instead of one per request, and this
 * is then the same `getUser` call the other thirty-eight routes make.
 *
 * The shape lives in lib/invite-standing.ts, with the decision that reads it.
 */
async function readViewer(req: Request): Promise<Viewer> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return { id: null, outage: false };

  const { data, error } = await authClient().auth.getUser(token);
  if (error && !isTokenRejected(error)) {
    console.error("[invite] couldn't verify the token:", error.name, error.status, error.message);
    return { id: null, outage: true };
  }
  return { id: data?.user?.id ?? null, outage: false };
}

/** "We couldn't find out", for the verb that can't proceed without knowing. */
const unavailable = () =>
  NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "5" } });

/**
 * How much of the pack an invitation is allowed to show.
 *
 * This route sent a title and a number, and the page turned them into a list of
 * four promises: full access, your own progress, a quiz, updates when the owner
 * edits. Every one of them is true and not one of them is evidence. The person
 * holding the link cannot tell a classmate's real revision pack from an empty
 * one with a confident title, and what is being asked of them in exchange is an
 * account. Three cards out of the exam they are actually sitting is the
 * evidence, and the service role is already holding the row it would come from.
 *
 * Three is a cap and not a page size — there is no second page. An invite link
 * is a bearer token: this answer goes to whoever holds it, signed in or not,
 * and a link pasted into the wrong group chat is the ordinary way that happens.
 * A sample is a reason to join. The deck is the thing you joined for. So the
 * slice is taken here rather than at the screen that draws it, and the rest of
 * the array never leaves this route.
 */
const PREVIEW_CARDS = 3;

/**
 * The opening of a pack, as cards, and never more than the cap.
 *
 * Walked from the front and stopped at the cap rather than coerced whole and
 * sliced. `coerceCards` reads every element of the array to hand back three,
 * and the array here belongs to a stranger's request against the service role —
 * a fifteen-hundred-card pack would be checked in full to draw a sample of
 * three. A card that cannot be salvaged is stepped over and the walk continues,
 * which is why this is a loop and not a `slice`: a pack whose first entry lost
 * its answer still has an opening worth showing.
 */
function openingCards(stored: unknown): Flashcard[] {
  const opening: Flashcard[] = [];
  for (const item of arrayItems(stored)) {
    const card = coerceCard(item);
    if (card) opening.push(card);
    if (opening.length === PREVIEW_CARDS) break;
  }
  return opening;
}

/**
 * The pack columns each verb needs, and nothing past them.
 *
 * POST wants a single fact — whether the person joining already owns the pack —
 * and used to fetch the whole array to throw it away, on the Join click, whose
 * pack is by definition somebody's full set of cards. It names one column and
 * that has not changed.
 *
 * GET is the one that has. It named `packs.card_count` through `readCounted`
 * (lib/pack-counts.ts) precisely so the count could arrive without the cards;
 * now that it answers with a sample, the array is what it is for, and asking
 * for a generated column beside cards already in hand would be a second column
 * to produce a number `sharedCardCount` reads off the first. One read, and the
 * count comes out of it. What this costs is written down in `WANTS_THE_CARDS`
 * in tests/pack-counts.test.ts, which is where a read of the whole array has to
 * be justified out loud and counted.
 *
 * The word is spelled out here rather than interpolated from `CARDS_COLUMN` for
 * that reason and no other: the audit that finds every read of the cards parses
 * column lists out of string literals, and a name that reaches the list through
 * a constant is a read it cannot see. Being visible is the point.
 */
const PACK_COLUMNS: Record<"render" | "join", string> = {
  render: "title, flashcards, user_id",
  join: "user_id",
};

/** What each column list actually hands back, so a narrower read can't be read wide. */
type EmbeddedPack = {
  render: { title?: unknown; flashcards?: unknown; user_id?: string };
  join: { user_id?: string };
};

/**
 * The invite and the pack it points at, or a response saying why not.
 *
 * Both verbs need exactly this, and both have to answer a stale token the same
 * way — a link that 404s on load must not 200 on the join.
 */
async function loadInvite<K extends keyof typeof PACK_COLUMNS>(
  db: SupabaseClient,
  token: string,
  need: K,
): Promise<
  | { failure: NextResponse; packId?: undefined; pack?: undefined }
  | { failure: null; packId: number; pack: EmbeddedPack[K] }
> {
  if (!token || token.length > 64) return { failure: notFound() };

  // The row shape is stated rather than inferred. supabase-js parses the column
  // string at the type level, and it can only do that for a literal — a list
  // chosen at the call site leaves it with an unresolved conditional, and every
  // field on `data` goes away. The embedded pack is `unknown` either way: what
  // comes back depends on which list was asked for, which is what `EmbeddedPack`
  // below is for.
  //
  // Both lists name columns `packs` has had since it was created, so there is
  // no migration this read has to be correct on both sides of. That was not
  // true while the render list named `packs.card_count`: a column PostgREST
  // hasn't got answers 42703, which would have arrived here as `!data` and
  // turned every invite link in the project into a dead one, so the read went
  // through `readCounted` and its fallback. Sending a sample took the generated
  // column out of the list and the reason for the wrapper with it — see
  // PACK_COLUMNS above. Nothing else about this read changed.
  const { data, error } = await db
    .from("pack_invites")
    .select(`pack_id, expires_at, created_by, packs(${PACK_COLUMNS[need]})`)
    .eq("token", token)
    .single<{ pack_id: number; expires_at: unknown; created_by: unknown; packs: unknown }>();
  // Not `if (error || !data)`. PostgREST reports "there is no such invite" and
  // "we couldn't reach the database" in the same slot, and this route's 404 is
  // the one answer lib/invite-join.ts treats as the end of the invitation: a
  // statement timeout on the press erased the title, the card count and the
  // button, and told a classmate the link had stopped existing. The
  // discrimination is already written down and tested — lib/supabase-errors.ts
  // — and 503 is the answer that keeps the invitation on the screen.
  if (isReadFailure(error)) {
    console.error(`[invite] couldn't read the invite: ${error?.message}`);
    return { failure: unavailable() };
  }
  if (!data) return { failure: notFound() };

  // PostgREST returns an embedded row as an object or a one-element array
  // depending on how it reads the relationship.
  const pack = (Array.isArray(data.packs) ? data.packs[0] : data.packs) as
    | EmbeddedPack[K]
    | null
    | undefined;
  // The invite outlived the pack it points at. From the visitor's side that is
  // a dead link, not an error.
  if (!pack) return { failure: notFound() };

  // Whoever opened this door has to have been standing inside it.
  //
  // db/invite-tokens.sql took the join away from the browser because "anyone
  // could join any pack by posting a row with the id they wanted". It left the
  // same shape one table over: the insert policy on `pack_invites` is
  // `with check (created_by = auth.uid())`, which constrains who is named as
  // the creator and says nothing at all about which pack. The publishable key
  // ships in the client bundle, and pack ids are small positive integers.
  //
  // So a signed-in student could post an invite for a pack id they picked,
  // read their own token back through the creator-reads policy, and walk it
  // through this route — which asked only that the invite existed, hadn't
  // expired, and wasn't their own pack. Membership is what `packs` grants read
  // on, so that is every card, the study guide and the quiz, in a stranger's
  // pack. The owner couldn't even take it back: `revokeInvites` filters on
  // `created_by`, so their Cancel button doesn't match somebody else's row.
  //
  // The panel that makes invites is behind `isOwner`, so a real invite always
  // has these two equal. Answered as a dead link rather than a refusal: it is
  // one to the only person who could ever see it legitimately, and a forgery
  // learns nothing about whether the pack exists.
  if (!inviteIsOwners(data.created_by, pack.user_id)) {
    console.error(`[invite] token for pack ${data.pack_id} was not created by its owner`);
    return { failure: notFound() };
  }

  // An expiry this code can't read is an expiry, not a licence — see
  // deadlinePassed. The comparison here used to be the plain one, which turns
  // an unreadable timestamp into a token that works forever.
  if (deadlinePassed(data.expires_at)) return { failure: expired() };

  return { failure: null, packId: data.pack_id, pack };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const db = adminClient("invite");
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 500 });

  const invite = await loadInvite(db, token, "render");
  if (invite.failure) return invite.failure;

  // An outage is deliberately not fatal here, which is the opposite of what
  // POST does with it. The invitation itself — a title and a card count — is
  // the same for anyone holding the link, and answering 503 would blank the
  // page: lib/invite-join.ts turns a 5xx load into the whole screen becoming an
  // error message, on the one screen whose entire job is a single press, for a
  // blip that costs the visitor nothing here. Pressing Join is where not
  // knowing starts to matter, and that is the request that refuses to guess.
  //
  // What an outage may not do is turn into an answer on the way out. `standing`
  // carries "we couldn't find out" as its own value for exactly that reason —
  // see lib/invite-standing.ts.
  const viewer = await readViewer(req);
  const owner = invite.pack.user_id;

  // A list read, not .single(): PostgREST answers .single() with an error for
  // "no rows" AND for "more than one row", so a duplicated membership read as
  // "not a member" and put the Join button back in front of someone already in.
  //
  // Read for its `error` as well as its rows. Dropping it made a timeout
  // indistinguishable from an empty result — the same collapse one line up,
  // one table over.
  let membership: MembershipRead = { ok: true, member: false };
  if (needsMembershipRead(viewer, owner)) {
    const { data: existing, error } = await db
      .from("pack_members")
      .select("id")
      .eq("pack_id", invite.packId)
      .eq("user_id", viewer.id);
    if (error || !existing) {
      console.error(`[invite] couldn't read membership of pack ${invite.packId}:`, error?.message);
      membership = { ok: false, member: false };
    } else {
      membership = { ok: true, member: existing.length > 0 };
    }
  }

  return NextResponse.json({
    packId: invite.packId,
    title: displayText(invite.pack.title) ?? "",
    // Off the array that came back. The whole pack, not the sample below it:
    // "12 cards" under three of them is the sentence that makes the three a
    // sample. Less the cards the owner removed, which are still slots in the
    // column (`isRemoved`, lib/pack-edit.ts) and are not cards anyone joining
    // will be dealt.
    cardCount: sharedCardCount(invite.pack.flashcards),
    // The sample, cut here rather than at the screen that draws it. The page is
    // a client component and the head above it is generated by calling this
    // very function — "the page only renders three" would be a claim about two
    // callers, and this is a claim about what leaves the server.
    //
    // Coerced and not the raw column: this is jsonb a model wrote, possibly
    // months ago, and a card missing its answer would reach the page as
    // `undefined` in the middle of a paragraph. What can't be salvaged is
    // skipped, which is the right reading for a sample and the wrong one for
    // anything addressed by index — see lib/pack-shape.ts. The count above is
    // unaffected: three salvageable cards out of a pack of forty still says
    // forty.
    previewCards: openingCards(invite.pack.flashcards),
    standing: inviteStanding(viewer, owner, membership),
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const db = adminClient("invite");
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 500 });

  // Re-read rather than trusting anything the GET told the browser. An invite
  // page left open past its expiry still had a working Join button, and
  // someone who went off to sign in and came back had been away for exactly as
  // long as that takes.
  const invite = await loadInvite(db, token, "join");
  if (invite.failure) return invite.failure;

  const viewer = await readViewer(req);
  // Not 401. The page reads 401 as "the session expired between load and click"
  // and pushes straight to /auth — so an auth server having a bad minute took a
  // signed-in student who had just pressed Join on a friend's invite, off the
  // invitation, and put a sign-in form in front of them for the account they
  // were already signed in to. 503 is the retryable one: lib/invite-join.ts
  // keeps the invitation on screen and puts the message under the button, which
  // is still there to press.
  if (viewer.outage) return unavailable();
  if (!viewer.id) {
    return NextResponse.json({ error: "auth_required" }, { status: 401 });
  }

  // Joining your own pack is a no-op, not a failure.
  if (invite.pack.user_id === viewer.id) {
    return NextResponse.json({ packId: invite.packId });
  }

  const { error } = await db
    .from("pack_members")
    .insert({ pack_id: invite.packId, user_id: viewer.id, invited_by: null });

  // 23505 is the unique violation — they're already a member, which is a
  // success from here. Matching the word "duplicate" in the message meant
  // relying on wording Postgres is free to change, and every other kind of
  // failure that happened to mention it was swallowed as success.
  //
  // What raises it is pack_members_pack_id_user_id_key — `unique (pack_id,
  // user_id)`, put on the table when it was created and never written down
  // anywhere in this repo, which is why db/pack-members-unique.sql now records
  // it. Dropping that constraint doesn't break this line, it makes it dead:
  // the second join succeeds, a duplicate row lands, and the only sign is the
  // four read sites that de-duplicate by hand covering for it.
  if (error && error.code !== "23505") {
    console.error(`[invite] join failed for pack ${invite.packId}: ${error.message}`);
    return NextResponse.json({ error: "join_failed" }, { status: 500 });
  }

  return NextResponse.json({ packId: invite.packId });
}
