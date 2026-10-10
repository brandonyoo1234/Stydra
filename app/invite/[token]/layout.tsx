import type { Metadata } from "next";
import { Suspense } from "react";
import { authFirstPaintStyle, inviteFirstPaintScript, inviteFirstPaintTable } from "@/lib/i18n/first-paint-script";
import { readInvite } from "@/lib/invite-read";
import { packName } from "@/lib/pack-name";
import { shareMeta } from "@/lib/public-pages";
import { inviteCounts } from "./invite-counts";

/**
 * The head of `/invite/[token]`. The page beside it is a server component now
 * and reads the same invitation — once between them, see lib/invite-read.ts.
 *
 * An invite link is pasted into a group chat far more often than it is typed,
 * and the preview is what the classmate decides on. It used to be the same
 * "Study group invite" for every pack, and robots.txt disallowed `/invite/`
 * outright — which Facebook, X, KakaoTalk and Discord all honour, so most
 * previews never rendered at all. Now the crawler may fetch the page, and the
 * head names the pack and its card count the way a share link's does (see
 * app/share/[share_id]/page.tsx).
 *
 * The invite is read through lib/invite-read.ts, which calls the API route's
 * own GET rather than a second copy of its checks. That handler is where a token is validated — the length cap, the
 * expiry, and that the invite was minted by the pack's owner rather than forged
 * for a pack id somebody picked — and a preview that skipped one of them would
 * announce a stranger's pack title to anyone holding a forged token. Called
 * with no Authorization header, it answers exactly what an anonymous visitor
 * would get.
 *
 * Which is now more than it was: the route sends a three-card sample too, so
 * the page can show a classmate what they are being asked to join. The head
 * does not, and the two lines below that read the answer are the whole of why —
 * they take the title and the count off it and nothing here names the sample. An unfurl is rendered by
 * Facebook, X, KakaoTalk and Discord out of a description they cache, quote and
 * forward, and a card that landed in one would still be travelling after the
 * invite it came from expired. The sample belongs on the page, where the reader
 * is the person the link was sent to. The head stays a title and a count.
 *
 * `noindex` because this is a door to someone's private pack, not a search
 * landing page. `follow: true` because a page a crawler may fetch but not index
 * should still let it walk back out — tests/crawl-contract.test.ts holds that.
 */
const ROBOTS = { index: false, follow: true } as const;

/** The neutral head — every answer that isn't a live invite, never a guess. */
const GENERIC_TITLE = "Study group invite";
const GENERIC_DESCRIPTION = "You’ve been invited to join a study group on Stydra.";

/**
 * The neutral head, as a share block rather than two bare fields.
 *
 * It used to state `title` and `description` at the metadata level only. The
 * root layout's openGraph already carries a title and a description of its own,
 * so Next had nothing to fill in and never reached for these: an expired or
 * forged invite unfurled in a group chat as the homepage — "Stop re-reading.
 * Start remembering." — and these two sentences reached the browser tab and
 * nowhere else. A dead invite should say it is an invite.
 */
function genericMeta(path: string): Metadata {
  return {
    title: GENERIC_TITLE,
    description: GENERIC_DESCRIPTION,
    robots: ROBOTS,
    ...ownCard(shareMeta({ path, title: GENERIC_TITLE, description: GENERIC_DESCRIPTION })),
  };
}

/**
 * The share block for either head, with the picture left to this segment.
 *
 * app/invite/[token]/opengraph-image.tsx draws the invite's own card — the
 * pack's name and count for a live link, the pitch for a dead one — and Next
 * attaches a segment's generated image only to a head that names no `images`
 * of its own. `shareMeta` cannot know that: its list of segments that draw a
 * card is a list of fixed public paths, and `/invite/<token>` is not one, so it
 * hands back the site's card ("Stop re-reading. Start remembering."), which is
 * the picture every invite went out under while its title named the pack.
 *
 * Absent, not undefined. Next tests the key with `hasOwnProperty`, so
 * `images: undefined` still reads as "this head states its images" and the
 * drawn card is discarded. Everything else `shareMeta` decides — canonical,
 * `og:url`, the site name, the large-card promise — passes through untouched.
 */
function ownCard(share: ReturnType<typeof shareMeta>) {
  const { images: ogCard, ...openGraph } = share.openGraph;
  const { images: twitterCard, ...twitter } = share.twitter;
  void ogCard;
  void twitterCard;
  return { alternates: share.alternates, openGraph, twitter };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  // This page's own address, as the canonical and as `og:url`, the way the
  // share page states its own (tests/og-url.test.ts holds the pairing). It
  // repeats nothing the preview's fetcher didn't already have: it is the link
  // that was pasted. Encoded because Next hands `token` back decoded. Computed
  // before the read, because the neutral head needs it too.
  const path = `/invite/${encodeURIComponent(token)}`;
  // One read per request, shared with the page (React `cache`). It does not
  // throw — an answer it could not get is "unavailable" — and anything that is
  // not a live invitation gets the neutral head, never a guess.
  const invite = await readInvite(token);
  if (invite.status !== "ok") return genericMeta(path);

  // The root layout appends " · Stydra", so these titles must not say it again.
  const name = packName(invite.title);
  const count = invite.cardCount;
  const title = `Join “${name}” — ${count} flashcard${count === 1 ? "" : "s"}`;
  const description = `You’ve been invited to study “${name}” together on Stydra. Free to join.`;
  // Through `shareMeta`, not by hand. This block used to state `openGraph` and
  // `twitter` itself, and Next replaces a duplicated `openGraph` key wholesale
  // rather than merging into it — a hand-written block drops whatever it
  // forgot to restate, which is how the one URL in this product whose whole
  // job is turning one account into two once unfurled in KakaoTalk, iMessage
  // or Discord as a line of grey text with no picture at all.
  //
  // And through `ownCard`, so the picture is the one this segment draws: the
  // pack's name and count on the card, under a title that says the same.
  return {
    title,
    description,
    robots: ROBOTS,
    ...ownCard(shareMeta({ path, title, description })),
  };
}

/**
 * The page, and after it the script that writes the reader's stored language
 * into the invitation before the JavaScript arrives.
 *
 * The HTML is English for everyone — it is what a chat app's preview fetcher
 * reads, and nobody on the server knows who is reading. A classmate whose
 * browser has Sinhala, Korean or Hindi stored read that English from first
 * paint until their dictionary had loaded, seven seconds later on a slow
 * phone, and then watched every label change. lib/i18n/first-paint.ts is the
 * mechanism /auth already uses; InviteView.tsx marks the words.
 *
 * The table is this invitation's: three of its sentences carry a number, so
 * they are filled here, per language, from the same read the page draws
 * (`readInvite` is cached per request) and the same count
 * (./invite-counts.ts). A dead link has no numbers and gets the same table
 * without those three. A read that failed draws a spinner and no words, so it
 * gets no script.
 *
 * After the page, so the words exist when the script runs, and in its own
 * Suspense boundary so its bytes are not in the HTML's shell; app/auth/
 * layout.tsx says what that costs. The style is /auth's: a Sinhala or Hindi
 * reader's web font waits for `load` here too.
 */
export default async function InviteLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await readInvite(token);
  if (invite.status === "unavailable") return children;
  const table = await inviteFirstPaintTable(invite.status === "ok" ? inviteCounts(invite).byKey : {});
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <style dangerouslySetInnerHTML={{ __html: authFirstPaintStyle() }} />
        <script dangerouslySetInnerHTML={{ __html: inviteFirstPaintScript(table) }} />
      </Suspense>
    </>
  );
}
